import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  ChevronDown,
  ChevronUp,
  Clock,
  FastForward,
  Filter,
  Flag,
  Flame,
  Newspaper,
  Pause,
  Play,
  Shield,
  ShieldAlert,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  Stethoscope,
  Syringe,
  Trophy,
  X,
  Zap,
} from 'lucide-react';
import { useGameStore } from '../../store/useGameStore';
import type {
  AutoPlayStyle,
  AutoStopSettings,
  DisciplineBucket,
  LiveMatchEvent,
  MatchFixture,
  NewsArticle,
  NewsVoice,
  OpponentTacticalProfile,
  PacingPreset,
  TacticalClueTone,
  TacticalInstructionChoice,
} from '../../engine/types';
import { COUNTRIES_MAP } from '../../data/countries';
import {
  YELLOW_CARD_BAN_THRESHOLD,
  getDisciplineBucketLabel,
  getPendingSuspensionSummary,
} from '../../engine/discipline';
import {
  BODY_PART_META,
  SQUAD_STATUS_META,
  formatMoney,
  formatSeasonLabel,
  formatWage,
  getRegisteredClubId,
  isSummerWindow,
  isWinterWindow,
  weekToCalendarLabel,
} from '../../engine/constants';
import type { AdvanceStopReason } from '../../engine/gameController';
import { QualitativeBadge } from '../common/QualitativeBadge';
import { ClubCrest } from '../common/ClubCrest';
import { safeGet } from '../../engine/safeLookup';
import { getMindGameHudSummary } from '../../engine/tacticalMindGames';

const HEX_COLOR_RE = /^#[0-9a-fA-F]{3,8}$/;

function safeHexColor(raw: unknown, fallback: string): string {
  return typeof raw === 'string' && HEX_COLOR_RE.test(raw.trim()) ? raw.trim() : fallback;
}

// ============================================================================
// Metadata & Labels
// ============================================================================

const AUTO_STOP_ITEMS: {
  key: keyof AutoStopSettings;
  label: string;
  desc: string;
}[] = [
  { key: 'stopOnKeyMatch', label: '关键战暂停', desc: '德比、欧战淘汰赛及争冠焦点战' },
  { key: 'stopOnHighAcwrOrInjury', label: '受伤 / 高负荷预警', desc: '出现伤病或 ACWR 驶入危险区' },
  { key: 'stopOnTransferOrContract', label: '报价 / 合同提醒', desc: '收到转会租借报价或合同到期警告' },
  { key: 'stopOnStoryEvent', label: '更衣室 / 剧情事件', desc: '触发需要拍板的叙事抉择' },
  { key: 'stopOnTransferWindow', label: '转会窗开启暂停', desc: '夏窗 (W1) 与冬窗 (W27) 节点' },
  { key: 'stopOnMonthEnd', label: '月底阶段汇报', desc: '每 4 周暂停检查数据与负荷' },
];

const PACING_PRESETS: { id: PacingPreset; label: string; desc: string }[] = [
  { id: 'immersive', label: '沉浸', desc: '关键战、事件与月底全停' },
  { id: 'balanced', label: '平衡', desc: '聚焦关键节点，丝滑推进' },
  { id: 'fast', label: '极速', desc: '仅重大抉择暂停，快速跨季' },
];

const AUTO_PLAY_STYLES: { id: AutoPlayStyle; label: string }[] = [
  { id: 'balanced', label: '平衡' },
  { id: 'cautious', label: '稳健' },
  { id: 'creative', label: '创造' },
  { id: 'aggressive', label: '激进' },
];

const OPPONENT_TACTIC_LABELS: Record<OpponentTacticalProfile, { label: string; accent: string }> = {
  gegenpress: { label: '高位逼抢', accent: 'var(--accent-crimson)' },
  catenaccio: { label: '铁桶防反', accent: 'var(--accent-sky)' },
  high_line: { label: '高位防线', accent: 'var(--accent-amber)' },
  wing_play: { label: '边路压上', accent: 'var(--accent-emerald)' },
  balanced: { label: '均衡阵型', accent: 'var(--text-secondary)' },
};

const ACTIVE_INSTRUCTION_LABELS: Record<TacticalInstructionChoice, string> = {
  obey_defend: '临场指令：回收防守',
  hold_counter: '临场指令：稳守反击',
  high_press: '临场指令：高位压迫',
};

const TACTICAL_CLUE_TONE_COLOR: Record<TacticalClueTone, string> = {
  emerald: 'var(--accent-emerald)',
  amber: 'var(--accent-amber)',
  crimson: 'var(--accent-crimson)',
  sky: 'var(--accent-sky)',
};

const INTL_STAGE_LABELS: Record<string, string> = {
  qf: '1/4 决赛 (QF)',
  sf: '半决赛 (SF)',
  final: '决赛 (FINAL)',
  completed: '已落幕',
};

const STOP_REASON_META: Record<
  AdvanceStopReason,
  { label: string; accent: string }
> = {
  key_match: { label: '关键战已就绪', accent: 'var(--accent-gold)' },
  injury: { label: '突发伤病预警', accent: 'var(--accent-crimson)' },
  high_acwr: { label: '高负荷预警', accent: 'var(--accent-amber)' },
  transfer_offer: { label: '收到新报价', accent: 'var(--accent-sky)' },
  contract_warning: { label: '合同状态提醒', accent: 'var(--accent-amber)' },
  story_event: { label: '待决剧情事件', accent: 'var(--accent-emerald)' },
  transfer_window_open: { label: '转会窗口开启', accent: 'var(--accent-sky)' },
  month_end: { label: '月度节点汇报', accent: 'var(--accent-emerald)' },
  season_end: { label: '赛季圆满落幕', accent: 'var(--accent-gold)' },
  retired: { label: '球员已退役', accent: 'var(--text-muted)' },
  max_weeks: { label: '达到单次上限', accent: 'var(--text-secondary)' },
  pending_action: { label: '需先处理待办', accent: 'var(--accent-amber)' },
};

const NEWS_VOICE_META: Record<
  'all' | NewsVoice,
  {
    label: string;
    shortLabel: string;
    accent: string;
    badgeBg: string;
  }
> = {
  all: {
    label: '全部声音',
    shortLabel: '全部',
    accent: 'var(--text-primary)',
    badgeBg: 'var(--bg-elevated)',
  },
  tactical: {
    label: '战术板周刊',
    shortLabel: '战术板周刊',
    accent: 'var(--accent-sky)',
    badgeBg: 'color-mix(in srgb, var(--accent-sky) 13%, transparent)',
  },
  tabloid: {
    label: '太阳八卦报',
    shortLabel: '太阳八卦报',
    accent: 'var(--accent-crimson)',
    badgeBg: 'color-mix(in srgb, var(--accent-crimson) 13%, transparent)',
  },
  ultras: {
    label: '死忠论坛',
    shortLabel: '死忠论坛',
    accent: 'var(--accent-emerald)',
    badgeBg: 'color-mix(in srgb, var(--accent-emerald) 13%, transparent)',
  },
  official: {
    label: '官方通告',
    shortLabel: '官方通告',
    accent: 'var(--accent-gold)',
    badgeBg: 'color-mix(in srgb, var(--accent-gold) 13%, transparent)',
  },
};

function getEventAccent(ev: LiveMatchEvent): string {
  switch (ev.type) {
    case 'goal':
      return ev.team === 'player' ? 'var(--accent-emerald)' : 'var(--accent-crimson)';
    case 'decision':
      return 'var(--accent-gold)';
    case 'card':
      return 'var(--accent-amber)';
    case 'injury':
      return 'var(--accent-crimson)';
    case 'save':
    case 'chance':
      return 'var(--accent-sky)';
    case 'sub':
      return 'var(--accent-amber)';
    case 'kickoff':
    case 'whistle':
      return 'var(--text-primary)';
    default:
      return 'var(--text-muted)';
  }
}

function getEventLabel(ev: LiveMatchEvent): string {
  switch (ev.type) {
    case 'goal':
      return '进球';
    case 'chance':
      return '险情';
    case 'card':
      return '牌罚';
    case 'save':
      return '扑救';
    case 'injury':
      return '伤情';
    case 'sub':
      return '换人';
    case 'decision':
      return '关键抉择';
    case 'kickoff':
      return '开球';
    case 'whistle':
      return '哨声';
    default:
      return '战报';
  }
}

function getRatingColor(rating: number): string {
  if (rating >= 8.0) return 'var(--accent-gold)';
  if (rating >= 7.2) return 'var(--accent-emerald)';
  if (rating >= 6.4) return 'var(--accent-sky)';
  return 'var(--accent-crimson)';
}

function getMatchOutcome(fixture: MatchFixture): 'W' | 'D' | 'L' | null {
  if (!fixture.result) return null;
  const { homeGoals, awayGoals } = fixture.result;
  const myGoals = fixture.isHome ? homeGoals : awayGoals;
  const oppGoals = fixture.isHome ? awayGoals : homeGoals;
  if (myGoals > oppGoals) return 'W';
  if (myGoals < oppGoals) return 'L';
  return 'D';
}

// ============================================================================
// Component
// ============================================================================

