// ============================================================================
// Zustand + Immer Master Game Store
// Clean UI-facing bridge over pure TS engine modules & IndexedDB saveDb
// ============================================================================

import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import type {
  AutoPlayStyle,
  AutoStopSettings,
  ContractTerms,
  CreationDraft,
  CustomWorldPack,
  GameMode,
  GameState,
  HallOfFameEntry,
  LifestyleTier,
  PacingPreset,
  PlayerCompetitionStats,
  SaveSlotSummary,
  SeasonStats,
  ThemeMode,
  TrainingFocus,
  TrainingIntensity,
  WinterExitPath,
} from '../engine/types';
import { SeededRNG, generateReadableSeed } from '../engine/prng';
import { getRolesByPosition } from '../data/rolesAndTraits';
import {
  buildCareerMuseum,
  isValidRun2ChallengeHook,
  matchesRun2ChallengeHook,
  sanitizeDisplayCareerMemories,
  sanitizeDisplayCausalEchoes,
  sanitizeDisplayMilestones,
  sanitizeDisplayTrophies,
  type Run2ChallengeHook,
} from '../engine/careerMuseum';
import type { PrivateStaffType } from '../engine/contractAndTransfer';
import {
  createGameStateFromDraft,
  createInitialCreationDraft,
  generateQuickThreeCandidates,
  generateRandomPlayerName,
  rollScoutProfile,
} from '../engine/scoutAndCreation';
import {
  acceptNegotiationDeal,
  acknowledgeSeasonSummary,
  advanceLiveMatchTick,
  advanceOneWeek,
  applyPacingPreset,
  changePlayerLifestyle,
  chooseLiveMatchDecision,
  finalizeCompletedLiveMatch,
  handlePreMatchMedicalDecision,
  hirePrivateStaff,
  openOfferNegotiation,
  openRenewalNegotiation,
  performLockerRoomInteraction,
  rejectOffer,
  requestTransfer,
  requestWinterExit,
  resolvePendingStoryEvent,
  respondToLoanBuyout,
  retirePlayerCareer,
  setTrainingPlan,
  skipRestOfLiveMatch,
  smartAdvance,
  submitNegotiationCounter,
  switchPlayerAgent,
  updateAutoStopSettings,
  walkAwayNegotiationDeal,
  type AdvanceStopReason,
  type LockerRoomInteractionAction,
} from '../engine/gameController';
import { validateCustomWorldPack } from '../data/schema/worldSchema';
import {
  CROSS_TAB_CONFLICT_ERR,
  deleteCustomPack,
  deleteSaveSlot,
  exportCareerShareReport,
  exportSaveToJson,
  importSaveFromJson,
  isPersistentStorageAvailable,
  listHallOfFame,
  listSaveSlots,
  loadCustomPacks,
  loadGameSlot,
  probePersistentStorage,
  saveCustomPack,
  subscribeSaveSync,
  type ImportSaveOptions,
  type StoredCustomPack,
} from '../storage/saveDb';
import {
  clearPersistenceSlot,
  commitStagedSave,
  enqueueRetirement,
  enqueueSave,
  flushAndVerifyDurability,
  getPersistenceSnapshot,
  markPersistenceSlotRetired,
  stagePendingSave,
} from '../storage/persistenceCoordinator';

// ============================================================================
// Exported UI Types
// ============================================================================

export type ActiveTab =
  | 'hub'
  | 'match'
  | 'training'
  | 'contract'
  | 'world'
  | 'locker'
  | 'news'
  | 'archive';

export interface ToastMessage {
  id: string;
  text: string;
  tone: 'info' | 'success' | 'warning' | 'danger';
  createdAt: number;
}

export interface LastAdvanceNotice {
  stopReason: AdvanceStopReason | null;
  weeksAdvanced: number;
  messages: string[];
  timestamp: number;
}

export interface GameStoreState {
  // Core state
  game: GameState | null;
  creationDraft: CreationDraft | null;
  activeRun2Challenge: Run2ChallengeHook | null;
  activeTab: ActiveTab;
  theme: ThemeMode;
  saveSlots: SaveSlotSummary[];
  hallOfFame: HallOfFameEntry[];
  customPacks: StoredCustomPack[];
  toasts: ToastMessage[];
  lastAdvanceNotice: LastAdvanceNotice | null;
  lastHallOfFameEntry: HallOfFameEntry | null;
  lastSuccessfulSaveAt: number | null;
  pendingSaveRevision: number;
  persistedSaveRevision: number;
  lastSaveError: string | null;
  storagePersistent: boolean;
  initialized: boolean;

  // Bootstrap & Persistence
  hydrateStorage: () => Promise<void>;
  saveNow: () => Promise<boolean>;
  guardCareerExit: (options?: { force?: boolean }) => Promise<boolean>;
  loadSave: (saveId: string) => Promise<boolean>;
  deleteSave: (saveId: string) => Promise<void>;
  exportCurrentSaveJson: () => string | null;
  exportCareerShareReportJson: (includeSeed?: boolean) => string | null;
  importSaveJson: (
    json: string,
    options?: { asCopy?: boolean },
  ) => Promise<{ ok: boolean; message: string }>;
  importCustomPackJson: (json: string) => Promise<{ ok: boolean; message: string }>;
  removeCustomPack: (packId: string) => Promise<void>;
  returnToTitle: () => Promise<boolean>;

  // Theme, Tabs & Feedback
  setTheme: (theme: ThemeMode) => void;
  toggleStealthMode: () => void;
  setActiveTab: (tab: ActiveTab) => void;
  pushToast: (text: string, tone?: ToastMessage['tone']) => void;
  dismissToast: (id: string) => void;
  clearAdvanceNotice: () => void;

  // Player Creation Wizard
  startCreationDraft: (mode?: GameMode, startYear?: number, seed?: string) => void;
  updateCreationDraft: (patch: Partial<Omit<CreationDraft, 'generatedProfile'>>) => void;
  randomizeDraftName: () => void;
  rerollCreationScout: (dimension?: 'all' | 'talent' | 'origin' | 'offers') => void;
  getQuickThreeCandidates: (mode?: GameMode, startYear?: number, seed?: string) => CreationDraft[];
  selectQuickCandidate: (draft: CreationDraft) => void;
  startRun2FromChallenge: (hook: Run2ChallengeHook) => Promise<boolean>;
  confirmCreateCareer: (chosenClubId: string, customPack?: CustomWorldPack) => Promise<void>;
  cancelCreation: () => void;

  // Time Progression & Auto-Stop
  advanceWeek: () => void;
  smartAdvanceWeeks: (maxWeeks?: number) => void;
  updateAutoStop: (patch: Partial<AutoStopSettings>) => void;
  setPacingPreset: (preset: PacingPreset) => void;
  setAutoPlayStyle: (style: AutoPlayStyle) => void;

  // Training
  updateTrainingPlan: (focus: TrainingFocus, intensity: TrainingIntensity) => void;

  // Live Key Match
  decidePreMatchMedical: (decision: 'rest' | 'bench' | 'inject') => void;
  stepLiveMatch: () => void;
  makeLiveMatchChoice: (choiceId: string) => { success: boolean; message: string };
  skipLiveMatch: () => void;
  finishLiveMatch: () => void;

  // Contracts, Transfers, Finances, Agents & Locker Room
  startRenewal: () => void;
  startOfferNegotiation: (offerId: string) => void;
  submitCounterOffer: (demandTerms: ContractTerms) => string;
  acceptDeal: () => void;
  walkAwayDeal: () => void;
  declineOffer: (offerId: string) => void;
  submitTransferRequest: () => void;
  submitWinterExitRequest: (path: WinterExitPath) => void;
  respondLoanBuyout: (accept: boolean) => void;
  performLockerRoomAction: (action: LockerRoomInteractionAction) => void;
  setLifestyle: (tier: LifestyleTier) => void;
  upgradeStaff: (staffType: PrivateStaffType) => void;
  changeAgent: (agentId: string) => void;

  // Story Events, Season Summary & Retirement
  chooseStoryOption: (choiceId: string) => string | null;
  confirmSeasonSummary: () => void;
  retireCareer: (reason?: string) => Promise<HallOfFameEntry | null>;
}

