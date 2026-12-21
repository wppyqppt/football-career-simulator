// ============================================================================
// Persistence Coordinator
// Single serial commit pipeline per saveId with monotonic revisions and
// honest separation of persistent (IndexedDB) vs memory fallback vs failed.
// ============================================================================

import type { GameState, HallOfFameEntry, SaveReceipt } from '../engine/types';
import * as saveDb from './saveDb';

export interface PersistenceDeps {
  saveGameSlot: (state: GameState, options?: saveDb.SaveSlotOptions) => Promise<SaveReceipt>;
  saveRetirementAtomically: (state: GameState, hofEntry: HallOfFameEntry) => Promise<SaveReceipt>;
}

export interface PersistenceSnapshot {
  saveId: string;
  pendingRevision: number;
  persistedRevision: number;
  memoryRevision: number;
  lastPersistentSaveAt: number | null;
  lastMemorySaveAt: number | null;
  lastReceipt: SaveReceipt | null;
  lastError: string | null;
  pendingRetirementHof: HallOfFameEntry | null;
  hasStagedSave: boolean;
  inFlight: boolean;
}

export interface DurabilityVerificationResult {
  ok: boolean;
  saveId: string;
  expectedRevision: number;
  receipt: SaveReceipt;
  snapshot: PersistenceSnapshot;
  reason?: 'failed' | 'memory_only' | 'stale_revision' | 'no_state';
}

interface StagedSave {
  revision: number;
  state: GameState;
}

interface SlotPersistenceState {
  saveId: string;
  pendingRevision: number;
  persistedRevision: number;
  memoryRevision: number;
  lastPersistentSaveAt: number | null;
  lastMemorySaveAt: number | null;
  lastReceipt: SaveReceipt | null;
  lastError: string | null;
  pendingRetirementHof: HallOfFameEntry | null;
  lastRetirementMemoryRevision: number;
  staged: StagedSave | null;
  latestState: GameState | null;
  inFlightCount: number;
  chain: Promise<void>;
}

export interface PersistenceCoordinator {
  stagePendingSave: (state: GameState) => PersistenceSnapshot;
  commitStagedSave: (saveId: string) => Promise<SaveReceipt> | null;
  enqueueSave: (state: GameState, options?: saveDb.SaveSlotOptions) => Promise<SaveReceipt>;
  enqueueRetirement: (state: GameState, hofEntry: HallOfFameEntry) => Promise<SaveReceipt>;
  flushAndVerifyDurability: (
    saveId: string,
    expectedRevision: number,
    allowMemoryOnly?: boolean,
  ) => Promise<DurabilityVerificationResult>;
  getPersistenceSnapshot: (saveId: string) => PersistenceSnapshot;
  markSlotRetired: (saveId: string) => void;
  clearSlot: (saveId: string) => void;
  resetAll: () => void;
}

function deepClone<T>(val: T): T {
  if (typeof structuredClone === 'function') {
    return structuredClone(val);
  }
  return JSON.parse(JSON.stringify(val)) as T;
}

function toErrorMessage(err: unknown, fallback = '本地存储写入失败'): string {
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === 'string' && err.trim().length > 0) return err;
  return fallback;
}

function normalizeReceipt(raw: unknown, revision: number): SaveReceipt {
  if (raw && typeof raw === 'object') {
    const candidate = raw as Partial<SaveReceipt> & { kind?: unknown };
    if (candidate.kind === 'persistent') {
      return {
        kind: 'persistent',
        savedAt: typeof candidate.savedAt === 'number' ? candidate.savedAt : Date.now(),
        revision,
      };
    }
    if (candidate.kind === 'memory') {
      return {
        kind: 'memory',
        savedAt: typeof candidate.savedAt === 'number' ? candidate.savedAt : Date.now(),
        revision,
      };
    }
    if (candidate.kind === 'failed') {
      return {
        kind: 'failed',
        error: toErrorMessage(candidate.error),
        revision,
      };
    }
  }
  return {
    kind: 'failed',
    error: '存储层返回了无效的写入回执',
    revision,
  };
}

