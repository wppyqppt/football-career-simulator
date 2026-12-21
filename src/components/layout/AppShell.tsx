import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Activity,
  Award,
  BookOpen,
  Briefcase,
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  EyeOff,
  Globe2,
  Home,
  Moon,
  Save,
  Sun,
  Users,
  X,
} from 'lucide-react';
import {
  formatSeasonLabel,
  getRegisteredClubId,
  isSummerWindow,
  isWinterWindow,
  weekToCalendarLabel,
} from '../../engine/constants';
import { COUNTRIES_MAP } from '../../data/countries';
import { safeGet } from '../../engine/safeLookup';
import { sanitizeDisplayInt, sanitizeOptionalDisplayText } from '../../engine/careerMuseum';
import { useGameStore, type ActiveTab } from '../../store/useGameStore';
import { LeftDossier } from './LeftDossier';
import { ClubCrest } from '../common/ClubCrest';
import { StealthTableView, type StealthTab } from '../common/StealthTableView';

import { ScheduleMatchTab } from '../tabs/ScheduleMatchTab';
import { TrainingMedicalTab } from '../tabs/TrainingMedicalTab';
import { ContractTransferTab } from '../tabs/ContractTransferTab';
import { LockerRoomTab } from '../tabs/LockerRoomTab';
import { WorldFootballTab } from '../tabs/WorldFootballTab';
import { CareerArchiveTab } from '../tabs/CareerArchiveTab';
import { EventDecisionModal } from '../modals/EventDecisionModal';
import { SeasonSummaryModal } from '../modals/SeasonSummaryModal';
import { SaveLoadModal } from '../modals/SaveLoadModal';

type WorkbenchTabId = 'schedule' | 'training' | 'contract' | 'locker' | 'world' | 'archive';

const TAB_ITEMS: {
  id: WorkbenchTabId;
  storeTab: ActiveTab;
  label: string;
  shortLabel: string;
  icon: React.FC<{ className?: string }>;
}[] = [
  { id: 'schedule', storeTab: 'hub', label: '日程与比赛', shortLabel: '日程', icon: Calendar },
  { id: 'training', storeTab: 'training', label: '训练与医疗', shortLabel: '训练', icon: Activity },
  { id: 'contract', storeTab: 'contract', label: '合同与转会', shortLabel: '转会', icon: Briefcase },
  { id: 'locker', storeTab: 'locker', label: '更衣室与人脉', shortLabel: '更衣室', icon: Users },
  { id: 'world', storeTab: 'world', label: '世界足坛', shortLabel: '足坛', icon: Globe2 },
  { id: 'archive', storeTab: 'archive', label: '生涯档案', shortLabel: '档案', icon: Award },
];

function mapStoreTabToWorkbench(tab: ActiveTab): WorkbenchTabId {
  if (tab === 'hub' || tab === 'match') return 'schedule';
  if (tab === 'training') return 'training';
  if (tab === 'contract') return 'contract';
  if (tab === 'locker' || tab === 'news') return 'locker';
  if (tab === 'world') return 'world';
  return 'archive';
}

const HEX_COLOR_RE = /^#[0-9a-fA-F]{3,8}$/;

function safeHexColor(raw: unknown, fallback: string): string {
  return typeof raw === 'string' && HEX_COLOR_RE.test(raw.trim()) ? raw.trim() : fallback;
}

const TUTORIAL_TIPS = [
  '欢迎来到教学局！先在「训练与医疗」确认训练强度，留意 ACWR 维持在 0.8–1.3 科学甜区。',
  '点击「日程与比赛」里的智能推进，遇到关键比赛或转会报价时系统会自动为你停下。',
  '在关键战的文字解说中，根据定性把握徽章（如十拿九稳/五五开）做出战术抉择。',
  '前往「合同与转会」可查看报价、与俱乐部讨价还价，或管理你的私教团队与生活方式。',
  '想在工位低调游玩？点击顶栏「摸鱼模式」即可一键切换为极简电子表格界面！',
];