// ============================================================================
// Theme Sync & Snapshot-Versioned Auto-Save Queue
// Captures an immutable snapshot synchronously with monotonic (saveId, revision)
// so async callbacks NEVER re-read stale or switched get().game!
// ============================================================================

const THEME_STORAGE_KEY = 'pitchside_theme_mode';
let lastNonStealthTheme: 'dark' | 'light' = 'dark';
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let scheduledSaveId: string | null = null;
let toastCounter = 0;
let saveSyncSubscribed = false;
let careerTransitionInFlight = false;
let careerTransitionToken = 0;

export interface PersistResult {
  ok: boolean;
  error?: string;
  revision: number;
  savedAt?: number;
}

const NON_PERSISTENT_STORAGE_MSG =
  '当前浏览器不支持本地数据库持久化，进度仅暂存内存，请立即导出 JSON 备份。';

const MAX_EXIT_FLUSH_ATTEMPTS = 3;

function isStoragePersistentNow(explicitFlag?: boolean): boolean {
  if (explicitFlag === false) return false;
  if (isPersistentStorageAvailable()) return true;
  // Pure Node/Vitest environment without a browser window keeps memory fallback green
  // unless a test stubs `window` or explicitly marks `storagePersistent: false`.
  return typeof window === 'undefined';
}

function isNodeMemoryCompat(explicitFlag?: boolean): boolean {
  return (
    typeof window === 'undefined' &&
    explicitFlag !== false &&
    !isPersistentStorageAvailable()
  );
}

function applyThemeToDom(theme: ThemeMode): void {
  if (theme === 'dark' || theme === 'light') {
    lastNonStealthTheme = theme;
  }
  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    root.classList.remove('light', 'stealth');
    if (theme === 'light') root.classList.add('light');
    if (theme === 'stealth') root.classList.add('stealth');
  }
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    }
  } catch {
    // Ignore storage quota / privacy mode issues
  }
}

function readInitialTheme(): ThemeMode {
  try {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === 'dark' || saved === 'light' || saved === 'stealth') {
        if (saved !== 'stealth') lastNonStealthTheme = saved;
        return saved;
      }
    }
  } catch {
    // Ignore
  }
  return 'dark';
}

function clearAutoSaveTimer(): void {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  scheduledSaveId = null;
}

function scheduleAutoSave(stateToSave: GameState | null): void {
  if (!stateToSave) return;
  const targetSaveId = stateToSave.saveId;
  const currentGame = useGameStore.getState().game;
  if (!stateToSave.player.retired && currentGame?.saveId === targetSaveId && currentGame.player.retired) {
    return;
  }
  const snap = stagePendingSave(stateToSave);
  useGameStore.setState((draft) => {
    if (draft.game?.saveId === targetSaveId) {
      draft.pendingSaveRevision = Math.max(draft.pendingSaveRevision, snap.pendingRevision);
    }
  });
  if (saveTimer) {
    clearTimeout(saveTimer);
  }
  scheduledSaveId = targetSaveId;
  saveTimer = setTimeout(() => {
    const saveIdToCommit = scheduledSaveId ?? targetSaveId;
    saveTimer = null;
    scheduledSaveId = null;
    const task = commitStagedSave(saveIdToCommit);
    if (!task) return;
    void task.then(async (receipt) => {
      const latestSnap = getPersistenceSnapshot(saveIdToCommit);
      let slots: SaveSlotSummary[] | null = null;
      if (receipt.kind !== 'failed') {
        try {
          slots = await listSaveSlots();
        } catch {
          // Non-fatal
        }
      }
      useGameStore.setState((draft) => {
        if (slots) draft.saveSlots = slots;
        if (draft.game?.saveId === saveIdToCommit) {
          draft.pendingSaveRevision = Math.max(
            draft.pendingSaveRevision,
            latestSnap.pendingRevision,
          );
          // Strictly NEVER advance persistedSaveRevision or lastSuccessfulSaveAt on memory fallback!
          draft.persistedSaveRevision = latestSnap.persistedRevision;
          draft.lastSuccessfulSaveAt = latestSnap.lastPersistentSaveAt;
          if (receipt.kind === 'persistent') {
            draft.storagePersistent = true;
            draft.lastSaveError = null;
          } else if (receipt.kind === 'memory') {
            // Do NOT clear any existing non-persistent warning/error state.
            if (typeof window !== 'undefined' || !draft.storagePersistent) {
              draft.storagePersistent = false;
              draft.lastSaveError = draft.lastSaveError ?? NON_PERSISTENT_STORAGE_MSG;
            }
          } else {
            draft.lastSaveError = receipt.error;
          }
        }
        if (receipt.kind === 'failed') {
          draft.toasts = [
            ...draft.toasts.slice(-4),
            makeToast(
              `自动保存失败（${receipt.error}）！请尽快导出 JSON 备份以防进度丢失。`,
              'danger',
            ),
          ];
        }
      });
    });
  }, 350);
}

async function flushStagedSaveIfAny(saveId: string): Promise<void> {
  if (saveTimer && (!scheduledSaveId || scheduledSaveId === saveId)) {
    clearAutoSaveTimer();
  }
  const task = commitStagedSave(saveId);
  if (task) {
    await task;
  }
}

function makeToast(text: string, tone: ToastMessage['tone'] = 'info'): ToastMessage {
  toastCounter += 1;
  return {
    id: `toast_${Date.now()}_${toastCounter}`,
    text,
    tone,
    createdAt: Date.now(),
  };
}

// ============================================================================
// Store Implementation
// ============================================================================