function createEmptySlot(saveId: string): SlotPersistenceState {
  return {
    saveId,
    pendingRevision: 0,
    persistedRevision: 0,
    memoryRevision: 0,
    lastPersistentSaveAt: null,
    lastMemorySaveAt: null,
    lastReceipt: null,
    lastError: null,
    pendingRetirementHof: null,
    lastRetirementMemoryRevision: 0,
    staged: null,
    latestState: null,
    inFlightCount: 0,
    chain: Promise.resolve(),
  };
}

function toSnapshot(slot: SlotPersistenceState): PersistenceSnapshot {
  return {
    saveId: slot.saveId,
    pendingRevision: slot.pendingRevision,
    persistedRevision: slot.persistedRevision,
    memoryRevision: slot.memoryRevision,
    lastPersistentSaveAt: slot.lastPersistentSaveAt,
    lastMemorySaveAt: slot.lastMemorySaveAt,
    lastReceipt: slot.lastReceipt ? { ...slot.lastReceipt } : null,
    lastError: slot.lastError,
    pendingRetirementHof: slot.pendingRetirementHof ? deepClone(slot.pendingRetirementHof) : null,
    hasStagedSave: slot.staged !== null,
    inFlight: slot.inFlightCount > 0,
  };
}

export function createPersistenceCoordinator(
  customDeps?: Partial<PersistenceDeps>,
): PersistenceCoordinator {
  const slots = new Map<string, SlotPersistenceState>();
  const retiredSlots = new Set<string>();

  const getDeps = (): PersistenceDeps => ({
    saveGameSlot:
      customDeps?.saveGameSlot ?? ((state, options) => saveDb.saveGameSlot(state, options)),
    saveRetirementAtomically:
      customDeps?.saveRetirementAtomically ??
      ((state, hofEntry) => saveDb.saveRetirementAtomically(state, hofEntry)),
  });

  const getOrCreateSlot = (saveId: string): SlotPersistenceState => {
    let slot = slots.get(saveId);
    if (!slot) {
      slot = createEmptySlot(saveId);
      slots.set(saveId, slot);
    }
    return slot;
  };

  const applyReceipt = (
    slot: SlotPersistenceState,
    receipt: SaveReceipt,
    wroteRetirement: boolean,
  ): void => {
    slot.lastReceipt = receipt;
    if (receipt.kind === 'persistent') {
      slot.persistedRevision = Math.max(slot.persistedRevision, receipt.revision);
      slot.lastPersistentSaveAt = receipt.savedAt;
      slot.lastError = null;
      if (wroteRetirement) {
        slot.pendingRetirementHof = null;
      }
      return;
    }
    if (receipt.kind === 'memory') {
      // Strictly NEVER advance persistedRevision or lastPersistentSaveAt on memory fallback!
      slot.memoryRevision = Math.max(slot.memoryRevision, receipt.revision);
      slot.lastMemorySaveAt = receipt.savedAt;
      if (wroteRetirement) {
        slot.lastRetirementMemoryRevision = Math.max(
          slot.lastRetirementMemoryRevision,
          receipt.revision,
        );
      }
      return;
    }
    // Failed receipt advances neither persistedRevision nor memoryRevision
    slot.lastError = receipt.error;
  };

  const scheduleOnChain = (
    slot: SlotPersistenceState,
    revision: number,
    stateSnapshot: GameState,
    explicitHof?: HallOfFameEntry,
    saveOptions?: saveDb.SaveSlotOptions,
  ): Promise<SaveReceipt> => {
    slot.inFlightCount += 1;
    const task = slot.chain.then(async (): Promise<SaveReceipt> => {
      try {
        const deps = getDeps();
        const retirementHof =
          explicitHof ??
          (slot.pendingRetirementHof && stateSnapshot.player.retired
            ? slot.pendingRetirementHof
            : null);

        // Strictly refuse non-retired normal snapshot overwrite on a retired slot (#62)
        if (!retirementHof && retiredSlots.has(slot.saveId) && !stateSnapshot.player.retired) {
          return {
            kind: 'failed',
            error: '存档已进入退役锁定，已拒绝未退役快照覆写',
            revision: slot.pendingRevision,
          };
        }

        if (stateSnapshot.player.retired) {
          retiredSlots.add(slot.saveId);
        }

        let raw: SaveReceipt;
        try {
          if (retirementHof) {
            raw = await deps.saveRetirementAtomically(
              deepClone(stateSnapshot),
              deepClone(retirementHof),
            );
          } else {
            raw = saveOptions
              ? await deps.saveGameSlot(deepClone(stateSnapshot), saveOptions)
              : await deps.saveGameSlot(deepClone(stateSnapshot));
          }
        } catch (err) {
          raw = {
            kind: 'failed',
            error: toErrorMessage(err, retirementHof ? '退役存档写入失败' : '本地存储写入失败'),
            revision,
          };
        }

        const receipt = normalizeReceipt(raw, revision);
        if (receipt.kind === 'failed' && receipt.error.includes('已永久退役')) {
          retiredSlots.add(slot.saveId);
          if (slot.pendingRevision === revision) {
            slot.pendingRevision = Math.max(0, revision - 1);
          }
          if (slot.latestState && !slot.latestState.player.retired) {
            slot.latestState = null;
          }
          slot.lastReceipt = receipt;
          return receipt;
        }
        applyReceipt(slot, receipt, Boolean(retirementHof));
        return receipt;
      } finally {
        slot.inFlightCount = Math.max(0, slot.inFlightCount - 1);
      }
    });

    // Keep serial chain alive even when an individual write fails.
    slot.chain = task.then(
      () => undefined,
      () => undefined,
    );
    return task;
  };

  const stagePendingSave = (state: GameState): PersistenceSnapshot => {
    const slot = getOrCreateSlot(state.saveId);
    // Strictly refuse staging a non-retired snapshot for a slot already marked retired (#62)
    if (retiredSlots.has(state.saveId) && !state.player.retired) {
      return toSnapshot(slot);
    }
    if (state.player.retired) {
      retiredSlots.add(state.saveId);
    }
    const cloned = deepClone(state);
    slot.pendingRevision += 1;
    slot.latestState = cloned;
    slot.staged = {
      revision: slot.pendingRevision,
      state: cloned,
    };
    return toSnapshot(slot);
  };

  const commitStagedSave = (saveId: string): Promise<SaveReceipt> | null => {
    const slot = slots.get(saveId);
    if (!slot || !slot.staged) return null;
    const { revision, state } = slot.staged;
    slot.staged = null;
    // Discard any staged non-retired snapshot if the slot retired before commit (#62)
    if (retiredSlots.has(saveId) && !state.player.retired) {
      return null;
    }
    return scheduleOnChain(slot, revision, state);
  };

  const enqueueSave = (
    state: GameState,
    options?: saveDb.SaveSlotOptions,
  ): Promise<SaveReceipt> => {
    const slot = getOrCreateSlot(state.saveId);
    // Strictly refuse overwriting a retired slot with a non-retired snapshot (#62)
    if (retiredSlots.has(state.saveId) && !state.player.retired) {
      return Promise.resolve({
        kind: 'failed',
        error: '存档已进入退役锁定，已拒绝未退役快照覆写',
        revision: slot.pendingRevision,
      });
    }
    if (state.player.retired) {
      retiredSlots.add(state.saveId);
    }
    const cloned = deepClone(state);
    slot.staged = null;
    slot.pendingRevision += 1;
    slot.latestState = cloned;
    return scheduleOnChain(slot, slot.pendingRevision, cloned, undefined, options);
  };

  const enqueueRetirement = (
    state: GameState,
    hofEntry: HallOfFameEntry,
  ): Promise<SaveReceipt> => {
    const slot = getOrCreateSlot(state.saveId);
    retiredSlots.add(state.saveId);
    const clonedState = deepClone(state);
    const clonedHof = deepClone(hofEntry);
    slot.staged = null;
    slot.pendingRetirementHof = clonedHof;
    slot.pendingRevision += 1;
    slot.latestState = clonedState;
    return scheduleOnChain(slot, slot.pendingRevision, clonedState, clonedHof);
  };

  const flushAndVerifyDurability = async (
    saveId: string,
    expectedRevision: number,
    allowMemoryOnly = false,
  ): Promise<DurabilityVerificationResult> => {
    const slot = slots.get(saveId);
    if (!slot) {
      return {
        ok: expectedRevision <= 0,
        saveId,
        expectedRevision,
        receipt:
          expectedRevision <= 0
            ? {
                kind: allowMemoryOnly ? 'memory' : 'persistent',
                savedAt: Date.now(),
                revision: 0,
              }
            : {
                kind: 'failed',
                error: '未找到待持久化的存档记录',
                revision: expectedRevision,
              },
        snapshot: toSnapshot(createEmptySlot(saveId)),
        reason: expectedRevision <= 0 ? undefined : 'no_state',
      };
    }

    // 1. Track whether there was already staged or in-flight work before this call.
    // If work runs during this call and fails, report the failure immediately instead of
    // silently retrying inside the exact same flush attempt.
    const hadWorkToAwait = slot.staged !== null || slot.inFlightCount > 0;

    if (slot.staged) {
      void commitStagedSave(saveId);
    }

    // 2. Wait for all currently queued commits on this saveId to settle.
    await slot.chain;

    const targetRevision = Math.max(expectedRevision, slot.pendingRevision);

    // 3. If there was NO work executed in this call and a prior attempt failed, never wrote,
    // or persistent storage became available after a memory-only fallback, retry once.
    const persistentNow = saveDb.isPersistentStorageAvailable();
    const needsRetryForState =
      !hadWorkToAwait &&
      slot.latestState !== null &&
      targetRevision > 0 &&
      (slot.lastReceipt?.kind === 'failed' ||
        (slot.persistedRevision < targetRevision && slot.memoryRevision < targetRevision) ||
        (!allowMemoryOnly && persistentNow && slot.persistedRevision < targetRevision));

    const needsRetryForRetirement =
      !hadWorkToAwait &&
      slot.latestState !== null &&
      slot.pendingRetirementHof !== null &&
      (slot.lastReceipt?.kind === 'failed' ||
        (slot.persistedRevision < targetRevision && slot.lastRetirementMemoryRevision < targetRevision) ||
        (!allowMemoryOnly && persistentNow && slot.persistedRevision < targetRevision));

    if (needsRetryForState || needsRetryForRetirement) {
      const retryRev = Math.max(slot.pendingRevision, targetRevision);
      const retryHof = slot.pendingRetirementHof ? deepClone(slot.pendingRetirementHof) : undefined;
      await scheduleOnChain(slot, retryRev, slot.latestState!, retryHof);
    }

    // 4. Reject if a newer concurrent mutation arrived while we were flushing.
    if (slot.staged !== null || slot.pendingRevision !== expectedRevision) {
      const latestReceipt =
        slot.lastReceipt ?? {
          kind: 'failed' as const,
          error: '保存期间发生新的状态修改',
          revision: slot.pendingRevision,
        };
      return {
        ok: false,
        saveId,
        expectedRevision,
        receipt: latestReceipt,
        snapshot: toSnapshot(slot),
        reason: 'stale_revision',
      };
    }

    const snap = toSnapshot(slot);

    // 5. Evaluate durability strictly based on the coordinator's real receipt ledger.
    if (expectedRevision === 0 && !slot.pendingRetirementHof && slot.lastReceipt === null) {
      return {
        ok: true,
        saveId,
        expectedRevision: 0,
        receipt: {
          kind: allowMemoryOnly ? 'memory' : 'persistent',
          savedAt: Date.now(),
          revision: 0,
        },
        snapshot: snap,
      };
    }

    if (slot.persistedRevision >= expectedRevision && slot.pendingRetirementHof === null) {
      return {
        ok: true,
        saveId,
        expectedRevision,
        receipt: {
          kind: 'persistent',
          savedAt: slot.lastPersistentSaveAt ?? Date.now(),
          revision: slot.persistedRevision,
        },
        snapshot: snap,
      };
    }

    if (slot.lastReceipt?.kind === 'failed') {
      return {
        ok: false,
        saveId,
        expectedRevision,
        receipt: { ...slot.lastReceipt },
        snapshot: snap,
        reason: 'failed',
      };
    }

    if (slot.memoryRevision >= expectedRevision) {
      const memReceipt: SaveReceipt = {
        kind: 'memory',
        savedAt: slot.lastMemorySaveAt ?? Date.now(),
        revision: slot.memoryRevision,
      };
      if (
        allowMemoryOnly &&
        (!slot.pendingRetirementHof || slot.lastRetirementMemoryRevision >= expectedRevision)
      ) {
        return {
          ok: true,
          saveId,
          expectedRevision,
          receipt: memReceipt,
          snapshot: snap,
        };
      }
      return {
        ok: false,
        saveId,
        expectedRevision,
        receipt: memReceipt,
        snapshot: snap,
        reason: 'memory_only',
      };
    }

    return {
      ok: false,
      saveId,
      expectedRevision,
      receipt: slot.lastReceipt ?? {
        kind: 'failed',
        error: '存档尚未完成持久化确认',
        revision: expectedRevision,
      },
      snapshot: snap,
      reason: 'failed',
    };
  };

  const getPersistenceSnapshot = (saveId: string): PersistenceSnapshot => {
    const slot = slots.get(saveId);
    return toSnapshot(slot ?? createEmptySlot(saveId));
  };

  const markSlotRetired = (saveId: string): void => {
    retiredSlots.add(saveId);
  };

  const clearSlot = (saveId: string): void => {
    slots.delete(saveId);
    retiredSlots.delete(saveId);
  };

  const resetAll = (): void => {
    slots.clear();
    retiredSlots.clear();
  };

  return {
    stagePendingSave,
    commitStagedSave,
    enqueueSave,
    enqueueRetirement,
    flushAndVerifyDurability,
    getPersistenceSnapshot,
    markSlotRetired,
    clearSlot,
    resetAll,
  };
}