export const AppShell: React.FC = () => {
  const {
    game,
    activeTab,
    theme,
    toasts,
    lastAdvanceNotice,
    lastSaveError,
    hallOfFame,
    lastHallOfFameEntry,
    setTheme,
    toggleStealthMode,
    setActiveTab,
    returnToTitle,
    exportCurrentSaveJson,
    exportCareerShareReportJson,
    retireCareer,
    pushToast,
    dismissToast,
    clearAdvanceNotice,
    advanceWeek,
    smartAdvanceWeeks,
    updateTrainingPlan,
    decidePreMatchMedical,
    stepLiveMatch,
    makeLiveMatchChoice,
    skipLiveMatch,
    finishLiveMatch,
    chooseStoryOption,
    respondLoanBuyout,
    startOfferNegotiation,
    declineOffer,
    submitCounterOffer,
    acceptDeal,
    walkAwayDeal,
    performLockerRoomAction,
    confirmSeasonSummary,
    startRun2FromChallenge,
  } = useGameStore();

  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [mobileDossierOpen, setMobileDossierOpen] = useState(false);
  const [seedCopied, setSeedCopied] = useState(false);
  const [tutorialDismissed, setTutorialDismissed] = useState(false);
  const [stealthTab, setStealthTab] = useState<StealthTab>('schedule');

  const currentTab = mapStoreTabToWorkbench(activeTab);
  const liveFixtureId = game?.activeLiveMatch?.fixtureId ?? null;
  const currentSaveId = game?.saveId ?? null;

  // Scroll to top when entering a career, switching workbench tabs, or starting a live match
  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, [currentSaveId, currentTab, liveFixtureId]);

  // Safe global keyboard shortcuts (works in standard & stealth mode)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName;
        if (
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          target.isContentEditable ||
          Boolean(target.closest?.('[contenteditable="true"]'))
        ) {
          return;
        }
      }

      // Escape: close cancellable modal or mobile dossier drawer
      if (e.key === 'Escape') {
        if (saveModalOpen) {
          e.preventDefault();
          setSaveModalOpen(false);
        } else if (mobileDossierOpen) {
          e.preventDefault();
          setMobileDossierOpen(false);
        }
        return;
      }

      if (saveModalOpen) return;

      const store = useGameStore.getState();
      const curGame = store.game;
      if (!curGame) return;

      const hasOpenModalDialog =
        typeof document !== 'undefined' &&
        Boolean(document.querySelector('[role="dialog"][aria-modal="true"]'));

      // Space: smart advance only when zero blocking modals / live match / retired / interactive focus
      if (e.code === 'Space' || e.key === ' ') {
        if (e.repeat) return;
        const activeEl =
          typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;
        const focusCandidates = [target, activeEl].filter(Boolean) as HTMLElement[];
        const onInteractive = focusCandidates.some((el) => {
          const elTag = el.tagName;
          if (elTag === 'BUTTON' || elTag === 'A') return true;
          const role = el.getAttribute?.('role');
          if (role === 'button' || role === 'switch') return true;
          return Boolean(el.closest?.('button, a, [role="button"], [role="switch"]'));
        });
        if (onInteractive) return;

        const blocked =
          hasOpenModalDialog ||
          curGame.activeLiveMatch !== null ||
          Boolean(curGame.pendingLoanBuyout) ||
          curGame.pendingEvent !== null ||
          curGame.pendingSeasonSummary !== null ||
          curGame.player.retired ||
          mobileDossierOpen;
        if (!blocked) {
          e.preventDefault();
          store.smartAdvanceWeeks(16);
        }
        return;
      }

      // 1-4: pick active decision option (live moment > pre-match medical > story event)
      if (e.key >= '1' && e.key <= '4') {
        const idx = Number(e.key) - 1;
        const live = curGame.activeLiveMatch;
        if (live?.pendingMoment?.choices?.[idx]) {
          e.preventDefault();
          store.makeLiveMatchChoice(live.pendingMoment.choices[idx].id);
          return;
        }
        if (live?.pendingPreMatchDilemma?.options?.[idx]) {
          e.preventDefault();
          store.decidePreMatchMedical(live.pendingPreMatchDilemma.options[idx].id);
          return;
        }
        if (curGame.pendingEvent?.choices?.[idx]) {
          e.preventDefault();
          store.chooseStoryOption(curGame.pendingEvent.choices[idx].id);
          return;
        }
        return;
      }

      if (hasOpenModalDialog) return;

      // s / t / c / h quick tab switching in both standard and stealth modes
      const lower = e.key.toLowerCase();
      if (lower === 's') {
        e.preventDefault();
        if (store.theme === 'stealth') setStealthTab('schedule');
        else store.setActiveTab('hub');
      } else if (lower === 't') {
        e.preventDefault();
        if (store.theme === 'stealth') setStealthTab('training');
        else store.setActiveTab('training');
      } else if (lower === 'c') {
        e.preventDefault();
        if (store.theme === 'stealth') setStealthTab('contract');
        else store.setActiveTab('contract');
      } else if (lower === 'h') {
        e.preventDefault();
        if (store.theme === 'stealth') setStealthTab('archive');
        else store.setActiveTab('archive');
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [saveModalOpen, mobileDossierOpen]);

  const upcomingFixtures = useMemo(() => {
    if (!game) return [];
    return game.fixtures.filter((f) => !f.played).slice(0, 8);
  }, [game]);

  const recentNews = useMemo(() => {
    if (!game) return [];
    return game.news.slice(0, 8);
  }, [game]);

  if (!game) return null;

  const { player, world, season, week } = game;
  const registeredClubId = getRegisteredClubId(player);
  const isFreeAgent = registeredClubId === null;
  const club = registeredClubId ? safeGet(world.clubs, registeredClubId) : undefined;
  const league = club ? safeGet(world.leagues, club.leagueId) : undefined;
  const currentClubMentorCount = registeredClubId
    ? game.relationships.filter(
        (r) => r.type === 'mentor' && r.clubId === registeredClubId && !r.retiredToManagerId,
      ).length
    : 0;
  const country = safeGet(COUNTRIES_MAP, player.nationality);
  const safeNationalityLabel =
    country?.name ?? sanitizeOptionalDisplayText(player.nationality) ?? '未知';
  const seasonLabel = formatSeasonLabel(season);
  const calendarLabel = weekToCalendarLabel(season, week);
  const summerOpen = isSummerWindow(week);
  const winterOpen = isWinterWindow(week);
  const windowLabel = summerOpen ? '夏窗开启' : winterOpen ? '冬窗开启' : '转会窗关闭';
  const windowOpen = summerOpen || winterOpen;

  const hasLiveMatch = game.activeLiveMatch !== null;
  const hasLoanBuyout = Boolean(game.pendingLoanBuyout);
  const hasInjuryOrDangerAcwr =
    player.medical.activeInjury !== null || player.medical.acwr > 1.5;
  const offersCount = game.pendingOffers.length;
  const hasNegotiation = game.activeNegotiation !== null;
  const hasPendingEvent = game.pendingEvent !== null;
  const hasSeasonSummary = game.pendingSeasonSummary !== null;

  const canAdvance =
    !hasLiveMatch && !hasLoanBuyout && !hasPendingEvent && !hasSeasonSummary && !player.retired;

  const handleCopySeed = async () => {
    try {
      await navigator.clipboard.writeText(game.seed);
      setSeedCopied(true);
      pushToast(`种子码 ${game.seed} 已复制到剪贴板`, 'success');
      setTimeout(() => setSeedCopied(false), 1800);
    } catch {
      pushToast(`当前种子码：${game.seed}`, 'info');
    }
  };

  const handleExportBackup = () => {
    const json = exportCurrentSaveJson();
    if (!json) {
      pushToast('当前无进行中存档可导出。', 'warning');
      return;
    }
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pitchside_backup_${player.name}_${season}_W${week}.json`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast('已导出完整 JSON 备份文件。', 'success');
  };

  const handleExportShareReport = (includeSeed = false) => {
    const json = exportCareerShareReportJson(includeSeed);
    if (!json) {
      pushToast('当前无进行中生涯可生成分享报告。', 'warning');
      return;
    }
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pitchside_share_${player.name}_${season}_W${week}.json`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast(
      includeSeed
        ? '已导出无剧透分享报告（含种子码）。'
        : '已导出无剧透分享报告（不含隐藏数据与种子码）。',
      'success',
    );
  };

  // Auto-dismiss transient info/success/warning toasts so they never linger over mobile controls;
  // danger toasts (e.g. save failure) stay visible until explicitly dismissed.
  useEffect(() => {
    const timers: number[] = [];
    for (const t of toasts) {
      if (t.tone === 'danger') continue;
      const ttl = t.tone === 'warning' ? 5500 : 3500;
      const elapsed = Date.now() - t.createdAt;
      const remaining = Math.max(200, ttl - elapsed);
      timers.push(window.setTimeout(() => dismissToast(t.id), remaining));
    }
    return () => {
      for (const id of timers) window.clearTimeout(id);
    };
  }, [toasts, dismissToast]);

  const renderToastStack = (placement: 'standard' | 'stealth' = 'standard') => {
    const visibleToasts = toasts.slice(-3);
    if (visibleToasts.length === 0) return null;
    const hasDangerToast = visibleToasts.some((t) => t.tone === 'danger');
    const zClass = hasDangerToast ? 'z-[60]' : 'z-[45]';
    const posClass =
      placement === 'stealth'
        ? `fixed bottom-3 right-3 ${zClass} flex flex-col gap-1.5 w-[min(320px,calc(100vw-1.5rem))] pointer-events-none`
        : `fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] right-3 lg:bottom-4 lg:right-4 ${zClass} flex flex-col gap-1.5 w-[min(320px,calc(100vw-1.5rem))] pointer-events-none`;
    return (
      <div
        className={posClass}
        aria-live="polite"
      >
        {visibleToasts.map((t) => {
          const accent =
            t.tone === 'success'
              ? 'var(--accent-emerald)'
              : t.tone === 'warning'
                ? 'var(--accent-amber)'
                : t.tone === 'danger'
                  ? 'var(--accent-crimson)'
                  : 'var(--accent-sky)';
          return (
            <div
              key={t.id}
              className="pointer-events-auto rounded-xl border px-3 py-2 shadow-lg backdrop-blur-sm flex items-start justify-between gap-2 text-xs leading-snug"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: `color-mix(in srgb, ${accent} 45%, var(--border-strong))`,
                color: 'var(--text-primary)',
              }}
            >
              <div className="flex items-start gap-2 min-w-0">
                <span
                  className="w-1.5 h-1.5 rounded-full shrink-0 mt-1.5"
                  style={{ backgroundColor: accent }}
                />
                <span className="break-words">{t.text}</span>
              </div>
              <button
                type="button"
                onClick={() => dismissToast(t.id)}
                aria-label="关闭通知"
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer shrink-0 p-0.5 -mr-0.5"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    );
  };

  const renderGlobalModals = () => (
    <>
      <EventDecisionModal />
      <SeasonSummaryModal />
      <SaveLoadModal open={saveModalOpen} onClose={() => setSaveModalOpen(false)} />
    </>
  );

  // ==================== STEALTH (BOSS-KEY) MODE ====================
  if (theme === 'stealth') {
    return (
      <>
        <StealthTableView
          game={game}
          season={season}
          week={week}
          playerName={player.name}
          nationalityLabel={safeNationalityLabel}
          position={player.position}
          age={player.age}
          ovr={player.ovr}
          morale={player.morale}
          reputation={player.reputation}
          marketValue={player.marketValue}
          clubName={isFreeAgent ? '自由球员' : club?.name ?? player.clubId}
          leagueName={isFreeAgent ? '待签约' : league?.name ?? ''}
          potentialLabel={player.scoutReport.perceivedPotentialLabel}
          scoutAccuracy={player.scoutReport.accuracyLevel}
          medical={player.medical}
          trainingFocus={player.trainingFocus}
          trainingIntensity={player.trainingIntensity}
          contract={player.contract}
          isFreeAgent={isFreeAgent}
          financeBalance={player.finance.balance}
          weeklyExpense={player.finance.weeklyExpense}
          pendingOffersCount={offersCount}
          pendingOffers={game.pendingOffers}
          activeNegotiation={game.activeNegotiation}
          activeLiveMatch={game.activeLiveMatch}
          pendingEvent={game.pendingEvent}
          pendingLoanBuyout={game.pendingLoanBuyout ?? null}
          pendingSeasonSummary={game.pendingSeasonSummary}
          pendingInternationalTournament={game.pendingInternationalTournament ?? null}
          discipline={player.discipline}
          seasonHistory={game.seasonHistory}
          trophies={game.trophies}
          careerMemories={player.careerMemories}
          causalEchoes={game.causalEchoes}
          hallOfFame={hallOfFame}
          retired={player.retired}
          retirementBiography={player.retirementBiography}
          retirementReason={player.retirementReason}
          lastHallOfFameEntry={lastHallOfFameEntry}
          nationalTeamCaps={player.nationalTeamCaps}
          nationalTeamGoals={player.nationalTeamGoals}
          nationalTeamAssists={player.nationalTeamAssists}
          lastSaveError={lastSaveError}
          currentClubMentorCount={currentClubMentorCount}
          upcomingFixtures={upcomingFixtures}
          recentNews={recentNews}
          seasonStatsSummary={{
            appearances:
              typeof player.currentSeasonStats?.appearances === 'number' &&
              Number.isFinite(player.currentSeasonStats.appearances)
                ? player.currentSeasonStats.appearances
                : 0,
            starts:
              typeof player.currentSeasonStats?.starts === 'number' &&
              Number.isFinite(player.currentSeasonStats.starts)
                ? player.currentSeasonStats.starts
                : 0,
            goals:
              typeof player.currentSeasonStats?.goals === 'number' &&
              Number.isFinite(player.currentSeasonStats.goals)
                ? player.currentSeasonStats.goals
                : 0,
            assists:
              typeof player.currentSeasonStats?.assists === 'number' &&
              Number.isFinite(player.currentSeasonStats.assists)
                ? player.currentSeasonStats.assists
                : 0,
            avgRating:
              typeof player.currentSeasonStats?.avgRating === 'number' &&
              Number.isFinite(player.currentSeasonStats.avgRating)
                ? player.currentSeasonStats.avgRating
                : 0,
          }}
          canAdvance={canAdvance}
          activeTab={stealthTab}
          onTabChange={setStealthTab}
          onAdvanceWeek={advanceWeek}
          onSmartAdvance={() => smartAdvanceWeeks(16)}
          onChangeTrainingFocus={(f) => updateTrainingPlan(f, player.trainingIntensity)}
          onChangeTrainingIntensity={(i) => updateTrainingPlan(player.trainingFocus, i)}
          onDecidePreMatchMedical={decidePreMatchMedical}
          onStepLiveMatch={stepLiveMatch}
          onMakeLiveMatchChoice={(choiceId) => {
            makeLiveMatchChoice(choiceId);
          }}
          onSkipLiveMatch={skipLiveMatch}
          onFinishLiveMatch={finishLiveMatch}
          onChooseStoryOption={(choiceId) => {
            chooseStoryOption(choiceId);
          }}
          onRespondLoanBuyout={respondLoanBuyout}
          onStartOfferNegotiation={startOfferNegotiation}
          onDeclineOffer={declineOffer}
          onSubmitCounterOffer={(d) => {
            submitCounterOffer(d);
          }}
          onAcceptDeal={acceptDeal}
          onWalkAwayDeal={walkAwayDeal}
          onLockerRoomAction={performLockerRoomAction}
          onConfirmSeasonSummary={confirmSeasonSummary}
          onRetireCareer={retireCareer}
          onExportBackup={handleExportBackup}
          onExportShareReport={handleExportShareReport}
          onReturnToTitle={returnToTitle}
          onStartRun2Challenge={startRun2FromChallenge}
          onExitStealth={toggleStealthMode}
          onSave={() => setSaveModalOpen(true)}
        >
          {lastAdvanceNotice && (
            <div className="text-[11px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 flex items-center justify-between gap-2">
              <span className="truncate">
                最近推进 {lastAdvanceNotice.weeksAdvanced} 周：
                {lastAdvanceNotice.messages[lastAdvanceNotice.messages.length - 1] ?? '已完成'}
              </span>
              <button
                type="button"
                onClick={clearAdvanceNotice}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer shrink-0"
              >
                关闭
              </button>
            </div>
          )}
        </StealthTableView>
        <SaveLoadModal open={saveModalOpen} onClose={() => setSaveModalOpen(false)} />
        {renderToastStack('stealth')}
      </>
    );
  }

  // ==================== STANDARD DARK / LIGHT WORKBENCH ====================
  const isLight = theme === 'light';
  const tutorialTip = TUTORIAL_TIPS[Math.min(TUTORIAL_TIPS.length - 1, Math.max(0, game.tutorialStep % TUTORIAL_TIPS.length))];
  const clubGlowPrimary = isFreeAgent
    ? '#475569'
    : safeHexColor(club?.primaryColor, '#2dd48f');
  const clubGlowSecondary = isFreeAgent
    ? '#334155'
    : safeHexColor(club?.secondaryColor, '#5593ff');
  const safeClubDisplayName = isFreeAgent
    ? '自由球员'
    : sanitizeOptionalDisplayText(club?.shortName ?? club?.name) ?? 'FC';
  const safeSeason = sanitizeDisplayInt(season, 2025, 1900, 2200);
  const safeWeek = sanitizeDisplayInt(week, 1, 1, 53);

  const stadiumThemeVars = {
    '--club-glow-primary': clubGlowPrimary,
    '--club-glow-secondary': clubGlowSecondary,
  } as React.CSSProperties;

  return (
    <div
      className="min-h-[100dvh] stadium-bg flex flex-col overflow-x-clip"
      style={stadiumThemeVars}
    >
      {/* Top Global Broadcast Glass HUD */}
      <header className="sticky top-0 z-30 glass-hud !border-x-0 !border-t-0">
        <div className="max-w-[1440px] mx-auto px-2.5 sm:px-5 h-[60px] flex items-center justify-between gap-2">
          {/* Left: Title home + Club Crest + Date + Transfer Window */}
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={returnToTitle}
              title="返回标题页"
              aria-label="返回标题页"
              className="h-8 w-8 sm:w-auto sm:px-2.5 rounded-lg border border-[var(--border-subtle)] bg-[color-mix(in_srgb,var(--bg-surface)_72%,transparent)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] inline-flex items-center justify-center gap-1.5 text-xs font-medium cursor-pointer shrink-0 transition-colors"
            >
              <Home className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">标题页</span>
            </button>

            <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
              <ClubCrest
                clubId={registeredClubId ?? 'fa'}
                clubName={safeClubDisplayName}
                primaryColor={club?.primaryColor}
                secondaryColor={club?.secondaryColor}
                isFreeAgent={isFreeAgent}
                size={32}
                className="w-7 h-7 sm:w-8 sm:h-8 drop-shadow-[0_2px_8px_rgba(0,0,0,0.45)]"
              />
              <div className="flex flex-col min-w-0 leading-tight">
                <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                  <span className="font-semibold text-xs sm:text-sm text-[var(--text-primary)] truncate max-w-[116px] sm:max-w-[180px]">
                    {safeClubDisplayName}
                  </span>
                  <span
                    className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap border"
                    style={{
                      color: windowOpen
                        ? summerOpen
                          ? 'var(--accent-emerald)'
                          : 'var(--accent-amber)'
                        : 'var(--text-muted)',
                      borderColor: windowOpen
                        ? summerOpen
                          ? 'color-mix(in srgb, var(--accent-emerald) 40%, transparent)'
                          : 'color-mix(in srgb, var(--accent-amber) 40%, transparent)'
                        : 'var(--border-subtle)',
                      backgroundColor: windowOpen
                        ? summerOpen
                          ? 'color-mix(in srgb, var(--accent-emerald) 12%, transparent)'
                          : 'color-mix(in srgb, var(--accent-amber) 12%, transparent)'
                        : 'color-mix(in srgb, var(--bg-surface) 65%, transparent)',
                    }}
                  >
                    {windowLabel}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 text-[11.5px] text-[var(--text-secondary)] min-w-0">
                  <span className="font-display font-bold tracking-wide text-[12.5px] text-[var(--text-primary)] whitespace-nowrap">
                    {seasonLabel} · W{safeWeek}
                  </span>
                  <span className="hidden md:inline text-[var(--text-muted)]">·</span>
                  <span className="hidden md:inline tabular-nums whitespace-nowrap text-[var(--text-secondary)]">
                    {calendarLabel}
                  </span>
                  <span className="hidden lg:inline text-[var(--text-muted)]">·</span>
                  <span className="hidden lg:inline truncate text-[var(--text-muted)]">
                    {isFreeAgent ? '待签约' : (league?.shortName ?? league?.name ?? '')}
                  </span>
                  <span className="sr-only">{safeSeason}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Right: Seed copy, Theme, Stealth, Save */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void handleCopySeed()}
              title="点击复制种子码"
              aria-label={`复制种子码 ${game.seed}`}
              className="hidden xl:inline-flex h-8 px-2.5 rounded-lg border border-[var(--border-subtle)] bg-[color-mix(in_srgb,var(--bg-surface)_72%,transparent)] text-[11.5px] font-mono text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] items-center gap-1.5 cursor-pointer transition-colors"
            >
              {seedCopied ? (
                <Check className="w-3.5 h-3.5 text-[var(--accent-emerald)]" />
              ) : (
                <Copy className="w-3 h-3" />
              )}
              {game.seed}
            </button>

            <button
              type="button"
              onClick={() => setTheme(isLight ? 'dark' : 'light')}
              title={isLight ? '切换深色主题' : '切换浅色主题'}
              aria-label={isLight ? '切换深色主题' : '切换浅色主题'}
              className="h-8 w-8 rounded-lg border border-[var(--border-subtle)] bg-[color-mix(in_srgb,var(--bg-surface)_72%,transparent)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] inline-flex items-center justify-center cursor-pointer transition-colors"
            >
              {isLight ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
            </button>

            <button
              type="button"
              onClick={toggleStealthMode}
              title="一键切换为纯文本表格摸鱼界面"
              aria-label="切换摸鱼模式"
              className="h-8 px-2 sm:px-2.5 rounded-lg border border-[var(--border-subtle)] bg-[color-mix(in_srgb,var(--bg-surface)_72%,transparent)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] inline-flex items-center gap-1.5 text-xs font-medium cursor-pointer transition-colors"
            >
              <EyeOff className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">摸鱼模式</span>
            </button>

            {lastSaveError && (
              <button
                type="button"
                onClick={() => setSaveModalOpen(true)}
                title={lastSaveError}
                aria-label="存档异常，打开存档管理"
                className="h-8 px-2 sm:px-2.5 rounded-lg border text-xs font-bold inline-flex items-center gap-1 cursor-pointer shrink-0"
                style={{
                  borderColor: 'color-mix(in srgb, var(--accent-crimson) 55%, transparent)',
                  backgroundColor: 'color-mix(in srgb, var(--accent-crimson) 14%, transparent)',
                  color: 'var(--accent-crimson)',
                }}
              >
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">存档异常</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setSaveModalOpen(true)}
              title="存档与数据中心"
              aria-label="打开存档与数据中心"
              className="h-8 px-2.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer transition-colors"
            >
              <Save className="w-3.5 h-3.5 text-[var(--accent-emerald)]" />
              <span className="hidden sm:inline">存档</span>
            </button>
          </div>
        </div>

        {/* Blocking Status Strip (standard mode) */}
        {(hasLiveMatch || hasLoanBuyout || isFreeAgent) && (
          <div className="border-t border-[var(--border-subtle)] bg-[color-mix(in_srgb,var(--accent-gold)_12%,var(--bg-surface))]">
            <div className="max-w-[1440px] mx-auto px-3 sm:px-5 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                {hasLiveMatch
                  ? `关键战进行中：vs ${game.activeLiveMatch!.fixture.opponentName}（${game.activeLiveMatch!.finished ? '终场待确认' : `${game.activeLiveMatch!.minute}'`}）`
                  : hasLoanBuyout
                    ? `待决 S 级事项：${game.pendingLoanBuyout!.borrowerClubName} 启动租借买断协议`
                    : '自由球员警报：当前零周薪，请尽快前往合同页评估免签报价'}
              </span>
              <button
                type="button"
                onClick={() => setActiveTab(hasLiveMatch || hasLoanBuyout ? 'hub' : 'contract')}
                className="px-2.5 py-0.5 rounded-md text-[11.5px] font-bold cursor-pointer shrink-0"
                style={{
                  backgroundColor: hasLoanBuyout ? 'var(--accent-gold)' : hasLiveMatch ? 'var(--accent-emerald)' : 'var(--accent-crimson)',
                  color: hasLiveMatch || hasLoanBuyout ? '#0a120d' : '#ffffff',
                }}
              >
                {hasLiveMatch ? '进入直播' : hasLoanBuyout ? '前往拍板' : '查看报价'}
              </button>
            </div>
          </div>
        )}

        {/* Tutorial Light Banner */}
        {game.mode === 'tutorial' && !tutorialDismissed && (
          <div className="border-t border-[var(--border-subtle)] bg-[color-mix(in_srgb,var(--accent-sky)_10%,var(--bg-surface))]">
            <div className="max-w-[1440px] mx-auto px-3 sm:px-5 py-1.5 flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 min-w-0 text-[var(--text-primary)]">
                <BookOpen className="w-3.5 h-3.5 text-[var(--accent-sky)] shrink-0" />
                <span className="truncate">
                  <strong className="text-[var(--accent-sky)] mr-1">教学提示：</strong>
                  {tutorialTip}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setTutorialDismissed(true)}
                aria-label="关闭教学提示"
                title="关闭教学提示"
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </header>

      {/* Mobile Collapsible Player Dossier Trigger */}
      <div className="lg:hidden border-b border-[var(--border-subtle)] bg-[color-mix(in_srgb,var(--bg-surface)_86%,transparent)] backdrop-blur-sm px-3 py-2">
        <button
          type="button"
          onClick={() => setMobileDossierOpen((v) => !v)}
          className="w-full flex items-center justify-between gap-2 text-left cursor-pointer"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className="px-2 py-0.5 rounded-lg font-display font-bold text-base leading-tight tabular-nums border"
              style={{
                backgroundColor: 'color-mix(in srgb, var(--accent-lime) 14%, transparent)',
                borderColor: 'color-mix(in srgb, var(--accent-lime) 32%, transparent)',
                color: isLight ? 'var(--accent-emerald)' : 'var(--accent-lime)',
              }}
            >
              {sanitizeDisplayInt(player.ovr, 60, 1, 99)}
            </span>
            <div className="min-w-0">
              <div className="text-sm font-bold text-[var(--text-primary)] truncate">
                {sanitizeOptionalDisplayText(player.name) ?? '无名球员'} · {player.position}
              </div>
              <div className="text-[11.5px] text-[var(--text-secondary)] truncate tabular-nums">
                {calendarLabel} · 体能 {Math.round(player.medical.condition)}% · ACWR{' '}
                {player.medical.acwr.toFixed(2)}
              </div>
            </div>
          </div>
          <span className="inline-flex items-center gap-1 text-xs font-medium text-[var(--text-muted)] shrink-0">
            档案
            {mobileDossierOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </span>
        </button>

        {mobileDossierOpen && (
          <div className="pt-3 pb-1 border-t border-[var(--border-subtle)] mt-2 animate-stage-in">
            <LeftDossier compact />
          </div>
        )}
      </div>

      {/* Main Two-Column Desktop Layout */}
      <div className="flex-1 w-full max-w-[1440px] mx-auto px-3 sm:px-5 py-4 pb-[calc(5.5rem+env(safe-area-inset-bottom,0px))] lg:pb-8 flex items-start gap-5">
        {/* Desktop Sticky Left Dossier */}
        <div className="hidden lg:block w-[320px] shrink-0 sticky top-[76px] max-h-[calc(100vh-92px)] overflow-y-auto pr-1">
          <LeftDossier />
        </div>

        {/* Right Main Workbench */}
        <main className="flex-1 min-w-0 space-y-4">
          {/* Desktop 6-Tab Broadcast Navigation Bar */}
          <nav
            aria-label="主工作台导航"
            className="hidden lg:flex items-center gap-1 rounded-2xl glass-hud p-1.5"
          >
            {TAB_ITEMS.map((tab) => {
              const Icon = tab.icon;
              const active = currentTab === tab.id;
              const badgeCount =
                tab.id === 'contract' && offersCount > 0 ? offersCount : 0;
              const alertDot =
                (tab.id === 'schedule' && (hasLiveMatch || hasLoanBuyout)) ||
                (tab.id === 'training' && hasInjuryOrDangerAcwr) ||
                (tab.id === 'contract' && (isFreeAgent || (hasNegotiation && offersCount === 0))) ||
                (tab.id === 'locker' && hasPendingEvent);
              const dotColor =
                tab.id === 'training'
                  ? 'var(--accent-crimson)'
                  : tab.id === 'schedule'
                    ? 'var(--accent-emerald)'
                    : 'var(--accent-gold)';

              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.storeTab)}
                  aria-current={active ? 'page' : undefined}
                  className="relative flex-1 h-10 px-3 rounded-xl text-xs xl:text-sm font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap transition-all cursor-pointer"
                  style={{
                    backgroundColor: active
                      ? 'color-mix(in srgb, var(--bg-elevated) 92%, transparent)'
                      : 'transparent',
                    color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                    boxShadow: active
                      ? 'inset 0 1px 0 rgba(255,255,255,0.12), 0 6px 16px -10px rgba(0,0,0,0.6)'
                      : 'none',
                  }}
                >
                  <Icon
                    className="w-4 h-4 shrink-0 transition-colors"
                    aria-hidden="true"
                  />
                  <span>{tab.label}</span>
                  {badgeCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full text-[11px] font-bold leading-none tabular-nums bg-[var(--accent-gold)] text-[#1a1302]">
                      {badgeCount}
                    </span>
                  )}
                  {alertDot && (
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: dotColor }}
                    />
                  )}
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute bottom-0.5 inset-x-4 h-[2px] rounded-full"
                      style={{
                        backgroundColor: isLight ? 'var(--accent-emerald)' : 'var(--accent-lime)',
                      }}
                    />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Active Tab Content */}
          <div key={currentTab} className="min-w-0 animate-stage-in">
            {currentTab === 'schedule' && <ScheduleMatchTab />}
            {currentTab === 'training' && <TrainingMedicalTab />}
            {currentTab === 'contract' && <ContractTransferTab />}
            {currentTab === 'locker' && <LockerRoomTab />}
            {currentTab === 'world' && <WorldFootballTab />}
            {currentTab === 'archive' && <CareerArchiveTab />}
          </div>
        </main>
      </div>

      {/* Mobile Fixed Bottom 6-Tab Bar */}
      <nav
        aria-label="移动端底部导航"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 glass-hud !border-x-0 !border-b-0 !shadow-none grid grid-cols-6 min-h-16 px-1 pt-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom,0px))] safe-bottom"
      >
        {TAB_ITEMS.map((tab) => {
          const Icon = tab.icon;
          const active = currentTab === tab.id;
          const badgeCount =
            tab.id === 'contract' && offersCount > 0 ? offersCount : 0;
          const alertDot =
            (tab.id === 'schedule' && (hasLiveMatch || hasLoanBuyout)) ||
            (tab.id === 'training' && hasInjuryOrDangerAcwr) ||
            (tab.id === 'contract' && (isFreeAgent || (hasNegotiation && offersCount === 0))) ||
            (tab.id === 'locker' && hasPendingEvent);

          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.storeTab)}
              aria-current={active ? 'page' : undefined}
              className="relative flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium cursor-pointer min-w-0"
              style={{
                color: active
                  ? isLight
                    ? 'var(--accent-emerald)'
                    : 'var(--accent-lime)'
                  : 'var(--text-secondary)',
              }}
            >
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute -top-1.5 inset-x-2.5 h-[2px] rounded-full"
                  style={{
                    backgroundColor: isLight ? 'var(--accent-emerald)' : 'var(--accent-lime)',
                  }}
                />
              )}
              <div className="relative">
                <Icon className="w-4 h-4" />
                {badgeCount > 0 && (
                  <span className="absolute -top-1.5 -right-2.5 px-1 rounded-full text-[10px] font-bold leading-tight bg-[var(--accent-gold)] text-[#1a1302] tabular-nums">
                    {badgeCount}
                  </span>
                )}
                {alertDot && (
                  <span
                    className="absolute -top-0.5 -right-1 w-2 h-2 rounded-full"
                    style={{
                      backgroundColor:
                        tab.id === 'training' ? 'var(--accent-crimson)' : 'var(--accent-gold)',
                    }}
                  />
                )}
              </div>
              <span className="truncate max-w-full">{tab.shortLabel}</span>
            </button>
          );
        })}
      </nav>

      {renderGlobalModals()}
      {renderToastStack()}
    </div>
  );
};

export default AppShell;