export const ScheduleMatchTab: React.FC = () => {
  const game = useGameStore((s) => s.game);
  const lastAdvanceNotice = useGameStore((s) => s.lastAdvanceNotice);
  const advanceWeek = useGameStore((s) => s.advanceWeek);
  const smartAdvanceWeeks = useGameStore((s) => s.smartAdvanceWeeks);
  const updateAutoStop = useGameStore((s) => s.updateAutoStop);
  const setPacingPreset = useGameStore((s) => s.setPacingPreset);
  const setAutoPlayStyle = useGameStore((s) => s.setAutoPlayStyle);
  const respondLoanBuyout = useGameStore((s) => s.respondLoanBuyout);
  const clearAdvanceNotice = useGameStore((s) => s.clearAdvanceNotice);
  const decidePreMatchMedical = useGameStore((s) => s.decidePreMatchMedical);
  const stepLiveMatch = useGameStore((s) => s.stepLiveMatch);
  const makeLiveMatchChoice = useGameStore((s) => s.makeLiveMatchChoice);
  const skipLiveMatch = useGameStore((s) => s.skipLiveMatch);
  const finishLiveMatch = useGameStore((s) => s.finishLiveMatch);
  const setActiveTab = useGameStore((s) => s.setActiveTab);

  // Local UI controls
  const [autoStopOpen, setAutoStopOpen] = useState(false);
  const [isAutoPlaying, setIsAutoPlaying] = useState(false);
  const [playSpeed, setPlaySpeed] = useState<1 | 2>(1);
  const [keyOnlyEvents, setKeyOnlyEvents] = useState(false);
  const [newsFilter, setNewsFilter] = useState<'all' | NewsVoice>('all');

  const commentaryScrollRef = useRef<HTMLDivElement | null>(null);
  const live = game?.activeLiveMatch ?? null;

  const canStepLive =
    !!live &&
    !live.finished &&
    !live.pendingPreMatchDilemma &&
    !live.pendingMoment;

  // Pause auto-play automatically when reaching a decision point, pre-match dilemma, or full-time
  useEffect(() => {
    if (!canStepLive && isAutoPlaying) {
      setIsAutoPlaying(false);
    }
  }, [canStepLive, isAutoPlaying]);

  // Clean interval timer for live match playback
  useEffect(() => {
    if (!isAutoPlaying || !canStepLive) return;
    const intervalMs = playSpeed === 2 ? 380 : 820;
    const id = window.setInterval(() => {
      useGameStore.getState().stepLiveMatch();
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [isAutoPlaying, playSpeed, canStepLive]);

  // Keep commentary panel scrolled to the latest event without hijacking page scroll
  useEffect(() => {
    const el = commentaryScrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [live?.events.length, keyOnlyEvents]);

  const upcomingFixtures = useMemo(() => {
    if (!game) return [];
    return game.fixtures
      .filter((f) => !f.played)
      .sort((a, b) => a.week - b.week || a.importance - b.importance)
      .slice(0, 5);
  }, [game]);

  const recentFixtures = useMemo(() => {
    if (!game) return [];
    return game.fixtures
      .filter((f) => f.played && f.result)
      .sort((a, b) => b.week - a.week)
      .slice(0, 3);
  }, [game]);

  const keyMatchWeeks = useMemo(() => {
    if (!game) return [];
    return Array.from(
      new Set(
        game.fixtures
          .filter((f) => f.isKeyMatch && !f.played)
          .map((f) => f.week),
      ),
    );
  }, [game]);

  const filteredNews = useMemo(() => {
    if (!game) return [] as NewsArticle[];
    const source = [...game.news].reverse();
    const list =
      newsFilter === 'all' ? source : source.filter((n) => n.voice === newsFilter);
    return list.slice(0, 18);
  }, [game, newsFilter]);

  const displayedEvents = useMemo(() => {
    if (!live) return [];
    return keyOnlyEvents ? live.events.filter((e) => e.isKey) : live.events;
  }, [live, keyOnlyEvents]);

  if (!game) {
    return (
      <div
        className="rounded-2xl border p-8 text-center text-sm"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
          color: 'var(--text-secondary)',
        }}
      >
        尚未载入职业生涯存档。
      </div>
    );
  }

  const registeredClubId = getRegisteredClubId(game.player);
  const isFreeAgent = registeredClubId === null;
  const playerClub = registeredClubId ? safeGet(game.world.clubs, registeredClubId) : undefined;
  const playerLeague = playerClub ? safeGet(game.world.leagues, playerClub.leagueId) : undefined;
  const hasNonRenewalNegotiation =
    Boolean(game.activeNegotiation) && game.activeNegotiation?.type !== 'renewal';
  const pendingLoanBuyout = game.pendingLoanBuyout ?? null;
  const isBlockedForAdvance =
    game.player.retired ||
    !!live ||
    !!pendingLoanBuyout ||
    !!game.pendingEvent ||
    !!game.pendingSeasonSummary;

  const activeAutoStopCount = AUTO_STOP_ITEMS.filter(
    (item) => game.autoStop[item.key],
  ).length;
  const activePreset: PacingPreset = game.autoStop.preset ?? 'balanced';
  const activePlayStyle: AutoPlayStyle = game.autoStop.autoPlayStyle ?? 'balanced';

  // Derive up to 3 dynamic "Current Career Situation" objectives
  const situationGoals: {
    id: string;
    tag: string;
    text: string;
    accent: string;
    actionLabel?: string;
    onAction?: () => void;
  }[] = [];

  const pt = game.player.lockerRoom.promiseTracker;
  const expectedRatio = safeGet(SQUAD_STATUS_META, pt.promisedStatus)?.expectedStartRatio ?? 0.5;
  const inSummer = isSummerWindow(game.week);
  const inWinter = isWinterWindow(game.week);

  if (isFreeAgent) {
    situationGoals.push({
      id: 'free_agent',
      tag: '自由身警报',
      text: '当前无合同零周薪，生活棘轮开销仍在扣款，请尽快敲定新东家',
      accent: 'var(--accent-crimson)',
      actionLabel: '查看报价',
      onAction: () => setActiveTab('contract'),
    });
  } else if (pt.matchesEvaluated >= 4 && pt.actualStartRatio < expectedRatio - 0.15) {
    situationGoals.push({
      id: 'start_ratio',
      tag: inWinter ? '冬窗窗口期' : '出场预警',
      text: `近况首发率仅 ${Math.round(pt.actualStartRatio * 100)}%（低于承诺 ${Math.round(expectedRatio * 100)}%），${inWinter ? '可立即运用冬窗三路径谋求转机' : '可留意冬窗（W27–30）租借或转会机会'}`,
      accent: 'var(--accent-amber)',
      actionLabel: '去合同页',
      onAction: () => setActiveTab('contract'),
    });
  }

  // League champion medal progress
  if (!isFreeAgent && playerLeague && playerClub) {
    const compStatsMap = game.player.competitionStats ?? {};
    const directKey = `${game.season}|${playerClub.id}|${playerLeague.id}`;
    const leagueStat =
      safeGet(compStatsMap, directKey) ??
      Object.values(compStatsMap).find(
        (cs) =>
          cs.season === game.season &&
          cs.clubId === playerClub.id &&
          cs.competitionType === 'league',
      );
    const leagueApps = leagueStat?.appearances ?? 0;
    const medalMin = playerLeague.rules.medalMinAppearances;
    if (medalMin > 0) {
      const remaining = Math.max(0, medalMin - leagueApps);
      situationGoals.push({
        id: 'medal',
        tag: remaining === 0 ? '奖牌达标' : '冠军奖牌进度',
        text:
          remaining === 0
            ? `${playerLeague.shortName}冠军奖牌资格：已达标（${leagueApps}/${medalMin} 场）`
            : `${playerLeague.shortName}冠军奖牌资格：${leagueApps}/${medalMin} 场，还差 ${remaining} 场`,
        accent: remaining === 0 ? 'var(--accent-emerald)' : 'var(--accent-gold)',
      });
    }
  }

  // Body / ACWR / chronic injury relapse warning
  const next2WeeksFixtures = game.fixtures.filter(
    (f) => !f.played && f.week >= game.week && f.week <= game.week + 1,
  ).length;
  const med = game.player.medical;
  const lastPartLabel = med.lastRecoveredBodyPart
    ? safeGet(BODY_PART_META, med.lastRecoveredBodyPart)?.label
    : null;
  if (med.activeInjury) {
    situationGoals.push({
      id: 'injury',
      tag: '伤停康复中',
      text: `${med.activeInjury.name}（剩余 ${med.activeInjury.weeksRemaining} 周），期间建议切至轻度恢复`,
      accent: 'var(--accent-crimson)',
      actionLabel: '训练医疗',
      onAction: () => setActiveTab('training'),
    });
  } else if (med.acwr > 1.3 || med.rehabObservationWeeks > 0) {
    const partHint = lastPartLabel ? `，谨防「${lastPartLabel}」旧伤复发` : '';
    situationGoals.push({
      id: 'acwr',
      tag: med.acwr > 1.5 ? '负荷高危' : '负荷预警',
      text: `ACWR ${med.acwr.toFixed(2)}，未来 2 周有 ${next2WeeksFixtures} 场赛事${partHint}`,
      accent: med.acwr > 1.5 ? 'var(--accent-crimson)' : 'var(--accent-amber)',
      actionLabel: '调降强度',
      onAction: () => setActiveTab('training'),
    });
  }

  // Discipline suspension / yellow-card accumulation alerts
  const pendingSuspensions = getPendingSuspensionSummary(game.player);
  if (pendingSuspensions.length > 0) {
    situationGoals.push({
      id: 'discipline_suspended',
      tag: '纪律停赛警报',
      text: `${pendingSuspensions.map((s) => `${s.label}停赛${s.games}场`).join(' · ')}，相应赛事将无法进入比赛名单`,
      accent: 'var(--accent-crimson)',
      actionLabel: '查看状态',
      onAction: () => setActiveTab('training'),
    });
  } else if (game.player.discipline) {
    const buckets: DisciplineBucket[] = ['league', 'domestic_cup', 'continental', 'international'];
    const nearBan = buckets
      .map((b) => ({
        bucket: b,
        yellows: game.player.discipline!.yellowsByBucket[b] ?? 0,
        threshold: YELLOW_CARD_BAN_THRESHOLD[b],
      }))
      .filter((x) => x.yellows > 0 && x.yellows === x.threshold - 1);
    if (nearBan.length > 0) {
      situationGoals.push({
        id: 'discipline_yellow_warn',
        tag: '洗牌预警',
        text: `${nearBan.map((x) => `${getDisciplineBucketLabel(x.bucket)}已领${x.yellows}黄`).join(' · ')}，再吃 1 黄将停赛 1 场`,
        accent: 'var(--accent-amber)',
      });
    }
  }

  // Contract countdown / Bosman window
  if (!isFreeAgent && !game.player.preSignedContract) {
    if (game.player.contract.endSeason <= game.season && game.week >= 27) {
      situationGoals.push({
        id: 'bosman',
        tag: '博斯曼开放',
        text: '合同末年海外免签预签已开启，可自由接洽下季新东家或续约',
        accent: 'var(--accent-gold)',
        actionLabel: '看转会窗',
        onAction: () => setActiveTab('contract'),
      });
    } else if (game.player.contract.endSeason <= game.season) {
      situationGoals.push({
        id: 'contract_end',
        tag: '合同倒计时',
        text: '当前合同将在本赛季末到期，W27 起将开放博斯曼免签预签',
        accent: 'var(--accent-amber)',
        actionLabel: '谈续约',
        onAction: () => setActiveTab('contract'),
      });
    } else if (game.player.contract.endSeason === game.season + 1) {
      situationGoals.push({
        id: 'contract_1y',
        tag: '合同提醒',
        text: `合同将于 ${formatSeasonLabel(game.player.contract.endSeason)} 季末到期，适时规划续约谈判`,
        accent: 'var(--accent-sky)',
        actionLabel: '去合同页',
        onAction: () => setActiveTab('contract'),
      });
    }
  }

  const topSituationGoals = situationGoals.slice(0, 3);
  const situationGridClass =
    topSituationGoals.length === 1
      ? 'grid-cols-1'
      : topSituationGoals.length === 2
        ? 'grid-cols-1 md:grid-cols-2'
        : 'grid-cols-1 md:grid-cols-3';

  const progressPct = Math.min(100, Math.max(0, (game.week / 52) * 100));

  const nextFixture = upcomingFixtures[0] ?? null;
  const nextOppClubId = nextFixture
    ? nextFixture.isHome
      ? nextFixture.awayClubId
      : nextFixture.homeClubId
    : '';
  const nextOppClub = nextOppClubId ? safeGet(game.world.clubs, nextOppClubId) : undefined;

  // Resolve club names & colors for active live match
  const liveHomeClub = live ? safeGet(game.world.clubs, live.fixture.homeClubId) : undefined;
  const liveAwayClub = live ? safeGet(game.world.clubs, live.fixture.awayClubId) : undefined;
  const liveHomeName = live
    ? liveHomeClub?.shortName ??
      liveHomeClub?.name ??
      (live.fixture.isHome ? playerClub?.shortName ?? '本方' : live.fixture.opponentName)
    : '';
  const liveAwayName = live
    ? liveAwayClub?.shortName ??
      liveAwayClub?.name ??
      (!live.fixture.isHome ? playerClub?.shortName ?? '本方' : live.fixture.opponentName)
    : '';
  const liveHomeGlow = safeHexColor(liveHomeClub?.primaryColor, '#2dd48f');
  const liveAwayGlow = safeHexColor(liveAwayClub?.primaryColor, '#5593ff');

  const pendingIntl = game.pendingInternationalTournament ?? null;
  const intlMatches = pendingIntl?.matches ?? [];
  const intlStageLabel = pendingIntl
    ? safeGet(INTL_STAGE_LABELS, pendingIntl.currentStage ?? '') ?? pendingIntl.stageReached
    : '';
  const liveOppProfile = live
    ? live.opponentTacticalProfile ?? live.fixture.opponentTacticalProfile
    : undefined;
  const liveOppTactic = liveOppProfile ? safeGet(OPPONENT_TACTIC_LABELS, liveOppProfile) : undefined;
  const liveInstructionLabel = live?.activeInstruction
    ? safeGet(ACTIVE_INSTRUCTION_LABELS, live.activeInstruction) ?? null
    : null;
  const liveTacticalDebrief = live
    ? live.tacticalDebrief ?? live.finalResult?.tacticalDebrief ?? null
    : null;
  const liveMindGameHud = live
    ? getMindGameHudSummary(live.tacticalMemory, live.minute)
    : null;
  const liveMindGameColor = liveMindGameHud
    ? safeGet(TACTICAL_CLUE_TONE_COLOR, liveMindGameHud.tone) ?? 'var(--accent-sky)'
    : 'var(--accent-sky)';
  const liveTotalMinutes = live?.extraTimePlayed ? 120 : 90;
  const lastStopMeta = lastAdvanceNotice?.stopReason
    ? safeGet(STOP_REASON_META, lastAdvanceNotice.stopReason)
    : undefined;

  return (
    <div className="flex flex-col gap-4 pb-6">
      {/* ====================================================================
          0. INTERNATIONAL TOURNAMENT KNOCKOUT BANNER (When Active)
      ==================================================================== */}
      {pendingIntl && (
        <section
          aria-label="国家队大赛淘汰赛进行中"
          className="glass-hud animate-stage-in rounded-2xl p-4 sm:p-5 space-y-3"
          style={
            {
              '--club-glow-primary': '#5593ff',
              '--club-glow-secondary': '#f4c868',
              borderColor: 'color-mix(in srgb, var(--accent-sky) 45%, var(--glass-border))',
            } as React.CSSProperties
          }
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span
                className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11.5px] font-black"
                style={{ backgroundColor: 'var(--accent-sky)', color: '#04131c' }}
              >
                <Flag className="w-3 h-3" />
                国家队大赛淘汰赛进行中
              </span>
              <h3 className="font-display text-base sm:text-lg font-bold tracking-tight truncate" style={{ color: 'var(--text-primary)' }}>
                {pendingIntl.name}（{pendingIntl.year}）
              </h3>
            </div>
            <div className="flex items-center gap-2 text-xs font-bold flex-wrap">
              <span
                className="px-2.5 py-0.5 rounded-full border"
                style={{
                  color: 'var(--accent-gold)',
                  borderColor: 'color-mix(in srgb, var(--accent-gold) 45%, transparent)',
                  backgroundColor: 'color-mix(in srgb, var(--accent-gold) 12%, transparent)',
                }}
              >
                当前阶段：{intlStageLabel}
              </span>
              <span className="text-[11.5px] tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                个人 {pendingIntl.playerMatches}场 / {pendingIntl.playerGoals}球 / {pendingIntl.playerAssists}助
              </span>
            </div>
          </div>

          {intlMatches.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
              {intlMatches.map((m) => {
                const homeName = safeGet(COUNTRIES_MAP, m.homeCountryCode)?.name ?? m.homeCountryCode;
                const awayName = safeGet(COUNTRIES_MAP, m.awayCountryCode)?.name ?? m.awayCountryCode;
                const isActive = pendingIntl.activeFixtureId === m.id;
                const isPlayerMatch =
                  m.homeCountryCode === game.player.nationality ||
                  m.awayCountryCode === game.player.nationality;
                return (
                  <div
                    key={m.id}
                    className="rounded-xl px-3 py-2 text-xs space-y-1 min-w-0"
                    style={{
                      backgroundColor: isActive
                        ? 'color-mix(in srgb, var(--accent-gold) 12%, var(--bg-surface))'
                        : 'color-mix(in srgb, var(--bg-surface) 78%, transparent)',
                      borderLeft: isActive
                        ? '2px solid var(--accent-gold)'
                        : isPlayerMatch
                          ? '2px solid var(--accent-sky)'
                          : '2px solid transparent',
                    }}
                  >
                    <div className="flex items-center justify-between gap-1 text-[11px] font-bold">
                      <span style={{ color: isActive ? 'var(--accent-gold)' : 'var(--text-muted)' }}>
                        {m.roundName}
                      </span>
                      <span style={{ color: m.played ? 'var(--accent-emerald)' : 'var(--text-muted)' }}>
                        {m.played ? '已赛' : isActive ? '焦点待战' : '待赛'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-1.5 font-semibold tabular-nums" style={{ color: 'var(--text-primary)' }}>
                      <span className="truncate">{homeName}</span>
                      <span className="shrink-0 font-display text-sm font-bold">
                        {m.played && m.homeScore != null && m.awayScore != null
                          ? `${m.homeScore}:${m.awayScore}`
                          : 'vs'}
                      </span>
                      <span className="truncate text-right">{awayName}</span>
                    </div>
                    {(m.extraTime || m.penaltyShootout) && (
                      <div className="text-[11px] tabular-nums" style={{ color: 'var(--accent-amber)' }}>
                        {m.extraTime ? '含加时' : ''}
                        {m.penaltyShootout
                          ? `${m.extraTime ? ' · ' : ''}点球 ${m.penaltyShootout.homePen}-${m.penaltyShootout.awayPen}`
                          : ''}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* ====================================================================
          1. LIVE FLOODLIGHT STADIUM KEY MATCH BROADCAST (Pinned Top)
      ==================================================================== */}
      {live && (
        <section
          aria-label="关键战文字直播"
          className="relative glass-hero animate-stage-in rounded-2xl overflow-hidden"
          style={
            {
              '--club-glow-primary': liveHomeGlow,
              '--club-glow-secondary': liveAwayGlow,
            } as React.CSSProperties
          }
        >
          {/* Dual Team-Color Corner Stadium Floodlight Glows */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              backgroundImage: `radial-gradient(ellipse 52% 46% at 4% 6%, color-mix(in srgb, ${liveHomeGlow} 22%, transparent), transparent 68%), radial-gradient(ellipse 52% 46% at 96% 6%, color-mix(in srgb, ${liveAwayGlow} 22%, transparent), transparent 68%)`,
            }}
          />

          {/* Stadium Floodlight Top Strip */}
          <div
            className="relative px-3.5 sm:px-5 py-2.5 border-b flex flex-wrap items-center justify-between gap-2"
            style={{
              backgroundColor: 'color-mix(in srgb, var(--bg-elevated) 55%, transparent)',
              borderColor: 'var(--glass-border)',
            }}
          >
            <div className="flex items-center gap-2 flex-wrap min-w-0">
              <span
                className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11.5px] font-bold tracking-wide"
                style={{
                  backgroundColor: live.finished
                    ? 'color-mix(in srgb, var(--accent-gold) 18%, transparent)'
                    : 'color-mix(in srgb, var(--accent-crimson) 18%, transparent)',
                  color: live.finished ? 'var(--accent-gold)' : 'var(--accent-crimson)',
                  border: `1px solid color-mix(in srgb, ${live.finished ? 'var(--accent-gold)' : 'var(--accent-crimson)'} 38%, transparent)`,
                }}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${live.finished ? '' : 'animate-pulse'}`}
                  style={{
                    backgroundColor: live.finished
                      ? 'var(--accent-gold)'
                      : 'var(--accent-crimson)',
                  }}
                />
                {live.finished ? '全场终场' : 'LIVE 关键战直播'}
              </span>
              <span
                className="text-xs font-bold"
                style={{ color: 'var(--text-primary)' }}
              >
                {live.fixture.competitionName}
              </span>
              <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                {live.fixture.roundName}
              </span>
              {live.fixture.isDerby && (
                <span
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold border"
                  style={{
                    color: 'var(--accent-amber)',
                    backgroundColor: 'color-mix(in srgb, var(--accent-amber) 14%, transparent)',
                    borderColor: 'color-mix(in srgb, var(--accent-amber) 38%, transparent)',
                  }}
                >
                  <Flame className="w-3 h-3" />
                  死敌德比
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              {liveOppTactic && (
                <span
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold border"
                  style={{
                    color: liveOppTactic.accent,
                    backgroundColor: `color-mix(in srgb, ${liveOppTactic.accent} 12%, transparent)`,
                    borderColor: `color-mix(in srgb, ${liveOppTactic.accent} 34%, transparent)`,
                  }}
                >
                  <Shield className="w-3 h-3" />
                  对手：{liveOppTactic.label}
                </span>
              )}
              {liveInstructionLabel && (
                <span
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold border"
                  style={{
                    color: 'var(--accent-emerald)',
                    backgroundColor: 'color-mix(in srgb, var(--accent-emerald) 14%, transparent)',
                    borderColor: 'color-mix(in srgb, var(--accent-emerald) 38%, transparent)',
                  }}
                >
                  {liveInstructionLabel}
                </span>
              )}
              {live.dismissedAtMinute != null && (
                <span
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-black border"
                  style={{
                    color: '#fff',
                    backgroundColor: 'var(--accent-crimson)',
                    borderColor: 'var(--accent-crimson)',
                  }}
                >
                  红牌离场 {live.dismissedAtMinute}&apos;
                </span>
              )}
              {live.playedWithInjection && (
                <span
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold border"
                  style={{
                    color: 'var(--accent-crimson)',
                    backgroundColor: 'color-mix(in srgb, var(--accent-crimson) 14%, transparent)',
                    borderColor: 'color-mix(in srgb, var(--accent-crimson) 40%, transparent)',
                  }}
                >
                  <Syringe className="w-3 h-3" />
                  打封闭强行出战
                </span>
              )}
              {live.startedAsSub && (
                <span
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border"
                  style={{
                    color: 'var(--accent-sky)',
                    backgroundColor: 'color-mix(in srgb, var(--accent-sky) 12%, transparent)',
                    borderColor: 'color-mix(in srgb, var(--accent-sky) 35%, transparent)',
                  }}
                >
                  替补待命路线
                </span>
              )}
              {live.fixture.keyMatchReason && (
                <span
                  className="text-[11.5px] font-medium hidden sm:inline"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  {live.fixture.keyMatchReason}
                </span>
              )}
            </div>
          </div>

          {/* Immersive Broadcast Scoreboard */}
          <div className="relative px-3.5 sm:px-6 pt-6 pb-5">
            <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 sm:gap-6 max-w-3xl mx-auto">
              {/* Home */}
              <div className="flex items-center justify-end gap-2 sm:gap-3.5 min-w-0">
                <div className="text-right min-w-0">
                  <div
                    className="text-sm sm:text-xl font-extrabold tracking-tight truncate"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    {liveHomeName}
                  </div>
                  <div className="text-[11.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    {live.fixture.isHome ? '主队 · 我方' : '主队'}
                  </div>
                </div>
                <ClubCrest
                  clubId={liveHomeClub?.id ?? live.fixture.homeClubId ?? liveHomeName}
                  clubName={liveHomeName}
                  primaryColor={liveHomeClub?.primaryColor}
                  secondaryColor={liveHomeClub?.secondaryColor}
                  size={48}
                  className="w-10 h-10 sm:w-12 sm:h-12 drop-shadow-md"
                />
              </div>

              {/* Center Score + Broadcast Minute Pill */}
              <div className="flex flex-col items-center px-1.5 sm:px-4">
                <div
                  className="font-display text-5xl sm:text-[62px] font-bold tracking-tight tabular-nums leading-none flex items-center"
                  style={{ color: 'var(--text-primary)' }}
                >
                  <span>{live.homeScore}</span>
                  <span
                    className="mx-1.5 sm:mx-2.5 text-3xl sm:text-4xl font-bold opacity-55"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    :
                  </span>
                  <span>{live.awayScore}</span>
                </div>
                <div
                  className="mt-2 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold tabular-nums border"
                  style={{
                    backgroundColor: 'color-mix(in srgb, var(--bg-canvas) 68%, transparent)',
                    borderColor: live.finished
                      ? 'color-mix(in srgb, var(--accent-gold) 45%, transparent)'
                      : 'color-mix(in srgb, var(--accent-emerald) 45%, transparent)',
                    color: live.finished ? 'var(--accent-gold)' : 'var(--accent-lime)',
                  }}
                >
                  <Clock className="w-3 h-3 shrink-0" />
                  <span className="font-display tracking-wide">
                    {live.finished
                      ? live.extraTimePlayed
                        ? "AET 120'"
                        : "FT 90'"
                      : live.extraTimePlayed && live.minute > 90
                        ? `${live.minute}' 加时赛`
                        : `${live.minute}'`}
                  </span>
                </div>
                {live.extraTimePlayed && !live.finished && (
                  <div
                    className="mt-1 text-[11px] font-bold tabular-nums"
                    style={{ color: 'var(--accent-amber)' }}
                  >
                    90&apos;+ 加时赛
                  </div>
                )}
                {live.penaltyShootout && (
                  <div
                    className="mt-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-black tabular-nums border"
                    style={{
                      color: 'var(--accent-gold)',
                      borderColor: 'color-mix(in srgb, var(--accent-gold) 50%, transparent)',
                      backgroundColor: 'color-mix(in srgb, var(--accent-gold) 14%, transparent)',
                    }}
                  >
                    点球大战 ({live.penaltyShootout.homePen} - {live.penaltyShootout.awayPen})
                  </div>
                )}
              </div>

              {/* Away */}
              <div className="flex items-center justify-start gap-2 sm:gap-3.5 min-w-0">
                <ClubCrest
                  clubId={liveAwayClub?.id ?? live.fixture.awayClubId ?? liveAwayName}
                  clubName={liveAwayName}
                  primaryColor={liveAwayClub?.primaryColor}
                  secondaryColor={liveAwayClub?.secondaryColor}
                  size={48}
                  className="w-10 h-10 sm:w-12 sm:h-12 drop-shadow-md"
                />
                <div className="text-left min-w-0">
                  <div
                    className="text-sm sm:text-xl font-extrabold tracking-tight truncate"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    {liveAwayName}
                  </div>
                  <div className="text-[11.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    {!live.fixture.isHome ? '客队 · 我方' : '客队'}
                  </div>
                </div>
              </div>
            </div>

            {/* 0' - 45' - 90' (120' ET) Minute Progress Track */}
            <div className="mt-5 max-w-3xl mx-auto">
              <div
                className="relative h-2 rounded-full overflow-hidden"
                style={{ backgroundColor: 'color-mix(in srgb, var(--bg-canvas) 75%, transparent)' }}
              >
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{
                    width: `${Math.min(100, (live.minute / liveTotalMinutes) * 100)}%`,
                    background:
                      'linear-gradient(90deg, var(--accent-emerald), var(--accent-lime))',
                  }}
                />
                {/* Halftime marker */}
                <span
                  aria-hidden="true"
                  className="absolute top-0 bottom-0 w-[2px] -translate-x-1/2"
                  style={{
                    left: `${(45 / liveTotalMinutes) * 100}%`,
                    backgroundColor: 'var(--bg-surface)',
                    opacity: 0.9,
                  }}
                />
                {live.extraTimePlayed && (
                  <span
                    aria-hidden="true"
                    className="absolute top-0 bottom-0 w-[2px] -translate-x-1/2"
                    style={{
                      left: '75%',
                      backgroundColor: 'var(--accent-amber)',
                      opacity: 0.95,
                    }}
                  />
                )}
              </div>
              <div
                className="mt-1.5 flex items-center justify-between text-[11.5px] font-medium tabular-nums"
                style={{ color: 'var(--text-secondary)' }}
              >
                <span>0&apos; 开球</span>
                <span>45&apos; 中场</span>
                {live.extraTimePlayed ? (
                  <>
                    <span>90&apos; 常规</span>
                    <span style={{ color: 'var(--accent-amber)' }}>120&apos; 加时终场</span>
                  </>
                ) : (
                  <span>90&apos; 终场</span>
                )}
              </div>
            </div>
          </div>

          {/* ---- Wave 11 In-Match Tactical Mind Games Telemetry Strip ---- */}
          {liveMindGameHud && !live.pendingPreMatchDilemma && (
            <div
              data-testid="mind-game-status"
              className="relative mx-3 sm:mx-4 mb-3 rounded-xl border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2"
              style={{
                backgroundColor: `color-mix(in srgb, ${liveMindGameColor} 9%, var(--bg-surface))`,
                borderColor: `color-mix(in srgb, ${liveMindGameColor} 36%, var(--border-subtle))`,
              }}
            >
              <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
                <span
                  className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold border shrink-0 whitespace-nowrap"
                  style={{
                    color: 'var(--text-primary)',
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: `color-mix(in srgb, ${liveMindGameColor} 50%, var(--border-subtle))`,
                  }}
                >
                  <Zap className="w-3 h-3 shrink-0" style={{ color: liveMindGameColor }} />
                  {liveMindGameHud.headline}
                </span>
                <span
                  className="text-xs leading-snug min-w-0 break-words"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  {liveMindGameHud.detail}
                </span>
              </div>
              {(liveMindGameHud.feintsSucceeded > 0 || liveMindGameHud.timesReadByOpponent > 0) && (
                <div className="flex items-center gap-1.5 shrink-0 flex-wrap tabular-nums">
                  {liveMindGameHud.feintsSucceeded > 0 && (
                    <span
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold border whitespace-nowrap"
                      style={{
                        color: 'var(--text-primary)',
                        backgroundColor: 'var(--bg-elevated)',
                        borderColor: 'color-mix(in srgb, var(--accent-emerald) 48%, var(--border-subtle))',
                      }}
                    >
                      <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: 'var(--accent-emerald)' }} />
                      反制破局 {liveMindGameHud.feintsSucceeded} 次
                    </span>
                  )}
                  {liveMindGameHud.timesReadByOpponent > 0 && (
                    <span
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold border whitespace-nowrap"
                      style={{
                        color: 'var(--text-primary)',
                        backgroundColor: 'var(--bg-elevated)',
                        borderColor: 'color-mix(in srgb, var(--accent-crimson) 48%, var(--border-subtle))',
                      }}
                    >
                      <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: 'var(--accent-crimson)' }} />
                      被识破 {liveMindGameHud.timesReadByOpponent} 次
                    </span>
                  )}
                </div>
              )}
            </div>
          )}

          {/* ---- Pre-Match Medical Injection Dilemma ---- */}
          {live.pendingPreMatchDilemma && (
            <div
              className="mx-4 mb-4 rounded-xl border p-4"
              style={{
                backgroundColor: 'color-mix(in srgb, var(--accent-crimson) 8%, var(--bg-elevated))',
                borderColor: 'color-mix(in srgb, var(--accent-crimson) 42%, transparent)',
              }}
            >
              <div className="flex items-start justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-2">
                  <div
                    className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
                    style={{
                      backgroundColor: 'color-mix(in srgb, var(--accent-crimson) 18%, transparent)',
                      color: 'var(--accent-crimson)',
                    }}
                  >
                    <Stethoscope className="w-4 h-4" />
                  </div>
                  <div>
                    <h3
                      className="text-sm font-extrabold"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      赛前队医紧急诊断 · {live.pendingPreMatchDilemma.injuryName}
                    </h3>
                    <p className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                      {live.pendingPreMatchDilemma.isRehabWindow
                        ? '处于伤愈复出脆弱观察期，高强度对抗易诱发旧伤复发。'
                        : '带伤出战关键战将面临高额医学风险，请慎重抉择。'}
                    </p>
                  </div>
                </div>
                <span
                  className="px-2 py-0.5 rounded-full text-[11px] font-bold border"
                  style={{
                    color: 'var(--accent-amber)',
                    borderColor: 'color-mix(in srgb, var(--accent-amber) 40%, transparent)',
                    backgroundColor: 'color-mix(in srgb, var(--accent-amber) 12%, transparent)',
                  }}
                >
                  赛前抉择
                </span>
              </div>

              <p
                className="mt-3 rounded-lg border px-3 py-2 text-xs leading-relaxed"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)',
                }}
              >
                “{live.pendingPreMatchDilemma.doctorAdvice}”
              </p>

              <div className="mt-3 grid grid-cols-1 md:grid-cols-3 gap-2.5">
                {live.pendingPreMatchDilemma.options.map((opt, idx) => {
                  const isInject = opt.id === 'inject';
                  const isRest = opt.id === 'rest';
                  const borderAccent = isInject
                    ? 'var(--accent-crimson)'
                    : isRest
                      ? 'var(--accent-emerald)'
                      : 'var(--accent-sky)';
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => decidePreMatchMedical(opt.id)}
                      className="text-left rounded-xl border p-3 transition-all cursor-pointer hover:-translate-y-0.5 flex flex-col gap-2"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: `color-mix(in srgb, ${borderAccent} 40%, transparent)`,
                      }}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span
                          className="text-xs font-bold leading-snug"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          <kbd
                            className="mr-1.5 px-1.5 py-0.5 rounded text-[11px] font-mono border align-middle"
                            style={{
                              borderColor: 'var(--border-strong)',
                              backgroundColor: 'var(--bg-elevated)',
                              color: 'var(--text-muted)',
                            }}
                          >
                            {idx + 1}
                          </kbd>
                          {opt.label}
                        </span>
                        <QualitativeBadge odds={opt.oddsLabel} size="sm" />
                      </div>
                      <p
                        className="text-[11.5px] leading-relaxed flex-1"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        {opt.description}
                      </p>
                      <div
                        className="text-[11.5px] font-medium flex items-center gap-1 pt-1.5 border-t"
                        style={{
                          color: isInject ? 'var(--accent-crimson)' : 'var(--text-muted)',
                          borderColor: 'var(--border-subtle)',
                        }}
                      >
                        {isInject ? (
                          <Syringe className="w-3 h-3 shrink-0" />
                        ) : (
                          <ShieldAlert className="w-3 h-3 shrink-0" />
                        )}
                        {opt.riskText}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* ---- Key Moment 3-4 Option Tactical Decision Card ---- */}
          {live.pendingMoment && (
            <div
              className="relative glass-hud animate-stage-in mx-3 sm:mx-4 mb-4 rounded-2xl p-4 sm:p-5"
              style={{
                borderColor: 'color-mix(in srgb, var(--accent-gold) 52%, var(--glass-border))',
              }}
            >
              <div className="flex items-center justify-between gap-2 flex-wrap mb-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className="font-display inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-sm font-bold tabular-nums shrink-0"
                    style={{
                      backgroundColor: 'var(--accent-gold)',
                      color: '#161102',
                    }}
                  >
                    <Zap className="w-3.5 h-3.5" />
                    {live.pendingMoment.minute}&apos;
                  </span>
                  <h3
                    className="text-sm sm:text-base font-extrabold break-words"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    {live.pendingMoment.title}
                  </h3>
                </div>
                <span
                  className="text-[11.5px] font-bold tracking-wider uppercase"
                  style={{ color: 'var(--accent-gold)' }}
                >
                  赛中战术拍板
                </span>
              </div>

              <p
                className="text-xs sm:text-[13.5px] leading-relaxed mb-3.5"
                style={{ color: 'var(--text-primary)' }}
              >
                {live.pendingMoment.situation}
              </p>

              {live.pendingMoment.contextClues && live.pendingMoment.contextClues.length > 0 && (
                <div className="mb-4 space-y-2 min-w-0">
                  <div
                    className="text-[11.5px] font-bold tracking-wider uppercase"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    赛场战术线索
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {live.pendingMoment.contextClues.map((clue) => {
                      const clueColor =
                        safeGet(TACTICAL_CLUE_TONE_COLOR, clue.tone) ?? 'var(--accent-sky)';
                      return (
                        <div
                          key={clue.id}
                          className="inline-flex items-start gap-2 rounded-lg px-2.5 py-1.5 text-[11.5px] leading-snug max-w-full min-w-0"
                          style={{
                            backgroundColor: `color-mix(in srgb, ${clueColor} 11%, var(--bg-surface))`,
                            borderLeft: `2px solid ${clueColor}`,
                          }}
                        >
                          <span
                            className="shrink-0 font-bold whitespace-nowrap"
                            style={{ color: clueColor }}
                          >
                            {clue.tag}
                          </span>
                          <span
                            className="min-w-0 break-words"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            {clue.text}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div
                className={`grid grid-cols-1 gap-2.5 ${
                  live.pendingMoment.choices.length >= 4
                    ? 'sm:grid-cols-2'
                    : 'sm:grid-cols-3'
                }`}
              >
                {live.pendingMoment.choices.map((choice, idx) => {
                  const isStage3 = choice.signatureTraitStage === 3;
                  const isStage2 = choice.signatureTraitStage === 2;
                  const hasSignature = isStage2 || isStage3;
                  const sigColor = isStage3 ? 'var(--accent-gold)' : 'var(--accent-amber)';
                  const hasMindGameTag =
                    typeof choice.mindGameTag === 'string' && choice.mindGameTag.trim().length > 0;
                  const mindGameColor =
                    (choice.mindGameTone
                      ? safeGet(TACTICAL_CLUE_TONE_COLOR, choice.mindGameTone)
                      : undefined) ??
                    (choice.isCounterFeint ? 'var(--accent-emerald)' : 'var(--accent-sky)');
                  return (
                    <button
                      key={choice.id}
                      type="button"
                      onClick={() => makeLiveMatchChoice(choice.id)}
                      className="group text-left rounded-xl border p-3.5 transition-all cursor-pointer flex flex-col gap-2 hover:-translate-y-0.5 active:translate-y-0"
                      style={{
                        backgroundColor: hasSignature
                          ? `color-mix(in srgb, ${sigColor} 11%, var(--bg-surface))`
                          : choice.isCounterFeint
                            ? 'color-mix(in srgb, var(--accent-emerald) 7%, var(--bg-surface))'
                            : 'color-mix(in srgb, var(--bg-surface) 90%, transparent)',
                        borderColor: hasSignature
                          ? sigColor
                          : choice.isCounterFeint
                            ? 'color-mix(in srgb, var(--accent-emerald) 48%, var(--border-strong))'
                            : 'var(--border-strong)',
                        boxShadow: hasSignature
                          ? `0 0 0 1px color-mix(in srgb, ${sigColor} 35%, transparent), 0 8px 20px color-mix(in srgb, ${sigColor} 16%, transparent)`
                          : undefined,
                      }}
                    >
                      {(hasSignature || hasMindGameTag) && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {hasSignature && (
                            <span
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-black tracking-wide"
                              style={{
                                backgroundColor: sigColor,
                                color: '#1b1404',
                              }}
                            >
                              <Sparkles className="w-3 h-3" />
                              {isStage3 ? '化境专属' : '招牌专属'}
                              {choice.signatureTraitName ? ` · ${choice.signatureTraitName}` : ''}
                            </span>
                          )}
                          {hasMindGameTag && (
                            <span
                              data-testid="choice-mind-game-tag"
                              className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-bold border"
                              style={{
                                color: 'var(--text-primary)',
                                backgroundColor: 'var(--bg-surface)',
                                borderColor: `color-mix(in srgb, ${mindGameColor} 52%, var(--border-subtle))`,
                              }}
                            >
                              <span
                                className="w-1.5 h-1.5 rounded-full shrink-0"
                                style={{ backgroundColor: mindGameColor }}
                              />
                              {choice.mindGameTag}
                            </span>
                          )}
                        </div>
                      )}
                      <div className="flex items-start justify-between gap-2">
                        <span
                          className="text-[13px] font-bold group-hover:underline"
                          style={{ color: hasSignature ? sigColor : 'var(--text-primary)' }}
                        >
                          <kbd
                            className="mr-1.5 px-1.5 py-0.5 rounded text-[11px] font-mono border align-middle"
                            style={{
                              borderColor: 'var(--border-strong)',
                              backgroundColor: 'var(--bg-elevated)',
                              color: 'var(--text-muted)',
                            }}
                          >
                            {idx + 1}
                          </kbd>
                          {choice.label}
                        </span>
                        <QualitativeBadge odds={choice.oddsLabel} size="sm" />
                      </div>

                      <p
                        className="text-xs leading-relaxed flex-1"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        {choice.description}
                      </p>

                      <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
                        <span
                          className="px-2 py-0.5 rounded text-[11.5px] font-semibold"
                          style={{
                            color: 'var(--accent-sky)',
                            backgroundColor: 'color-mix(in srgb, var(--accent-sky) 13%, transparent)',
                          }}
                        >
                          {choice.styleTag}
                        </span>
                        <span
                          className="px-2 py-0.5 rounded text-[11.5px] font-medium"
                          style={{
                            color: 'var(--text-secondary)',
                            backgroundColor: 'var(--bg-elevated)',
                          }}
                        >
                          核心能力：{choice.statHint}
                        </span>
                      </div>

                      {choice.riskWarning && (
                        <div
                          className="text-[11.5px] flex items-center gap-1 font-medium"
                          style={{ color: 'var(--accent-amber)' }}
                        >
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          {choice.riskWarning}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* ---- Full-Time Stats Summary Panel ---- */}
          {live.finished && (
            <div
              className="relative glass-hud animate-stage-in mx-3 sm:mx-4 mb-4 rounded-2xl p-4 sm:p-5 flex flex-col gap-4"
              style={{
                borderColor: 'color-mix(in srgb, var(--accent-emerald) 40%, var(--glass-border))',
              }}
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <Trophy
                    className="w-5 h-5"
                    style={{ color: getRatingColor(live.playerStats.rating) }}
                  />
                  <div>
                    <h3
                      className="text-sm sm:text-base font-extrabold"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      终场哨响 · 个人技术统计
                    </h3>
                    <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                      {live.playerStats.minutes}&apos; 出场
                      {live.playerStats.started ? '（首发）' : '（替补登场）'}
                      {live.playerStats.playedWithInjection ? ' · 封闭出战' : ''}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <div className="text-right pr-2 border-r" style={{ borderColor: 'var(--border-subtle)' }}>
                    <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                      赛后评分
                    </div>
                    <div
                      className="font-display text-3xl font-bold tabular-nums leading-none"
                      style={{ color: getRatingColor(live.playerStats.rating) }}
                    >
                      {live.playerStats.rating.toFixed(1)}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setIsAutoPlaying(false);
                        finishLiveMatch();
                      }}
                      className="cta-stadium px-4 py-2.5 rounded-xl text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      结束并返回日程
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsAutoPlaying(false);
                        finishLiveMatch();
                        smartAdvanceWeeks();
                      }}
                      className="px-3.5 py-2.5 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer border transition-colors hover:opacity-90"
                      style={{
                        backgroundColor: 'color-mix(in srgb, var(--accent-emerald) 14%, var(--bg-surface))',
                        borderColor: 'color-mix(in srgb, var(--accent-emerald) 45%, transparent)',
                        color: 'var(--accent-emerald)',
                      }}
                    >
                      结束并继续智能推进
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>

              <div
                className="grid grid-cols-3 sm:grid-cols-6 gap-x-2 gap-y-3 rounded-xl px-3 py-3"
                style={{ backgroundColor: 'color-mix(in srgb, var(--bg-canvas) 45%, transparent)' }}
              >
                {[
                  { label: '出场分钟', value: `${live.playerStats.minutes}'` },
                  { label: '进球', value: String(live.playerStats.goals), accent: live.playerStats.goals > 0 ? 'var(--accent-emerald)' : undefined },
                  { label: '助攻', value: String(live.playerStats.assists), accent: live.playerStats.assists > 0 ? 'var(--accent-sky)' : undefined },
                  { label: 'xG', value: live.playerStats.xg.toFixed(2) },
                  { label: 'xA', value: live.playerStats.xa.toFixed(2) },
                  { label: '关键传球', value: String(live.playerStats.keyPasses) },
                  { label: '成功过人', value: String(live.playerStats.dribbles) },
                  { label: '抢断', value: String(live.playerStats.tackles) },
                  { label: '扑救', value: String(live.playerStats.saves) },
                  { label: '黄 / 红牌', value: `${live.playerStats.yellowCards} / ${live.playerStats.redCard ? 1 : 0}` },
                  { label: '体能消耗', value: `-${Math.round(live.playerStats.fatigueCost)}`, accent: 'var(--accent-amber)' },
                  { label: '出战方式', value: live.playerStats.playedWithInjection ? '打封闭' : '常规' },
                ].map((stat) => (
                  <div key={stat.label} className="text-center min-w-0">
                    <div className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                      {stat.label}
                    </div>
                    <div
                      className="mt-0.5 font-display text-lg font-bold tabular-nums leading-tight"
                      style={{ color: stat.accent ?? 'var(--text-primary)' }}
                    >
                      {stat.value}
                    </div>
                  </div>
                ))}
              </div>

              {liveTacticalDebrief && (
                <div
                  className="rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-start gap-2 sm:gap-3 min-w-0"
                  style={{
                    backgroundColor: 'color-mix(in srgb, var(--accent-sky) 13%, var(--bg-surface))',
                    borderLeft: '3px solid var(--accent-sky)',
                  }}
                >
                  <span
                    className="shrink-0 self-start rounded px-2 py-0.5 text-[11.5px] font-black whitespace-nowrap"
                    style={{
                      backgroundColor: 'color-mix(in srgb, var(--accent-sky) 22%, transparent)',
                      color: 'var(--accent-sky)',
                    }}
                  >
                    赛后战术复盘
                  </span>
                  <p
                    className="min-w-0 flex-1 text-xs sm:text-[13px] font-medium leading-relaxed break-words"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    {liveTacticalDebrief}
                  </p>
                </div>
              )}

              {live.postMatchMedicalNote && (
                <div
                  className="rounded-xl px-4 py-3 flex items-start gap-2.5 text-xs sm:text-[13px]"
                  style={{
                    backgroundColor: 'color-mix(in srgb, var(--accent-crimson) 12%, var(--bg-surface))',
                    borderLeft: '3px solid var(--accent-crimson)',
                  }}
                >
                  <Stethoscope className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--accent-crimson)' }} />
                  <div className="space-y-0.5 min-w-0">
                    <div className="font-bold text-[11.5px]" style={{ color: 'var(--accent-crimson)' }}>
                      赛后队医复查结论
                    </div>
                    <p className="leading-relaxed break-words" style={{ color: 'var(--text-primary)' }}>
                      {live.postMatchMedicalNote}
                    </p>
                  </div>
                </div>
              )}

              {live.decisionOutcomes.length > 0 && (
                <div
                  className="rounded-xl px-4 py-2.5 text-xs"
                  style={{
                    backgroundColor: 'color-mix(in srgb, var(--bg-canvas) 45%, transparent)',
                    borderLeft: '3px solid var(--accent-gold)',
                  }}
                >
                  <div
                    className="font-bold mb-1.5 text-[11.5px] tracking-wider uppercase"
                    style={{ color: 'var(--accent-gold)' }}
                  >
                    关键时刻复盘
                  </div>
                  <ul className="space-y-1">
                    {live.decisionOutcomes.map((line, i) => (
                      <li key={i} className="leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                        • {line}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {/* ---- Live Commentary Controls & Stream ---- */}
          <div
            className="relative border-t px-3.5 sm:px-5 py-3.5 flex flex-col gap-3"
            style={{ borderColor: 'var(--glass-border)' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  disabled={!canStepLive}
                  onClick={() => setIsAutoPlaying((p) => !p)}
                  className={`${
                    isAutoPlaying || live.finished ? 'border' : 'cta-stadium'
                  } px-3.5 py-1.5 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed transition-colors`}
                  style={
                    isAutoPlaying
                      ? {
                          backgroundColor: 'color-mix(in srgb, var(--accent-amber) 18%, transparent)',
                          borderColor: 'var(--accent-amber)',
                          color: 'var(--accent-amber)',
                        }
                      : live.finished
                        ? {
                            backgroundColor: 'var(--bg-elevated)',
                            borderColor: 'var(--border-strong)',
                            color: 'var(--text-secondary)',
                          }
                        : undefined
                  }
                >
                  {isAutoPlaying ? (
                    <>
                      <Pause className="w-3.5 h-3.5" />
                      暂停播放
                    </>
                  ) : (
                    <>
                      <Play className="w-3.5 h-3.5" />
                      自动播放
                    </>
                  )}
                </button>

                <div
                  className="inline-flex rounded-lg border overflow-hidden"
                  style={{
                    borderColor: 'var(--border-subtle)',
                    backgroundColor: 'var(--bg-elevated)',
                  }}
                >
                  {([1, 2] as const).map((spd) => (
                    <button
                      key={spd}
                      type="button"
                      onClick={() => setPlaySpeed(spd)}
                      className="px-2.5 py-1.5 text-[11.5px] font-bold tabular-nums cursor-pointer transition-colors"
                      style={{
                        backgroundColor:
                          playSpeed === spd ? 'var(--bg-hover)' : 'transparent',
                        color:
                          playSpeed === spd
                            ? 'var(--text-primary)'
                            : 'var(--text-muted)',
                      }}
                    >
                      {spd}x
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  disabled={!canStepLive}
                  onClick={() => stepLiveMatch()}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 border cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <SkipForward className="w-3.5 h-3.5" />
                  手动下一步
                </button>

                <button
                  type="button"
                  disabled={live.finished || !!live.pendingPreMatchDilemma}
                  onClick={() => {
                    setIsAutoPlaying(false);
                    skipLiveMatch();
                  }}
                  className="px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1 border cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed transition-colors hover:opacity-90"
                  style={{
                    backgroundColor: 'color-mix(in srgb, var(--bg-elevated) 85%, transparent)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <FastForward className="w-3.5 h-3.5" />
                  一键跳过
                </button>
              </div>

              <button
                type="button"
                onClick={() => setKeyOnlyEvents((prev) => !prev)}
                className="px-2.5 py-1.5 rounded-lg text-[11.5px] font-semibold inline-flex items-center gap-1.5 border cursor-pointer transition-colors"
                style={{
                  backgroundColor: keyOnlyEvents
                    ? 'color-mix(in srgb, var(--accent-gold) 15%, transparent)'
                    : 'var(--bg-elevated)',
                  borderColor: keyOnlyEvents
                    ? 'color-mix(in srgb, var(--accent-gold) 42%, transparent)'
                    : 'var(--border-subtle)',
                  color: keyOnlyEvents
                    ? 'var(--accent-gold)'
                    : 'var(--text-secondary)',
                }}
              >
                <Filter className="w-3 h-3" />
                {keyOnlyEvents ? '仅看重点' : '全部解说'}
              </button>
            </div>

            <div
              ref={commentaryScrollRef}
              className="max-h-72 overflow-y-auto rounded-xl border divide-y"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              {displayedEvents.length === 0 ? (
                <div
                  className="py-6 text-center text-xs"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {keyOnlyEvents
                    ? '暂未出现重点事件，切换「全部解说」查看实时战况。'
                    : '点击「自动播放」或「手动下一步」开启本场直播。'}
                </div>
              ) : (
                displayedEvents.map((ev, idx) => {
                  const accent = getEventAccent(ev);
                  return (
                    <div
                      key={`${ev.minute}-${idx}`}
                      className="px-3 py-2 flex items-start gap-2.5 text-xs"
                      style={{
                        borderColor: 'var(--border-subtle)',
                        backgroundColor: ev.isKey
                          ? `color-mix(in srgb, ${accent} 8%, transparent)`
                          : 'transparent',
                        borderLeft: ev.isKey ? `2px solid ${accent}` : '2px solid transparent',
                      }}
                    >
                      <span
                        className="font-display w-9 shrink-0 text-sm font-bold tabular-nums text-right leading-5"
                        style={{ color: ev.isKey ? accent : 'var(--text-muted)' }}
                      >
                        {ev.minute}&apos;
                      </span>
                      <span
                        className="shrink-0 px-1.5 py-0.5 rounded text-[11px] font-bold"
                        style={{
                          color: accent,
                          backgroundColor: `color-mix(in srgb, ${accent} 14%, transparent)`,
                        }}
                      >
                        {getEventLabel(ev)}
                      </span>
                      <span
                        className="flex-1 leading-relaxed min-w-0 break-words"
                        style={{
                          color: ev.isKey
                            ? 'var(--text-primary)'
                            : 'var(--text-secondary)',
                          fontWeight: ev.isKey ? 600 : 400,
                        }}
                      >
                        {ev.text}
                      </span>
                      <span
                        className="shrink-0 font-display text-xs font-bold tabular-nums hidden sm:inline"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {ev.scoreSnapshot}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </section>
      )}

      {/* ====================================================================
          1.5 LOAN BUYOUT S-TIER DECISION CARD (Pinned Top when active)
      ==================================================================== */}
      {pendingLoanBuyout && (
        <section
          aria-label="租借买断 S 级抉择"
          className="glass-hud animate-stage-in rounded-2xl p-4 sm:p-5 space-y-4"
          style={
            {
              '--club-glow-primary': '#f4c868',
              '--club-glow-secondary': '#2dd48f',
              borderColor: 'color-mix(in srgb, var(--accent-gold) 65%, var(--glass-border))',
            } as React.CSSProperties
          }
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className="px-2.5 py-0.5 rounded-full text-[11px] font-black"
                  style={{ backgroundColor: 'var(--accent-gold)', color: '#1b1404' }}
                >
                  S 级抉择 · {pendingLoanBuyout.isMandatory ? '强制买断条款触发' : '租借买断选项激活'}
                </span>
                <span className="text-xs font-semibold tabular-nums" style={{ color: 'var(--text-muted)' }}>
                  {formatSeasonLabel(pendingLoanBuyout.season)} 赛季
                </span>
              </div>
              <h3 className="text-base sm:text-lg font-black break-words" style={{ color: 'var(--text-primary)' }}>
                {pendingLoanBuyout.borrowerClubName} 正式启动买断协议
              </h3>
              <p className="text-xs leading-relaxed break-words" style={{ color: 'var(--text-secondary)' }}>
                {pendingLoanBuyout.reasonText}
              </p>
            </div>
            <div className="text-right shrink-0">
              <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>买断费用</div>
              <div className="font-display text-2xl font-bold tabular-nums" style={{ color: 'var(--accent-gold)' }}>
                {formatMoney(pendingLoanBuyout.buyoutFee)}
              </div>
              <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                原母队：{pendingLoanBuyout.parentClubName}
              </div>
            </div>
          </div>

          <div
            className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-xl px-3.5 py-3 text-xs tabular-nums"
            style={{ backgroundColor: 'color-mix(in srgb, var(--bg-canvas) 45%, transparent)' }}
          >
            <div>
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>正式税后周薪</div>
              <div className="font-black mt-0.5" style={{ color: 'var(--accent-emerald)' }}>
                {formatWage(pendingLoanBuyout.proposedTerms.weeklyWageNet)}
              </div>
            </div>
            <div>
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>税前周薪</div>
              <div className="font-bold mt-0.5" style={{ color: 'var(--text-primary)' }}>
                {formatWage(pendingLoanBuyout.proposedTerms.weeklyWageGross)}
              </div>
            </div>
            <div>
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>合同年限</div>
              <div className="font-bold mt-0.5" style={{ color: 'var(--text-primary)' }}>
                {pendingLoanBuyout.proposedTerms.years} 年（至 {pendingLoanBuyout.proposedTerms.endSeason}）
              </div>
            </div>
            <div>
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>承诺地位</div>
              <div className="font-bold mt-0.5" style={{ color: 'var(--accent-gold)' }}>
                {safeGet(SQUAD_STATUS_META, pendingLoanBuyout.proposedTerms.squadStatus)?.label ?? pendingLoanBuyout.proposedTerms.squadStatus}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={() => respondLoanBuyout(true)}
              className="flex-1 min-w-[180px] py-2.5 px-4 rounded-xl text-xs sm:text-sm font-black cursor-pointer transition-opacity hover:opacity-90"
              style={{ backgroundColor: 'var(--accent-gold)', color: '#1b1404' }}
            >
              接受买断正式加盟 {pendingLoanBuyout.borrowerClubName}
            </button>
            <button
              type="button"
              onClick={() => respondLoanBuyout(false)}
              className="flex-1 min-w-[180px] py-2.5 px-4 rounded-xl text-xs sm:text-sm font-bold border cursor-pointer transition-colors"
              style={{
                borderColor: 'var(--border-strong)',
                backgroundColor: 'var(--bg-elevated)',
                color: 'var(--text-primary)',
              }}
            >
              拒绝买断返回母队 {pendingLoanBuyout.parentClubName}
            </button>
          </div>
        </section>
      )}

      {/* ====================================================================
          2. PENDING ACTION GUIDANCE BANNERS
      ==================================================================== */}
      {game.player.retired && (
        <div
          className="rounded-xl border px-4 py-3 flex items-center justify-between gap-3 flex-wrap"
          style={{
            backgroundColor: 'color-mix(in srgb, var(--accent-gold) 10%, var(--bg-surface))',
            borderColor: 'color-mix(in srgb, var(--accent-gold) 40%, transparent)',
          }}
        >
          <span className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
            你的球员已正式退役，本局日程推进已锁定。前往荣誉档案回顾传奇生涯吧！
          </span>
          <button
            type="button"
            onClick={() => setActiveTab('archive')}
            className="px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer"
            style={{ backgroundColor: 'var(--accent-gold)', color: '#09110c' }}
          >
            查看传奇档案
          </button>
        </div>
      )}

      {!live && game.pendingSeasonSummary && (
        <div
          className="rounded-xl border px-4 py-3 flex items-center justify-between gap-3 flex-wrap"
          style={{
            backgroundColor: 'color-mix(in srgb, var(--accent-gold) 12%, var(--bg-surface))',
            borderColor: 'color-mix(in srgb, var(--accent-gold) 45%, transparent)',
          }}
        >
          <div className="flex items-center gap-2 text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
            <Trophy className="w-4 h-4 shrink-0" style={{ color: 'var(--accent-gold)' }} />
            <span>
              {formatSeasonLabel(game.pendingSeasonSummary.season)} 赛季总结已生成，请先审阅并确认开启新赛季。
            </span>
          </div>
          <span className="text-[11px] font-medium" style={{ color: 'var(--accent-gold)' }}>
            待确认弹窗
          </span>
        </div>
      )}

      {!live && !game.pendingSeasonSummary && game.pendingEvent && (
        <div
          className="rounded-xl border px-4 py-3 flex items-center justify-between gap-3 flex-wrap"
          style={{
            backgroundColor: 'color-mix(in srgb, var(--accent-emerald) 10%, var(--bg-surface))',
            borderColor: 'color-mix(in srgb, var(--accent-emerald) 42%, transparent)',
          }}
        >
          <div className="flex items-center gap-2 text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
            <Sparkles className="w-4 h-4 shrink-0" style={{ color: 'var(--accent-emerald)' }} />
            <span>当前存在待处理剧情事件：「{game.pendingEvent.title}」，拍板后方可继续推进日程。</span>
          </div>
          <span className="text-[11px] font-medium" style={{ color: 'var(--accent-emerald)' }}>
            请先完成事件抉择
          </span>
        </div>
      )}

      {/* ====================================================================
          2.5 CURRENT CAREER SITUATION CARD (Top 3 Dynamic Objectives)
      ==================================================================== */}
      {!live && topSituationGoals.length > 0 && (
        <section
          aria-label="当前职业处境"
          className="rounded-2xl border px-4 py-3.5 space-y-2.5"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5" style={{ color: 'var(--accent-gold)' }} />
              <h3
                className="text-xs font-extrabold tracking-wider uppercase"
                style={{ color: 'var(--text-secondary)' }}
              >
                当前职业处境
              </h3>
            </div>
            <span className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
              动态提炼核心目标（{topSituationGoals.length}/3）
            </span>
          </div>
          <div className={`grid ${situationGridClass} gap-2.5`}>
            {topSituationGoals.map((goal) => (
              <div
                key={goal.id}
                className="rounded-xl px-3.5 py-2.5 flex flex-col justify-between gap-2 min-w-0"
                style={{
                  backgroundColor: `color-mix(in srgb, ${goal.accent} 7%, var(--bg-elevated))`,
                  borderLeft: `3px solid ${goal.accent}`,
                }}
              >
                <div className="space-y-1 min-w-0">
                  <span
                    className="inline-block px-2 py-0.5 rounded text-[11px] font-bold"
                    style={{
                      color: goal.accent,
                      backgroundColor: `color-mix(in srgb, ${goal.accent} 14%, transparent)`,
                    }}
                  >
                    {goal.tag}
                  </span>
                  <p className="text-xs sm:text-[13px] leading-snug break-words" style={{ color: 'var(--text-primary)' }}>
                    {goal.text}
                  </p>
                </div>
                {goal.onAction && goal.actionLabel && (
                  <button
                    type="button"
                    onClick={goal.onAction}
                    className="self-start text-xs font-bold inline-flex items-center gap-0.5 cursor-pointer hover:underline"
                    style={{ color: goal.accent }}
                  >
                    {goal.actionLabel}
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* ====================================================================
          3. COMMAND CENTER & NEXT MATCH SPOTLIGHT (Zero-filler core)
      ==================================================================== */}
      <section
        className="glass-hud animate-stage-in rounded-2xl p-4 sm:p-5 flex flex-col gap-3.5"
        style={
          {
            '--club-glow-primary': safeHexColor(playerClub?.primaryColor, '#2dd48f'),
            '--club-glow-secondary': safeHexColor(
              nextOppClub?.primaryColor ?? playerClub?.secondaryColor,
              '#5593ff',
            ),
          } as React.CSSProperties
        }
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3.5">
          {/* Date & Club Info */}
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="w-11 h-11 rounded-xl border flex items-center justify-center shrink-0"
              style={{
                backgroundColor: 'color-mix(in srgb, var(--accent-lime) 14%, transparent)',
                borderColor: 'color-mix(in srgb, var(--accent-lime) 32%, transparent)',
                color: 'var(--accent-lime)',
              }}
            >
              <Calendar className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2
                  className="font-display text-lg sm:text-xl font-bold tracking-tight leading-tight"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {formatSeasonLabel(game.season)} 赛季 · 第 {game.week} 周
                </h2>
                <span
                  className="text-xs font-semibold"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  {weekToCalendarLabel(game.season, game.week)}
                </span>
                {(inSummer || inWinter) && (
                  <span
                    className="px-2 py-0.5 rounded-full text-[11px] font-bold border"
                    style={{
                      color: 'var(--accent-sky)',
                      backgroundColor: 'color-mix(in srgb, var(--accent-sky) 13%, transparent)',
                      borderColor: 'color-mix(in srgb, var(--accent-sky) 36%, transparent)',
                    }}
                  >
                    {inSummer ? '夏窗开启中' : '冬窗开启中'}
                  </span>
                )}
              </div>
              <p className="text-xs truncate mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                {isFreeAgent
                  ? '自由球员 · 待签约求职期'
                  : playerClub?.name ?? '当前俱乐部'}{' '}
                · 已启用 {activeAutoStopCount} 项自动暂停规则
              </p>
            </div>
          </div>

          {/* Primary & Secondary Advance Buttons */}
          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2 w-full lg:w-auto shrink-0">
            <button
              type="button"
              disabled={isBlockedForAdvance}
              onClick={() => smartAdvanceWeeks()}
              className="cta-stadium w-full sm:w-auto px-5 py-2.5 rounded-xl text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <FastForward className="w-4 h-4 shrink-0" />
              智能推进至下一决策点
            </button>

            <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 w-full sm:w-auto">
              <button
                type="button"
                disabled={isBlockedForAdvance}
                onClick={() => advanceWeek()}
                className="w-full sm:w-auto px-3.5 py-2.5 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1 whitespace-nowrap border cursor-pointer transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
                style={{
                  backgroundColor: 'color-mix(in srgb, var(--bg-surface) 82%, transparent)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-primary)',
                }}
              >
                <Play className="w-3.5 h-3.5 shrink-0" />
                推进 1 周
              </button>

              <button
                type="button"
                onClick={() => setAutoStopOpen((v) => !v)}
                aria-expanded={autoStopOpen}
                className="w-full sm:w-auto px-3 py-2.5 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap border cursor-pointer transition-colors"
                style={{
                  backgroundColor: autoStopOpen
                    ? 'var(--bg-hover)'
                    : 'color-mix(in srgb, var(--bg-surface) 68%, transparent)',
                  borderColor: autoStopOpen ? 'var(--border-strong)' : 'var(--border-subtle)',
                  color: 'var(--text-secondary)',
                }}
              >
                <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
                <span>暂停规则</span>
                {autoStopOpen ? (
                  <ChevronUp className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                )}
              </button>
            </div>
          </div>
        </div>

        {/* Integrated Next Opponent Spotlight Strip */}
        {!live && nextFixture && (
          <div
            className="rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5 min-w-0"
            style={{
              backgroundColor: 'color-mix(in srgb, var(--bg-canvas) 52%, transparent)',
              borderLeft:
                nextFixture.isKeyMatch || nextFixture.isDerby
                  ? '3px solid var(--accent-gold)'
                  : '3px solid var(--accent-emerald)',
            }}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                className="font-display shrink-0 px-2 py-0.5 rounded text-xs font-bold tabular-nums"
                style={{
                  color: nextFixture.isKeyMatch || nextFixture.isDerby ? 'var(--accent-gold)' : 'var(--accent-emerald)',
                  backgroundColor:
                    nextFixture.isKeyMatch || nextFixture.isDerby
                      ? 'color-mix(in srgb, var(--accent-gold) 15%, transparent)'
                      : 'color-mix(in srgb, var(--accent-emerald) 14%, transparent)',
                }}
              >
                下一战 · W{nextFixture.week}
              </span>
              <ClubCrest
                clubId={nextOppClub?.id ?? nextOppClubId ?? nextFixture.opponentName}
                clubName={nextFixture.opponentName}
                primaryColor={nextOppClub?.primaryColor}
                secondaryColor={nextOppClub?.secondaryColor}
                size={30}
                className="w-[30px] h-[30px]"
              />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span
                    className="text-[11px] font-bold px-1.5 py-0.5 rounded"
                    style={{
                      color: nextFixture.isHome ? 'var(--accent-emerald)' : 'var(--accent-sky)',
                      backgroundColor: nextFixture.isHome
                        ? 'color-mix(in srgb, var(--accent-emerald) 14%, transparent)'
                        : 'color-mix(in srgb, var(--accent-sky) 14%, transparent)',
                    }}
                  >
                    {nextFixture.isHome ? '主场' : '客场'}
                  </span>
                  <span className="text-sm font-extrabold truncate" style={{ color: 'var(--text-primary)' }}>
                    vs {nextFixture.opponentName}
                  </span>
                  {nextFixture.isDerby && (
                    <span
                      className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[11px] font-bold"
                      style={{
                        color: 'var(--accent-crimson)',
                        backgroundColor: 'color-mix(in srgb, var(--accent-crimson) 14%, transparent)',
                      }}
                    >
                      <Flame className="w-3 h-3" />
                      德比
                    </span>
                  )}
                  {nextFixture.isKeyMatch && (
                    <span
                      className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[11px] font-bold"
                      style={{
                        color: 'var(--accent-gold)',
                        backgroundColor: 'color-mix(in srgb, var(--accent-gold) 15%, transparent)',
                      }}
                    >
                      <Zap className="w-3 h-3" />
                      关键战
                    </span>
                  )}
                </div>
                <div className="text-[11.5px] truncate" style={{ color: 'var(--text-muted)' }}>
                  {nextFixture.competitionName} · {nextFixture.roundName}
                  {nextFixture.keyMatchReason ? ` · ${nextFixture.keyMatchReason}` : ''}
                </div>
              </div>
            </div>
            <div
              className="hidden sm:flex items-center gap-1 shrink-0 text-[11.5px] font-medium"
              style={{ color: 'var(--text-muted)' }}
              title={`比赛重要度 ${nextFixture.importance}/5`}
            >
              <span>焦点度</span>
              <div className="flex items-center gap-0.5">
                {[1, 2, 3, 4, 5].map((lvl) => (
                  <span
                    key={lvl}
                    className="w-1.5 h-3 rounded-xs"
                    style={{
                      backgroundColor:
                        lvl <= nextFixture.importance
                          ? nextFixture.isKeyMatch || nextFixture.isDerby
                            ? 'var(--accent-gold)'
                            : 'var(--accent-emerald)'
                          : 'var(--border-subtle)',
                    }}
                  />
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Non-renewal Active Negotiation Advance Warning */}
        {hasNonRenewalNegotiation && game.activeNegotiation && (
          <div
            className="rounded-xl px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
            style={{
              backgroundColor: 'color-mix(in srgb, var(--accent-amber) 12%, var(--bg-surface))',
              borderLeft: '3px solid var(--accent-amber)',
              color: 'var(--accent-amber)',
            }}
          >
            <span className="inline-flex items-center gap-1.5 font-semibold min-w-0">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span className="break-words">
                存在进行中谈判（{game.activeNegotiation.clubName}），推进跨周可能导致源报价过期或转会窗关闭
              </span>
            </span>
            <button
              type="button"
              onClick={() => setActiveTab('contract')}
              className="px-2.5 py-1 rounded-md text-[11.5px] font-bold cursor-pointer shrink-0"
              style={{
                backgroundColor: 'color-mix(in srgb, var(--accent-amber) 20%, transparent)',
                color: 'var(--accent-amber)',
              }}
            >
              前往谈判
            </button>
          </div>
        )}

        {/* 3 Pacing Preset Pills */}
        <div
          className="pt-2.5 border-t flex flex-wrap items-center justify-between gap-2"
          style={{ borderColor: 'var(--glass-border)' }}
        >
          <span className="text-[11.5px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
            推进节奏预设：
          </span>
          <div
            className="inline-flex rounded-xl border p-0.5 gap-0.5"
            style={{
              backgroundColor: 'color-mix(in srgb, var(--bg-surface) 75%, transparent)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            {PACING_PRESETS.map((preset) => {
              const active = activePreset === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  title={preset.desc}
                  onClick={() => setPacingPreset(preset.id)}
                  className="px-3 py-1 rounded-lg text-xs font-bold cursor-pointer transition-colors"
                  style={{
                    backgroundColor: active ? 'var(--accent-emerald)' : 'transparent',
                    color: active ? '#09110c' : 'var(--text-secondary)',
                  }}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Collapsible Auto-Stop Settings Panel */}
        {autoStopOpen && (
          <div
            className="pt-3 border-t space-y-3"
            style={{ borderColor: 'var(--glass-border)' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl px-3.5 py-2.5" style={{ backgroundColor: 'color-mix(in srgb, var(--bg-surface) 78%, transparent)' }}>
              <div>
                <div className="text-xs font-bold" style={{ color: 'var(--text-primary)' }}>
                  自动跳过风格
                </div>
                <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                  一键跳过或快进比赛时采用的赛场抉择倾向
                </div>
              </div>
              <div className="inline-flex rounded-lg border p-0.5 gap-0.5" style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}>
                {AUTO_PLAY_STYLES.map((st) => {
                  const active = activePlayStyle === st.id;
                  return (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setAutoPlayStyle(st.id)}
                      className="px-2.5 py-1 rounded-md text-[11.5px] font-bold cursor-pointer transition-colors"
                      style={{
                        backgroundColor: active ? 'var(--accent-sky)' : 'transparent',
                        color: active ? '#04131c' : 'var(--text-secondary)',
                      }}
                    >
                      {st.label}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {AUTO_STOP_ITEMS.map((item) => {
              const enabled = Boolean(game.autoStop[item.key]);
              return (
                <button
                  key={item.key}
                  type="button"
                  role="switch"
                  aria-checked={enabled}
                  onClick={() => updateAutoStop({ [item.key]: !enabled })}
                  className="text-left rounded-xl border px-3 py-2.5 flex items-center justify-between gap-2.5 cursor-pointer transition-colors"
                  style={{
                    backgroundColor: enabled
                      ? 'color-mix(in srgb, var(--accent-emerald) 10%, var(--bg-surface))'
                      : 'color-mix(in srgb, var(--bg-surface) 78%, transparent)',
                    borderColor: enabled
                      ? 'color-mix(in srgb, var(--accent-emerald) 38%, transparent)'
                      : 'var(--border-subtle)',
                  }}
                >
                  <div className="min-w-0">
                    <div
                      className="text-xs font-bold"
                      style={{
                        color: enabled ? 'var(--text-primary)' : 'var(--text-secondary)',
                      }}
                    >
                      {item.label}
                    </div>
                    <div
                      className="text-[11.5px] truncate"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {item.desc}
                    </div>
                  </div>
                  <span
                    className="w-9 h-5 rounded-full relative shrink-0 transition-colors"
                    style={{
                      backgroundColor: enabled
                        ? 'var(--accent-emerald)'
                        : 'var(--bg-hover)',
                      border: `1px solid ${enabled ? 'var(--accent-emerald)' : 'var(--border-strong)'}`,
                    }}
                  >
                    <span
                      className="w-3.5 h-3.5 rounded-full bg-white absolute top-0.5 transition-all"
                      style={{
                        left: enabled ? '18px' : '2px',
                      }}
                    />
                  </span>
                </button>
              );
            })}
            </div>
          </div>
        )}

        {/* Last Advance Notice */}
        {lastAdvanceNotice && (
          <div
            className="rounded-xl px-3.5 py-2.5 flex items-start justify-between gap-3"
            style={{
              backgroundColor: 'color-mix(in srgb, var(--bg-surface) 82%, transparent)',
              borderLeft: `3px solid ${lastStopMeta?.accent ?? 'var(--border-strong)'}`,
            }}
          >
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span
                  className="px-2 py-0.5 rounded-full text-[11.5px] font-bold tabular-nums"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    color: 'var(--text-primary)',
                  }}
                >
                  推进 {lastAdvanceNotice.weeksAdvanced} 周
                </span>
                {lastStopMeta && (
                  <span
                    className="px-2 py-0.5 rounded-full text-[11.5px] font-bold"
                    style={{
                      color: lastStopMeta.accent,
                      backgroundColor: `color-mix(in srgb, ${lastStopMeta.accent} 14%, transparent)`,
                    }}
                  >
                    停止原因：{lastStopMeta.label}
                  </span>
                )}
              </div>
              {lastAdvanceNotice.messages.length > 0 && (
                <div className="space-y-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                  {lastAdvanceNotice.messages.slice(-4).map((msg, idx) => (
                    <div key={idx} className="leading-snug break-words">
                      • {msg}
                    </div>
                  ))}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={clearAdvanceNotice}
              aria-label="关闭推进摘要"
              className="p-1 rounded-lg cursor-pointer shrink-0 hover:opacity-80"
              style={{ color: 'var(--text-muted)' }}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
      </section>

      {/* ====================================================================
          4. 52-WEEK SEASON TIMELINE PROGRESS
      ==================================================================== */}
      <section
        className="rounded-2xl border p-4"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h3
            className="text-xs font-bold tracking-wider uppercase"
            style={{ color: 'var(--text-secondary)' }}
          >
            52 周赛季赛历进度
          </h3>
          <div className="flex items-center gap-3 text-[11.5px] flex-wrap" style={{ color: 'var(--text-muted)' }}>
            <span className="inline-flex items-center gap-1">
              <span
                className="w-2.5 h-2 rounded-xs"
                style={{ backgroundColor: 'color-mix(in srgb, var(--accent-sky) 45%, transparent)' }}
              />
              夏窗 W1–9
            </span>
            <span className="inline-flex items-center gap-1">
              <span
                className="w-2.5 h-2 rounded-xs"
                style={{ backgroundColor: 'color-mix(in srgb, var(--accent-amber) 48%, transparent)' }}
              />
              冬窗 W27–30
            </span>
            <span className="inline-flex items-center gap-1">
              <span
                className="w-2 h-2 rounded-full"
                style={{ backgroundColor: 'var(--accent-gold)' }}
              />
              待战关键战
            </span>
          </div>
        </div>

        <div className="relative pt-2 pb-1">
          <div
            className="relative h-3.5 rounded-full overflow-hidden border"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            {/* Summer window W1-9 */}
            <div
              title="夏季转会窗 (W1–W9)"
              className="absolute top-0 bottom-0 left-0"
              style={{
                width: `${(9 / 52) * 100}%`,
                backgroundColor: 'color-mix(in srgb, var(--accent-sky) 28%, transparent)',
              }}
            />
            {/* Winter window W27-30 */}
            <div
              title="冬季转会窗 (W27–W30)"
              className="absolute top-0 bottom-0"
              style={{
                left: `${(26 / 52) * 100}%`,
                width: `${(4 / 52) * 100}%`,
                backgroundColor: 'color-mix(in srgb, var(--accent-amber) 34%, transparent)',
              }}
            />
            {/* Completed progress fill */}
            <div
              className="absolute top-0 bottom-0 left-0 rounded-full transition-all duration-300"
              style={{
                width: `${progressPct}%`,
                background:
                  'linear-gradient(90deg, color-mix(in srgb, var(--accent-emerald) 65%, transparent), var(--accent-emerald))',
              }}
            />
            {/* Upcoming key match markers */}
            {keyMatchWeeks.map((wk) => (
              <span
                key={wk}
                title={`第 ${wk} 周有关键战`}
                className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2 h-2 rounded-full border"
                style={{
                  left: `${(wk / 52) * 100}%`,
                  backgroundColor: 'var(--accent-gold)',
                  borderColor: 'var(--bg-canvas)',
                }}
              />
            ))}
          </div>

          {/* Current week thumb */}
          <div
            className="absolute top-0 -translate-x-1/2 pointer-events-none transition-all duration-300"
            style={{ left: `${progressPct}%` }}
          >
            <span
              className="block w-3.5 h-3.5 rounded-full border-2 shadow"
              style={{
                marginTop: '7px',
                backgroundColor: 'var(--text-primary)',
                borderColor: 'var(--accent-emerald)',
              }}
            />
          </div>
        </div>

        <div
          className="mt-1.5 flex items-center justify-between text-[11.5px] tabular-nums"
          style={{ color: 'var(--text-muted)' }}
        >
          <span>W1 7月开季</span>
          <span>W13</span>
          <span>W27 冬窗</span>
          <span>W39</span>
          <span>W52 6月收官</span>
        </div>
      </section>

      {/* ====================================================================
          5. UPCOMING 5 FIXTURES & RECENT 3 RESULTS (De-Cluttered Hairline Lists)
      ==================================================================== */}
      <div className="grid grid-cols-1 xl:grid-cols-[1.55fr_1fr] gap-4">
        {/* Upcoming 5 Fixtures */}
        <section
          className="rounded-2xl border overflow-hidden flex flex-col"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div
            className="px-4 py-3 border-b flex items-center justify-between gap-2"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <h3
              className="text-xs font-bold tracking-wider uppercase"
              style={{ color: 'var(--text-secondary)' }}
            >
              接下来 5 场赛程
            </h3>
            <span className="text-[11.5px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
              剩余 {game.fixtures.filter((f) => !f.played).length} 场
            </span>
          </div>

          {upcomingFixtures.length === 0 ? (
            <div
              className="py-10 px-4 text-center text-xs"
              style={{ color: 'var(--text-muted)' }}
            >
              {isFreeAgent
                ? '自由球员 · 待签约求职期，暂无俱乐部赛程。'
                : '本赛季赛程已全部完赛，继续推进即可进入赛季结算。'}
            </div>
          ) : (
            <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
              {upcomingFixtures.map((f, idx) => {
                const isNext = idx === 0;
                const hot = f.isKeyMatch || f.isDerby;
                const oppId = f.isHome ? f.awayClubId : f.homeClubId;
                const oppClub = safeGet(game.world.clubs, oppId);
                return (
                  <div
                    key={f.id}
                    className="px-4 py-3 flex items-center justify-between gap-3 transition-colors"
                    style={{
                      borderColor: 'var(--border-subtle)',
                      backgroundColor: hot
                        ? 'color-mix(in srgb, var(--accent-gold) 6%, transparent)'
                        : isNext
                          ? 'color-mix(in srgb, var(--accent-emerald) 5%, transparent)'
                          : 'transparent',
                      borderLeft: isNext
                        ? '3px solid var(--accent-emerald)'
                        : hot
                          ? '3px solid var(--accent-gold)'
                          : '3px solid transparent',
                    }}
                  >
                    <div className="min-w-0 flex items-center gap-3">
                      <div className="w-10 shrink-0 text-center tabular-nums">
                        <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                          赛周
                        </div>
                        <div
                          className="font-display text-sm font-bold leading-tight"
                          style={{ color: isNext ? 'var(--accent-emerald)' : 'var(--text-primary)' }}
                        >
                          W{f.week}
                        </div>
                      </div>

                      <ClubCrest
                        clubId={oppClub?.id ?? oppId ?? f.opponentName}
                        clubName={f.opponentName}
                        primaryColor={oppClub?.primaryColor}
                        secondaryColor={oppClub?.secondaryColor}
                        size={26}
                        className="w-[26px] h-[26px]"
                      />

                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span
                            className="text-[11px] font-bold px-1.5 py-0.5 rounded"
                            style={{
                              color: f.isHome ? 'var(--accent-emerald)' : 'var(--accent-sky)',
                              backgroundColor: f.isHome
                                ? 'color-mix(in srgb, var(--accent-emerald) 14%, transparent)'
                                : 'color-mix(in srgb, var(--accent-sky) 14%, transparent)',
                            }}
                          >
                            {f.isHome ? '主' : '客'}
                          </span>
                          <span
                            className="text-sm font-bold truncate"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            vs {f.opponentName}
                          </span>
                          {f.isDerby && (
                            <span
                              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[11px] font-bold"
                              style={{
                                color: 'var(--accent-crimson)',
                                backgroundColor: 'color-mix(in srgb, var(--accent-crimson) 14%, transparent)',
                              }}
                            >
                              <Flame className="w-3 h-3" />
                              德比
                            </span>
                          )}
                          {f.isKeyMatch && (
                            <span
                              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[11px] font-bold"
                              style={{
                                color: 'var(--accent-gold)',
                                backgroundColor: 'color-mix(in srgb, var(--accent-gold) 15%, transparent)',
                              }}
                            >
                              <Zap className="w-3 h-3" />
                              关键战
                            </span>
                          )}
                        </div>
                        <div
                          className="mt-0.5 text-[11.5px] truncate"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          {f.competitionName} · {f.roundName}
                          {f.keyMatchReason ? ` · ${f.keyMatchReason}` : ''}
                        </div>
                      </div>
                    </div>

                    <div
                      className="hidden sm:flex items-center gap-0.5 shrink-0"
                      title={`比赛重要度 ${f.importance}/5`}
                    >
                      {[1, 2, 3, 4, 5].map((lvl) => (
                        <span
                          key={lvl}
                          className="w-1.5 h-3 rounded-xs"
                          style={{
                            backgroundColor:
                              lvl <= f.importance
                                ? hot
                                  ? 'var(--accent-gold)'
                                  : 'var(--accent-emerald)'
                                : 'var(--border-subtle)',
                          }}
                        />
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Recent 3 Played Results */}
        <section
          className="rounded-2xl border overflow-hidden flex flex-col"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div
            className="px-4 py-3 border-b flex items-center justify-between gap-2"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <h3
              className="text-xs font-bold tracking-wider uppercase"
              style={{ color: 'var(--text-secondary)' }}
            >
              最近 3 场完赛回顾
            </h3>
            <span className="text-[11.5px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
              共 {game.fixtures.filter((f) => f.played).length} 场
            </span>
          </div>

          {recentFixtures.length === 0 ? (
            <div
              className="py-10 px-4 text-center text-xs flex-1 flex items-center justify-center"
              style={{ color: 'var(--text-muted)' }}
            >
              暂无已完赛记录，快推进日程迎接首战！
            </div>
          ) : (
            <div className="divide-y flex-1" style={{ borderColor: 'var(--border-subtle)' }}>
              {recentFixtures.map((f) => {
                const res = f.result!;
                const outcome = getMatchOutcome(f);
                const outcomeColor =
                  outcome === 'W'
                    ? 'var(--accent-emerald)'
                    : outcome === 'L'
                      ? 'var(--accent-crimson)'
                      : 'var(--accent-amber)';
                const outcomeText =
                  outcome === 'W' ? '胜' : outcome === 'L' ? '负' : '平';
                const ps = res.playerStats;

                return (
                  <div
                    key={f.id}
                    className="px-4 py-3 flex flex-col gap-2"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className="w-6 h-6 rounded-md text-[11.5px] font-black flex items-center justify-center shrink-0"
                          style={{
                            color: outcomeColor,
                            backgroundColor: `color-mix(in srgb, ${outcomeColor} 16%, transparent)`,
                          }}
                        >
                          {outcomeText}
                        </span>
                        <div className="min-w-0">
                          <div
                            className="text-xs sm:text-[13px] font-bold truncate"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            {f.isHome ? '主' : '客'} vs {f.opponentName}
                          </div>
                          <div className="text-[11.5px] truncate" style={{ color: 'var(--text-muted)' }}>
                            W{f.week} · {f.competitionName}
                          </div>
                        </div>
                      </div>

                      <div
                        className="font-display text-xl font-bold tabular-nums shrink-0 leading-none"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        {res.homeGoals}:{res.awayGoals}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 text-[11.5px]">
                      <div className="flex items-center gap-2.5 flex-wrap tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                        <span>{ps.minutes}&apos;</span>
                        <span>⚽ {ps.goals}</span>
                        <span>🎯 {ps.assists}</span>
                        {res.manOfTheMatch && (
                          <span
                            className="px-1.5 py-0.5 rounded text-[11px] font-bold"
                            style={{
                              color: 'var(--accent-gold)',
                              backgroundColor: 'color-mix(in srgb, var(--accent-gold) 15%, transparent)',
                            }}
                          >
                            全场最佳
                          </span>
                        )}
                      </div>
                      <span
                        className="font-display px-2 py-0.5 rounded-md text-xs font-bold tabular-nums"
                        style={{
                          color: getRatingColor(ps.rating),
                          backgroundColor: `color-mix(in srgb, ${getRatingColor(ps.rating)} 14%, transparent)`,
                        }}
                      >
                        {ps.minutes > 0 ? `${ps.rating.toFixed(1)} 分` : '未出场'}
                      </span>
                    </div>

                    {typeof res.tacticalDebrief === 'string' && res.tacticalDebrief.length > 0 && (
                      <div
                        className="text-[11.5px] leading-snug break-words min-w-0"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        <span className="font-bold mr-1" style={{ color: 'var(--accent-sky)' }}>
                          复盘：
                        </span>
                        {res.tacticalDebrief}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* ====================================================================
          6. MULTI-VOICE FOOTBALL NEWS FEED
      ==================================================================== */}
      <section
        className="rounded-2xl border overflow-hidden flex flex-col"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div
          className="px-4 py-3 border-b flex flex-wrap items-center justify-between gap-2.5"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center gap-2">
            <Newspaper className="w-4 h-4" style={{ color: 'var(--accent-gold)' }} />
            <h3
              className="text-xs font-bold tracking-wider uppercase"
              style={{ color: 'var(--text-secondary)' }}
            >
              多风格足坛新闻速报
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(['all', 'tactical', 'tabloid', 'ultras', 'official'] as const).map(
              (voice) => {
                const meta = safeGet(NEWS_VOICE_META, voice) ?? NEWS_VOICE_META.all;
                const active = newsFilter === voice;
                return (
                  <button
                    key={voice}
                    type="button"
                    onClick={() => setNewsFilter(voice)}
                    className="px-2.5 py-1 rounded-full text-[11.5px] font-semibold border cursor-pointer transition-colors"
                    style={{
                      color: active ? meta.accent : 'var(--text-secondary)',
                      backgroundColor: active ? meta.badgeBg : 'var(--bg-elevated)',
                      borderColor: active
                        ? `color-mix(in srgb, ${meta.accent} 48%, transparent)`
                        : 'var(--border-subtle)',
                    }}
                  >
                    {meta.shortLabel}
                  </button>
                );
              },
            )}
          </div>
        </div>

        {filteredNews.length === 0 ? (
          <div
            className="py-10 px-4 text-center text-xs"
            style={{ color: 'var(--text-muted)' }}
          >
            该媒体频道暂无最新报道，推进赛程后将持续更新足坛动态。
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0" style={{ borderColor: 'var(--border-subtle)' }}>
            {filteredNews.map((article, idx) => {
              const meta = safeGet(NEWS_VOICE_META, article.voice) ?? NEWS_VOICE_META.official;
              return (
                <article
                  key={article.id}
                  className={`p-4 flex flex-col gap-1.5 min-w-0 ${idx >= 2 ? 'md:border-t' : ''} ${idx % 2 === 1 ? 'md:border-l' : ''}`}
                  style={{
                    borderColor: 'var(--border-subtle)',
                    backgroundColor: article.isImportant
                      ? `color-mix(in srgb, ${meta.accent} 4.5%, transparent)`
                      : 'transparent',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className="w-1.5 h-1.5 rounded-full shrink-0"
                        style={{ backgroundColor: meta.accent }}
                      />
                      <span
                        className="text-[11.5px] font-bold truncate"
                        style={{ color: meta.accent }}
                      >
                        {article.outletName} · {meta.shortLabel}
                      </span>
                    </div>
                    <span
                      className="text-[11px] tabular-nums shrink-0"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {formatSeasonLabel(article.season)} W{article.week}
                    </span>
                  </div>

                  <h4
                    className="text-sm font-bold leading-snug break-words"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    {article.isImportant && (
                      <span
                        className="mr-1.5 px-1.5 py-0.5 rounded text-[11px] font-black align-middle"
                        style={{
                          color: meta.accent,
                          backgroundColor: meta.badgeBg,
                        }}
                      >
                        头条
                      </span>
                    )}
                    {article.headline}
                  </h4>
                  <p
                    className="text-xs leading-relaxed flex-1 break-words"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {article.body}
                  </p>
                  {article.tags.length > 0 && (
                    <div className="pt-1 flex flex-wrap gap-1.5">
                      {article.tags.slice(0, 4).map((tag) => (
                        <span
                          key={tag}
                          className="text-[11px] font-medium"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          #{tag}
                        </span>
                      ))}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};

export default ScheduleMatchTab;
