// ============================================================================
// Zustand + Immer Master Game Store
// Clean UI-facing bridge over pure TS engine modules & IndexedDB saveDb
// ============================================================================

import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import type {
  AutoStopSettings,
  ContractTerms,
  CreationDraft,
  CustomWorldPack,
  GameMode,
  GameState,
  HallOfFameEntry,
  LifestyleTier,
  SaveSlotSummary,
  ThemeMode,
  TrainingFocus,
  TrainingIntensity,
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
  changePlayerLifestyle,
  chooseLiveMatchDecision,
  finalizeCompletedLiveMatch,
  handlePreMatchMedicalDecision,
  hirePrivateStaff,
  openOfferNegotiation,
  openRenewalNegotiation,
  rejectOffer,
  requestTransfer,
  resolvePendingStoryEvent,
  retirePlayerCareer,
  setTrainingPlan,
  skipRestOfLiveMatch,
  smartAdvance,
  submitNegotiationCounter,
  switchPlayerAgent,
  updateAutoStopSettings,
  walkAwayNegotiationDeal,
  type AdvanceStopReason,
} from '../engine/gameController';
import { validateCustomWorldPack } from '../data/schema/worldSchema';
import {
  deleteCustomPack,
  deleteSaveSlot,
  exportSaveToJson,
  importSaveFromJson,
  listHallOfFame,
  listSaveSlots,
  loadCustomPacks,
  loadGameSlot,
  recordHallOfFame,
  saveCustomPack,
  saveGameSlot,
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
  importSaveJson: (json: string) => Promise<{ ok: boolean; message: string }>;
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

  // Training
  updateTrainingPlan: (focus: TrainingFocus, intensity: TrainingIntensity) => void;

  // Live Key Match
  decidePreMatchMedical: (decision: 'rest' | 'bench' | 'inject') => void;
  stepLiveMatch: () => void;
  makeLiveMatchChoice: (choiceId: string) => { success: boolean; message: string };
  skipLiveMatch: () => void;
  finishLiveMatch: () => void;

  // Contracts, Transfers, Finances & Agents
  startRenewal: () => void;
  startOfferNegotiation: (offerId: string) => void;
  submitCounterOffer: (demandTerms: ContractTerms) => string;
  acceptDeal: () => void;
  walkAwayDeal: () => void;
  declineOffer: (offerId: string) => void;
  submitTransferRequest: () => void;
  setLifestyle: (tier: LifestyleTier) => void;
  upgradeStaff: (staffType: PrivateStaffType) => void;
  changeAgent: (agentId: string) => void;

  // Story Events, Season Summary & Retirement
  chooseStoryOption: (choiceId: string) => string | null;
  confirmSeasonSummary: () => void;
  retireCareer: (reason?: string) => Promise<HallOfFameEntry | null>;
}

// ============================================================================
// Theme Sync & Throttled Auto-Save Helpers
// ============================================================================

const THEME_STORAGE_KEY = 'pitchside_theme_mode';
let lastNonStealthTheme: 'dark' | 'light' = 'dark';
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let toastCounter = 0;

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

function scheduleAutoSave(getState: () => GameStoreState): void {
  if (saveTimer) {
    clearTimeout(saveTimer);
  }
  saveTimer = setTimeout(() => {
    saveTimer = null;
    const current = getState().game;
    if (!current) return;
    void saveGameSlot(current).then(async () => {
      const slots = await listSaveSlots();
      useGameStore.setState((draft) => {
        draft.saveSlots = slots;
      });
    });
  }, 350);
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
        const current = get().game;
        if (!current) return;
        await saveGameSlot(current);
        const slots = await listSaveSlots();
        set((s) => {
          s.saveSlots = slots;
          s.toasts = [...s.toasts.slice(-4), makeToast('进度已安全保存至本地数据库。', 'success')];
        });
      },

      loadSave: async (saveId) => {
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

      importSaveJson: async (json) => {
        try {
          const parsed = importSaveFromJson(json);
          await saveGameSlot(parsed);
          const slots = await listSaveSlots();
          set((s) => {
            s.game = parsed;
            s.saveSlots = slots;
            s.creationDraft = null;
            s.activeTab = 'hub';
            s.toasts = [...s.toasts.slice(-4), makeToast(`成功导入 ${parsed.player.name} 的存档！`, 'success')];
          });
          return { ok: true, message: '存档导入成功。' };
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
        scheduleAutoSave(get);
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
        scheduleAutoSave(get);
      },

      updateAutoStop: (patch) => {
        const cur = get().game;
        if (!cur) return;
        const next = updateAutoStopSettings(cur, patch);
        set((s) => {
          s.game = next;
        });
        scheduleAutoSave(get);
      },

      // ---- Training ----
      updateTrainingPlan: (focus, intensity) => {
        const cur = get().game;
        if (!cur) return;
        const next = setTrainingPlan(cur, focus, intensity);
        set((s) => {
          s.game = next;
        });
        scheduleAutoSave(get);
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
        scheduleAutoSave(get);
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
        scheduleAutoSave(get);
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
        scheduleAutoSave(get);
      },

      // ---- Contracts, Transfers, Finances & Agents ----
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
          scheduleAutoSave(get);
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
        scheduleAutoSave(get);
      },

      walkAwayDeal: () => {
        const cur = get().game;
        if (!cur) return;
        const res = walkAwayNegotiationDeal(cur);
        set((s) => {
          s.game = res.state;
          s.toasts = [...s.toasts.slice(-4), makeToast(res.message, 'warning')];
        });
        scheduleAutoSave(get);
      },

      declineOffer: (offerId) => {
        const cur = get().game;
        if (!cur) return;
        const next = rejectOffer(cur, offerId);
        set((s) => {
          s.game = next;
          s.toasts = [...s.toasts.slice(-4), makeToast('已拒绝该报价。', 'info')];
        });
        scheduleAutoSave(get);
      },

      submitTransferRequest: () => {
        const cur = get().game;
        if (!cur) return;
        const res = requestTransfer(cur);
        set((s) => {
          s.game = res.state;
          s.toasts = [...s.toasts.slice(-4), makeToast(res.message, 'warning')];
        });
        scheduleAutoSave(get);
      },

      setLifestyle: (tier) => {
        const cur = get().game;
        if (!cur) return;
        const res = changePlayerLifestyle(cur, tier);
        set((s) => {
          s.game = res.state;
          s.toasts = [...s.toasts.slice(-4), makeToast(res.message, 'info')];
        });
        scheduleAutoSave(get);
      },

      upgradeStaff: (staffType) => {
        const cur = get().game;
        if (!cur) return;
        const res = hirePrivateStaff(cur, staffType);
        set((s) => {
          s.game = res.state;
          s.toasts = [...s.toasts.slice(-4), makeToast(res.message, res.success ? 'success' : 'warning')];
        });
        if (res.success) scheduleAutoSave(get);
      },

      changeAgent: (agentId) => {
        const cur = get().game;
        if (!cur) return;
        const res = switchPlayerAgent(cur, agentId);
        set((s) => {
          s.game = res.state;
          s.toasts = [...s.toasts.slice(-4), makeToast(res.message, 'info')];
        });
        scheduleAutoSave(get);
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
        scheduleAutoSave(get);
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
        scheduleAutoSave(get);
      },

      retireCareer: async (reason) => {
        const cur = get().game;
        if (!cur) return null;
        const res = retirePlayerCareer(cur, reason);
        await saveGameSlot(res.state);
        await recordHallOfFame(res.hallOfFameEntry);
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
