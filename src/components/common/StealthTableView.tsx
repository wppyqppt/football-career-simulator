import React, { useMemo, useState } from 'react';
import type {
  ActiveStoryEvent,
  CareerMatchMemory,
  CareerMemoryTag,
  CausalEchoRecord,
  ContractTerms,
  DisciplineBucket,
  GameState,
  HallOfFameEntry,
  InternationalTournamentState,
  LiveMatchState,
  MatchFixture,
  MedicalProfile,
  NegotiationSession,
  NewsArticle,
  OpponentTacticalProfile,
  PendingLoanBuyout,
  PlayerDisciplineState,
  Position,
  SeasonStats,
  SeasonSummaryReport,
  SquadStatus,
  TacticalInstructionChoice,
  TrainingFocus,
  TrainingIntensity,
  TransferOffer,
  TrophyRecord,
} from '../../engine/types';
import type { LockerRoomInteractionAction } from '../../engine/gameController';
import { COUNTRIES_MAP } from '../../data/countries';
import {
  POSITION_META,
  SQUAD_STATUS_META,
  TRAINING_FOCUS_LABELS,
  TRAINING_INTENSITY_META,
  calculateContractEndSeason,
  formatMoney,
  formatSeasonLabel,
  formatWage,
  patienceToQualitativeLabel,
  weekToCalendarLabel,
} from '../../engine/constants';
import { YELLOW_CARD_BAN_THRESHOLD, getDisciplineBucketLabel } from '../../engine/discipline';
import { summarizeCareerMemories } from '../../engine/careerMemories';
import { evaluateEmergentCareerPath } from '../../engine/careerPaths';
import {
  buildCareerMuseum,
  sanitizeDisplayCareerMemories,
  sanitizeDisplayCausalEchoes,
  sanitizeDisplayInt,
  sanitizeDisplayTrophies,
  sanitizeOptionalDisplayText,
  type Run2ChallengeHook,
} from '../../engine/careerMuseum';
import { safeGet } from '../../engine/safeLookup';
import { computeNetWage } from '../../engine/contractAndTransfer';
import { getMindGameHudSummary } from '../../engine/tacticalMindGames';

export interface StealthPendingAction {
  id: string;
  label: string;
  detail?: string;
  onTrigger: () => void;
}

export type StealthTab =
  | 'schedule'
  | 'training'
  | 'contract'
  | 'news'
  | 'history'
  | 'honors'
  | 'archive';

export interface StealthTableViewProps {
  game?: GameState | null;
  season: number;
  week: number;
  playerName: string;
  nationalityLabel: string;
  position: Position;
  age: number;
  ovr: number;
  morale: number;
  reputation: number;
  marketValue: number;
  clubName: string;
  leagueName: string;
  potentialLabel: string;
  scoutAccuracy: string;
  medical: MedicalProfile;
  trainingFocus: TrainingFocus;
  trainingIntensity: TrainingIntensity;
  contract: ContractTerms;
  isFreeAgent?: boolean;
  financeBalance: number;
  weeklyExpense: number;
  pendingOffersCount: number;
  pendingOffers?: TransferOffer[];
  activeNegotiation?: NegotiationSession | null;
  activeLiveMatch?: LiveMatchState | null;
  pendingEvent?: ActiveStoryEvent | null;
  pendingLoanBuyout?: PendingLoanBuyout | null;
  pendingSeasonSummary?: SeasonSummaryReport | null;
  pendingInternationalTournament?: InternationalTournamentState | null;
  discipline?: PlayerDisciplineState;
  seasonHistory?: SeasonStats[];
  trophies?: TrophyRecord[];
  careerMemories?: CareerMatchMemory[];
  causalEchoes?: CausalEchoRecord[];
  hallOfFame?: HallOfFameEntry[];
  retired?: boolean;
  retirementBiography?: string;
  retirementReason?: string;
  lastHallOfFameEntry?: HallOfFameEntry | null;
  nationalTeamCaps?: number;
  nationalTeamGoals?: number;
  nationalTeamAssists?: number;
  lastSaveError?: string | null;
  currentClubMentorCount?: number;
  upcomingFixtures: MatchFixture[];
  recentNews: NewsArticle[];
  seasonStatsSummary: {
    appearances: number;
    starts: number;
    goals: number;
    assists: number;
    avgRating: number;
  };
  pendingActions?: StealthPendingAction[];
  canAdvance?: boolean;
  activeTab?: StealthTab;
  onTabChange?: (tab: StealthTab) => void;
  onAdvanceWeek?: () => void;
  onSmartAdvance?: () => void;
  onChangeTrainingFocus?: (focus: TrainingFocus) => void;
  onChangeTrainingIntensity?: (intensity: TrainingIntensity) => void;
  onDecidePreMatchMedical?: (decision: 'rest' | 'bench' | 'inject') => void;
  onStepLiveMatch?: () => void;
  onMakeLiveMatchChoice?: (choiceId: string) => void;
  onSkipLiveMatch?: () => void;
  onFinishLiveMatch?: () => void;
  onChooseStoryOption?: (choiceId: string) => void;
  onRespondLoanBuyout?: (accept: boolean) => void;
  onStartOfferNegotiation?: (offerId: string) => void;
  onDeclineOffer?: (offerId: string) => void;
  onSubmitCounterOffer?: (demand: ContractTerms) => void;
  onAcceptDeal?: () => void;
  onWalkAwayDeal?: () => void;
  onLockerRoomAction?: (action: LockerRoomInteractionAction) => void;
  onConfirmSeasonSummary?: () => void;
  onRetireCareer?: (reason?: string) => Promise<HallOfFameEntry | null> | void;
  onStartRun2Challenge?: (hook: Run2ChallengeHook) => Promise<boolean> | void;
  onExportBackup?: () => void;
  onExportShareReport?: (includeSeed?: boolean) => void;
  onReturnToTitle?: () => void;
  onExitStealth?: () => void;
  onSave?: () => void;
  children?: React.ReactNode;
  className?: string;
}

const TAB_ITEMS: { id: StealthTab; label: string; shortcut?: string }[] = [
  { id: 'schedule', label: '日程', shortcut: 'S' },
  { id: 'training', label: '训练', shortcut: 'T' },
  { id: 'contract', label: '合同', shortcut: 'C' },
  { id: 'news', label: '资讯' },
  { id: 'history', label: '历史' },
  { id: 'honors', label: '荣誉' },
  { id: 'archive', label: '档案', shortcut: 'H' },
];

const FOCUS_OPTIONS = Object.keys(TRAINING_FOCUS_LABELS) as TrainingFocus[];
const INTENSITY_OPTIONS = Object.keys(TRAINING_INTENSITY_META) as TrainingIntensity[];

const RETIRE_REASONS = [
  '在掌声与体面中告别绿茵赛场',
  '把最巅峰的背影留给看台',
  '伤病困扰，决定开启人生新篇章',
  '功成名就，追寻教练与管理层理想',
];

const OPPONENT_TACTIC_LABELS: Record<OpponentTacticalProfile, string> = {
  gegenpress: '高位逼抢',
  catenaccio: '铁桶防反',
  high_line: '高位防线',
  wing_play: '边路压上',
  balanced: '均衡阵型',
};

const INSTRUCTION_LABELS: Record<TacticalInstructionChoice, string> = {
  obey_defend: '回收防守',
  hold_counter: '稳守反击',
  high_press: '高位压迫',
};

const MEMORY_TAG_LABELS: Record<CareerMemoryTag, string> = {
  final_winner: '决赛绝杀',
  international_glory: '国家荣耀',
  penalty_redemption: '点球救赎',
  injured_trophy: '带伤捧杯',
  loyalty_stand: '忠诚誓言',
  former_club_away: '旧主客场',
  penalty_miss: '失点遗憾',
  red_card_heartbreak: '染红饮恨',
};

const INTL_STAGE_LABELS: Record<string, string> = {
  qf: '1/4 决赛',
  sf: '半决赛',
  final: '决赛',
  completed: '已结束',
};