export const useGameStore = create<GameStoreState>()(
  immer((set, get) => {
    const applyAutoTabOnStop = (state: GameState, stopReason: AdvanceStopReason | null) => {
      if (stopReason === 'key_match' && state.activeLiveMatch) {
        return 'match' as ActiveTab;
      }
      if (stopReason === 'transfer_offer' || stopReason === 'contract_warning') {
        return 'contract' as ActiveTab;
      }
      if (stopReason === 'injury' || stopReason === 'high_acwr') {
        return 'training' as ActiveTab;
      }
      return null;
    };

    return {
      game: null,
      creationDraft: null,
      activeRun2Challenge: null,
      activeTab: 'hub',
      theme: readInitialTheme(),
      saveSlots: [],
      hallOfFame: [],
      customPacks: [],
      toasts: [],
      lastAdvanceNotice: null,
      lastHallOfFameEntry: null,
      lastSuccessfulSaveAt: null,
      pendingSaveRevision: 0,
      persistedSaveRevision: 0,
      lastSaveError: null,
      storagePersistent: isStoragePersistentNow(),
      initialized: false,

      // ---- Bootstrap & Persistence ----
      hydrateStorage: async () => {
        applyThemeToDom(get().theme);
        if (!saveSyncSubscribed) {
          saveSyncSubscribed = true;
          subscribeSaveSync((ev) => {
            if (ev.type === 'retired') {
              markPersistenceSlotRetired(ev.saveId);
              const active = get().game;
              if (active && active.saveId === ev.saveId && !active.player.retired) {
                if (saveTimer && (!scheduledSaveId || scheduledSaveId === ev.saveId)) {
                  clearAutoSaveTimer();
                }
                const msg =
                  '检测到另一标签页已将该存档永久退役，已拦截本页继续覆写。请刷新页面或导出副本。';
                set((s) => {
                  s.lastSaveError = msg;
                  s.toasts = [...s.toasts.slice(-4), makeToast(msg, 'danger')];
                });
              }
            } else if (ev.type === 'saved') {
              const active = get().game;
              if (active && active.saveId === ev.saveId) {
                set((s) => {
                  s.lastSaveError = CROSS_TAB_CONFLICT_ERR;
                });
              }
            }
          });
        }

        const probe = await probePersistentStorage();
        const persistent = probe.blocked ? false : isStoragePersistentNow();
        let slots: SaveSlotSummary[] = [];
        let hof: HallOfFameEntry[] = [];
        let packs: StoredCustomPack[] = [];
        let loadError: string | null = null;

        try {
          [slots, hof, packs] = await Promise.all([
            listSaveSlots(),
            listHallOfFame(),
            loadCustomPacks(),
          ]);
        } catch (err) {
          loadError = err instanceof Error ? err.message : '读取本地数据库失败';
        }

        const effectivePersistent = persistent && !loadError;
        const browserNonPersistent =
          !effectivePersistent && (typeof window !== 'undefined' || probe.blocked);

        set((s) => {
          s.saveSlots = slots;
          s.hallOfFame = hof;
          s.customPacks = packs;
          s.storagePersistent = effectivePersistent;
          s.lastSaveError = browserNonPersistent
            ? NON_PERSISTENT_STORAGE_MSG
            : probe.error ?? loadError ?? null;
          s.initialized = true;
        });
      },

      saveNow: async () => {
        const current = get().game;
        if (!current) return false;
        const targetSaveId = current.saveId;
        clearAutoSaveTimer();
        const persistent = isStoragePersistentNow(get().storagePersistent);
        const nodeCompat = isNodeMemoryCompat(get().storagePersistent);
        const pendingHof = getPersistenceSnapshot(targetSaveId).pendingRetirementHof;
        const receipt =
          pendingHof && current.player.retired
            ? await enqueueRetirement(current, pendingHof)
            : await enqueueSave(current);
        const snap = getPersistenceSnapshot(targetSaveId);
        let slots: SaveSlotSummary[] | null = null;
        let hof: HallOfFameEntry[] | null = null;
        if (receipt.kind !== 'failed') {
          try {
            slots = await listSaveSlots();
            if (pendingHof && current.player.retired) {
              hof = await listHallOfFame();
            }
          } catch {
            // Non-fatal
          }
        }

        if (receipt.kind === 'persistent') {
          set((s) => {
            if (slots) s.saveSlots = slots;
            if (hof) s.hallOfFame = hof;
            if (s.game?.saveId === targetSaveId) {
              s.storagePersistent = true;
              s.pendingSaveRevision = Math.max(s.pendingSaveRevision, snap.pendingRevision);
              s.persistedSaveRevision = snap.persistedRevision;
              s.lastSuccessfulSaveAt = snap.lastPersistentSaveAt;
              s.lastSaveError = null;
            }
            s.toasts = [...s.toasts.slice(-4), makeToast('进度已安全保存至本地数据库。', 'success')];
          });
          return true;
        }

        if (receipt.kind === 'memory') {
          if (!persistent || !nodeCompat) {
            set((s) => {
              if (slots) s.saveSlots = slots;
              if (hof) s.hallOfFame = hof;
              if (s.game?.saveId === targetSaveId) {
                s.storagePersistent = false;
                s.pendingSaveRevision = Math.max(s.pendingSaveRevision, snap.pendingRevision);
                // Strictly NEVER advance persistedSaveRevision or lastSuccessfulSaveAt on memory fallback!
                s.persistedSaveRevision = snap.persistedRevision;
                s.lastSuccessfulSaveAt = snap.lastPersistentSaveAt;
                s.lastSaveError = NON_PERSISTENT_STORAGE_MSG;
              }
              s.toasts = [
                ...s.toasts.slice(-4),
                makeToast(NON_PERSISTENT_STORAGE_MSG, 'warning'),
              ];
            });
            return false;
          }
          // Pure headless Node compat (no `window`, legacy Vitest #25)
          set((s) => {
            if (slots) s.saveSlots = slots;
            if (hof) s.hallOfFame = hof;
            if (s.game?.saveId === targetSaveId) {
              s.pendingSaveRevision = Math.max(s.pendingSaveRevision, snap.pendingRevision);
              s.persistedSaveRevision = snap.persistedRevision;
              s.lastSuccessfulSaveAt = receipt.savedAt;
              s.lastSaveError = null;
            }
            s.toasts = [...s.toasts.slice(-4), makeToast('进度已安全保存至本地数据库。', 'success')];
          });
          return true;
        }

        const errMsg = receipt.error || '本地数据库写入失败';
        set((s) => {
          if (s.game?.saveId === targetSaveId) {
            s.pendingSaveRevision = Math.max(s.pendingSaveRevision, snap.pendingRevision);
            s.persistedSaveRevision = snap.persistedRevision;
            s.lastSuccessfulSaveAt = snap.lastPersistentSaveAt;
            s.lastSaveError = errMsg;
          }
          s.toasts = [
            ...s.toasts.slice(-4),
            makeToast(`存档写入失败（${errMsg}）！请立即导出 JSON 备份以防进度丢失。`, 'danger'),
          ];
        });
        return false;
      },

      guardCareerExit: async (options) => {
        if (options?.force) return true;
        const initial = get().game;
        if (!initial) return true;

        const startingSaveId = initial.saveId;
        const allowMemoryOnly = isNodeMemoryCompat(get().storagePersistent);

        for (let attempt = 0; attempt < MAX_EXIT_FLUSH_ATTEMPTS; attempt += 1) {
          const currentGame = get().game;
          if (!currentGame || currentGame.saveId !== startingSaveId) {
            set((s) => {
              s.lastSaveError = '离开保护期间检测到存档切换冲突，已取消操作。';
              s.toasts = [
                ...s.toasts.slice(-4),
                makeToast('保存期间检测到存档切换，已取消离开以防进度丢失。', 'danger'),
              ];
            });
            return false;
          }

          if (saveTimer && (!scheduledSaveId || scheduledSaveId === startingSaveId)) {
            clearAutoSaveTimer();
          }
          void commitStagedSave(startingSaveId);

          const preSnap = getPersistenceSnapshot(startingSaveId);
          const capturedRevision = preSnap.pendingRevision;

          if (get().pendingSaveRevision > capturedRevision) {
            await enqueueSave(currentGame);
            continue;
          }

          const verify = await flushAndVerifyDurability(
            startingSaveId,
            capturedRevision,
            allowMemoryOnly,
          );

          const afterGame = get().game;
          const afterSnap = getPersistenceSnapshot(startingSaveId);

          // Concurrent save switch race barrier
          if (!afterGame || afterGame.saveId !== startingSaveId) {
            set((s) => {
              s.lastSaveError = '离开保护期间检测到存档已切换，已取消当前操作。';
              s.toasts = [
                ...s.toasts.slice(-4),
                makeToast('保存期间检测到存档切换，已取消离开以防进度丢失。', 'danger'),
              ];
            });
            return false;
          }

          // Concurrent state mutation race barrier (#34)
          if (
            afterSnap.hasStagedSave ||
            afterSnap.pendingRevision !== capturedRevision ||
            get().pendingSaveRevision !== afterSnap.pendingRevision
          ) {
            continue;
          }

          if (!verify.ok) {
            const errMsg =
              verify.reason === 'memory_only'
                ? NON_PERSISTENT_STORAGE_MSG
                : verify.receipt.kind === 'failed'
                  ? verify.receipt.error
                  : (afterSnap.lastError ?? '本地数据库写入失败');
            set((s) => {
              if (s.game?.saveId === startingSaveId) {
                s.lastSaveError = errMsg;
                if (verify.reason === 'memory_only') s.storagePersistent = false;
                s.persistedSaveRevision = afterSnap.persistedRevision;
                s.lastSuccessfulSaveAt = afterSnap.lastPersistentSaveAt;
              }
              s.toasts = [
                ...s.toasts.slice(-4),
                makeToast(
                  `保存失败，已保留当前游戏状态，请先导出 JSON 备份（${errMsg}）`,
                  'danger',
                ),
              ];
            });
            return false;
          }

          if (afterSnap.pendingRetirementHof && !allowMemoryOnly) {
            set((s) => {
              if (s.game?.saveId === startingSaveId) {
                s.lastSaveError = '退役档案尚未安全写入本地数据库';
              }
              s.toasts = [
                ...s.toasts.slice(-4),
                makeToast(
                  '退役档案尚未安全写入本地数据库，已保留当前游戏状态，请重试或导出 JSON 备份。',
                  'danger',
                ),
              ];
            });
            return false;
          }

          try {
            const slots = await listSaveSlots();
            const hof = afterSnap.pendingRetirementHof === null ? await listHallOfFame() : null;
            set((s) => {
              s.saveSlots = slots;
              if (hof) s.hallOfFame = hof;
            });
          } catch {
            // Non-fatal
          }

          const finalGame = get().game;
          const finalSnap = getPersistenceSnapshot(startingSaveId);
          if (
            !finalGame ||
            finalGame.saveId !== startingSaveId ||
            finalSnap.hasStagedSave ||
            finalSnap.pendingRevision !== capturedRevision
          ) {
            continue;
          }

          return true;
        }

        set((s) => {
          s.lastSaveError = '检测到连续未保存修改，已暂缓离开以防进度丢失。';
          s.toasts = [
            ...s.toasts.slice(-4),
            makeToast('保存期间仍有新的进度修改尚未落盘，已保留当前游戏状态，请稍后重试。', 'danger'),
          ];
        });
        return false;
      },

      loadSave: async (saveId) => {
        if (careerTransitionInFlight) return false;
        careerTransitionInFlight = true;
        const myToken = ++careerTransitionToken;
        try {
          if (get().game) {
            const canExit = await get().guardCareerExit();
            if (!canExit || careerTransitionToken !== myToken) return false;
          }
          const expectedGameRef = get().game;
          const expectedSaveId = expectedGameRef?.saveId ?? null;
          const expectedRev = get().pendingSaveRevision;
          const expectedTargetRev = getPersistenceSnapshot(saveId).pendingRevision;

          const loaded = await loadGameSlot(saveId);
          if (!loaded) {
            if (careerTransitionToken === myToken) {
              get().pushToast('未找到指定存档。', 'danger');
            }
            return false;
          }

          // Final async concurrency check before replacing active game (#68)
          const nowGame = get().game;
          const nowRev = get().pendingSaveRevision;
          const snap = getPersistenceSnapshot(loaded.saveId);
          if (
            careerTransitionToken !== myToken ||
            nowGame !== expectedGameRef ||
            (nowGame?.saveId ?? null) !== expectedSaveId ||
            nowRev !== expectedRev ||
            snap.pendingRevision !== expectedTargetRev
          ) {
            set((s) => {
              s.toasts = [
                ...s.toasts.slice(-4),
                makeToast('读档期间检测到并发状态修改，已取消切换以防覆盖最新进度。', 'warning'),
              ];
            });
            return false;
          }

          if (loaded.player.retired) {
            markPersistenceSlotRetired(loaded.saveId);
          }

          set((s) => {
            s.game = loaded;
            s.creationDraft = null;
            s.activeRun2Challenge = null;
            s.activeTab = loaded.activeLiveMatch ? 'match' : 'hub';
            s.lastAdvanceNotice = null;
            s.lastHallOfFameEntry = null;
            s.pendingSaveRevision = snap.pendingRevision;
            s.persistedSaveRevision = snap.persistedRevision;
            s.lastSuccessfulSaveAt =
              snap.lastPersistentSaveAt ??
              (isPersistentStorageAvailable() ? (loaded.lastUpdatedAt ?? null) : null);
            s.lastSaveError = snap.lastError;
            s.toasts = [
              ...s.toasts.slice(-4),
              makeToast(`已读取 ${loaded.player.name} 的生涯存档。`, 'success'),
            ];
          });
          return true;
        } finally {
          if (careerTransitionToken === myToken) {
            careerTransitionInFlight = false;
          }
        }
      },

      deleteSave: async (saveId) => {
        await flushStagedSaveIfAny(saveId);
        await deleteSaveSlot(saveId);
        clearPersistenceSlot(saveId);
        const slots = await listSaveSlots();
        set((s) => {
          s.saveSlots = slots;
          if (s.game?.saveId === saveId) {
            s.game = null;
            s.activeTab = 'hub';
            s.pendingSaveRevision = 0;
            s.persistedSaveRevision = 0;
            s.lastSuccessfulSaveAt = null;
            s.lastSaveError = null;
          }
          s.toasts = [...s.toasts.slice(-4), makeToast('已删除该存档槽位。', 'info')];
        });
      },

      exportCurrentSaveJson: () => {
        const current = get().game;
        if (!current) return null;
        return exportSaveToJson(current);
      },

      exportCareerShareReportJson: (includeSeed = false) => {
        const current = get().game;
        if (!current) return null;
        return exportCareerShareReport(current, { includeSeed });
      },

      importSaveJson: async (json, options?: ImportSaveOptions) => {
        if (careerTransitionInFlight) {
          return { ok: false, message: '正在切换存档，请稍候...' };
        }
        careerTransitionInFlight = true;
        const myToken = ++careerTransitionToken;
        try {
          const parsed = importSaveFromJson(json, options);
          if (get().game) {
            const canExit = await get().guardCareerExit();
            if (!canExit || careerTransitionToken !== myToken) {
              return { ok: false, message: '当前生涯尚未安全保存，已取消导入切换。' };
            }
          }
          const expectedGameRef = get().game;
          const expectedSaveId = expectedGameRef?.saveId ?? null;
          const expectedRev = get().pendingSaveRevision;

          const receipt = await enqueueSave(parsed, {
            allowCrossTabOverwrite: !options?.asCopy,
          });
          if (receipt.kind === 'failed') {
            set((s) => {
              s.lastSaveError = receipt.error;
              s.toasts = [
                ...s.toasts.slice(-4),
                makeToast(`存档导入写盘失败（${receipt.error}），已保留当前状态。`, 'danger'),
              ];
            });
            return { ok: false, message: receipt.error };
          }
          const slots = await listSaveSlots().catch(() => get().saveSlots);
          const latestTargetSnap = getPersistenceSnapshot(parsed.saveId);
          const nowGame = get().game;
          const nowRev = get().pendingSaveRevision;
          // Final async concurrency check before replacing active game (#68)
          if (
            careerTransitionToken !== myToken ||
            nowGame !== expectedGameRef ||
            (nowGame?.saveId ?? null) !== expectedSaveId ||
            nowRev !== expectedRev ||
            latestTargetSnap.pendingRevision !== receipt.revision
          ) {
            const msg = '导入期间检测到并发状态修改，已取消切换以防覆盖最新进度。';
            set((s) => {
              s.saveSlots = slots;
              s.toasts = [...s.toasts.slice(-4), makeToast(msg, 'warning')];
            });
            return { ok: false, message: msg };
          }

          const persistent = isStoragePersistentNow(get().storagePersistent);
          const isMemoryOnlyWarning = receipt.kind === 'memory' && !persistent;
          set((s) => {
            s.game = parsed;
            s.saveSlots = slots;
            s.creationDraft = null;
            s.activeRun2Challenge = null;
            s.activeTab = parsed.activeLiveMatch ? 'match' : 'hub';
            s.pendingSaveRevision = latestTargetSnap.pendingRevision;
            s.persistedSaveRevision = latestTargetSnap.persistedRevision;
            s.lastSuccessfulSaveAt = latestTargetSnap.lastPersistentSaveAt;
            s.storagePersistent = receipt.kind === 'persistent' ? true : persistent;
            s.lastSaveError = isMemoryOnlyWarning ? NON_PERSISTENT_STORAGE_MSG : null;
            s.toasts = [
              ...s.toasts.slice(-4),
              isMemoryOnlyWarning
                ? makeToast(
                    `已导入 ${parsed.player.name} 的存档（仅暂存内存）。${NON_PERSISTENT_STORAGE_MSG}`,
                    'warning',
                  )
                : makeToast(
                    options?.asCopy
                      ? `已作为新副本导入 ${parsed.player.name} 的存档！`
                      : `成功导入 ${parsed.player.name} 的存档！`,
                    'success',
                  ),
            ];
          });
          return { ok: true, message: options?.asCopy ? '已作为新存档副本导入。' : '存档导入成功。' };
        } catch (err) {
          const msg = err instanceof Error ? err.message : '导入失败。';
          get().pushToast(msg, 'danger');
          return { ok: false, message: msg };
        } finally {
          if (careerTransitionToken === myToken) {
            careerTransitionInFlight = false;
          }
        }
      },

      importCustomPackJson: async (json) => {
        try {
          const parsed: unknown = JSON.parse(json);
          const validation = validateCustomWorldPack(parsed);
          if (!validation.valid || !validation.pack) {
            const msg = `自定义数据包校验失败：${validation.errors.slice(0, 3).join('；')}`;
            get().pushToast(msg, 'danger');
            return { ok: false, message: msg };
          }
          const stored = await saveCustomPack(validation.pack);
          const packs = await loadCustomPacks();
          set((s) => {
            s.customPacks = packs;
            s.toasts = [...s.toasts.slice(-4), makeToast(`已导入自定义数据包「${stored.packName}」。`, 'success')];
          });
          return { ok: true, message: `已导入「${stored.packName}」。` };
        } catch (err) {
          const msg = err instanceof Error ? err.message : '自定义数据包格式无效。';
          get().pushToast(msg, 'danger');
          return { ok: false, message: msg };
        }
      },

      removeCustomPack: async (packId) => {
        await deleteCustomPack(packId);
        const packs = await loadCustomPacks();
        set((s) => {
          s.customPacks = packs;
          s.toasts = [...s.toasts.slice(-4), makeToast('已移除自定义数据包。', 'info')];
        });
      },

      returnToTitle: async () => {
        if (careerTransitionInFlight) return false;
        careerTransitionInFlight = true;
        const myToken = ++careerTransitionToken;
        try {
          const current = get().game;
          if (!current) {
            set((s) => {
              s.creationDraft = null;
              s.activeRun2Challenge = null;
              s.activeTab = 'hub';
              s.lastAdvanceNotice = null;
              s.lastHallOfFameEntry = null;
              s.pendingSaveRevision = 0;
              s.persistedSaveRevision = 0;
              s.lastSuccessfulSaveAt = null;
              s.lastSaveError = null;
            });
            return true;
          }

          const canExit = await get().guardCareerExit();
          if (!canExit || careerTransitionToken !== myToken) return false;

          set((s) => {
            s.game = null;
            s.creationDraft = null;
            s.activeRun2Challenge = null;
            s.activeTab = 'hub';
            s.lastAdvanceNotice = null;
            s.lastHallOfFameEntry = null;
            s.pendingSaveRevision = 0;
            s.persistedSaveRevision = 0;
            s.lastSuccessfulSaveAt = null;
            s.lastSaveError = null;
          });
          return true;
        } finally {
          if (careerTransitionToken === myToken) {
            careerTransitionInFlight = false;
          }
        }
      },

      // ---- Theme, Tabs & Feedback ----
      setTheme: (theme) => {
        applyThemeToDom(theme);
        set((s) => {
          s.theme = theme;
        });
      },

      toggleStealthMode: () => {
        const next: ThemeMode = get().theme === 'stealth' ? lastNonStealthTheme : 'stealth';
        applyThemeToDom(next);
        set((s) => {
          s.theme = next;
        });
      },

      setActiveTab: (tab) => {
        set((s) => {
          s.activeTab = tab;
        });
      },

      pushToast: (text, tone = 'info') => {
        set((s) => {
          s.toasts = [...s.toasts.slice(-4), makeToast(text, tone)];
        });
      },

      dismissToast: (id) => {
        set((s) => {
          s.toasts = s.toasts.filter((t) => t.id !== id);
        });
      },

      clearAdvanceNotice: () => {
        set((s) => {
          s.lastAdvanceNotice = null;
        });
      },

      // ---- Player Creation Wizard ----
      startCreationDraft: (mode = 'modern', startYear = 2025, seed) => {
        const draft = createInitialCreationDraft(mode, startYear, seed);
        set((s) => {
          s.creationDraft = draft;
          s.activeRun2Challenge = null;
          // Preserve active game until guardCareerExit() succeeds in confirmCreateCareer / returnToTitle (#68)
          if (!s.game) {
            s.lastHallOfFameEntry = null;
          }
        });
      },

      updateCreationDraft: (patch) => {
        const cur = get().creationDraft;
        if (!cur) return;
        const merged: CreationDraft = { ...cur, ...patch };
        const needsReRoll =
          patch.position !== undefined ||
          patch.roleId !== undefined ||
          patch.startYear !== undefined ||
          patch.seed !== undefined;
        const next = needsReRoll
          ? rollScoutProfile(merged, 'all', { consumeReroll: false })
          : merged;
        set((s) => {
          s.creationDraft = next;
        });
      },

      randomizeDraftName: () => {
        const cur = get().creationDraft;
        if (!cur) return;
        const rng = new SeededRNG(`${cur.seed}|name|${cur.nationality}|${Date.now()}`);
        const newName = generateRandomPlayerName(cur.nationality, rng);
        set((s) => {
          if (s.creationDraft) s.creationDraft.name = newName;
        });
      },

      rerollCreationScout: (dimension = 'all') => {
        const cur = get().creationDraft;
        if (!cur) return;
        if (cur.rerollsRemaining <= 0) {
          get().pushToast('重随预算已用尽。', 'warning');
          return;
        }
        const next = rollScoutProfile(cur, dimension, { consumeReroll: true });
        set((s) => {
          s.creationDraft = next;
          s.toasts = [...s.toasts.slice(-4), makeToast(`球探报告已重新评估（剩余 ${next.rerollsRemaining} 次）。`, 'info')];
        });
      },

      getQuickThreeCandidates: (mode = 'modern', startYear = 2025, seed) => {
        return generateQuickThreeCandidates(mode, startYear, seed);
      },

      selectQuickCandidate: (draft) => {
        set((s) => {
          s.creationDraft = draft;
          s.activeRun2Challenge = null;
        });
      },

      startRun2FromChallenge: async (hook) => {
        if (careerTransitionInFlight) return false;
        const initialGame = get().game;
        if (!initialGame || !initialGame.player.retired || !isValidRun2ChallengeHook(hook)) {
          return false;
        }
        const museum = buildCareerMuseum(initialGame);
        const authoritativeHook = museum.run2Hooks.find((h) => h.id === hook.id);
        if (!authoritativeHook || !matchesRun2ChallengeHook(hook, authoritativeHook)) {
          return false;
        }
        const frozenHook: Run2ChallengeHook = { ...authoritativeHook };
        const startingSaveId = initialGame.saveId;
        const startingRevision = get().pendingSaveRevision;

        careerTransitionInFlight = true;
        const myToken = ++careerTransitionToken;
        try {
          const ok = await get().guardCareerExit();
          if (!ok || careerTransitionToken !== myToken) return false;

          const latest = get().game;
          if (
            !latest ||
            latest !== initialGame ||
            latest.saveId !== startingSaveId ||
            !latest.player.retired ||
            get().pendingSaveRevision !== startingRevision
          ) {
            return false;
          }

          const freshSeed = generateReadableSeed();
          const baseDraft = createInitialCreationDraft(
            frozenHook.suggestedMode,
            frozenHook.suggestedStartYear,
            freshSeed,
          );
          const roleId = getRolesByPosition(frozenHook.suggestedPosition)[0]?.id ?? baseDraft.roleId;
          const nameRng = new SeededRNG(`${freshSeed}|run2-name|${frozenHook.suggestedNationality}`);
          const prefilledDraft: CreationDraft = {
            ...baseDraft,
            name: generateRandomPlayerName(frozenHook.suggestedNationality, nameRng),
            position: frozenHook.suggestedPosition,
            roleId,
            nationality: frozenHook.suggestedNationality,
          };
          const readyDraft = rollScoutProfile(prefilledDraft, 'all', { consumeReroll: false });

          set((s) => {
            s.game = null;
            s.creationDraft = readyDraft;
            s.activeRun2Challenge = { ...frozenHook };
            s.activeTab = 'hub';
            s.lastAdvanceNotice = null;
            s.lastHallOfFameEntry = null;
            s.pendingSaveRevision = 0;
            s.persistedSaveRevision = 0;
            s.lastSuccessfulSaveAt = null;
            s.lastSaveError = null;
          });
          return true;
        } finally {
          if (careerTransitionToken === myToken) {
            careerTransitionInFlight = false;
          }
        }
      },

      confirmCreateCareer: async (chosenClubId, customPack) => {
        const draft = get().creationDraft;
        if (!draft) return;
        if (get().game) {
          const canExit = await get().guardCareerExit();
          if (!canExit) return;
        }
        const newState = createGameStateFromDraft(draft, chosenClubId, customPack);
        const receipt = await enqueueSave(newState);
        const snap = getPersistenceSnapshot(newState.saveId);
        const slots = await listSaveSlots().catch(() => get().saveSlots);
        const persistent = isStoragePersistentNow(get().storagePersistent);
        const isMemoryOnlyWarning = receipt.kind === 'memory' && !persistent;
        set((s) => {
          s.game = newState;
          s.creationDraft = null;
          s.activeRun2Challenge = null;
          s.activeTab = 'hub';
          s.saveSlots = slots;
          s.lastAdvanceNotice = null;
          s.lastHallOfFameEntry = null;
          s.pendingSaveRevision = snap.pendingRevision;
          // Strictly NEVER advance persistedSaveRevision or lastSuccessfulSaveAt on memory fallback!
          s.persistedSaveRevision = snap.persistedRevision;
          s.lastSuccessfulSaveAt = snap.lastPersistentSaveAt;
          s.storagePersistent = receipt.kind === 'persistent' ? true : persistent;
          s.lastSaveError =
            receipt.kind === 'failed'
              ? receipt.error
              : isMemoryOnlyWarning
                ? NON_PERSISTENT_STORAGE_MSG
                : null;
          s.toasts = [
            ...s.toasts.slice(-4),
            receipt.kind === 'failed'
              ? makeToast(`生涯已创建，但初始存档写入失败（${receipt.error}）！请导出 JSON 备份。`, 'danger')
              : isMemoryOnlyWarning
                ? makeToast(`生涯已创建，但${NON_PERSISTENT_STORAGE_MSG}`, 'warning')
                : makeToast(`欢迎加盟！${newState.player.name} 的职业生涯正式启航！`, 'success'),
          ];
        });
      },

      cancelCreation: () => {
        set((s) => {
          s.creationDraft = null;
          s.activeRun2Challenge = null;
        });
      },

      // ---- Time Progression & Auto-Stop ----
      advanceWeek: () => {
        const cur = get().game;
        if (!cur || cur.player.retired) return;
        const res = advanceOneWeek(cur);
        const autoTab = applyAutoTabOnStop(res.state, res.stopReason);
        set((s) => {
          s.game = res.state;
          if (autoTab) s.activeTab = autoTab;
          s.lastAdvanceNotice = {
            stopReason: res.stopReason,
            weeksAdvanced: res.stopReason === 'key_match' ? 0 : 1,
            messages: res.messages,
            timestamp: Date.now(),
          };
        });
        scheduleAutoSave(res.state);
      },

      smartAdvanceWeeks: (maxWeeks = 16) => {
        const cur = get().game;
        if (!cur || cur.player.retired) return;
        const res = smartAdvance(cur, maxWeeks);
        const autoTab = applyAutoTabOnStop(res.state, res.stopReason);
        set((s) => {
          s.game = res.state;
          if (autoTab) s.activeTab = autoTab;
          s.lastAdvanceNotice = {
            stopReason: res.stopReason,
            weeksAdvanced: res.weeksAdvanced,
            messages: res.messages,
            timestamp: Date.now(),
          };
        });
        scheduleAutoSave(res.state);
      },

      updateAutoStop: (patch) => {
        const cur = get().game;
        if (!cur) return;
        const next = updateAutoStopSettings(cur, patch);
        set((s) => {
          s.game = next;
        });
        scheduleAutoSave(next);
      },

      setPacingPreset: (preset) => {
        const cur = get().game;
        if (!cur) return;
        const next = applyPacingPreset(cur, preset);
        set((s) => {
          s.game = next;
          const label = preset === 'immersive' ? '沉浸' : preset === 'fast' ? '极速' : '平衡';
          s.toasts = [...s.toasts.slice(-4), makeToast(`已切换为「${label}」推进节奏。`, 'info')];
        });
        scheduleAutoSave(next);
      },

      setAutoPlayStyle: (style) => {
        const cur = get().game;
        if (!cur) return;
        const next = updateAutoStopSettings(cur, { autoPlayStyle: style });
        set((s) => {
          s.game = next;
        });
        scheduleAutoSave(next);
      },

      // ---- Training ----
      updateTrainingPlan: (focus, intensity) => {
        const cur = get().game;
        if (!cur) return;
        const next = setTrainingPlan(cur, focus, intensity);
        set((s) => {
          s.game = next;
        });
        scheduleAutoSave(next);
      },

      // ---- Live Key Match ----
      decidePreMatchMedical: (decision) => {
        const cur = get().game;
        if (!cur) return;
        const res = handlePreMatchMedicalDecision(cur, decision);
        set((s) => {
          s.game = res.state;
          s.toasts = [...s.toasts.slice(-4), makeToast(res.message, decision === 'inject' ? 'warning' : 'info')];
        });
        scheduleAutoSave(res.state);
      },

      stepLiveMatch: () => {
        const cur = get().game;
        if (!cur) return;
        const next = advanceLiveMatchTick(cur);
        set((s) => {
          s.game = next;
        });
      },

      makeLiveMatchChoice: (choiceId) => {
        const cur = get().game;
        if (!cur) return { success: false, message: '无进行中比赛。' };
        const res = chooseLiveMatchDecision(cur, choiceId);
        set((s) => {
          s.game = res.state;
          s.toasts = [...s.toasts.slice(-4), makeToast(res.message, res.success ? 'success' : 'warning')];
        });
        return { success: res.success, message: res.message };
      },

      skipLiveMatch: () => {
        const cur = get().game;
        if (!cur) return;
        const res = skipRestOfLiveMatch(cur);
        set((s) => {
          s.game = res.state;
          if (res.messages.length > 0) {
            s.toasts = [...s.toasts.slice(-4), makeToast(res.messages[res.messages.length - 1], 'info')];
          }
        });
        scheduleAutoSave(res.state);
      },

      finishLiveMatch: () => {
        const cur = get().game;
        if (!cur) return;
        const res = finalizeCompletedLiveMatch(cur);
        set((s) => {
          s.game = res.state;
          s.activeTab = 'hub';
          if (res.messages.length > 0) {
            s.toasts = [...s.toasts.slice(-4), makeToast(res.messages[res.messages.length - 1], 'success')];
          }
        });
        scheduleAutoSave(res.state);
      },

      // ---- Contracts, Transfers, Finances, Agents & Locker Room ----
      startRenewal: () => {
        const cur = get().game;
        if (!cur) return;
        const res = openRenewalNegotiation(cur);
        set((s) => {
          s.game = res.state;
          s.toasts = [...s.toasts.slice(-4), makeToast(res.message, res.state.activeNegotiation ? 'info' : 'warning')];
        });
      },

      startOfferNegotiation: (offerId) => {
        const cur = get().game;
        if (!cur) return;
        const res = openOfferNegotiation(cur, offerId);
        set((s) => {
          s.game = res.state;
          s.toasts = [...s.toasts.slice(-4), makeToast(res.message, res.state.activeNegotiation ? 'info' : 'warning')];
        });
      },

      submitCounterOffer: (demandTerms) => {
        const cur = get().game;
        if (!cur) return 'none';
        const res = submitNegotiationCounter(cur, demandTerms);
        set((s) => {
          s.game = res.state;
          const tone =
            res.outcome === 'accepted'
              ? 'success'
              : res.outcome === 'collapsed'
                ? 'danger'
                : res.outcome === 'rejected_patience_hit'
                  ? 'warning'
                  : 'info';
          s.toasts = [...s.toasts.slice(-4), makeToast(res.message, tone)];
        });
        if (res.outcome === 'accepted' || res.outcome === 'collapsed') {
          scheduleAutoSave(res.state);
        }
        return res.outcome;
      },

      acceptDeal: () => {
        const cur = get().game;
        if (!cur) return;
        const res = acceptNegotiationDeal(cur);
        const tone: ToastMessage['tone'] = res.success === false ? 'warning' : 'success';
        set((s) => {
          s.game = res.state;
          s.toasts = [...s.toasts.slice(-4), makeToast(res.message, tone)];
        });
        scheduleAutoSave(res.state);
      },

      walkAwayDeal: () => {
        const cur = get().game;
        if (!cur) return;
        const res = walkAwayNegotiationDeal(cur);
        set((s) => {
          s.game = res.state;
          s.toasts = [...s.toasts.slice(-4), makeToast(res.message, 'warning')];
        });
        scheduleAutoSave(res.state);
      },

      declineOffer: (offerId) => {
        const cur = get().game;
        if (!cur) return;
        const prevOffer = cur.pendingOffers.find((o) => o.id === offerId);
        const isClause =
          prevOffer?.acquisitionRoute === 'release_clause' ||
          prevOffer?.acquisitionRoute === 'relegation_clause' ||
          prevOffer?.acquisitionRoute === 'ucl_clause';
        const next = rejectOffer(cur, offerId);
        set((s) => {
          s.game = next;
          s.toasts = [
            ...s.toasts.slice(-4),
            makeToast(
              isClause && prevOffer
                ? `你拒绝了 ${prevOffer.clubName} 触发解约金的强挖，选择坚守阵地！`
                : '已拒绝该报价。',
              isClause ? 'success' : 'info',
            ),
          ];
        });
        scheduleAutoSave(next);
      },

      submitTransferRequest: () => {
        const cur = get().game;
        if (!cur) return;
        const res = requestTransfer(cur);
        set((s) => {
          s.game = res.state;
          s.toasts = [...s.toasts.slice(-4), makeToast(res.message, 'warning')];
        });
        scheduleAutoSave(res.state);
      },

      submitWinterExitRequest: (path) => {
        const cur = get().game;
        if (!cur) return;
        const res = requestWinterExit(cur, path);
        set((s) => {
          s.game = res.state;
          s.toasts = [
            ...s.toasts.slice(-4),
            makeToast(res.message, path === 'public_request' ? 'warning' : 'info'),
          ];
        });
        scheduleAutoSave(res.state);
      },

      respondLoanBuyout: (accept) => {
        const cur = get().game;
        if (!cur) return;
        const res = respondToLoanBuyout(cur, accept);
        set((s) => {
          s.game = res.state;
          s.toasts = [...s.toasts.slice(-4), makeToast(res.message, accept ? 'success' : 'info')];
        });
        scheduleAutoSave(res.state);
      },

      performLockerRoomAction: (action) => {
        const cur = get().game;
        if (!cur) return;
        const res = performLockerRoomInteraction(cur, action);
        set((s) => {
          s.game = res.state;
          s.toasts = [...s.toasts.slice(-4), makeToast(res.message, res.success ? 'success' : 'warning')];
        });
        if (res.success) scheduleAutoSave(res.state);
      },

      setLifestyle: (tier) => {
        const cur = get().game;
        if (!cur) return;
        const res = changePlayerLifestyle(cur, tier);
        set((s) => {
          s.game = res.state;
          s.toasts = [...s.toasts.slice(-4), makeToast(res.message, 'info')];
        });
        scheduleAutoSave(res.state);
      },

      upgradeStaff: (staffType) => {
        const cur = get().game;
        if (!cur) return;
        const res = hirePrivateStaff(cur, staffType);
        set((s) => {
          s.game = res.state;
          s.toasts = [...s.toasts.slice(-4), makeToast(res.message, res.success ? 'success' : 'warning')];
        });
        if (res.success) scheduleAutoSave(res.state);
      },

      changeAgent: (agentId) => {
        const cur = get().game;
        if (!cur) return;
        const res = switchPlayerAgent(cur, agentId);
        set((s) => {
          s.game = res.state;
          s.toasts = [...s.toasts.slice(-4), makeToast(res.message, 'info')];
        });
        scheduleAutoSave(res.state);
      },

      // ---- Story Events, Season Summary & Retirement ----
      chooseStoryOption: (choiceId) => {
        const cur = get().game;
        if (!cur) return null;
        const res = resolvePendingStoryEvent(cur, choiceId);
        const summary = res.result?.summary ?? null;
        set((s) => {
          s.game = res.state;
          if (summary) {
            s.toasts = [...s.toasts.slice(-4), makeToast(summary, res.result?.succeeded ? 'success' : 'info')];
          }
        });
        scheduleAutoSave(res.state);
        return summary;
      },

      confirmSeasonSummary: () => {
        const cur = get().game;
        if (!cur) return;
        const next = acknowledgeSeasonSummary(cur);
        set((s) => {
          s.game = next;
          s.activeTab = 'hub';
          s.lastAdvanceNotice = null;
          s.toasts = [...s.toasts.slice(-4), makeToast(`${next.season}/${String((next.season + 1) % 100).padStart(2, '0')} 新赛季正式启程！`, 'success')];
        });
        scheduleAutoSave(next);
      },

      retireCareer: async (reason) => {
        const cur = get().game;
        if (!cur) return null;

        // R5-P1-01/02, R6-P1-01 & R7-P1-01/02: Normalize malformed imported scalar & collection fields
        // (e.g. object age/nationality, imprints: [null]/{}/null, currentSeasonStats: null / trophies: {},
        // competitionStats: { bad: null }) cleanly before retirement biography & Hall of Fame generation
        // so frozen retirePlayerCareer / buildHallOfFameEntry never throw or produce NaN / [object Object].
        const isPlainRec = (v: unknown): v is Record<string, unknown> =>
          Boolean(v && typeof v === 'object' && !Array.isArray(v));
        const safeFiniteInt = (v: unknown, fallback: number, min = 0, max = 100000): number =>
          typeof v === 'number' && Number.isFinite(v)
            ? Math.max(min, Math.min(max, Math.round(v)))
            : fallback;
        const safeFiniteNum = (v: unknown, fallback: number, min = 0): number =>
          typeof v === 'number' && Number.isFinite(v) ? Math.max(min, v) : fallback;
        const safeAgeNum = safeFiniteInt(cur.player.age, 18, 14, 99);
        const safeOvr = safeFiniteInt(cur.player.ovr, 60, 1, 99);
        const safeSeasonNum = safeFiniteInt(cur.season, 2025, 1950, 9999);
        const safeClubId = typeof cur.player.clubId === 'string' ? cur.player.clubId : '';

        const normalizeSeasonStatsRow = (raw: unknown): SeasonStats => {
          const rec = isPlainRec(raw) ? raw : {};
          return {
            season: safeFiniteInt(rec.season, safeSeasonNum, 1950, 9999),
            age: safeFiniteInt(rec.age, safeAgeNum, 14, 99),
            clubId: typeof rec.clubId === 'string' ? rec.clubId : safeClubId,
            clubName: typeof rec.clubName === 'string' ? rec.clubName : '',
            leagueId: typeof rec.leagueId === 'string' ? rec.leagueId : '',
            leagueName: typeof rec.leagueName === 'string' ? rec.leagueName : '',
            isLoan: Boolean(rec.isLoan),
            appearances: safeFiniteInt(rec.appearances, 0),
            starts: safeFiniteInt(rec.starts, 0),
            minutes: safeFiniteInt(rec.minutes, 0),
            goals: safeFiniteInt(rec.goals, 0),
            assists: safeFiniteInt(rec.assists, 0),
            xg: safeFiniteNum(rec.xg, 0),
            xa: safeFiniteNum(rec.xa, 0),
            avgRating: safeFiniteNum(rec.avgRating, 0),
            manOfTheMatch: safeFiniteInt(rec.manOfTheMatch, 0),
            yellowCards: safeFiniteInt(rec.yellowCards, 0),
            redCards: safeFiniteInt(rec.redCards, 0),
            cleanSheets: safeFiniteInt(rec.cleanSheets, 0),
            trophies: Array.isArray(rec.trophies)
              ? rec.trophies.filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
              : [],
            leaguePosition: safeFiniteInt(rec.leaguePosition, 1, 1, 30),
            endOvr: safeFiniteInt(rec.endOvr, safeOvr, 1, 99),
            nationalCaps: safeFiniteInt(rec.nationalCaps, 0),
            nationalGoals: safeFiniteInt(rec.nationalGoals, 0),
          };
        };

        const safeCompetitionStats: Record<string, PlayerCompetitionStats> = {};
        if (isPlainRec(cur.player.competitionStats)) {
          for (const [key, rawEntry] of Object.entries(cur.player.competitionStats)) {
            if (
              key === '__proto__' ||
              key === 'constructor' ||
              key === 'prototype' ||
              !isPlainRec(rawEntry)
            ) {
              continue;
            }
            const compType = rawEntry.competitionType;
            if (typeof compType !== 'string' || compType.trim().length === 0) continue;
            safeCompetitionStats[key] = {
              season: safeFiniteInt(rawEntry.season, safeSeasonNum, 1950, 9999),
              clubId: typeof rawEntry.clubId === 'string' ? rawEntry.clubId : safeClubId,
              clubName: typeof rawEntry.clubName === 'string' ? rawEntry.clubName : '',
              competitionId:
                typeof rawEntry.competitionId === 'string' ? rawEntry.competitionId : key,
              competitionType: compType as PlayerCompetitionStats['competitionType'],
              appearances: safeFiniteInt(rawEntry.appearances, 0),
              starts: safeFiniteInt(rawEntry.starts, 0),
              minutes: safeFiniteInt(rawEntry.minutes, 0),
              goals: safeFiniteInt(rawEntry.goals, 0),
              assists: safeFiniteInt(rawEntry.assists, 0),
              cleanSheets: safeFiniteInt(rawEntry.cleanSheets, 0),
              ratingSum: safeFiniteNum(rawEntry.ratingSum, 0),
            };
          }
        }

        const rawImprints = Array.isArray(cur.player.imprints) ? cur.player.imprints : [];
        const safeImprints = rawImprints.filter(
          (im): im is GameState['player']['imprints'][number] =>
            Boolean(
              isPlainRec(im) &&
                typeof im.id === 'string' &&
                im.id.trim().length > 0 &&
                typeof im.name === 'string' &&
                im.name.trim().length > 0,
            ),
        );
        const safeSeasonHistory = (Array.isArray(cur.seasonHistory) ? cur.seasonHistory : [])
          .filter((s) => isPlainRec(s))
          .map((s) => normalizeSeasonStatsRow(s));
        const safeRelationships = (Array.isArray(cur.relationships) ? cur.relationships : []).filter(
          (r): r is GameState['relationships'][number] =>
            Boolean(
              isPlainRec(r) &&
                typeof r.type === 'string' &&
                typeof r.name === 'string' &&
                r.name.trim().length > 0,
            ),
        );
        const rawMedical: Record<string, unknown> = isPlainRec(cur.player.medical)
          ? cur.player.medical
          : {};
        const rawFinance: Record<string, unknown> = isPlainRec(cur.player.finance)
          ? cur.player.finance
          : {};
        const retirementInput: GameState = {
          ...cur,
          seasonHistory: safeSeasonHistory,
          trophies: sanitizeDisplayTrophies(cur.trophies),
          milestones: sanitizeDisplayMilestones(cur.milestones),
          causalEchoes: sanitizeDisplayCausalEchoes(cur.causalEchoes),
          relationships: safeRelationships,
          player: {
            ...cur.player,
            name:
              typeof cur.player.name === 'string' && cur.player.name.trim()
                ? cur.player.name
                : '无名球员',
            age: safeAgeNum,
            ovr: safeOvr,
            birthSeason: safeFiniteInt(cur.player.birthSeason, safeSeasonNum - 18, 1900, 9999),
            nationality:
              typeof cur.player.nationality === 'string' &&
              cur.player.nationality.trim().length > 0 &&
              cur.player.nationality !== '__proto__' &&
              cur.player.nationality !== 'constructor' &&
              cur.player.nationality !== 'prototype'
                ? cur.player.nationality
                : 'ENG',
            nationalTeamCaps: safeFiniteInt(cur.player.nationalTeamCaps, 0, 0, 500),
            nationalTeamGoals: safeFiniteInt(cur.player.nationalTeamGoals, 0, 0, 500),
            nationalTeamAssists: safeFiniteInt(cur.player.nationalTeamAssists, 0, 0, 500),
            retirementReason:
              typeof cur.player.retirementReason === 'string' && cur.player.retirementReason.trim()
                ? cur.player.retirementReason
                : undefined,
            retirementBiography:
              typeof cur.player.retirementBiography === 'string' &&
              cur.player.retirementBiography.trim()
                ? cur.player.retirementBiography
                : undefined,
            imprints: safeImprints,
            careerMemories: sanitizeDisplayCareerMemories(cur.player.careerMemories),
            currentSeasonStats: normalizeSeasonStatsRow(cur.player.currentSeasonStats),
            competitionStats: safeCompetitionStats,
            medical: {
              ...(cur.player.medical ?? {}),
              totalInjuries: safeFiniteInt(rawMedical.totalInjuries, 0, 0, 999),
              totalWeeksInjured: safeFiniteInt(rawMedical.totalWeeksInjured, 0, 0, 9999),
            } as GameState['player']['medical'],
            finance: {
              ...(cur.player.finance ?? {}),
              careerEarningsNet: safeFiniteNum(rawFinance.careerEarningsNet, 0),
              socialFollowers: safeFiniteNum(rawFinance.socialFollowers, 0),
            } as GameState['player']['finance'],
          },
        };
        const safeReason =
          typeof reason === 'string' && reason.trim().length > 0 ? reason : undefined;

        if (cur.player.retired) {
          return get().lastHallOfFameEntry ?? retirePlayerCareer(retirementInput, safeReason).hallOfFameEntry;
        }

        // 0ms synchronous lock: cancel any pending autosave timer and commit retired state BEFORE any await (#62)
        if (saveTimer && (!scheduledSaveId || scheduledSaveId === cur.saveId)) {
          clearAutoSaveTimer();
        }
        const res = retirePlayerCareer(retirementInput, safeReason);
        const targetSaveId = res.state.saveId;
        const retirementTask = enqueueRetirement(res.state, res.hallOfFameEntry);
        const queuedSnap = getPersistenceSnapshot(targetSaveId);

        set((s) => {
          s.game = res.state;
          s.lastHallOfFameEntry = res.hallOfFameEntry;
          s.activeTab = 'archive';
          s.pendingSaveRevision = Math.max(s.pendingSaveRevision, queuedSnap.pendingRevision);
        });

        const receipt = await retirementTask;
        const snap = getPersistenceSnapshot(targetSaveId);
        const [slots, hof] = await Promise.all([
          listSaveSlots().catch(() => get().saveSlots),
          listHallOfFame().catch(() => get().hallOfFame),
        ]);
        const persistent = isStoragePersistentNow(get().storagePersistent);
        const isMemoryOnlyWarning = receipt.kind === 'memory' && !persistent;
        set((s) => {
          s.saveSlots = slots;
          s.hallOfFame = hof;
          if (s.game?.saveId === targetSaveId) {
            s.game = res.state;
            s.lastHallOfFameEntry = res.hallOfFameEntry;
            s.activeTab = 'archive';
            s.pendingSaveRevision = Math.max(s.pendingSaveRevision, snap.pendingRevision);
            // Strictly NEVER advance persistedSaveRevision or lastSuccessfulSaveAt on memory fallback!
            s.persistedSaveRevision = snap.persistedRevision;
            s.lastSuccessfulSaveAt = snap.lastPersistentSaveAt;
            s.storagePersistent = receipt.kind === 'persistent' ? true : persistent;
            s.lastSaveError =
              receipt.kind === 'failed'
                ? receipt.error
                : isMemoryOnlyWarning
                  ? NON_PERSISTENT_STORAGE_MSG
                  : null;
          }
          s.toasts = [
            ...s.toasts.slice(-4),
            receipt.kind === 'failed'
              ? makeToast(`退役已完成，但写入本地数据库失败（${receipt.error}）！请立即导出 JSON 备份。`, 'danger')
              : isMemoryOnlyWarning
                ? makeToast(`退役已完成，但${NON_PERSISTENT_STORAGE_MSG}`, 'warning')
                : makeToast(`${res.state.player.name} 正式退役，已载入传奇殿堂！`, 'success'),
          ];
        });
        return res.hallOfFameEntry;
      },
    };
  }),
);
