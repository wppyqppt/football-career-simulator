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
  SaveSlotSummary,
  ThemeMode,
  TrainingFocus,
  TrainingIntensity,
  WinterExitPath,
} from '../engine/types';
import { SeededRNG } from '../engine/prng';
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
  cloneGameState,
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
  deleteCustomPack,
  deleteSaveSlot,
  exportCareerShareReport,
  exportSaveToJson,
  importSaveFromJson,
  listHallOfFame,
  listSaveSlots,
  loadCustomPacks,
  loadGameSlot,
  saveCustomPack,
  saveGameSlot,
  saveRetirementAtomically,
  type ImportSaveOptions,
  type StoredCustomPack,
} from '../storage/saveDb';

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
  activeTab: ActiveTab;
  theme: ThemeMode;
  saveSlots: SaveSlotSummary[];
  hallOfFame: HallOfFameEntry[];
  customPacks: StoredCustomPack[];
  toasts: ToastMessage[];
  lastAdvanceNotice: LastAdvanceNotice | null;
  lastHallOfFameEntry: HallOfFameEntry | null;
  initialized: boolean;

  // Bootstrap & Persistence
  hydrateStorage: () => Promise<void>;
  saveNow: () => Promise<void>;
  loadSave: (saveId: string) => Promise<boolean>;
  deleteSave: (saveId: string) => Promise<void>;
  exportCurrentSaveJson: () => string | null;
  exportCareerShareReportJson: () => string | null;
  importSaveJson: (
    json: string,
    options?: { asCopy?: boolean },
  ) => Promise<{ ok: boolean; message: string }>;
  importCustomPackJson: (json: string) => Promise<{ ok: boolean; message: string }>;
  removeCustomPack: (packId: string) => Promise<void>;
  returnToTitle: () => void;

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
let toastCounter = 0;

interface PendingSaveSnapshot {
  saveId: string;
  revision: number;
  state: GameState;
}

const saveRevisionBySlot = new Map<string, number>();
const lastPersistedRevisionBySlot = new Map<string, number>();
let pendingSaveSnapshot: PendingSaveSnapshot | null = null;
let activeSaveChain: Promise<void> = Promise.resolve();

function nextRevisionForSave(saveId: string): number {
  const next = (saveRevisionBySlot.get(saveId) ?? 0) + 1;
  saveRevisionBySlot.set(saveId, next);
  return next;
}