export const StealthTableView: React.FC<StealthTableViewProps> = ({
  game = null,
  season,
  week,
  playerName,
  nationalityLabel,
  position,
  age,
  ovr,
  morale,
  reputation,
  marketValue,
  clubName,
  leagueName,
  potentialLabel,
  scoutAccuracy,
  medical,
  trainingFocus,
  trainingIntensity,
  contract,
  isFreeAgent = false,
  financeBalance,
  weeklyExpense,
  pendingOffersCount,
  pendingOffers = [],
  activeNegotiation = null,
  activeLiveMatch = null,
  pendingEvent = null,
  pendingLoanBuyout = null,
  pendingSeasonSummary = null,
  pendingInternationalTournament = null,
  discipline,
  seasonHistory = [],
  trophies = [],
  careerMemories = [],
  causalEchoes = [],
  hallOfFame = [],
  retired = false,
  retirementBiography,
  retirementReason,
  lastHallOfFameEntry = null,
  nationalTeamCaps = 0,
  nationalTeamGoals = 0,
  nationalTeamAssists = 0,
  lastSaveError = null,
  currentClubMentorCount = 0,
  upcomingFixtures,
  recentNews,
  seasonStatsSummary,
  pendingActions = [],
  canAdvance = true,
  activeTab: controlledTab,
  onTabChange,
  onAdvanceWeek,
  onSmartAdvance,
  onChangeTrainingFocus,
  onChangeTrainingIntensity,
  onDecidePreMatchMedical,
  onStepLiveMatch,
  onMakeLiveMatchChoice,
  onSkipLiveMatch,
  onFinishLiveMatch,
  onChooseStoryOption,
  onRespondLoanBuyout,
  onStartOfferNegotiation,
  onDeclineOffer,
  onSubmitCounterOffer,
  onAcceptDeal,
  onWalkAwayDeal,
  onLockerRoomAction,
  onConfirmSeasonSummary,
  onRetireCareer,
  onStartRun2Challenge,
  onExportBackup,
  onExportShareReport,
  onReturnToTitle,
  onExitStealth,
  onSave,
  children,
  className = '',
}) => {
  const [internalTab, setInternalTab] = useState<StealthTab>('schedule');
  const activeTab = controlledTab ?? internalTab;
  const setActiveTab = (tab: StealthTab) => {
    if (onTabChange) {
      onTabChange(tab);
    } else {
      setInternalTab(tab);
    }
  };

  const [counterWage, setCounterWage] = useState<number>(0);
  const [counterYears, setCounterYears] = useState<number>(3);
  const [counterStatus, setCounterStatus] = useState<SquadStatus>('first_team');
  const [lastNegKey, setLastNegKey] = useState<string>('');
  const [confirmRetire, setConfirmRetire] = useState(false);
  const [retireReasonChoice, setRetireReasonChoice] = useState(RETIRE_REASONS[0]);
  const [retiring, setRetiring] = useState(false);
  const [includeSeedInShare, setIncludeSeedInShare] = useState(false);
  const [launchingHookId, setLaunchingHookId] = useState<string | null>(null);

  const careerMuseum = useMemo(
    () => (retired && game ? buildCareerMuseum(game) : null),
    [retired, game],
  );

  const emergentPath = useMemo(
    () => (game ? evaluateEmergentCareerPath(game) : null),
    [game],
  );

  const curNegKey = activeNegotiation ? `${activeNegotiation.id}#${activeNegotiation.round}` : '';
  if (activeNegotiation && curNegKey !== lastNegKey) {
    setLastNegKey(curNegKey);
    setCounterWage(activeNegotiation.playerDemand.weeklyWageGross);
    setCounterYears(activeNegotiation.playerDemand.years);
    setCounterStatus(activeNegotiation.playerDemand.squadStatus);
  }

  const safeCareerMemories = useMemo(
    () => sanitizeDisplayCareerMemories(careerMemories),
    [careerMemories],
  );
  const memorySummary = useMemo(
    () => summarizeCareerMemories(safeCareerMemories),
    [safeCareerMemories],
  );
  const reversedCausalEchoes = useMemo(
    () => [...sanitizeDisplayCausalEchoes(causalEchoes)].reverse(),
    [causalEchoes],
  );
  const safeTrophies = useMemo(
    () => sanitizeDisplayTrophies(trophies),
    [trophies],
  );
  const safeRetirementReason = useMemo(
    () => sanitizeOptionalDisplayText(retirementReason),
    [retirementReason],
  );
  const safeRetirementBiography = useMemo(
    () => sanitizeOptionalDisplayText(retirementBiography),
    [retirementBiography],
  );

  const safeSeasonHistory = useMemo(() => {
    const safeNum = (v: unknown, fallback = 0): number =>
      typeof v === 'number' && Number.isFinite(v) ? v : fallback;
    const fallbackAge = sanitizeDisplayInt(age, 18, 14, 99);
    const fallbackOvr = sanitizeDisplayInt(ovr, 60, 1, 99);
    return (Array.isArray(seasonHistory) ? seasonHistory : [])
      .filter((s): s is SeasonStats => Boolean(s && typeof s === 'object' && !Array.isArray(s)))
      .map((raw): SeasonStats => ({
        season: sanitizeDisplayInt(raw.season, season, 1950, 9999),
        age: sanitizeDisplayInt(raw.age, fallbackAge, 14, 99),
        clubId: typeof raw.clubId === 'string' ? raw.clubId : '',
        clubName: sanitizeOptionalDisplayText(raw.clubName) ?? '未知球队',
        leagueId: typeof raw.leagueId === 'string' ? raw.leagueId : '',
        leagueName: sanitizeOptionalDisplayText(raw.leagueName) ?? '—',
        isLoan: Boolean(raw.isLoan),
        appearances: Math.max(0, Math.round(safeNum(raw.appearances, 0))),
        starts: Math.max(0, Math.round(safeNum(raw.starts, 0))),
        minutes: Math.max(0, Math.round(safeNum(raw.minutes, 0))),
        goals: Math.max(0, Math.round(safeNum(raw.goals, 0))),
        assists: Math.max(0, Math.round(safeNum(raw.assists, 0))),
        xg: Math.max(0, safeNum(raw.xg, 0)),
        xa: Math.max(0, safeNum(raw.xa, 0)),
        avgRating: Math.max(0, safeNum(raw.avgRating, 0)),
        manOfTheMatch: Math.max(0, Math.round(safeNum(raw.manOfTheMatch, 0))),
        yellowCards: Math.max(0, Math.round(safeNum(raw.yellowCards, 0))),
        redCards: Math.max(0, Math.round(safeNum(raw.redCards, 0))),
        cleanSheets: Math.max(0, Math.round(safeNum(raw.cleanSheets, 0))),
        trophies: Array.isArray(raw.trophies)
          ? raw.trophies.filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
          : [],
        leaguePosition: sanitizeDisplayInt(raw.leaguePosition, 1, 1, 30),
        endOvr: sanitizeDisplayInt(raw.endOvr, fallbackOvr, 1, 99),
        nationalCaps: Math.max(0, Math.round(safeNum(raw.nationalCaps, 0))),
        nationalGoals: Math.max(0, Math.round(safeNum(raw.nationalGoals, 0))),
      }));
  }, [seasonHistory, season, age, ovr]);

  const historyTotals = useMemo(() => {
    let apps = 0;
    let starts = 0;
    let goals = 0;
    let assists = 0;
    let ratingWeighted = 0;
    let caps = 0;
    let natGoals = 0;
    for (const s of safeSeasonHistory) {
      apps += s.appearances;
      starts += s.starts;
      goals += s.goals;
      assists += s.assists;
      ratingWeighted += s.avgRating * Math.max(0, s.appearances);
      caps += s.nationalCaps;
      natGoals += s.nationalGoals;
    }
    return {
      apps,
      starts,
      goals,
      assists,
      avgRating: apps > 0 ? ratingWeighted / apps : 0,
      caps: Math.max(caps, sanitizeDisplayInt(nationalTeamCaps, 0, 0, 500)),
      natGoals: Math.max(natGoals, sanitizeDisplayInt(nationalTeamGoals, 0, 0, 500)),
    };
  }, [safeSeasonHistory, nationalTeamCaps, nationalTeamGoals]);

  const disciplineRows = useMemo(() => {
    if (!discipline) return [];
    const buckets: DisciplineBucket[] = ['league', 'domestic_cup', 'continental', 'international'];
    return buckets.map((b) => ({
      bucket: b,
      label: getDisciplineBucketLabel(b),
      yellows: discipline.yellowsByBucket?.[b] ?? 0,
      threshold: YELLOW_CARD_BAN_THRESHOLD[b],
      suspensions: discipline.suspensionsByBucket?.[b] ?? 0,
    }));
  }, [discipline]);

  const hasActiveSuspension = disciplineRows.some((r) => r.suspensions > 0);
  const contractRemainingLabel = isFreeAgent
    ? '无合同'
    : contract.endSeason <= season
      ? '本季到期'
      : `剩余 ${contract.endSeason - season + 1} 季（至 ${contract.endSeason + 1}/06）`;

  const seasonLabel = formatSeasonLabel(season);
  const calendarLabel = weekToCalendarLabel(season, week);
  const posName = POSITION_META[position].name;

  const cellBorder = 'border border-[var(--border-subtle)]';
  const thCls = `${cellBorder} px-2.5 py-1.5 text-left font-semibold text-[11px] bg-[var(--bg-elevated)] text-[var(--text-secondary)] whitespace-nowrap`;
  const tdCls = `${cellBorder} px-2.5 py-1.5 text-[12px] text-[var(--text-primary)] tabular-nums`;
  const btnCls =
    'px-2.5 py-1 text-[11px] font-medium border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer';

  const handleConfirmRetire = async () => {
    if (!onRetireCareer || retiring) return;
    setRetiring(true);
    try {
      await onRetireCareer(retireReasonChoice);
      setConfirmRetire(false);
    } finally {
      setRetiring(false);
    }
  };

  const handleStartRun2 = async (hook: Run2ChallengeHook) => {
    if (!onStartRun2Challenge || launchingHookId !== null) return;
    setLaunchingHookId(hook.id);
    try {
      await onStartRun2Challenge(hook);
    } finally {
      setLaunchingHookId(null);
    }
  };

  const liveOppProfile = activeLiveMatch
    ? activeLiveMatch.opponentTacticalProfile ?? activeLiveMatch.fixture.opponentTacticalProfile
    : undefined;
  const liveMindGameHud = activeLiveMatch
    ? getMindGameHudSummary(activeLiveMatch.tacticalMemory, activeLiveMatch.minute)
    : null;

  return (
    <div
      className={`min-h-[100dvh] w-full text-[var(--text-primary)] bg-[var(--bg-canvas)] font-sans overflow-x-clip pb-[env(safe-area-inset-bottom,0px)] ${className}`}
    >
      {/* Top Spreadsheet Toolbar */}
      <header className="sticky top-0 z-20 border-b border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2">
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-baseline gap-2.5 min-w-0">
            <span className="text-[13px] font-bold tracking-tight truncate">
              人员绩效台账 / FY{seasonLabel}
            </span>
            <span className="text-[11px] text-[var(--text-muted)] tabular-nums whitespace-nowrap">
              W{String(week).padStart(2, '0')} · {calendarLabel}
            </span>
            {retired && (
              <span className="text-[10.5px] font-semibold px-1.5 py-0.5 border border-[var(--border-strong)] text-[var(--accent-gold)] whitespace-nowrap">
                [已退役归档]
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {onAdvanceWeek && !retired && (
              <button
                type="button"
                className={btnCls}
                disabled={!canAdvance}
                onClick={onAdvanceWeek}
                title="推进 1 周"
              >
                推进 +1周
              </button>
            )}
            {onSmartAdvance && !retired && (
              <button
                type="button"
                className={`${btnCls} font-semibold`}
                disabled={!canAdvance}
                onClick={onSmartAdvance}
                title="智能推进至待办节点 (Space)"
              >
                快进至待办
              </button>
            )}
            {lastSaveError && onSave && (
              <button
                type="button"
                className={`${btnCls} font-bold`}
                style={{ color: 'var(--accent-crimson)', borderColor: 'var(--accent-crimson)' }}
                onClick={onSave}
                title={lastSaveError}
              >
                [存档异常]
              </button>
            )}
            {onSave && (
              <button type="button" className={btnCls} onClick={onSave} title="打开存档管理">
                保存
              </button>
            )}
            {onExitStealth && (
              <button type="button" className={btnCls} onClick={onExitStealth} title="返回常规界面">
                退出报表视图
              </button>
            )}
          </div>
        </div>

        {/* Minimal 7 Text Tabs */}
        <nav
          className="max-w-6xl mx-auto mt-2 flex items-center gap-1 overflow-x-auto pb-0.5"
          aria-label="报表分区"
        >
          {TAB_ITEMS.map((tab) => {
            const active = activeTab === tab.id;
            const badge =
              tab.id === 'contract' && pendingOffersCount > 0
                ? `(${pendingOffersCount})`
                : tab.id === 'training' && hasActiveSuspension
                  ? '[停赛]'
                  : tab.id === 'archive' && retired
                    ? '[志]'
                    : '';
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                title={tab.shortcut ? `快捷键 ${tab.shortcut}` : undefined}
                aria-current={active ? 'page' : undefined}
                className={`px-2.5 py-1 text-[11px] border whitespace-nowrap cursor-pointer ${
                  active
                    ? 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] font-semibold'
                    : 'border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                {tab.label}
                {badge && <span className="ml-1 text-[10px] text-[var(--text-muted)]">{badge}</span>}
              </button>
            );
          })}
        </nav>
      </header>

      <main className="max-w-6xl mx-auto px-3 py-3 flex flex-col gap-3">
        {/* Inline Live Match Spreadsheet Control (zero exit from stealth) */}
        {activeLiveMatch && (
          <section className="border border-[var(--border-strong)] bg-[var(--bg-surface)]">
            <div className="px-2.5 py-1.5 text-[11px] font-semibold bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2">
              <div className="tabular-nums flex flex-wrap items-center gap-1.5">
                <span>
                  实时记录 [{activeLiveMatch.fixture.competitionName} · {activeLiveMatch.fixture.roundName}]：
                  {activeLiveMatch.fixture.isHome ? clubName : activeLiveMatch.fixture.opponentName}{' '}
                  {activeLiveMatch.homeScore}:{activeLiveMatch.awayScore}{' '}
                  {!activeLiveMatch.fixture.isHome ? clubName : activeLiveMatch.fixture.opponentName}{' '}
                  (
                  {activeLiveMatch.finished
                    ? activeLiveMatch.extraTimePlayed
                      ? "AET 120'"
                      : "FT 90'"
                    : `${activeLiveMatch.minute}'${activeLiveMatch.extraTimePlayed && activeLiveMatch.minute > 90 ? ' 加时' : ''}`}
                  )
                </span>
                {activeLiveMatch.penaltyShootout && (
                  <span className="px-1.5 py-0.5 border border-[var(--border-strong)] text-[10px]">
                    点球 {activeLiveMatch.penaltyShootout.homePen}-{activeLiveMatch.penaltyShootout.awayPen}
                  </span>
                )}
                {activeLiveMatch.dismissedAtMinute != null && (
                  <span
                    className="px-1.5 py-0.5 border text-[10px] font-bold"
                    style={{ color: 'var(--accent-crimson)', borderColor: 'var(--accent-crimson)' }}
                  >
                    红牌离场 {activeLiveMatch.dismissedAtMinute}&apos;
                  </span>
                )}
                {liveOppProfile && (
                  <span className="text-[10px] text-[var(--text-muted)]">
                    [对手:{OPPONENT_TACTIC_LABELS[liveOppProfile]}]
                  </span>
                )}
                {activeLiveMatch.activeInstruction && (
                  <span className="text-[10px] text-[var(--accent-emerald)]">
                    [指令:{INSTRUCTION_LABELS[activeLiveMatch.activeInstruction]}]
                  </span>
                )}
              </div>
              <span className="flex flex-wrap items-center gap-1.5">
                {!activeLiveMatch.finished && !activeLiveMatch.pendingPreMatchDilemma && !activeLiveMatch.pendingMoment && onStepLiveMatch && (
                  <button type="button" className={btnCls} onClick={onStepLiveMatch}>
                    步进
                  </button>
                )}
                {!activeLiveMatch.finished && !activeLiveMatch.pendingPreMatchDilemma && onSkipLiveMatch && (
                  <button type="button" className={btnCls} onClick={onSkipLiveMatch}>
                    跳过
                  </button>
                )}
                {activeLiveMatch.finished && onFinishLiveMatch && (
                  <button type="button" className={`${btnCls} font-semibold`} onClick={onFinishLiveMatch}>
                    结束
                  </button>
                )}
              </span>
            </div>

            {liveMindGameHud && !activeLiveMatch.pendingPreMatchDilemma && (
              <div
                data-testid="stealth-mind-game-status"
                className="px-2.5 py-1.5 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[11px] text-[var(--text-secondary)] break-words tabular-nums"
              >
                <span className="font-semibold text-[var(--text-primary)]">
                  心理博弈：{liveMindGameHud.headline}
                </span>
                {' — '}
                <span>{liveMindGameHud.detail}</span>
                {(liveMindGameHud.feintsSucceeded > 0 || liveMindGameHud.timesReadByOpponent > 0) && (
                  <span className="ml-1.5 font-medium text-[var(--text-primary)]">
                    (
                    {[
                      liveMindGameHud.feintsSucceeded > 0
                        ? `反制破局 ${liveMindGameHud.feintsSucceeded} 次`
                        : '',
                      liveMindGameHud.timesReadByOpponent > 0
                        ? `被识破 ${liveMindGameHud.timesReadByOpponent} 次`
                        : '',
                    ]
                      .filter(Boolean)
                      .join(' / ')}
                    )
                  </span>
                )}
              </div>
            )}

            {activeLiveMatch.pendingPreMatchDilemma && onDecidePreMatchMedical && (
              <div className="p-2.5 border-b border-[var(--border-subtle)] space-y-2 text-[11.5px]">
                <div className="font-semibold">
                  赛前医疗诊断：{activeLiveMatch.pendingPreMatchDilemma.injuryName} —{' '}
                  <span className="font-normal text-[var(--text-secondary)]">
                    {activeLiveMatch.pendingPreMatchDilemma.doctorAdvice}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {activeLiveMatch.pendingPreMatchDilemma.options.map((opt, idx) => (
                    <button
                      key={opt.id}
                      type="button"
                      className={btnCls}
                      onClick={() => onDecidePreMatchMedical(opt.id)}
                    >
                      [{idx + 1}] {opt.label} ({opt.oddsLabel}) — {opt.riskText}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {activeLiveMatch.pendingMoment && onMakeLiveMatchChoice && (
              <div className="p-2.5 border-b border-[var(--border-subtle)] space-y-2 text-[11.5px]">
                <div>
                  <span className="font-semibold tabular-nums">
                    [{activeLiveMatch.pendingMoment.minute}&apos;] {activeLiveMatch.pendingMoment.title}：
                  </span>
                  <span className="text-[var(--text-secondary)]">
                    {activeLiveMatch.pendingMoment.situation}
                  </span>
                </div>
                {activeLiveMatch.pendingMoment.contextClues &&
                  activeLiveMatch.pendingMoment.contextClues.length > 0 && (
                    <div className="space-y-0.5 text-[11px] text-[var(--text-secondary)]">
                      {activeLiveMatch.pendingMoment.contextClues.map((clue) => (
                        <div key={clue.id} className="break-words">
                          <span className="font-semibold text-[var(--text-primary)]">
                            [线索·{clue.tag}]
                          </span>{' '}
                          {clue.text}
                        </div>
                      ))}
                    </div>
                  )}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5">
                  {activeLiveMatch.pendingMoment.choices.map((ch, idx) => (
                    <button
                      key={ch.id}
                      type="button"
                      className={`${btnCls} text-left`}
                      onClick={() => onMakeLiveMatchChoice(ch.id)}
                    >
                      [{idx + 1}] {ch.label} [{ch.oddsLabel}]
                      {ch.mindGameTag ? ` [${ch.mindGameTag}]` : ''}
                      {ch.signatureTraitStage === 3
                        ? ' [化境]'
                        : ch.signatureTraitStage === 2
                          ? ' [招牌]'
                          : ''}
                      <div className="text-[10.5px] font-normal text-[var(--text-muted)] mt-0.5">
                        {ch.description}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {activeLiveMatch.finished && (
              <div className="px-2.5 py-2 border-b border-[var(--border-subtle)] text-[11.5px] tabular-nums space-y-1">
                <div>
                  终场统计：{activeLiveMatch.playerStats.minutes}&apos; | 进球 {activeLiveMatch.playerStats.goals} | 助攻 {activeLiveMatch.playerStats.assists} | 评分 {activeLiveMatch.playerStats.rating.toFixed(1)} | 体能 -{Math.round(activeLiveMatch.playerStats.fatigueCost)}
                </div>
                {(activeLiveMatch.tacticalDebrief ?? activeLiveMatch.finalResult?.tacticalDebrief) && (
                  <div className="text-[var(--text-secondary)] break-words">
                    战术复盘：{activeLiveMatch.tacticalDebrief ?? activeLiveMatch.finalResult?.tacticalDebrief}
                  </div>
                )}
                {activeLiveMatch.postMatchMedicalNote && (
                  <div className="text-[var(--text-secondary)]">
                    队医复查：{activeLiveMatch.postMatchMedicalNote}
                  </div>
                )}
              </div>
            )}

            <div className="max-h-40 overflow-y-auto overflow-x-auto">
              <table className="w-full border-collapse min-w-[320px]">
                <tbody>
                  {activeLiveMatch.events.slice(-8).reverse().map((ev, idx) => (
                    <tr key={`${ev.minute}-${idx}`} className="border-t border-[var(--border-subtle)] first:border-t-0">
                      <td className="px-2 py-1 text-[11px] tabular-nums w-12 text-[var(--text-muted)]">{ev.minute}&apos;</td>
                      <td className={`px-2 py-1 text-[11px] ${ev.isKey ? 'font-semibold' : 'text-[var(--text-secondary)]'}`}>
                        {ev.text}
                      </td>
                      <td className="px-2 py-1 text-[11px] tabular-nums text-right w-14 text-[var(--text-muted)]">
                        {ev.scoreSnapshot}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* Inline Annual Performance Settlement (SeasonSummary) */}
        {pendingSeasonSummary && (
          <section className="border border-[var(--border-strong)] bg-[var(--bg-surface)]">
            <div className="px-2.5 py-1.5 text-[11px] font-bold bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2">
              <span>
                年度考核结算 · FY{formatSeasonLabel(pendingSeasonSummary.season)}（{pendingSeasonSummary.clubName} / {pendingSeasonSummary.leagueName}）
              </span>
              {onConfirmSeasonSummary && (
                <button
                  type="button"
                  className={`${btnCls} font-semibold`}
                  onClick={onConfirmSeasonSummary}
                >
                  确认进入新财年
                </button>
              )}
            </div>
            <div className="p-2.5 space-y-2 text-[11.5px]">
              <div>
                <strong>{pendingSeasonSummary.narrativeHeadline}</strong> —{' '}
                <span className="text-[var(--text-secondary)]">{pendingSeasonSummary.narrativeBody}</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse min-w-[560px]">
                  <thead>
                    <tr>
                      <th className={thCls}>联赛排名</th>
                      <th className={thCls}>出场/首发</th>
                      <th className={thCls}>进球</th>
                      <th className={thCls}>助攻</th>
                      <th className={thCls}>均分</th>
                      <th className={thCls}>评级变动</th>
                      <th className={thCls}>荣誉/奖杯</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td className={tdCls}>第 {pendingSeasonSummary.leagueFinish} 名</td>
                      <td className={tdCls}>
                        {pendingSeasonSummary.stats.appearances} / {pendingSeasonSummary.stats.starts}
                      </td>
                      <td className={tdCls}>{pendingSeasonSummary.stats.goals}</td>
                      <td className={tdCls}>{pendingSeasonSummary.stats.assists}</td>
                      <td className={tdCls}>{pendingSeasonSummary.stats.avgRating.toFixed(2)}</td>
                      <td className={tdCls}>
                        {pendingSeasonSummary.ovrDelta >= 0
                          ? `+${pendingSeasonSummary.ovrDelta}`
                          : pendingSeasonSummary.ovrDelta}
                      </td>
                      <td className={tdCls}>
                        {[
                          ...pendingSeasonSummary.trophiesWon,
                          ...pendingSeasonSummary.individualAwards,
                        ].join('、') || '无'}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
              {(pendingSeasonSummary.promotedOrRelegated || pendingSeasonSummary.contractWarning) && (
                <div className="text-[11px] text-[var(--text-secondary)] flex flex-wrap gap-3">
                  {pendingSeasonSummary.promotedOrRelegated && (
                    <span>[升降级] {pendingSeasonSummary.promotedOrRelegated}</span>
                  )}
                  {pendingSeasonSummary.contractWarning && (
                    <span>[合同提醒] {pendingSeasonSummary.contractWarning}</span>
                  )}
                </div>
              )}
            </div>
          </section>
        )}

        {/* Inline Loan Buyout Decision Row */}
        {pendingLoanBuyout && (
          <section className="border border-[var(--border-strong)] bg-[var(--bg-surface)]">
            <div className="px-2.5 py-1 text-[11px] font-semibold bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] text-[var(--text-secondary)]">
              待办决议 · 租借买断协议 ({pendingLoanBuyout.isMandatory ? '强制买断' : '选择买断'})
            </div>
            <div className="p-2.5 text-[11.5px] space-y-2">
              <div className="tabular-nums">
                买断方：<strong>{pendingLoanBuyout.borrowerClubName}</strong> | 母队：{pendingLoanBuyout.parentClubName} | 买断费：<strong>{formatMoney(pendingLoanBuyout.buyoutFee)}</strong> | 新合同：{formatWage(pendingLoanBuyout.proposedTerms.weeklyWageNet)} 税后 / {pendingLoanBuyout.proposedTerms.years} 年 / {SQUAD_STATUS_META[pendingLoanBuyout.proposedTerms.squadStatus].label}
              </div>
              <div className="text-[var(--text-secondary)]">{pendingLoanBuyout.reasonText}</div>
              {onRespondLoanBuyout && (
                <div className="flex flex-wrap gap-1.5">
                  <button type="button" className={`${btnCls} font-semibold`} onClick={() => onRespondLoanBuyout(true)}>
                    [1] 接受买断正式加盟
                  </button>
                  <button type="button" className={btnCls} onClick={() => onRespondLoanBuyout(false)}>
                    [2] 拒绝买断返回母队
                  </button>
                </div>
              )}
            </div>
          </section>
        )}

        {/* Inline Story Event Decision Row */}
        {pendingEvent && (
          <section className="border border-[var(--border-strong)] bg-[var(--bg-surface)]">
            <div className="px-2.5 py-1 text-[11px] font-semibold bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] text-[var(--text-secondary)]">
              待办事项 · {pendingEvent.title}
              {pendingEvent.speakerName ? `（${pendingEvent.speakerName}）` : ''}
            </div>
            <div className="p-2.5 text-[11.5px] space-y-2">
              <div className="text-[var(--text-secondary)] leading-snug">{pendingEvent.body}</div>
              {onChooseStoryOption && (
                <div className="flex flex-wrap gap-1.5">
                  {pendingEvent.choices.map((c, idx) => (
                    <button
                      key={c.id}
                      type="button"
                      className={`${btnCls} text-left`}
                      onClick={() => onChooseStoryOption(c.id)}
                    >
                      [{idx + 1}] {c.label}
                      {c.oddsLabel ? ` [${c.oddsLabel}]` : ''}
                      <span className="ml-1 font-normal text-[var(--text-muted)]">({c.effectHint})</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </section>
        )}

        {/* Pending Action Notice Row */}
        {pendingActions.length > 0 && (
          <section className="border border-[var(--border-strong)] bg-[var(--bg-surface)]">
            <div className="px-2.5 py-1 text-[11px] font-semibold bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] text-[var(--text-secondary)]">
              提示事项 ({pendingActions.length})
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse min-w-[420px]">
                <tbody>
                  {pendingActions.map((act) => (
                    <tr key={act.id} className="hover:bg-[var(--bg-hover)]">
                      <td className={`${tdCls} font-semibold w-48`}>{act.label}</td>
                      <td className={`${tdCls} text-[var(--text-secondary)]`}>
                        {act.detail ?? '需要人工确认'}
                      </td>
                      <td className={`${tdCls} text-right w-28`}>
                        <button type="button" className={btnCls} onClick={act.onTrigger}>
                          跳转
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* Primary KPI Summary Sheet (always compactly shown) */}
        <section className="border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-x-auto">
          <table className="w-full border-collapse min-w-[680px]">
            <thead>
              <tr>
                <th className={thCls}>对象</th>
                <th className={thCls}>归属单位</th>
                <th className={thCls}>岗位</th>
                <th className={thCls}>年龄</th>
                <th className={thCls}>评级</th>
                <th className={thCls}>评估等级 ({scoutAccuracy})</th>
                <th className={thCls}>士气</th>
                <th className={thCls}>声望</th>
                <th className={thCls}>估值</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className={`${tdCls} font-semibold`}>
                  {sanitizeOptionalDisplayText(playerName) ?? '无名球员'}{' '}
                  <span className="text-[11px] font-normal text-[var(--text-muted)]">
                    ({sanitizeOptionalDisplayText(nationalityLabel) ?? '未知'})
                  </span>
                </td>
                <td className={tdCls}>
                  {sanitizeOptionalDisplayText(clubName) ?? '自由身'} / {sanitizeOptionalDisplayText(leagueName) ?? '—'}
                </td>
                <td className={tdCls}>
                  {sanitizeOptionalDisplayText(position) ?? '—'} ({sanitizeOptionalDisplayText(posName) ?? '—'})
                </td>
                <td className={tdCls}>{sanitizeDisplayInt(age, 18, 14, 99)}</td>
                <td className={`${tdCls} font-bold`}>{sanitizeDisplayInt(ovr, 60, 1, 99)}</td>
                <td className={tdCls}>{sanitizeOptionalDisplayText(potentialLabel) ?? '—'}</td>
                <td className={tdCls}>{sanitizeDisplayInt(morale, 50, 0, 100)}</td>
                <td className={tdCls}>{sanitizeDisplayInt(reputation, 50, 0, 100)}</td>
                <td className={tdCls}>{formatMoney(sanitizeDisplayInt(marketValue, 0, 0, 1_000_000_000))}</td>
              </tr>
            </tbody>
          </table>
        </section>

        {/* Optional Embedded Interactive Slot (advance notice etc.) */}
        {children && (
          <section className="border border-[var(--border-strong)] bg-[var(--bg-surface)] p-3">
            {children}
          </section>
        )}

        {/* ==================== TAB 1: 日程 ==================== */}
        {activeTab === 'schedule' && (
          <>
            {pendingInternationalTournament && (
              <section className="border border-[var(--border-strong)] bg-[var(--bg-surface)]">
                <div className="px-2.5 py-1 text-[11px] font-bold bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2">
                  <span>
                    国家队大赛淘汰赛：{pendingInternationalTournament.name}（{pendingInternationalTournament.year}）
                  </span>
                  <span className="tabular-nums font-normal text-[var(--text-muted)]">
                    阶段：{INTL_STAGE_LABELS[pendingInternationalTournament.currentStage ?? ''] ?? pendingInternationalTournament.stageReached} | 个人 {pendingInternationalTournament.playerMatches}场/{pendingInternationalTournament.playerGoals}球/{pendingInternationalTournament.playerAssists}助
                  </span>
                </div>
                {pendingInternationalTournament.matches && pendingInternationalTournament.matches.length > 0 && (
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse min-w-[520px]">
                      <thead>
                        <tr>
                          <th className={thCls}>轮次</th>
                          <th className={thCls}>主队</th>
                          <th className={thCls}>比分</th>
                          <th className={thCls}>客队</th>
                          <th className={thCls}>备注</th>
                        </tr>
                      </thead>
                      <tbody>
                        {pendingInternationalTournament.matches.map((m) => (
                          <tr key={m.id}>
                            <td className={tdCls}>{m.roundName}</td>
                            <td className={tdCls}>{COUNTRIES_MAP[m.homeCountryCode]?.name ?? m.homeCountryCode}</td>
                            <td className={`${tdCls} font-semibold`}>
                              {m.played && m.homeScore != null && m.awayScore != null
                                ? `${m.homeScore}:${m.awayScore}`
                                : '待赛'}
                            </td>
                            <td className={tdCls}>{COUNTRIES_MAP[m.awayCountryCode]?.name ?? m.awayCountryCode}</td>
                            <td className={`${tdCls} text-[var(--text-secondary)]`}>
                              {m.penaltyShootout
                                ? `点球 ${m.penaltyShootout.homePen}-${m.penaltyShootout.awayPen}`
                                : m.extraTime
                                  ? '含加时'
                                  : pendingInternationalTournament.activeFixtureId === m.id
                                    ? '[当前焦点]'
                                    : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            )}

            <section className="border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
              <div className="px-2.5 py-1 text-[11px] font-semibold bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2 text-[var(--text-secondary)]">
                <span>本周期统计与后续日程</span>
                <span className="tabular-nums font-normal text-[var(--text-muted)]">
                  出场 {seasonStatsSummary.appearances} (首发 {seasonStatsSummary.starts}) | 进球{' '}
                  {seasonStatsSummary.goals} | 助攻 {seasonStatsSummary.assists} | 均分{' '}
                  {seasonStatsSummary.avgRating.toFixed(2)}
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse min-w-[600px]">
                  <thead>
                    <tr>
                      <th className={thCls}>周次</th>
                      <th className={thCls}>项目</th>
                      <th className={thCls}>轮次</th>
                      <th className={thCls}>对手</th>
                      <th className={thCls}>场地</th>
                      <th className={thCls}>优先级</th>
                      <th className={thCls}>状态</th>
                    </tr>
                  </thead>
                  <tbody>
                    {upcomingFixtures.length === 0 ? (
                      <tr>
                        <td className={`${tdCls} text-[var(--text-muted)]`} colSpan={7}>
                          当前无待执行日程
                        </td>
                      </tr>
                    ) : (
                      upcomingFixtures.slice(0, 20).map((fx, i) => (
                        <tr
                          key={fx.id}
                          className={i % 2 === 1 ? 'bg-[var(--bg-elevated)]/40' : ''}
                        >
                          <td className={tdCls}>W{String(fx.week).padStart(2, '0')}</td>
                          <td className={tdCls}>{fx.competitionName}</td>
                          <td className={tdCls}>{fx.roundName}</td>
                          <td className={`${tdCls} font-medium`}>
                            {fx.opponentName}
                            {fx.isDerby ? ' [德比]' : ''}
                          </td>
                          <td className={tdCls}>{fx.isHome ? '主场' : '客场'}</td>
                          <td className={tdCls}>{fx.isKeyMatch ? '重点' : '常规'}</td>
                          <td className={tdCls}>
                            {fx.played && fx.result
                              ? `${fx.result.homeGoals}:${fx.result.awayGoals} (${fx.result.playerStats.rating.toFixed(1)})`
                              : '待执行'}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}

        {/* ==================== TAB 2: 训练 ==================== */}
        {activeTab === 'training' && (
          <>
            <section className="border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
              <div className="px-2.5 py-1 text-[11px] font-semibold bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] text-[var(--text-secondary)]">
                训练排期与身体负荷指标
              </div>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse min-w-[640px]">
                  <thead>
                    <tr>
                      <th className={thCls}>体能 (Condition)</th>
                      <th className={thCls}>状态 (Sharpness)</th>
                      <th className={thCls}>7日急性</th>
                      <th className={thCls}>28日慢性</th>
                      <th className={thCls}>ACWR 比值</th>
                      <th className={thCls}>医疗状态</th>
                      <th className={thCls}>训练方向</th>
                      <th className={thCls}>强度档位</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td className={tdCls}>{Math.round(medical.condition)}</td>
                      <td className={tdCls}>{Math.round(medical.sharpness)}</td>
                      <td className={tdCls}>{Math.round(medical.acuteLoad7d)}</td>
                      <td className={tdCls}>{Math.round(medical.chronicLoad28d)}</td>
                      <td className={`${tdCls} font-bold`}>
                        {medical.acwr.toFixed(2)}
                        <span className="ml-1 font-normal text-[10.5px] text-[var(--text-muted)]">
                          {medical.acwr > 1.5
                            ? '[高危]'
                            : medical.acwr > 1.3
                              ? '[警戒]'
                              : medical.acwr < 0.8
                                ? '[偏低]'
                                : '[正常]'}
                        </span>
                      </td>
                      <td className={tdCls}>
                        {medical.activeInjury
                          ? `伤停:${medical.activeInjury.name}(余${medical.activeInjury.weeksRemaining}周)`
                          : medical.rehabObservationWeeks > 0
                            ? `观察期(余${medical.rehabObservationWeeks}周)`
                            : '健康'}
                      </td>
                      <td className={tdCls}>
                        {onChangeTrainingFocus ? (
                          <select
                            aria-label="训练方向"
                            className="w-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[11px] text-[var(--text-primary)]"
                            value={trainingFocus}
                            onChange={(e) => onChangeTrainingFocus(e.target.value as TrainingFocus)}
                          >
                            {FOCUS_OPTIONS.map((f) => (
                              <option key={f} value={f}>
                                {TRAINING_FOCUS_LABELS[f]}
                              </option>
                            ))}
                          </select>
                        ) : (
                          TRAINING_FOCUS_LABELS[trainingFocus]
                        )}
                      </td>
                      <td className={tdCls}>
                        {onChangeTrainingIntensity ? (
                          <select
                            aria-label="训练强度"
                            className="w-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[11px] text-[var(--text-primary)]"
                            value={trainingIntensity}
                            onChange={(e) =>
                              onChangeTrainingIntensity(e.target.value as TrainingIntensity)
                            }
                          >
                            {INTENSITY_OPTIONS.map((i) => (
                              <option key={i} value={i}>
                                {TRAINING_INTENSITY_META[i].label}
                              </option>
                            ))}
                          </select>
                        ) : (
                          TRAINING_INTENSITY_META[trainingIntensity].label
                        )}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </section>

            {/* Discipline & Suspension Status Table */}
            <section className="border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
              <div className="px-2.5 py-1 text-[11px] font-semibold bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2 text-[var(--text-secondary)]">
                <span>纪律与停赛台账</span>
                {discipline && (
                  <span className="tabular-nums font-normal text-[var(--text-muted)]">
                    累计黄牌：{discipline.totalYellowCards} | 累计红牌：{discipline.totalRedCards}
                  </span>
                )}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse min-w-[460px]">
                  <thead>
                    <tr>
                      <th className={thCls}>赛事分类</th>
                      <th className={thCls}>本季黄牌 / 阈值</th>
                      <th className={thCls}>当前停赛状态</th>
                    </tr>
                  </thead>
                  <tbody>
                    {disciplineRows.length === 0 ? (
                      <tr>
                        <td className={`${tdCls} text-[var(--text-muted)]`} colSpan={3}>
                          暂无违纪记录
                        </td>
                      </tr>
                    ) : (
                      disciplineRows.map((row) => (
                        <tr key={row.bucket}>
                          <td className={tdCls}>{row.label}</td>
                          <td className={tdCls}>
                            {row.yellows} / {row.threshold}
                            {row.yellows === row.threshold - 1 && row.suspensions === 0 && (
                              <span className="ml-1.5 text-[10.5px] text-[var(--accent-amber)]">
                                [差1黄停赛]
                              </span>
                            )}
                          </td>
                          <td
                            className={`${tdCls} font-semibold`}
                            style={{
                              color: row.suspensions > 0 ? 'var(--accent-crimson)' : 'var(--text-secondary)',
                            }}
                          >
                            {row.suspensions > 0 ? `停赛剩余 ${row.suspensions} 场` : '可出战'}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
              {discipline?.lastDismissalNote && (
                <div className="px-2.5 py-1.5 text-[11px] text-[var(--text-secondary)] border-t border-[var(--border-subtle)]">
                  最近红牌记录：{discipline.lastDismissalNote}
                </div>
              )}
            </section>
          </>
        )}

        {/* ==================== TAB 3: 合同 ==================== */}
        {activeTab === 'contract' && (
          <section className="border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
            <div className="px-2.5 py-1 text-[11px] font-semibold bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] flex items-center justify-between text-[var(--text-secondary)]">
              <span>协议条款与个人账目{isFreeAgent ? ' [当前自由身]' : ''}</span>
              <span className="tabular-nums font-normal text-[var(--text-muted)]">
                待处理报价：{pendingOffersCount} 份
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse min-w-[640px]">
                <thead>
                  <tr>
                    <th className={thCls}>承诺定位</th>
                    <th className={thCls}>合同期限</th>
                    <th className={thCls}>税前周薪</th>
                    <th className={thCls}>税后周薪</th>
                    <th className={thCls}>综合税率</th>
                    <th className={thCls}>解约金</th>
                    <th className={thCls}>周度支出</th>
                    <th className={thCls}>账户余额</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className={tdCls}>{isFreeAgent ? '无（自由身）' : SQUAD_STATUS_META[contract.squadStatus].label}</td>
                    <td className={tdCls}>{contractRemainingLabel}</td>
                    <td className={tdCls}>{formatMoney(isFreeAgent ? 0 : contract.weeklyWageGross)}</td>
                    <td className={tdCls}>{formatMoney(isFreeAgent ? 0 : contract.weeklyWageNet)}</td>
                    <td className={tdCls}>{isFreeAgent ? '—' : `${Math.round(contract.taxRate * 100)}%`}</td>
                    <td className={tdCls}>
                      {isFreeAgent || contract.releaseClauseType === 'none'
                        ? '无'
                        : formatMoney(contract.releaseClauseAmount)}
                    </td>
                    <td className={tdCls}>{formatMoney(weeklyExpense)}</td>
                    <td className={`${tdCls} font-bold`}>{formatMoney(financeBalance)}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Inline Pending Offers Table */}
            {pendingOffers.length > 0 && (
              <div className="border-t border-[var(--border-subtle)] overflow-x-auto">
                <div className="px-2.5 py-1 text-[10.5px] font-semibold bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] text-[var(--text-secondary)]">
                  收到的报价清单（内联处理）
                </div>
                <table className="w-full border-collapse min-w-[640px]">
                  <thead>
                    <tr>
                      <th className={thCls}>对方单位</th>
                      <th className={thCls}>方式</th>
                      <th className={thCls}>税后周薪</th>
                      <th className={thCls}>年限</th>
                      <th className={thCls}>承诺定位</th>
                      <th className={thCls}>契合度</th>
                      <th className={thCls}>费用</th>
                      <th className={thCls}>操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pendingOffers.map((o) => {
                      const routeText =
                        o.acquisitionRoute === 'release_clause'
                          ? '砸解约金'
                          : o.acquisitionRoute === 'relegation_clause'
                            ? '降级违约金'
                            : o.acquisitionRoute === 'ucl_clause'
                              ? '欧冠违约金'
                              : o.acquisitionRoute === 'free_agent'
                                ? '自由试训'
                                : o.type === 'bosman'
                                  ? '博斯曼'
                                  : o.type === 'loan'
                                    ? '租借'
                                    : '转会';
                      const netW = computeNetWage(o.initialTerms.weeklyWageGross, o.initialTerms.taxRate);
                      return (
                        <tr key={o.id} className="hover:bg-[var(--bg-hover)]">
                          <td className={`${tdCls} font-semibold`}>{o.clubName}</td>
                          <td className={tdCls}>{routeText}</td>
                          <td className={tdCls}>{formatWage(netW)}</td>
                          <td className={tdCls}>{o.initialTerms.years}年</td>
                          <td className={tdCls}>{SQUAD_STATUS_META[o.initialTerms.squadStatus].label}</td>
                          <td className={tdCls}>{o.tacticalFitScore}</td>
                          <td className={tdCls}>{o.type === 'bosman' || o.acquisitionRoute === 'free_agent' ? '€0' : formatMoney(o.transferFee)}</td>
                          <td className={`${tdCls} whitespace-nowrap space-x-1`}>
                            {onStartOfferNegotiation && (
                              <button
                                type="button"
                                className={btnCls}
                                disabled={Boolean(activeNegotiation)}
                                onClick={() => onStartOfferNegotiation(o.id)}
                              >
                                议价
                              </button>
                            )}
                            {onDeclineOffer && (
                              <button
                                type="button"
                                className={btnCls}
                                disabled={activeNegotiation?.offerId === o.id}
                                title={
                                  activeNegotiation?.offerId === o.id
                                    ? '该报价关联当前进行中谈判，请先在下方离席'
                                    : undefined
                                }
                                onClick={() => onDeclineOffer(o.id)}
                              >
                                {activeNegotiation?.offerId === o.id ? '谈判中' : '拒绝'}
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {/* Inline Active Negotiation Desk */}
            {activeNegotiation && (
              <div className="border-t border-[var(--border-strong)] p-2.5 bg-[var(--bg-elevated)] space-y-2 text-[11.5px]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold">
                    议价中：{activeNegotiation.clubName}（R{activeNegotiation.round} · {patienceToQualitativeLabel(activeNegotiation.patience).label}）
                  </span>
                  <span className="tabular-nums text-[var(--text-muted)]">
                    对方当前报价：{formatWage(activeNegotiation.clubOffer.weeklyWageGross)} 税前 / {activeNegotiation.clubOffer.years}年 / {SQUAD_STATUS_META[activeNegotiation.clubOffer.squadStatus].label}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-1">
                    <span className="text-[var(--text-muted)]">反提周薪:</span>
                    <input
                      type="number"
                      min={300}
                      step={500}
                      value={counterWage}
                      onChange={(e) => setCounterWage(Math.max(300, Number(e.target.value)))}
                      className="w-24 border border-[var(--border-strong)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[11px] tabular-nums"
                    />
                  </label>
                  <label className="inline-flex items-center gap-1">
                    <span className="text-[var(--text-muted)]">年限:</span>
                    <select
                      value={counterYears}
                      onChange={(e) => setCounterYears(Number(e.target.value))}
                      className="border border-[var(--border-strong)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[11px]"
                    >
                      {[1, 2, 3, 4, 5].map((y) => (
                        <option key={y} value={y}>{y}年</option>
                      ))}
                    </select>
                  </label>
                  <label className="inline-flex items-center gap-1">
                    <span className="text-[var(--text-muted)]">定位:</span>
                    <select
                      value={counterStatus}
                      onChange={(e) => setCounterStatus(e.target.value as SquadStatus)}
                      className="border border-[var(--border-strong)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[11px]"
                    >
                      {(['key_player', 'first_team', 'rotation', 'impact_sub', 'youth'] as SquadStatus[]).map((st) => (
                        <option key={st} value={st}>{SQUAD_STATUS_META[st].label}</option>
                      ))}
                    </select>
                  </label>
                  {onSubmitCounterOffer && (
                    <button
                      type="button"
                      className={btnCls}
                      onClick={() =>
                        onSubmitCounterOffer({
                          ...activeNegotiation.playerDemand,
                          weeklyWageGross: counterWage,
                          weeklyWageNet: computeNetWage(counterWage, activeNegotiation.clubOffer.taxRate),
                          years: counterYears,
                          endSeason: calculateContractEndSeason(activeNegotiation.playerDemand.startSeason, counterYears),
                          squadStatus: counterStatus,
                        })
                      }
                    >
                      提交反提案
                    </button>
                  )}
                  {onAcceptDeal && (
                    <button type="button" className={`${btnCls} font-semibold`} onClick={onAcceptDeal}>
                      接受报价
                    </button>
                  )}
                  {onWalkAwayDeal && (
                    <button type="button" className={btnCls} onClick={onWalkAwayDeal}>
                      离席
                    </button>
                  )}
                </div>
              </div>
            )}
          </section>
        )}

        {/* ==================== TAB 4: 资讯 ==================== */}
        {activeTab === 'news' && (
          <>
            {onLockerRoomAction && (
              <section className="border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-2 flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-semibold text-[var(--text-secondary)]">更衣室互动：</span>
                  {isFreeAgent ? (
                    <span className="text-[var(--text-muted)]">（自由身暂无所属俱乐部更衣室，已停用）</span>
                  ) : (
                    <span className="text-[10.5px] text-[var(--text-muted)]">每周择一</span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    className={btnCls}
                    disabled={isFreeAgent || retired}
                    onClick={() => onLockerRoomAction('talk_manager')}
                  >
                    [沟通主帅]
                  </button>
                  <button
                    type="button"
                    className={btnCls}
                    disabled={isFreeAgent || retired || currentClubMentorCount === 0}
                    title={currentClubMentorCount === 0 ? '当前注册俱乐部暂无导师' : '仅限本队导师 · 3周冷却'}
                    onClick={() => onLockerRoomAction('mentor_session')}
                  >
                    [导师加练]
                  </button>
                  <button
                    type="button"
                    className={btnCls}
                    disabled={isFreeAgent || retired}
                    onClick={() => onLockerRoomAction('team_speech')}
                  >
                    [更衣室动员]
                  </button>
                </div>
              </section>
            )}

            <section className="border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
              <div className="px-2.5 py-1 text-[11px] font-semibold bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] text-[var(--text-secondary)]">
                近期动态记录
              </div>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse min-w-[560px]">
                  <thead>
                    <tr>
                      <th className={`${thCls} w-20`}>时间</th>
                      <th className={`${thCls} w-28`}>来源</th>
                      <th className={thCls}>摘要标题</th>
                      <th className={`${thCls} w-16`}>级别</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recentNews.length === 0 ? (
                      <tr>
                        <td className={`${tdCls} text-[var(--text-muted)]`} colSpan={4}>
                          暂无新记录
                        </td>
                      </tr>
                    ) : (
                      recentNews.slice(0, 30).map((item, idx) => (
                        <tr
                          key={item.id}
                          className={idx % 2 === 1 ? 'bg-[var(--bg-elevated)]/40' : ''}
                        >
                          <td className={tdCls}>
                            {item.season}/W{String(item.week).padStart(2, '0')}
                          </td>
                          <td className={`${tdCls} text-[var(--text-secondary)]`}>
                            {item.outletName}
                          </td>
                          <td className={tdCls} title={item.body}>
                            {item.headline}
                          </td>
                          <td className={tdCls}>{item.isImportant ? '重要' : '常规'}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}

        {/* ==================== TAB 5: 历史 ==================== */}
        {activeTab === 'history' && (
          <>
            {emergentPath && (
              <section
                data-testid="stealth-emergent-path"
                className="border border-[var(--border-subtle)] bg-[var(--bg-surface)] min-w-0 w-full"
              >
                <div className="px-2.5 py-1 text-[11px] font-semibold bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2 text-[var(--text-secondary)]">
                  <span>自然涌现路线</span>
                  <span className="font-bold text-[var(--text-primary)] break-words">
                    {emergentPath.badgeText}
                  </span>
                </div>
                <table className="w-full border-collapse table-fixed">
                  <tbody>
                    <tr className="border-b border-[var(--border-subtle)]">
                      <th className={`${thCls} w-28`}>路线标签</th>
                      <td className={`${tdCls} font-semibold break-words min-w-0`}>
                        {emergentPath.badgeText}
                      </td>
                    </tr>
                    <tr className="border-b border-[var(--border-subtle)]">
                      <th className={`${thCls} w-28`}>你获得了什么</th>
                      <td className={`${tdCls} text-[var(--text-secondary)] break-words min-w-0`}>
                        {emergentPath.gainNote}
                      </td>
                    </tr>
                    <tr>
                      <th className={`${thCls} w-28`}>你放弃了什么</th>
                      <td className={`${tdCls} text-[var(--text-secondary)] break-words min-w-0`}>
                        {emergentPath.sacrificeNote}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </section>
            )}

            <section className="border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
            <div className="px-2.5 py-1 text-[11px] font-semibold bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2 text-[var(--text-secondary)]">
              <span>分赛季俱乐部与国家队数据总表</span>
              <span className="tabular-nums font-normal text-[var(--text-muted)]">
                国家队累计：{nationalTeamCaps} 场 / {nationalTeamGoals} 球 / {nationalTeamAssists} 助
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse min-w-[740px]">
                <thead>
                  <tr>
                    <th className={thCls}>财年/赛季</th>
                    <th className={thCls}>年龄</th>
                    <th className={thCls}>俱乐部</th>
                    <th className={thCls}>联赛</th>
                    <th className={thCls}>出场/首发</th>
                    <th className={thCls}>进球</th>
                    <th className={thCls}>助攻</th>
                    <th className={thCls}>均分</th>
                    <th className={thCls}>国家队(场/球)</th>
                    <th className={thCls}>荣誉</th>
                  </tr>
                </thead>
                <tbody>
                  {safeSeasonHistory.length === 0 ? (
                    <tr>
                      <td className={`${tdCls} text-[var(--text-muted)]`} colSpan={10}>
                        暂无已结算历史赛季记录（完成首季后自动归档）
                      </td>
                    </tr>
                  ) : (
                    safeSeasonHistory.map((row, idx) => (
                      <tr
                        key={`${row.season}-${row.clubId}-${idx}`}
                        className={idx % 2 === 1 ? 'bg-[var(--bg-elevated)]/40' : ''}
                      >
                        <td className={`${tdCls} font-semibold whitespace-nowrap`}>{formatSeasonLabel(row.season)}</td>
                        <td className={tdCls}>{row.age}</td>
                        <td className={tdCls}>
                          {row.clubName}
                          {row.isLoan ? '(租)' : ''}
                        </td>
                        <td className={tdCls}>{row.leagueName}</td>
                        <td className={tdCls}>{row.appearances}/{row.starts}</td>
                        <td className={tdCls}>{row.goals}</td>
                        <td className={tdCls}>{row.assists}</td>
                        <td className={tdCls}>{row.appearances > 0 ? row.avgRating.toFixed(2) : '—'}</td>
                        <td className={tdCls}>{row.nationalCaps}/{row.nationalGoals}</td>
                        <td className={`${tdCls} text-[var(--text-secondary)]`}>
                          {row.trophies.length > 0 ? row.trophies.join('、') : '—'}
                        </td>
                      </tr>
                    ))
                  )}
                  <tr className="bg-[var(--bg-elevated)] font-semibold">
                    <td className={tdCls} colSpan={4}>历史累计（{safeSeasonHistory.length} 季）</td>
                    <td className={tdCls}>{historyTotals.apps}/{historyTotals.starts}</td>
                    <td className={tdCls}>{historyTotals.goals}</td>
                    <td className={tdCls}>{historyTotals.assists}</td>
                    <td className={tdCls}>{historyTotals.apps > 0 ? historyTotals.avgRating.toFixed(2) : '—'}</td>
                    <td className={tdCls}>{historyTotals.caps}/{historyTotals.natGoals}</td>
                    <td className={tdCls}>{safeTrophies.length} 项</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>
          </>
        )}

        {/* ==================== TAB 6: 荣誉 ==================== */}
        {activeTab === 'honors' && (
          <>
            <section className="border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
              <div className="px-2.5 py-1 text-[11px] font-semibold bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] text-[var(--text-secondary)]">
                个人奖杯与团队荣誉（{safeTrophies.length}）
              </div>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse min-w-[520px]">
                  <thead>
                    <tr>
                      <th className={thCls}>赛季</th>
                      <th className={thCls}>荣誉名称</th>
                      <th className={thCls}>效力单位</th>
                      <th className={thCls}>等级</th>
                    </tr>
                  </thead>
                  <tbody>
                    {safeTrophies.length === 0 ? (
                      <tr>
                        <td className={`${tdCls} text-[var(--text-muted)]`} colSpan={4}>
                          暂未斩获荣誉
                        </td>
                      </tr>
                    ) : (
                      safeTrophies.map((t, idx) => (
                        <tr key={t.id} className={idx % 2 === 1 ? 'bg-[var(--bg-elevated)]/40' : ''}>
                          <td className={tdCls}>{formatSeasonLabel(t.season)}</td>
                          <td className={`${tdCls} font-semibold`}>{t.name}</td>
                          <td className={tdCls}>{t.clubName}</td>
                          <td className={tdCls}>
                            {t.tier === 'legendary'
                              ? '传奇'
                              : t.tier === 'major'
                                ? '重要'
                                : t.tier === 'individual'
                                  ? '个人'
                                  : '常规'}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
              <div className="px-2.5 py-1 text-[11px] font-semibold bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2 text-[var(--text-secondary)]">
                <span>重大生涯记忆清单（{safeCareerMemories.length}）</span>
                <span className="font-normal text-[var(--text-muted)]">
                  高光：{memorySummary.greatestNight?.headline ?? '暂无'} | 遗憾：{memorySummary.biggestRegret?.headline ?? '暂无'}
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse min-w-[600px]">
                  <thead>
                    <tr>
                      <th className={thCls}>时间</th>
                      <th className={thCls}>标签</th>
                      <th className={thCls}>赛事 / 对手</th>
                      <th className={thCls}>比分</th>
                      <th className={thCls}>摘要</th>
                    </tr>
                  </thead>
                  <tbody>
                    {safeCareerMemories.length === 0 ? (
                      <tr>
                        <td className={`${tdCls} text-[var(--text-muted)]`} colSpan={5}>
                          尚无记录的关键记忆
                        </td>
                      </tr>
                    ) : (
                      safeCareerMemories.map((m, idx) => (
                        <tr key={m.id} className={idx % 2 === 1 ? 'bg-[var(--bg-elevated)]/40' : ''}>
                          <td className={`${tdCls} whitespace-nowrap`}>
                            {formatSeasonLabel(m.season)} W{String(m.week).padStart(2, '0')}
                          </td>
                          <td className={tdCls}>{safeGet(MEMORY_TAG_LABELS, m.tag) ?? m.tag}</td>
                          <td className={tdCls}>
                            {m.competitionName} vs {m.opponentName}
                          </td>
                          <td className={`${tdCls} font-semibold`}>{m.scoreline}</td>
                          <td className={tdCls}>{m.headline}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}

        {/* ==================== TAB 7: 档案 ==================== */}
        {activeTab === 'archive' && (
          <>
            {/* Retired Biography OR Active Retire Trigger */}
            <section className="border border-[var(--border-strong)] bg-[var(--bg-surface)]">
              <div className="px-2.5 py-1.5 text-[11px] font-bold bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2">
                <span>{retired ? '退役人物志与殿堂评级' : '职业生涯归档与退役操作'}</span>
                {onReturnToTitle && (
                  <button type="button" className={btnCls} onClick={onReturnToTitle}>
                    返回标题页
                  </button>
                )}
              </div>

              <div className="p-3 space-y-3 text-[12px]">
                {retired ? (
                  <>
                    <div className="flex flex-wrap items-center gap-3 tabular-nums">
                      <span className="font-bold">
                        {sanitizeOptionalDisplayText(playerName) ?? '无名球员'}（{sanitizeDisplayInt(age, 18, 14, 99)} 岁挂靴）
                      </span>
                      <span className="text-[var(--text-secondary)]">
                        原因：{safeRetirementReason ?? '在掌声与体面中告别绿茵赛场'}
                      </span>
                      {lastHallOfFameEntry && (
                        <span className="px-2 py-0.5 border border-[var(--border-strong)] font-bold text-[var(--accent-gold)]">
                          殿堂评级：{lastHallOfFameEntry.legacyTier}（传奇指数 {lastHallOfFameEntry.legacyScore}）
                        </span>
                      )}
                    </div>
                    {safeRetirementBiography && (
                      <pre className="whitespace-pre-wrap font-sans text-[12px] leading-relaxed border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 text-[var(--text-primary)]">
                        {safeRetirementBiography}
                      </pre>
                    )}
                  </>
                ) : (
                  <div className="space-y-2">
                    <div className="text-[var(--text-secondary)]">
                      可随时导出备份或无剧透分享报告；若决定告别绿茵，将永久生成《退役人物志》并录入传奇殿堂。
                    </div>
                    {onRetireCareer && (
                      !confirmRetire ? (
                        <button
                          type="button"
                          className={btnCls}
                          style={{ color: 'var(--accent-crimson)', borderColor: 'var(--accent-crimson)' }}
                          onClick={() => setConfirmRetire(true)}
                        >
                          [主动宣布退役]
                        </button>
                      ) : (
                        <div className="border border-[var(--accent-crimson)] bg-[var(--bg-elevated)] p-2.5 space-y-2 max-w-lg">
                          <div className="font-semibold text-[var(--accent-crimson)]">
                            二次确认：挂靴退役不可撤销，确定录入传奇殿堂？
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <select
                              aria-label="退役原因"
                              value={retireReasonChoice}
                              onChange={(e) => setRetireReasonChoice(e.target.value)}
                              className="border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] flex-1 min-w-[200px]"
                            >
                              {RETIRE_REASONS.map((r) => (
                                <option key={r} value={r}>{r}</option>
                              ))}
                            </select>
                            <button
                              type="button"
                              disabled={retiring}
                              className={`${btnCls} font-bold`}
                              style={{ color: 'var(--accent-crimson)', borderColor: 'var(--accent-crimson)' }}
                              onClick={() => void handleConfirmRetire()}
                            >
                              {retiring ? '归档中...' : '确认正式挂靴'}
                            </button>
                            <button
                              type="button"
                              className={btnCls}
                              onClick={() => setConfirmRetire(false)}
                            >
                              取消
                            </button>
                          </div>
                        </div>
                      )
                    )}
                  </div>
                )}

                {/* Export Backup & Spoiler-Free Share Report */}
                <div className="pt-2 border-t border-[var(--border-subtle)] flex flex-wrap items-center gap-2">
                  {onExportBackup && (
                    <button type="button" className={`${btnCls} font-semibold`} onClick={onExportBackup}>
                      导出完整 JSON 备份
                    </button>
                  )}
                  {onExportShareReport && (
                    <>
                      <button
                        type="button"
                        className={btnCls}
                        onClick={() => onExportShareReport(includeSeedInShare)}
                      >
                        导出无剧透分享报告
                      </button>
                      <label className="inline-flex items-center gap-1 text-[11px] text-[var(--text-secondary)] cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={includeSeedInShare}
                          onChange={(e) => setIncludeSeedInShare(e.target.checked)}
                        />
                        附带复现种子码
                      </label>
                    </>
                  )}
                </div>
              </div>
            </section>

            {/* Retired Career Museum (Compact Spreadsheet Tables) */}
            {retired && careerMuseum && (
              <section
                aria-label="退役生涯博物馆"
                className="border border-[var(--border-strong)] bg-[var(--bg-surface)] min-w-0 w-full space-y-0"
              >
                <div className="px-2.5 py-1.5 text-[11px] font-bold bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2">
                  <span className="break-words">
                    退役生涯博物馆 · {careerMuseum.ordinaryHeroTitle}
                  </span>
                  <span className="font-normal tabular-nums text-[var(--text-muted)]">
                    {careerMuseum.careerSpanLabel} · 均分 {careerMuseum.careerAvgRatingLabel}
                  </span>
                </div>

                {/* Epitaph & Legacy Summary */}
                <div className="overflow-x-auto border-b border-[var(--border-subtle)]">
                  <table className="w-full border-collapse">
                    <tbody>
                      <tr className="border-b border-[var(--border-subtle)]">
                        <th className={`${thCls} w-28`}>墓志铭</th>
                        <td className={`${tdCls} break-words`}>{careerMuseum.epitaph}</td>
                      </tr>
                      <tr className="border-b border-[var(--border-subtle)]">
                        <th className={`${thCls} w-28`}>谁还记得我</th>
                        <td className={`${tdCls} text-[var(--text-secondary)] break-words`}>
                          {careerMuseum.whoRemembersMe}
                        </td>
                      </tr>
                      <tr>
                        <th className={`${thCls} w-28`}>留下了什么</th>
                        <td className={`${tdCls} text-[var(--text-secondary)] break-words`}>
                          {careerMuseum.whatILeftBehind}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                {/* Emergent Career Path (Museum) */}
                <div
                  data-testid="stealth-museum-emergent-path"
                  className="border-b border-[var(--border-subtle)] min-w-0 w-full"
                >
                  <div className="px-2.5 py-1 text-[11px] font-semibold bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2 text-[var(--text-secondary)]">
                    <span>自然涌现路线</span>
                    <span className="font-bold text-[var(--text-primary)] break-words">
                      {careerMuseum.emergentPath.badgeText}
                    </span>
                  </div>
                  <table className="w-full border-collapse table-fixed">
                    <tbody>
                      <tr className="border-b border-[var(--border-subtle)]">
                        <th className={`${thCls} w-28`}>路线标签</th>
                        <td className={`${tdCls} font-semibold break-words min-w-0`}>
                          {careerMuseum.emergentPath.badgeText}
                        </td>
                      </tr>
                      <tr className="border-b border-[var(--border-subtle)]">
                        <th className={`${thCls} w-28`}>你获得了什么</th>
                        <td className={`${tdCls} text-[var(--text-secondary)] break-words min-w-0`}>
                          {careerMuseum.emergentPath.gainNote}
                        </td>
                      </tr>
                      <tr>
                        <th className={`${thCls} w-28`}>你放弃了什么</th>
                        <td className={`${tdCls} text-[var(--text-secondary)] break-words min-w-0`}>
                          {careerMuseum.emergentPath.sacrificeNote}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                {/* Human Footnotes */}
                <div className="px-2.5 py-1 text-[11px] font-semibold bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] text-[var(--text-secondary)]">
                  人生注脚（{careerMuseum.humanFootnotes.length}）
                </div>
                <div className="overflow-x-auto border-b border-[var(--border-subtle)]">
                  <table className="w-full border-collapse min-w-[420px]">
                    <thead>
                      <tr>
                        <th className={thCls}>项目</th>
                        <th className={thCls}>数值</th>
                        <th className={thCls}>说明</th>
                      </tr>
                    </thead>
                    <tbody>
                      {careerMuseum.humanFootnotes.map((fn, idx) => (
                        <tr key={`${fn.label}-${idx}`} className={idx % 2 === 1 ? 'bg-[var(--bg-elevated)]/40' : ''}>
                          <td className={`${tdCls} font-semibold whitespace-nowrap`}>{fn.label}</td>
                          <td className={`${tdCls} whitespace-nowrap`}>{fn.value}</td>
                          <td className={`${tdCls} text-[var(--text-secondary)] break-words`}>{fn.note}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Key People */}
                <div className="px-2.5 py-1 text-[11px] font-semibold bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] text-[var(--text-secondary)]">
                  关键人物（{careerMuseum.keyPeople.length}）
                </div>
                <div className="overflow-x-auto border-b border-[var(--border-subtle)]">
                  <table className="w-full border-collapse min-w-[480px]">
                    <thead>
                      <tr>
                        <th className={thCls}>姓名</th>
                        <th className={thCls}>关系</th>
                        <th className={thCls}>背景</th>
                        <th className={thCls}>注记</th>
                      </tr>
                    </thead>
                    <tbody>
                      {careerMuseum.keyPeople.length === 0 ? (
                        <tr>
                          <td className={`${tdCls} text-[var(--text-muted)]`} colSpan={4}>
                            暂无足够交集记录的关键人物，保持诚实留白。
                          </td>
                        </tr>
                      ) : (
                        careerMuseum.keyPeople.map((p, idx) => (
                          <tr key={p.id} className={idx % 2 === 1 ? 'bg-[var(--bg-elevated)]/40' : ''}>
                            <td className={`${tdCls} font-semibold whitespace-nowrap`}>{p.name}</td>
                            <td className={`${tdCls} whitespace-nowrap`}>{p.roleLabel}</td>
                            <td className={`${tdCls} text-[var(--text-secondary)] break-words`}>
                              {p.clubOrContext}（{p.seasonsTogetherLabel}）
                            </td>
                            <td className={`${tdCls} break-words`}>{p.relationNote}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                {/* Timeline */}
                <div className="px-2.5 py-1 text-[11px] font-semibold bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] text-[var(--text-secondary)]">
                  生涯十大时刻（{careerMuseum.timeline.length}）
                </div>
                <div className="overflow-x-auto border-b border-[var(--border-subtle)]">
                  <table className="w-full border-collapse min-w-[480px]">
                    <thead>
                      <tr>
                        <th className={thCls}>时间</th>
                        <th className={thCls}>标签</th>
                        <th className={thCls}>时刻</th>
                        <th className={thCls}>详情</th>
                      </tr>
                    </thead>
                    <tbody>
                      {careerMuseum.timeline.length === 0 ? (
                        <tr>
                          <td className={`${tdCls} text-[var(--text-muted)]`} colSpan={4}>
                            暂无可编年的正式赛事时刻。
                          </td>
                        </tr>
                      ) : (
                        careerMuseum.timeline.map((m, idx) => (
                          <tr key={m.id} className={idx % 2 === 1 ? 'bg-[var(--bg-elevated)]/40' : ''}>
                            <td className={`${tdCls} whitespace-nowrap`}>
                              {m.hasExactWeek === true
                                ? `${formatSeasonLabel(m.season)} W${String(m.week).padStart(2, '0')}`
                                : formatSeasonLabel(m.season)}
                            </td>
                            <td className={`${tdCls} whitespace-nowrap`}>{m.tag}</td>
                            <td className={`${tdCls} font-semibold break-words`}>{m.title}</td>
                            <td className={`${tdCls} text-[var(--text-secondary)] break-words`}>
                              {m.detail}
                              {m.clubOrTeam ? `（${m.clubOrTeam}）` : ''}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                {/* Turning Points & Honest Regrets */}
                <div className="px-2.5 py-1 text-[11px] font-semibold bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] text-[var(--text-secondary)]">
                  决定性转折与诚实遗憾
                </div>
                <div className="overflow-x-auto border-b border-[var(--border-subtle)]">
                  <table className="w-full border-collapse">
                    <tbody>
                      <tr className="border-b border-[var(--border-subtle)]">
                        <th className={`${thCls} w-28`}>决定性转折</th>
                        <td className={`${tdCls} break-words`}>
                          {careerMuseum.turningPoints.length === 0
                            ? '平稳走完职业生涯，无剧烈拐点。'
                            : careerMuseum.turningPoints.join('；')}
                        </td>
                      </tr>
                      <tr>
                        <th className={`${thCls} w-28`}>遗憾与释怀</th>
                        <td className={`${tdCls} text-[var(--text-secondary)] break-words`}>
                          {careerMuseum.honestRegrets.length > 0 && (
                            <div className="mb-1 text-[var(--text-primary)]">
                              {careerMuseum.honestRegrets.join('；')}
                            </div>
                          )}
                          <div>{careerMuseum.regretResolutionNote}</div>
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                {/* Run 2 Challenge Hooks */}
                <div className="px-2.5 py-1 text-[11px] font-semibold bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] text-[var(--text-secondary)]">
                  二周目挑战推荐（{careerMuseum.run2Hooks.length}）
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse min-w-[480px]">
                    <thead>
                      <tr>
                        <th className={thCls}>挑战主题</th>
                        <th className={thCls}>预填起点</th>
                        <th className={thCls}>灵感说明</th>
                        <th className={thCls}>操作</th>
                      </tr>
                    </thead>
                    <tbody>
                      {careerMuseum.run2Hooks.map((hook, idx) => {
                        const posLabel =
                          safeGet(POSITION_META, hook.suggestedPosition)?.name ?? hook.suggestedPosition;
                        const natLabel =
                          safeGet(COUNTRIES_MAP, hook.suggestedNationality)?.name ?? hook.suggestedNationality;
                        const isLaunching = launchingHookId === hook.id;
                        return (
                          <tr key={hook.id} className={idx % 2 === 1 ? 'bg-[var(--bg-elevated)]/40' : ''}>
                            <td className={`${tdCls} font-semibold break-words`}>
                              <div>{hook.title}</div>
                              <div className="text-[10.5px] font-normal text-[var(--text-muted)]">
                                {hook.tagline}
                              </div>
                            </td>
                            <td className={`${tdCls} whitespace-nowrap`}>
                              {natLabel} · {posLabel}
                            </td>
                            <td className={`${tdCls} text-[var(--text-secondary)] break-words`}>
                              {hook.inspirationNote}
                            </td>
                            <td className={`${tdCls} whitespace-nowrap`}>
                              <button
                                type="button"
                                data-testid="run2-hook-btn"
                                disabled={launchingHookId !== null || !onStartRun2Challenge}
                                className={`${btnCls} font-semibold`}
                                onClick={() => void handleStartRun2(hook)}
                              >
                                {isLaunching ? '准备中...' : '以此挑战启程'}
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            {/* Cross-Season Causal Echoes Ledger */}
            <section className="border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
              <div className="px-2.5 py-1 text-[11px] font-semibold bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] text-[var(--text-secondary)]">
                跨赛季因果回响录（{reversedCausalEchoes.length}）
              </div>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse min-w-[600px]">
                  <thead>
                    <tr>
                      <th className={thCls}>跨季</th>
                      <th className={thCls}>标题</th>
                      <th className={thCls}>起因</th>
                      <th className={thCls}>回响</th>
                      <th className={thCls}>抉择</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reversedCausalEchoes.length === 0 ? (
                      <tr>
                        <td className={`${tdCls} text-[var(--text-muted)]`} colSpan={5}>
                          暂无跨赛季因果回响记录
                        </td>
                      </tr>
                    ) : (
                      reversedCausalEchoes.map((echo, idx) => (
                        <tr key={echo.id} className={idx % 2 === 1 ? 'bg-[var(--bg-elevated)]/40' : ''}>
                          <td className={`${tdCls} whitespace-nowrap`}>
                            {formatSeasonLabel(echo.sourceSeason)}→{formatSeasonLabel(echo.triggeredSeason)}
                          </td>
                          <td className={`${tdCls} font-semibold`}>{echo.title}</td>
                          <td className={`${tdCls} text-[var(--text-secondary)]`}>{echo.originSummary}</td>
                          <td className={tdCls}>{echo.echoSummary}</td>
                          <td className={`${tdCls} text-[var(--text-secondary)]`}>
                            {sanitizeOptionalDisplayText(echo.choiceLabel) ?? '—'}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Hall of Fame Leaderboard */}
            <section className="border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
              <div className="px-2.5 py-1 text-[11px] font-semibold bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] text-[var(--text-secondary)]">
                传奇殿堂历史榜单（{hallOfFame.length}）
              </div>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse min-w-[680px]">
                  <thead>
                    <tr>
                      <th className={thCls}>#</th>
                      <th className={thCls}>球员</th>
                      <th className={thCls}>位置</th>
                      <th className={thCls}>跨度</th>
                      <th className={thCls}>巅峰评级</th>
                      <th className={thCls}>出场/球/助</th>
                      <th className={thCls}>奖杯</th>
                      <th className={thCls}>殿堂等级</th>
                      <th className={thCls}>传奇指数</th>
                    </tr>
                  </thead>
                  <tbody>
                    {hallOfFame.length === 0 ? (
                      <tr>
                        <td className={`${tdCls} text-[var(--text-muted)]`} colSpan={9}>
                          暂无名人堂记录
                        </td>
                      </tr>
                    ) : (
                      hallOfFame.map((entry, idx) => (
                        <tr key={entry.id} className={idx % 2 === 1 ? 'bg-[var(--bg-elevated)]/40' : ''}>
                          <td className={tdCls}>{idx + 1}</td>
                          <td className={`${tdCls} font-semibold`}>{sanitizeOptionalDisplayText(entry.playerName) ?? '无名球员'}</td>
                          <td className={tdCls}>{sanitizeOptionalDisplayText(entry.position) ?? '—'}</td>
                          <td className={tdCls}>
                            {sanitizeDisplayInt(entry.startSeason, 2025, 1950, 9999)}–{sanitizeDisplayInt(entry.retireSeason, 2025, 1950, 9999)}
                          </td>
                          <td className={tdCls}>{sanitizeDisplayInt(entry.peakOvr, 60, 1, 99)}</td>
                          <td className={tdCls}>
                            {sanitizeDisplayInt(entry.totalAppearances, 0, 0, 9999)}/
                            {sanitizeDisplayInt(entry.totalGoals, 0, 0, 9999)}/
                            {sanitizeDisplayInt(entry.totalAssists, 0, 0, 9999)}
                          </td>
                          <td className={tdCls}>{sanitizeDisplayInt(entry.trophiesCount, 0, 0, 999)}</td>
                          <td className={tdCls}>{sanitizeOptionalDisplayText(entry.legacyTier) ?? '职业旅人'}</td>
                          <td className={`${tdCls} font-bold`}>{sanitizeDisplayInt(entry.legacyScore, 0, 0, 10000)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}
      </main>
    </div>
  );
};

export default StealthTableView;