// ============================================================================
// Default Singleton Coordinator used by useGameStore
// ============================================================================

export const defaultPersistenceCoordinator = createPersistenceCoordinator();

export const stagePendingSave = (state: GameState): PersistenceSnapshot =>
  defaultPersistenceCoordinator.stagePendingSave(state);

export const commitStagedSave = (saveId: string): Promise<SaveReceipt> | null =>
  defaultPersistenceCoordinator.commitStagedSave(saveId);

export const enqueueSave = (
  state: GameState,
  options?: saveDb.SaveSlotOptions,
): Promise<SaveReceipt> => defaultPersistenceCoordinator.enqueueSave(state, options);

export const enqueueRetirement = (
  state: GameState,
  hofEntry: HallOfFameEntry,
): Promise<SaveReceipt> => defaultPersistenceCoordinator.enqueueRetirement(state, hofEntry);

export const flushAndVerifyDurability = (
  saveId: string,
  expectedRevision: number,
  allowMemoryOnly?: boolean,
): Promise<DurabilityVerificationResult> =>
  defaultPersistenceCoordinator.flushAndVerifyDurability(
    saveId,
    expectedRevision,
    allowMemoryOnly,
  );

export const getPersistenceSnapshot = (saveId: string): PersistenceSnapshot =>
  defaultPersistenceCoordinator.getPersistenceSnapshot(saveId);

export const markPersistenceSlotRetired = (saveId: string): void =>
  defaultPersistenceCoordinator.markSlotRetired(saveId);

export const clearPersistenceSlot = (saveId: string): void =>
  defaultPersistenceCoordinator.clearSlot(saveId);

export const resetPersistenceCoordinator = (): void =>
  defaultPersistenceCoordinator.resetAll();