function enqueuePersistSnapshot(snapshot: PendingSaveSnapshot): Promise<void> {
  activeSaveChain = activeSaveChain.then(async () => {
    const persisted = lastPersistedRevisionBySlot.get(snapshot.saveId) ?? 0;
    if (snapshot.revision <= persisted) return;
    await saveGameSlot(snapshot.state);
    lastPersistedRevisionBySlot.set(snapshot.saveId, snapshot.revision);
    const slots = await listSaveSlots();
    useGameStore.setState((draft) => {
      draft.saveSlots = slots;
    });
  }).catch(() => {
    // Keep queue alive even if a single transient storage write fails
  });
  return activeSaveChain;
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

function scheduleAutoSave(stateToSave: GameState | null): void {
  if (!stateToSave) return;
  const revision = nextRevisionForSave(stateToSave.saveId);
  pendingSaveSnapshot = {
    saveId: stateToSave.saveId,
    revision,
    state: cloneGameState(stateToSave),
  };
  if (saveTimer) {
    clearTimeout(saveTimer);
  }
  saveTimer = setTimeout(() => {
    saveTimer = null;
    const snap = pendingSaveSnapshot;
    pendingSaveSnapshot = null;
    if (!snap) return;
    void enqueuePersistSnapshot(snap);
  }, 350);
}

async function flushPendingSave(): Promise<void> {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  const snap = pendingSaveSnapshot;
  pendingSaveSnapshot = null;
  if (snap) {
    await enqueuePersistSnapshot(snap);
  } else {
    await activeSaveChain;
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
      activeTab: 'hub',
      theme: readInitialTheme(),
      saveSlots: [],
      hallOfFame: [],
      customPacks: [],
      toasts: [],
      lastAdvanceNotice: null,
      lastHallOfFameEntry: null,
      initialized: false,

      // ---- Bootstrap & Persistence ----
      hydrateStorage: async () => {
        applyThemeToDom(get().theme);
        const [slots, hof, packs] = await Promise.all([
          listSaveSlots(),
          listHallOfFame(),
          loadCustomPacks(),
        ]);
        set((s) => {
          s.saveSlots = slots;
          s.hallOfFame = hof;
          s.customPacks = packs;
          s.initialized = true;
        });
      },

      saveNow: async () => {
        await flushPendingSave();
        const current = get().game;
        if (!current) return;
        const rev = nextRevisionForSave(current.saveId);
        await enqueuePersistSnapshot({
          saveId: current.saveId,
          revision: rev,
          state: cloneGameState(current),
        });
        set((s) => {
          s.toasts = [...s.toasts.slice(-4), makeToast('进度已安全保存至本地数据库。', 'success')];
        });
      },

      loadSave: async (saveId) => {
        await flushPendingSave();
        const loaded = await loadGameSlot(saveId);
        if (!loaded) {
          get().pushToast('未找到指定存档。', 'danger');
          return false;
        }
        set((s) => {
          s.game = loaded;
          s.creationDraft = null;
          s.activeTab = loaded.activeLiveMatch ? 'match' : 'hub';
          s.lastAdvanceNotice = null;
          s.lastHallOfFameEntry = null;
          s.toasts = [...s.toasts.slice(-4), makeToast(`已读取 ${loaded.player.name} 的生涯存档。`, 'success')];
        });
        return true;
      },

      deleteSave: async (saveId) => {
        await flushPendingSave();
        await deleteSaveSlot(saveId);
        const slots = await listSaveSlots();
        set((s) => {
          s.saveSlots = slots;
          if (s.game?.saveId === saveId) {
            s.game = null;
            s.activeTab = 'hub';
          }
          s.toasts = [...s.toasts.slice(-4), makeToast('已删除该存档槽位。', 'info')];
        });
      },

      exportCurrentSaveJson: () => {
        const current = get().game;
        if (!current) return null;
        return exportSaveToJson(current);
      },

      exportCareerShareReportJson: () => {
        const current = get().game;
        if (!current) return null;
        return exportCareerShareReport(current);
      },

      importSaveJson: async (json, options?: ImportSaveOptions) => {
        try {
          await flushPendingSave();
          const parsed = importSaveFromJson(json, options);
          await saveGameSlot(parsed);
          const slots = await listSaveSlots();
          set((s) => {
            s.game = parsed;
            s.saveSlots = slots;
            s.creationDraft = null;
            s.activeTab = parsed.activeLiveMatch ? 'match' : 'hub';
            s.toasts = [
              ...s.toasts.slice(-4),
              makeToast(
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

      returnToTitle: () => {
        void flushPendingSave();
        set((s) => {
          s.game = null;
          s.creationDraft = null;
          s.activeTab = 'hub';
          s.lastAdvanceNotice = null;
          s.lastHallOfFameEntry = null;
        });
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
          s.game = null;
          s.lastHallOfFameEntry = null;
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
          s.game = null;
        });
      },

      confirmCreateCareer: async (chosenClubId, customPack) => {
        const draft = get().creationDraft;
        if (!draft) return;
        const newState = createGameStateFromDraft(draft, chosenClubId, customPack);
        await saveGameSlot(newState);
        const slots = await listSaveSlots();
        set((s) => {
          s.game = newState;
          s.creationDraft = null;
          s.activeTab = 'hub';
          s.saveSlots = slots;
          s.lastAdvanceNotice = null;
          s.lastHallOfFameEntry = null;
          s.toasts = [...s.toasts.slice(-4), makeToast(`欢迎加盟！${newState.player.name} 的职业生涯正式启航！`, 'success')];
        });
      },

      cancelCreation: () => {
        set((s) => {
          s.creationDraft = null;
        });
      },

      // ---- Time Progression & Auto-Stop ----
      advanceWeek: () => {
        const cur = get().game;
        if (!cur) return;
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
        if (!cur) return;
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
        set((s) => {
          s.game = res.state;
          s.toasts = [...s.toasts.slice(-4), makeToast(res.message, 'success')];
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
        const next = rejectOffer(cur, offerId);
        set((s) => {
          s.game = next;
          s.toasts = [...s.toasts.slice(-4), makeToast('已拒绝该报价。', 'info')];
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
        await flushPendingSave();
        const cur = get().game;
        if (!cur) return null;
        const res = retirePlayerCareer(cur, reason);
        await saveRetirementAtomically(res.state, res.hallOfFameEntry);
        const [slots, hof] = await Promise.all([listSaveSlots(), listHallOfFame()]);
        set((s) => {
          s.game = res.state;
          s.saveSlots = slots;
          s.hallOfFame = hof;
          s.lastHallOfFameEntry = res.hallOfFameEntry;
          s.activeTab = 'archive';
          s.toasts = [...s.toasts.slice(-4), makeToast(`${res.state.player.name} 正式退役，已载入传奇殿堂！`, 'success')];
        });
        return res.hallOfFameEntry;
      },
    };
  }),
);
