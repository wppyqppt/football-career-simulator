import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  BookOpen,
  Calendar,
  CheckCircle2,
  CloudRain,
  Compass,
  Crown,
  Flag,
  GitBranch,
  History,
  LogOut,
  Milestone,
  Sparkles,
  Star,
  Trophy,
  Users,
} from 'lucide-react';
import type { CareerMatchMemory, CareerMemoryTag, SeasonStats, TrophyRecord } from '../../engine/types';
import { COUNTRIES_MAP } from '../../data/countries';
import { formatSeasonLabel, getRegisteredClubId, POSITION_META } from '../../engine/constants';
import { summarizeCareerMemories } from '../../engine/careerMemories';
import {
  buildCareerMuseum,
  sanitizeDisplayCareerMemories,
  sanitizeDisplayCausalEchoes,
  sanitizeDisplayInt,
  sanitizeDisplayMilestones,
  sanitizeDisplayTrophies,
  sanitizeOptionalDisplayText,
  type CareerMuseumMoment,
  type Run2ChallengeHook,
} from '../../engine/careerMuseum';
import { safeGet } from '../../engine/safeLookup';
import { getStoryArcSummaries } from '../../engine/narrativeEngine';
import { useGameStore } from '../../store/useGameStore';
import { ClubCrest } from '../common/ClubCrest';
import { KitVisual } from '../common/KitVisual';

const HEX_COLOR_RE = /^#[0-9a-fA-F]{3,8}$/;

const MEMORY_TAG_META: Record<CareerMemoryTag, { label: string; color: string }> = {
  final_winner: { label: '决赛绝杀', color: 'var(--accent-gold)' },
  international_glory: { label: '国家荣耀', color: 'var(--accent-gold)' },
  penalty_redemption: { label: '点球救赎', color: 'var(--accent-emerald)' },
  injured_trophy: { label: '带伤捧杯', color: 'var(--accent-amber)' },
  loyalty_stand: { label: '忠诚誓言', color: 'var(--accent-sky)' },
  former_club_away: { label: '旧主客场', color: 'var(--accent-sky)' },
  penalty_miss: { label: '失点遗憾', color: 'var(--accent-crimson)' },
  red_card_heartbreak: { label: '染红饮恨', color: 'var(--accent-crimson)' },
};

const MILESTONE_LABELS: Record<string, { label: string; color: string }> = {
  debut: { label: '首秀', color: 'var(--accent-emerald)' },
  transfer: { label: '转会', color: 'var(--accent-sky)' },
  trophy: { label: '冠军', color: 'var(--accent-gold)' },
  injury: { label: '伤病', color: 'var(--accent-crimson)' },
  record: { label: '纪录', color: 'var(--accent-gold)' },
  imprint: { label: '印记', color: 'var(--accent-amber)' },
  international: { label: '国家队', color: 'var(--accent-sky)' },
  retirement: { label: '退役', color: 'var(--accent-gold)' },
};

const RETIRE_REASONS = [
  '在掌声与体面中告别绿茵赛场',
  '把最巅峰的背影留给看台',
  '伤病困扰，决定开启人生新篇章',
  '功成名就，追寻教练与管理层理想',
];

const MUSEUM_TONE_COLOR: Record<CareerMuseumMoment['tone'], string> = {
  gold: 'var(--accent-gold)',
  emerald: 'var(--accent-emerald)',
  sky: 'var(--accent-sky)',
  amber: 'var(--accent-amber)',
  crimson: 'var(--accent-crimson)',
};

export const CareerArchiveTab: React.FC = () => {
  const game = useGameStore((s) => s.game);
  const lastHallOfFameEntry = useGameStore((s) => s.lastHallOfFameEntry);
  const retireCareer = useGameStore((s) => s.retireCareer);
  const returnToTitle = useGameStore((s) => s.returnToTitle);
  const startRun2FromChallenge = useGameStore((s) => s.startRun2FromChallenge);

  const [confirmRetire, setConfirmRetire] = useState(false);
  const [retireReason, setRetireReason] = useState(RETIRE_REASONS[0]);
  const [retiring, setRetiring] = useState(false);
  const [launchingHookId, setLaunchingHookId] = useState<string | null>(null);

  const careerMuseum = useMemo(
    () => (game && game.player.retired ? buildCareerMuseum(game) : null),
    [game],
  );

  const storyArcs = useMemo(() => (game ? getStoryArcSummaries(game) : []), [game]);
  const safeMemories = useMemo(
    () => sanitizeDisplayCareerMemories(game?.player.careerMemories),
    [game?.player.careerMemories],
  );
  const memorySummary = useMemo(
    () => summarizeCareerMemories(safeMemories),
    [safeMemories],
  );
  const causalEchoes = useMemo(
    () => [...sanitizeDisplayCausalEchoes(game?.causalEchoes)].reverse(),
    [game?.causalEchoes],
  );
  const safeTrophies = useMemo(
    () => sanitizeDisplayTrophies(game?.trophies),
    [game?.trophies],
  );
  const safeMilestones = useMemo(
    () => sanitizeDisplayMilestones(game?.milestones),
    [game?.milestones],
  );
  const safeRetirementReason = useMemo(
    () => sanitizeOptionalDisplayText(game?.player.retirementReason),
    [game?.player.retirementReason],
  );
  const safeRetirementBiography = useMemo(
    () => sanitizeOptionalDisplayText(game?.player.retirementBiography),
    [game?.player.retirementBiography],
  );

  const combinedRows: (SeasonStats & { isCurrent?: boolean })[] = useMemo(() => {
    if (!game) return [];
    const safeNum = (v: unknown, fallback = 0): number =>
      typeof v === 'number' && Number.isFinite(v) ? v : fallback;
    const fallbackAge = sanitizeDisplayInt(game.player.age, 18, 14, 99);
    const fallbackOvr = sanitizeDisplayInt(game.player.ovr, 60, 1, 99);
    const sanitizeRow = (
      raw: SeasonStats,
      isCurrent: boolean,
    ): SeasonStats & { isCurrent?: boolean } => ({
      season: sanitizeDisplayInt(raw.season, game.season, 1950, 9999),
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
      isCurrent,
    });

    const hist = (Array.isArray(game.seasonHistory) ? game.seasonHistory : [])
      .filter((s): s is SeasonStats => Boolean(s && typeof s === 'object' && !Array.isArray(s)))
      .map((s) => sanitizeRow(s, false));
    const cur = game.player.currentSeasonStats;
    if (cur && typeof cur === 'object' && !Array.isArray(cur)) {
      const safeCur = sanitizeRow(cur, true);
      const alreadyIn = hist.some((s) => s.season === safeCur.season && s.clubId === safeCur.clubId);
      if (!game.player.retired && !alreadyIn) {
        hist.push(safeCur);
      }
    }
    return hist;
  }, [game]);

  const totals = useMemo(() => {
    let appearances = 0;
    let starts = 0;
    let goals = 0;
    let assists = 0;
    let xg = 0;
    let xa = 0;
    let ratingWeighted = 0;
    let trophies = 0;

    for (const s of combinedRows) {
      appearances += s.appearances;
      starts += s.starts;
      goals += s.goals;
      assists += s.assists;
      xg += s.xg;
      xa += s.xa;
      ratingWeighted += s.avgRating * Math.max(0, s.appearances);
      trophies += s.trophies.length;
    }

    return {
      appearances,
      starts,
      goals,
      assists,
      xg,
      xa,
      avgRating: appearances > 0 ? ratingWeighted / appearances : 0,
      trophies,
    };
  }, [combinedRows]);

  if (!game) return null;

  const { player } = game;
  const trophies = safeTrophies;
  const milestones = safeMilestones;
  const legendaryTrophies = trophies.filter((t) => t.tier === 'legendary');
  const majorTrophies = trophies.filter((t) => t.tier === 'major' || t.tier === 'minor');
  const individualTrophies = trophies.filter((t) => t.tier === 'individual');

  const hofCard = lastHallOfFameEntry;
  const safePlayerName = sanitizeOptionalDisplayText(player.name) ?? '无名球员';
  const safePlayerAge = sanitizeDisplayInt(player.age, 18, 14, 99);
  const safeNatCaps = sanitizeDisplayInt(player.nationalTeamCaps, 0, 0, 500);
  const safeNatGoals = sanitizeDisplayInt(player.nationalTeamGoals, 0, 0, 500);
  const safeNatAssists = sanitizeDisplayInt(player.nationalTeamAssists, 0, 0, 500);
  const countryName =
    safeGet(COUNTRIES_MAP, player.nationality)?.name ??
    (sanitizeOptionalDisplayText(player.nationality) ?? '未知');
  const posName =
    safeGet(POSITION_META, player.position)?.name ??
    (sanitizeOptionalDisplayText(player.position) ?? '未知');

  // Prototype-safe final/current club lookup for commemorative kit & crest
  const safeClubsMap =
    game.world && game.world.clubs && typeof game.world.clubs === 'object'
      ? game.world.clubs
      : undefined;
  const registeredClubId = getRegisteredClubId(player);
  const lastHistoryRow = combinedRows.length > 0 ? combinedRows[combinedRows.length - 1] : null;
  const rawDisplayClubId =
    registeredClubId ??
    (typeof player.lastClubId === 'string' && player.lastClubId.trim()
      ? player.lastClubId.trim()
      : lastHistoryRow?.clubId ?? '');
  const displayClub = rawDisplayClubId ? safeGet(safeClubsMap, rawDisplayClubId) : undefined;
  const displayClubId = displayClub?.id ?? (rawDisplayClubId || 'fa');
  const displayClubName =
    sanitizeOptionalDisplayText(displayClub?.name) ??
    lastHistoryRow?.clubName ??
    '自由球员';
  const displayIsFreeAgent = !displayClub && !rawDisplayClubId;
  const displayShirtNumber = sanitizeDisplayInt(player.shirtNumber, 10, 1, 99);
  const safePrimaryColor =
    typeof displayClub?.primaryColor === 'string' && HEX_COLOR_RE.test(displayClub.primaryColor.trim())
      ? displayClub.primaryColor.trim()
      : undefined;
  const safeSecondaryColor =
    typeof displayClub?.secondaryColor === 'string' && HEX_COLOR_RE.test(displayClub.secondaryColor.trim())
      ? displayClub.secondaryColor.trim()
      : undefined;
  const heroGlowStyle: React.CSSProperties | undefined =
    safePrimaryColor || safeSecondaryColor
      ? ({
          '--club-glow-primary': safePrimaryColor ?? 'var(--accent-gold)',
          '--club-glow-secondary': safeSecondaryColor ?? 'var(--accent-sky)',
        } as React.CSSProperties)
      : undefined;

  const handleRetire = async () => {
    if (retiring) return;
    setRetiring(true);
    try {
      await retireCareer(retireReason);
      setConfirmRetire(false);
    } finally {
      setRetiring(false);
    }
  };

  const handleStartRun2 = async (hook: Run2ChallengeHook) => {
    if (launchingHookId !== null) return;
    setLaunchingHookId(hook.id);
    try {
      await startRun2FromChallenge(hook);
    } finally {
      setLaunchingHookId(null);
    }
  };

  const renderMemorySpotlight = (
    title: string,
    icon: React.ReactNode,
    memory: CareerMatchMemory | null,
    accent: string,
    emptyText: string,
  ) => (
    <div
      className="rounded-xl border-l-2 p-4 flex flex-col gap-2.5 min-w-0"
      style={{
        backgroundColor: 'var(--bg-elevated)',
        borderLeftColor: memory ? accent : 'var(--border-strong)',
      }}
    >
      <div className="flex items-center justify-between gap-2 min-w-0">
        <span className="inline-flex items-center gap-1.5 text-xs font-extrabold min-w-0" style={{ color: accent }}>
          {icon}
          <span className="truncate">{title}</span>
        </span>
        {memory && (() => {
          const meta = safeGet(MEMORY_TAG_META, memory.tag);
          const tagColor = meta?.color ?? accent;
          return (
            <span
              className="rounded px-1.5 py-0.5 text-[10px] font-bold shrink-0"
              style={{
                backgroundColor: `color-mix(in srgb, ${tagColor} 16%, transparent)`,
                color: tagColor,
              }}
            >
              {meta?.label ?? memory.tag}
            </span>
          );
        })()}
      </div>
      {memory ? (
        <div className="space-y-1.5 min-w-0">
          <div className="text-sm font-black leading-snug break-words" style={{ color: 'var(--text-primary)' }}>
            {memory.headline}
          </div>
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] tabular-nums" style={{ color: 'var(--text-secondary)' }}>
            <span>{formatSeasonLabel(memory.season)} · W{memory.week}</span>
            <span>{memory.competitionName}</span>
            <span>vs {memory.opponentName}</span>
            <span className="font-display text-sm font-bold leading-none" style={{ color: accent }}>
              {memory.scoreline}
            </span>
            {memory.minute > 0 && <span>{memory.minute}&apos;</span>}
          </div>
        </div>
      ) : (
        <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
          {emptyText}
        </p>
      )}
    </div>
  );

  const renderTrophyGroup = (title: string, items: TrophyRecord[], accent: string) => (
    <div
      className="py-1 md:py-0 md:px-4 first:pt-0 first:md:pl-0 last:pb-0 last:md:pr-0 min-w-0"
      style={{ borderColor: 'var(--border-subtle)' }}
    >
      <div
        className="mb-2.5 flex items-center justify-between border-b pb-2"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <span className="inline-flex items-center gap-1.5 text-xs font-bold" style={{ color: accent }}>
          <Trophy className="h-3.5 w-3.5 shrink-0" />
          <span>{title}</span>
        </span>
        <span className="font-display text-lg font-bold leading-none tabular-nums" style={{ color: items.length > 0 ? accent : 'var(--text-muted)' }}>
          {items.length}
        </span>
      </div>
      {items.length === 0 ? (
        <p className="py-3 text-xs" style={{ color: 'var(--text-muted)' }}>暂未斩获此类荣誉</p>
      ) : (
        <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
          {items.map((t) => (
            <div
              key={t.id}
              className="py-2 flex items-center justify-between gap-2 min-w-0"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <div className="min-w-0">
                <div className="text-xs font-bold truncate" style={{ color: 'var(--text-primary)' }}>
                  {t.name}
                </div>
                <div className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                  {t.clubName}
                </div>
              </div>
              <span className="shrink-0 font-display text-sm font-bold tabular-nums" style={{ color: accent }}>
                {formatSeasonLabel(t.season)}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-5 animate-stage-in">
      {/* Retired Biography Special Edition */}
      {player.retired && (
        <div
          className="overflow-hidden rounded-2xl border border-t-2 min-w-0"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
            borderTopColor: 'var(--accent-gold)',
          }}
        >
          <div
            className="border-b px-5 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3"
            style={{
              borderColor: 'var(--border-subtle)',
              background:
                'linear-gradient(145deg, color-mix(in srgb, var(--accent-gold) 10%, var(--bg-surface)) 0%, var(--bg-surface) 62%)',
            }}
          >
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.22em] mb-1" style={{ color: 'var(--accent-gold)' }}>
                <Crown className="h-3.5 w-3.5 shrink-0" />
                <span>退役人物志 · LEGENDARY FAREWELL</span>
              </div>
              <h2 className="text-2xl sm:text-3xl font-black tracking-tight break-words" style={{ color: 'var(--text-primary)' }}>
                {safePlayerName} 绿茵谢幕专刊
              </h2>
              <p className="text-xs mt-1 break-words" style={{ color: 'var(--text-secondary)' }}>
                {countryName} · {posName} · {safePlayerAge} 岁挂靴 · {safeRetirementReason ?? '在掌声中告别赛场'}
              </p>
            </div>
            {hofCard && (
              <div
                className="rounded-xl px-4 py-2.5 text-center shrink-0"
                style={{
                  backgroundColor: 'color-mix(in srgb, var(--accent-gold) 12%, var(--bg-elevated))',
                }}
              >
                <div className="text-[10px] font-bold uppercase tracking-widest" style={{ color: 'var(--accent-gold)' }}>
                  殿堂评级
                </div>
                <div className="text-lg font-black leading-tight mt-0.5" style={{ color: 'var(--text-primary)' }}>
                  {hofCard.legacyTier}
                </div>
                <div className="font-display text-sm font-bold tabular-nums" style={{ color: 'var(--accent-emerald)' }}>
                  传奇指数 {hofCard.legacyScore}
                </div>
              </div>
            )}
          </div>

          <div className="p-5 sm:p-6 space-y-5">
            {safeRetirementBiography && (
              <div
                className="rounded-xl border-l-2 px-4 sm:px-5 py-4 text-sm sm:text-[15px] leading-8 whitespace-pre-line break-words"
                style={{
                  borderLeftColor: 'var(--accent-gold)',
                  backgroundColor: 'var(--bg-elevated)',
                  color: 'var(--text-primary)',
                }}
              >
                {safeRetirementBiography}
              </div>
            )}

            <div
              className="grid grid-cols-2 sm:grid-cols-5 rounded-xl overflow-hidden divide-y sm:divide-y-0 sm:divide-x"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              {[
                { label: '总出场', value: String(totals.appearances) },
                { label: '总进球', value: String(totals.goals), color: 'var(--accent-emerald)' },
                { label: '总助攻', value: String(totals.assists), color: 'var(--accent-sky)' },
                { label: '国家队出场', value: String(safeNatCaps) },
                { label: '奖杯总数', value: String(trophies.length), color: 'var(--accent-gold)' },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="px-3 py-3 text-center"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{stat.label}</div>
                  <div
                    className="font-display text-2xl sm:text-[26px] font-bold tabular-nums leading-tight mt-0.5"
                    style={{ color: stat.color ?? 'var(--text-primary)' }}
                  >
                    {stat.value}
                  </div>
                </div>
              ))}
            </div>

            {causalEchoes.length > 0 && (
              <div
                className="pt-4 border-t space-y-2.5 min-w-0"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span
                    className="inline-flex items-center gap-1.5 text-xs font-extrabold"
                    style={{ color: 'var(--accent-gold)' }}
                  >
                    <GitBranch className="h-3.5 w-3.5" />
                    生涯关键因果回响摘要
                  </span>
                  <span className="text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                    摘录 {Math.min(3, causalEchoes.length)} / {causalEchoes.length} 条
                  </span>
                </div>
                <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                  {causalEchoes.slice(0, 3).map((echo) => (
                    <div
                      key={echo.id}
                      className="py-2.5 space-y-1 min-w-0"
                      style={{ borderColor: 'var(--border-subtle)' }}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <span
                          className="text-xs font-bold break-words"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          {echo.title}
                        </span>
                        <span
                          className="font-display rounded px-1.5 py-0.5 text-xs font-bold tabular-nums shrink-0"
                          style={{
                            color: 'var(--accent-gold)',
                            backgroundColor: 'color-mix(in srgb, var(--accent-gold) 14%, transparent)',
                          }}
                        >
                          {formatSeasonLabel(echo.sourceSeason)} → {formatSeasonLabel(echo.triggeredSeason)}
                        </span>
                      </div>
                      <p
                        className="text-[11.5px] leading-relaxed break-words"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        {echo.echoSummary}
                      </p>
                      {sanitizeOptionalDisplayText(echo.choiceLabel) && (
                        <div className="text-[10.5px] break-words" style={{ color: 'var(--accent-emerald)' }}>
                          抉择：{sanitizeOptionalDisplayText(echo.choiceLabel)}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-wrap justify-end gap-3 pt-1">
              <button
                type="button"
                onClick={returnToTitle}
                className="inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-bold cursor-pointer transition-transform hover:-translate-y-0.5"
                style={{ backgroundColor: 'var(--accent-gold)', color: '#141003' }}
              >
                <Crown className="h-4 w-4" />
                返回标题页查看传奇殿堂
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Read-Only Retired Career Museum */}
      {player.retired && careerMuseum && (
        <section
          aria-label="退役生涯博物馆"
          className="space-y-5 min-w-0 overflow-hidden"
        >
          {/* Broadcast Museum Hero Header (.glass-hero) */}
          <div
            className="glass-hero rounded-2xl p-5 sm:p-6 space-y-5 min-w-0 overflow-hidden relative"
            style={heroGlowStyle}
          >
            <div className="flex flex-col sm:flex-row items-center sm:items-start gap-4 sm:gap-6 min-w-0">
              {/* Commemorative Match Jersey */}
              <div className="shrink-0 flex flex-col items-center gap-1.5">
                <KitVisual
                  clubId={displayClubId}
                  clubName={displayClubName}
                  playerName={safePlayerName}
                  shirtNumber={displayShirtNumber}
                  primaryColor={safePrimaryColor}
                  secondaryColor={safeSecondaryColor}
                  isFreeAgent={displayIsFreeAgent}
                  size="md"
                />
                <span
                  className="font-display text-[11px] font-bold uppercase tracking-[0.14em]"
                  style={{ color: 'var(--accent-gold)' }}
                >
                  #{displayShirtNumber} · 纪念战袍
                </span>
              </div>

              {/* Museum Identity & Headline Broadcast Stats */}
              <div className="flex-1 min-w-0 w-full space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3 min-w-0">
                  <div className="space-y-1.5 min-w-0 flex-1 text-center sm:text-left">
                    <div
                      className="inline-flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-[0.2em]"
                      style={{ color: 'var(--accent-gold)' }}
                    >
                      <BookOpen className="h-3.5 w-3.5 shrink-0" />
                      <span className="break-words">退役生涯博物馆 · CAREER MUSEUM</span>
                    </div>
                    <h3
                      className="text-2xl sm:text-3xl font-black tracking-tight break-words leading-tight"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {careerMuseum.ordinaryHeroTitle}
                    </h3>
                    <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2.5 pt-0.5 min-w-0">
                      <ClubCrest
                        clubId={displayClubId}
                        clubName={displayClubName}
                        primaryColor={safePrimaryColor}
                        secondaryColor={safeSecondaryColor}
                        isFreeAgent={displayIsFreeAgent}
                        size={38}
                      />
                      <div className="text-left min-w-0">
                        <div className="text-xs font-bold break-words" style={{ color: 'var(--text-primary)' }}>
                          {careerMuseum.playerName} · {displayClubName}
                        </div>
                        <div className="text-[11px] tabular-nums break-words" style={{ color: 'var(--text-secondary)' }}>
                          {careerMuseum.careerSpanLabel}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* .font-display Headline Museum Stats Strip */}
                <div
                  className="grid grid-cols-2 sm:grid-cols-4 border-t pt-3.5 gap-y-3 sm:divide-x"
                  style={{ borderColor: 'var(--glass-border)' }}
                >
                  {[
                    { label: '总出场', value: String(totals.appearances), color: 'var(--text-primary)' },
                    { label: '总进球', value: String(totals.goals), color: 'var(--accent-emerald)' },
                    { label: '总助攻', value: String(totals.assists), color: 'var(--accent-sky)' },
                    { label: '生涯均分', value: careerMuseum.careerAvgRatingLabel, color: 'var(--accent-gold)' },
                  ].map((stat) => (
                    <div
                      key={stat.label}
                      className="px-2 sm:px-3 first:sm:pl-0 text-center sm:text-left min-w-0"
                      style={{ borderColor: 'var(--glass-border)' }}
                    >
                      <div className="text-[10.5px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                        {stat.label}
                      </div>
                      <div
                        className="font-display text-3xl font-bold tabular-nums leading-none mt-1"
                        style={{ color: stat.color }}
                      >
                        {stat.value}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Epitaph & Legacy Reflection (Hairline Separated) */}
            <div className="border-t pt-4 space-y-4 min-w-0" style={{ borderColor: 'var(--glass-border)' }}>
              <blockquote
                className="border-l-2 pl-4 text-xs sm:text-sm leading-7 break-words italic"
                style={{
                  borderLeftColor: 'var(--accent-gold)',
                  color: 'var(--text-primary)',
                }}
              >
                {careerMuseum.epitaph}
              </blockquote>

              <div
                className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-0 md:divide-x min-w-0 pt-1"
                style={{ borderColor: 'var(--glass-border)' }}
              >
                <div className="space-y-1 md:pr-5 min-w-0" style={{ borderColor: 'var(--glass-border)' }}>
                  <div className="text-xs font-extrabold" style={{ color: 'var(--accent-sky)' }}>
                    谁还记得我
                  </div>
                  <p className="text-xs leading-relaxed break-words" style={{ color: 'var(--text-secondary)' }}>
                    {careerMuseum.whoRemembersMe}
                  </p>
                </div>
                <div className="space-y-1 md:pl-5 min-w-0" style={{ borderColor: 'var(--glass-border)' }}>
                  <div className="text-xs font-extrabold" style={{ color: 'var(--accent-emerald)' }}>
                    我留下了什么
                  </div>
                  <p className="text-xs leading-relaxed break-words" style={{ color: 'var(--text-secondary)' }}>
                    {careerMuseum.whatILeftBehind}
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Museum Details Matte Editorial Surface */}
          <div
            className="rounded-2xl border p-4 sm:p-6 space-y-6 min-w-0 overflow-hidden"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            {/* Emergent Career Path (Museum) */}
            {(() => {
              const ep = careerMuseum.emergentPath;
              const pathAccent =
                ep.pathId === 'one_club_icon'
                  ? 'var(--accent-gold)'
                  : ep.pathId === 'elite_nomad'
                    ? 'var(--accent-sky)'
                    : ep.pathId === 'wandering_journeyman'
                      ? 'var(--accent-emerald)'
                      : 'var(--text-secondary)';
              return (
                <div
                  data-testid="museum-emergent-path"
                  className="rounded-xl border-l-2 p-4 space-y-3 min-w-0 overflow-hidden"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderLeftColor: ep.pathId === 'uncommitted' ? 'var(--border-strong)' : pathAccent,
                  }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <Compass className="h-4 w-4 shrink-0" style={{ color: pathAccent }} />
                      <h4 className="text-sm font-extrabold" style={{ color: 'var(--text-primary)' }}>
                        自然涌现路线
                      </h4>
                    </div>
                    <span
                      className="rounded-full px-2.5 py-0.5 text-[11px] font-bold break-words max-w-full"
                      style={{
                        color: pathAccent,
                        backgroundColor: `color-mix(in srgb, ${pathAccent} 14%, transparent)`,
                      }}
                    >
                      {ep.badgeText}
                    </span>
                  </div>
                  <p className="text-xs leading-relaxed break-words" style={{ color: 'var(--text-secondary)' }}>
                    {ep.summary}
                  </p>
                  <div
                    className="grid grid-cols-1 md:grid-cols-2 gap-3 md:gap-0 md:divide-x border-t pt-3 min-w-0"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    <div className="space-y-1 md:pr-4 min-w-0" style={{ borderColor: 'var(--border-subtle)' }}>
                      <div className="text-[11px] font-bold" style={{ color: 'var(--accent-emerald)' }}>
                        你获得了什么
                      </div>
                      <p className="text-[11.5px] leading-relaxed break-words" style={{ color: 'var(--text-primary)' }}>
                        {ep.gainNote}
                      </p>
                    </div>
                    <div className="space-y-1 md:pl-4 min-w-0" style={{ borderColor: 'var(--border-subtle)' }}>
                      <div className="text-[11px] font-bold" style={{ color: 'var(--accent-amber)' }}>
                        你放弃了什么
                      </div>
                      <p className="text-[11.5px] leading-relaxed break-words" style={{ color: 'var(--text-primary)' }}>
                        {ep.sacrificeNote}
                      </p>
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* Human Footnotes */}
            <div className="space-y-3 min-w-0">
              <div className="flex items-center justify-between border-b pb-2" style={{ borderColor: 'var(--border-subtle)' }}>
                <h4 className="text-xs font-extrabold uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
                  人生注脚
                </h4>
              </div>
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-2.5 min-w-0">
                {careerMuseum.humanFootnotes.map((fn, idx) => (
                  <div
                    key={`${fn.label}-${idx}`}
                    className="rounded-xl p-3 space-y-1 min-w-0"
                    style={{ backgroundColor: 'var(--bg-elevated)' }}
                  >
                    <div className="text-[11px] font-semibold break-words" style={{ color: 'var(--text-muted)' }}>
                      {fn.label}
                    </div>
                    <div
                      className="font-display text-xl sm:text-2xl font-bold tabular-nums leading-tight break-words"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {fn.value}
                    </div>
                    <p className="text-[11px] leading-snug break-words" style={{ color: 'var(--text-secondary)' }}>
                      {fn.note}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            {/* Key People */}
            <div className="space-y-3 min-w-0">
              <div className="flex items-center gap-1.5 border-b pb-2" style={{ borderColor: 'var(--border-subtle)' }}>
                <Users className="h-4 w-4 shrink-0" style={{ color: 'var(--accent-sky)' }} />
                <h4 className="text-sm font-extrabold" style={{ color: 'var(--text-primary)' }}>
                  生涯最重要的人物
                </h4>
              </div>
              {careerMuseum.keyPeople.length === 0 ? (
                <div
                  className="rounded-xl py-5 px-4 text-center text-xs break-words"
                  style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-muted)' }}
                >
                  这段档案暂未记录到长期并肩或交锋的关键人物，我们保持诚实留白。
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 min-w-0">
                  {careerMuseum.keyPeople.map((person) => (
                    <div
                      key={person.id}
                      className="rounded-xl p-3.5 space-y-2 min-w-0"
                      style={{ backgroundColor: 'var(--bg-elevated)' }}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-1.5 min-w-0">
                        <div className="min-w-0">
                          <div className="text-sm font-bold break-words" style={{ color: 'var(--text-primary)' }}>
                            {person.name}
                          </div>
                          <div className="text-[11px] break-words" style={{ color: 'var(--accent-sky)' }}>
                            {person.roleLabel}
                          </div>
                        </div>
                        <span
                          className="font-display rounded px-1.5 py-0.5 text-[11px] font-bold shrink-0 tabular-nums"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            color: 'var(--text-muted)',
                          }}
                        >
                          {person.seasonsTogetherLabel}
                        </span>
                      </div>
                      <div className="text-[11px] font-medium break-words" style={{ color: 'var(--text-secondary)' }}>
                        {person.clubOrContext}
                      </div>
                      <p className="text-[11.5px] leading-relaxed break-words" style={{ color: 'var(--text-primary)' }}>
                        {person.relationNote}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Career Top 10 Timeline */}
            <div className="space-y-3 min-w-0">
              <div
                className="flex flex-wrap items-center justify-between gap-2 border-b pb-2"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <div className="flex items-center gap-1.5">
                  <Milestone className="h-4 w-4 shrink-0" style={{ color: 'var(--accent-emerald)' }} />
                  <h4 className="text-sm font-extrabold" style={{ color: 'var(--text-primary)' }}>
                    生涯十大时刻时间轴
                  </h4>
                </div>
                <span className="font-display text-sm font-bold tabular-nums" style={{ color: 'var(--text-muted)' }}>
                  {careerMuseum.timeline.length} 个真实节点
                </span>
              </div>
              {careerMuseum.timeline.length === 0 ? (
                <div
                  className="rounded-xl py-5 px-4 text-center text-xs break-words"
                  style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-muted)' }}
                >
                  这段生涯暂未留下可编年的正式赛事时刻。
                </div>
              ) : (
                <div className="relative pl-5 min-w-0">
                  <div
                    className="absolute left-1.5 top-3 bottom-3 w-px"
                    style={{ backgroundColor: 'var(--border-strong)' }}
                  />
                  <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                    {careerMuseum.timeline.map((m) => {
                      const accent = MUSEUM_TONE_COLOR[m.tone] ?? 'var(--text-secondary)';
                      return (
                        <div key={m.id} className="relative py-3 first:pt-1 last:pb-1 min-w-0" style={{ borderColor: 'var(--border-subtle)' }}>
                          <span
                            className="absolute -left-[18px] top-4 h-2.5 w-2.5 rounded-full border-2"
                            style={{ backgroundColor: accent, borderColor: 'var(--bg-surface)' }}
                          />
                          <div className="space-y-1 min-w-0">
                            <div className="flex flex-wrap items-center justify-between gap-1.5 min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                                <span
                                  className="rounded px-1.5 py-0.5 text-[10px] font-bold shrink-0"
                                  style={{
                                    backgroundColor: `color-mix(in srgb, ${accent} 16%, transparent)`,
                                    color: accent,
                                  }}
                                >
                                  {m.tag}
                                </span>
                                <span className="text-xs font-bold break-words" style={{ color: 'var(--text-primary)' }}>
                                  {m.title}
                                </span>
                              </div>
                              <span className="font-display text-sm font-bold tabular-nums shrink-0" style={{ color: 'var(--text-muted)' }}>
                                {m.hasExactWeek === true
                                  ? `${formatSeasonLabel(m.season)} W${m.week}`
                                  : formatSeasonLabel(m.season)}
                              </span>
                            </div>
                            <p className="text-[11.5px] leading-relaxed break-words" style={{ color: 'var(--text-secondary)' }}>
                              {m.detail}
                            </p>
                            {m.clubOrTeam && (
                              <div className="text-[10.5px] break-words" style={{ color: 'var(--text-muted)' }}>
                                {m.clubOrTeam}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Turning Points & Honest Regrets */}
            <div
              className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-0 md:divide-x border-t pt-5 min-w-0"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <div className="space-y-2.5 md:pr-5 min-w-0" style={{ borderColor: 'var(--border-subtle)' }}>
                <div className="flex items-center gap-1.5 text-xs font-extrabold" style={{ color: 'var(--accent-emerald)' }}>
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  <span>决定性转折</span>
                </div>
                {careerMuseum.turningPoints.length === 0 ? (
                  <p className="text-xs leading-relaxed break-words" style={{ color: 'var(--text-muted)' }}>
                    这段生涯以平稳节奏走完，未形成剧烈的戏剧性拐点。
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {careerMuseum.turningPoints.map((tp, idx) => (
                      <li
                        key={idx}
                        className="text-xs leading-relaxed break-words flex items-start gap-2"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        <span className="shrink-0 mt-0.5 font-bold" style={{ color: 'var(--accent-emerald)' }}>
                          ·
                        </span>
                        <span className="min-w-0 break-words">{tp}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="space-y-2.5 md:pl-5 min-w-0" style={{ borderColor: 'var(--border-subtle)' }}>
                <div className="flex items-center gap-1.5 text-xs font-extrabold" style={{ color: 'var(--accent-amber)' }}>
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  <span>诚实遗憾与释怀</span>
                </div>
                {careerMuseum.honestRegrets.length > 0 && (
                  <ul className="space-y-2">
                    {careerMuseum.honestRegrets.map((rg, idx) => (
                      <li
                        key={idx}
                        className="text-xs leading-relaxed break-words flex items-start gap-2"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        <span className="shrink-0 mt-0.5 font-bold" style={{ color: 'var(--accent-amber)' }}>
                          ·
                        </span>
                        <span className="min-w-0 break-words">{rg}</span>
                      </li>
                    ))}
                  </ul>
                )}
                <p
                  className="text-[11.5px] leading-relaxed rounded-lg px-3 py-2 break-words"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  {careerMuseum.regretResolutionNote}
                </p>
              </div>
            </div>

            {/* Run 2 Challenge Hooks */}
            <div className="space-y-3 min-w-0 border-t pt-5" style={{ borderColor: 'var(--border-subtle)' }}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <Compass className="h-4 w-4 shrink-0" style={{ color: 'var(--accent-gold)' }} />
                  <h4 className="text-sm font-extrabold" style={{ color: 'var(--text-primary)' }}>
                    下一世启程 · 二周目挑战推荐
                  </h4>
                </div>
                <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  保留当前退役档案，开启全新独立世界线
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 min-w-0">
                {careerMuseum.run2Hooks.map((hook) => {
                  const posLabel =
                    safeGet(POSITION_META, hook.suggestedPosition)?.name ?? hook.suggestedPosition;
                  const natLabel =
                    safeGet(COUNTRIES_MAP, hook.suggestedNationality)?.name ?? hook.suggestedNationality;
                  const isLaunching = launchingHookId === hook.id;
                  return (
                    <div
                      key={hook.id}
                      className="rounded-xl border border-t-2 p-4 flex flex-col justify-between gap-3.5 min-w-0"
                      style={{
                        backgroundColor: 'var(--bg-elevated)',
                        borderColor: 'var(--border-subtle)',
                        borderTopColor: 'var(--accent-lime)',
                      }}
                    >
                      <div className="space-y-2 min-w-0">
                        <div className="flex flex-wrap items-start justify-between gap-2 min-w-0">
                          <h5 className="text-sm font-black break-words min-w-0" style={{ color: 'var(--text-primary)' }}>
                            {hook.title}
                          </h5>
                          <span
                            className="rounded px-2 py-0.5 text-[10px] font-semibold shrink-0"
                            style={{
                              backgroundColor: 'color-mix(in srgb, var(--accent-emerald) 14%, transparent)',
                              color: 'var(--accent-emerald)',
                            }}
                          >
                            {natLabel} · {posLabel}
                          </span>
                        </div>
                        <p className="text-xs font-semibold break-words" style={{ color: 'var(--accent-gold)' }}>
                          {hook.tagline}
                        </p>
                        <p className="text-[11.5px] leading-relaxed break-words" style={{ color: 'var(--text-secondary)' }}>
                          {hook.inspirationNote}
                        </p>
                      </div>
                      <button
                        type="button"
                        data-testid="run2-hook-btn"
                        disabled={launchingHookId !== null}
                        onClick={() => void handleStartRun2(hook)}
                        className="cta-stadium w-full inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-extrabold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed min-w-0 break-words"
                      >
                        <span className="truncate">{isLaunching ? '正在准备新档...' : '以此挑战开启下一世'}</span>
                        <ArrowRight className="h-3.5 w-3.5 shrink-0" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Active Career Header */}
      <div
        className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border p-5"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex items-center gap-3.5 min-w-0">
          <ClubCrest
            clubId={displayClubId}
            clubName={displayClubName}
            primaryColor={safePrimaryColor}
            secondaryColor={safeSecondaryColor}
            isFreeAgent={displayIsFreeAgent}
            size={38}
          />
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest mb-0.5" style={{ color: 'var(--accent-gold)' }}>
              <History className="h-3.5 w-3.5 shrink-0" />
              <span>生涯档案室 · CAREER ARCHIVE</span>
            </div>
            <h2 className="text-xl font-extrabold truncate" style={{ color: 'var(--text-primary)' }}>
              {safePlayerName} 的职业履历
            </h2>
            <p className="text-xs mt-0.5 tabular-nums break-words" style={{ color: 'var(--text-secondary)' }}>
              {countryName} · {posName} · 国家队 {safeNatCaps} 场 / {safeNatGoals} 球 / {safeNatAssists} 助
            </p>
          </div>
        </div>

        {!player.retired && (
          <div>
            {!confirmRetire ? (
              <button
                type="button"
                onClick={() => setConfirmRetire(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold transition-colors cursor-pointer"
                style={{
                  borderColor: 'color-mix(in srgb, var(--accent-crimson) 42%, transparent)',
                  color: 'var(--accent-crimson)',
                  backgroundColor: 'color-mix(in srgb, var(--accent-crimson) 10%, transparent)',
                }}
              >
                <LogOut className="h-3.5 w-3.5" />
                主动宣布退役
              </button>
            ) : (
              <div
                className="flex flex-col gap-2 rounded-xl border p-3 max-w-sm"
                style={{
                  backgroundColor: 'color-mix(in srgb, var(--accent-crimson) 8%, var(--bg-elevated))',
                  borderColor: 'color-mix(in srgb, var(--accent-crimson) 42%, transparent)',
                }}
              >
                <div className="text-xs font-bold" style={{ color: 'var(--accent-crimson)' }}>
                  确认挂靴退役？（不可撤销，将载入传奇殿堂）
                </div>
                <select
                  value={retireReason}
                  onChange={(e) => setRetireReason(e.target.value)}
                  className="rounded-lg border px-2.5 py-1.5 text-xs outline-none"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                >
                  {RETIRE_REASONS.map((r) => (
                    <option key={r} value={r}>{r}</option>
                  ))}
                </select>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={retiring}
                    onClick={() => void handleRetire()}
                    className="flex-1 rounded-lg px-3 py-1.5 text-xs font-bold cursor-pointer disabled:opacity-50"
                    style={{ backgroundColor: 'var(--accent-crimson)', color: '#fff' }}
                  >
                    {retiring ? '撰写人物志...' : '确认正式挂靴'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmRetire(false)}
                    className="rounded-lg border px-3 py-1.5 text-xs cursor-pointer"
                    style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)', backgroundColor: 'var(--bg-surface)' }}
                  >
                    取消
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Season-by-season stats table */}
      <div
        className="overflow-hidden rounded-2xl border"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
      >
        <div
          className="flex items-center gap-2 border-b px-5 py-3.5"
          style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-elevated)' }}
        >
          <Calendar className="h-4 w-4" style={{ color: 'var(--accent-emerald)' }} />
          <h3 className="text-sm sm:text-base font-extrabold" style={{ color: 'var(--text-primary)' }}>
            分赛季数据总表
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] border-collapse text-xs">
            <thead>
              <tr
                className="border-b text-[11px] font-semibold uppercase tracking-wider"
                style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}
              >
                <th className="py-2.5 pl-4 pr-2 text-left">赛季</th>
                <th className="py-2.5 px-2 text-center">年龄</th>
                <th className="py-2.5 px-2 text-left">俱乐部</th>
                <th className="py-2.5 px-2 text-left">联赛</th>
                <th className="py-2.5 px-2 text-right">出场/首发</th>
                <th className="py-2.5 px-2 text-right">进球</th>
                <th className="py-2.5 px-2 text-right">助攻</th>
                <th className="py-2.5 px-2 text-right">评分</th>
                <th className="py-2.5 px-2 text-right">xG / xA</th>
                <th className="py-2.5 pl-2 pr-4 text-left">荣誉</th>
              </tr>
            </thead>
            <tbody>
              {combinedRows.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-10 text-center" style={{ color: 'var(--text-muted)' }}>
                    尚未留下正式出场记录。
                  </td>
                </tr>
              ) : (
                combinedRows.map((row, idx) => (
                  <tr
                    key={`${row.season}-${row.clubId}-${idx}`}
                    className="border-b"
                    style={{
                      borderColor: 'var(--border-subtle)',
                      backgroundColor: row.isCurrent
                        ? 'color-mix(in srgb, var(--accent-emerald) 8%, transparent)'
                        : 'transparent',
                    }}
                  >
                    <td className="py-2.5 pl-4 pr-2 font-bold tabular-nums whitespace-nowrap" style={{ color: 'var(--text-primary)' }}>
                      {formatSeasonLabel(row.season)}
                      {row.isCurrent && (
                        <span
                          className="ml-1.5 rounded px-1 py-0.5 text-[10px] font-bold"
                          style={{ backgroundColor: 'color-mix(in srgb, var(--accent-emerald) 20%, transparent)', color: 'var(--accent-emerald)' }}
                        >
                          进行中
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-2 text-center tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                      {row.age}
                    </td>
                    <td className="py-2.5 px-2 font-semibold" style={{ color: 'var(--text-primary)' }}>
                      {row.clubName}
                      {row.isLoan && (
                        <span className="ml-1 text-[10px]" style={{ color: 'var(--accent-sky)' }}>(租)</span>
                      )}
                    </td>
                    <td className="py-2.5 px-2" style={{ color: 'var(--text-secondary)' }}>
                      {row.leagueName}
                    </td>
                    <td className="py-2.5 px-2 text-right tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                      {row.appearances}/{row.starts}
                    </td>
                    <td className="py-2.5 px-2 text-right font-display text-sm font-bold tabular-nums" style={{ color: 'var(--accent-emerald)' }}>
                      {row.goals}
                    </td>
                    <td className="py-2.5 px-2 text-right font-display text-sm font-bold tabular-nums" style={{ color: 'var(--accent-sky)' }}>
                      {row.assists}
                    </td>
                    <td className="py-2.5 px-2 text-right font-display text-sm font-bold tabular-nums" style={{ color: 'var(--accent-gold)' }}>
                      {row.appearances > 0 ? row.avgRating.toFixed(2) : '—'}
                    </td>
                    <td className="py-2.5 px-2 text-right tabular-nums" style={{ color: 'var(--text-muted)' }}>
                      {row.xg.toFixed(1)}/{row.xa.toFixed(1)}
                    </td>
                    <td className="py-2.5 pl-2 pr-4">
                      {row.trophies.length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          {row.trophies.map((t, ti) => (
                            <span
                              key={`${t}-${ti}`}
                              className="rounded px-1.5 py-0.5 text-[10px] font-semibold"
                              style={{
                                backgroundColor: 'color-mix(in srgb, var(--accent-gold) 16%, transparent)',
                                color: 'var(--accent-gold)',
                              }}
                            >
                              {t}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <span style={{ color: 'var(--text-muted)' }}>—</span>
                      )}
                    </td>
                  </tr>
                ))
              )}

              {/* Totals Row */}
              <tr
                className="font-black"
                style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)' }}
              >
                <td colSpan={4} className="py-3 pl-4 pr-2 text-left">
                  生涯总计（{combinedRows.length} 季）
                </td>
                <td className="py-3 px-2 text-right font-display text-sm tabular-nums">
                  {totals.appearances}/{totals.starts}
                </td>
                <td className="py-3 px-2 text-right font-display text-sm tabular-nums" style={{ color: 'var(--accent-emerald)' }}>
                  {totals.goals}
                </td>
                <td className="py-3 px-2 text-right font-display text-sm tabular-nums" style={{ color: 'var(--accent-sky)' }}>
                  {totals.assists}
                </td>
                <td className="py-3 px-2 text-right font-display text-sm tabular-nums" style={{ color: 'var(--accent-gold)' }}>
                  {totals.appearances > 0 ? totals.avgRating.toFixed(2) : '—'}
                </td>
                <td className="py-3 px-2 text-right tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                  {totals.xg.toFixed(1)}/{totals.xa.toFixed(1)}
                </td>
                <td className="py-3 pl-2 pr-4 font-display text-sm tabular-nums" style={{ color: 'var(--accent-gold)' }}>
                  {totals.trophies} 项荣誉
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {/* Trophy Cabinet */}
      <div
        className="rounded-2xl border p-5 space-y-4"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Award className="h-4 w-4 shrink-0" style={{ color: 'var(--accent-gold)' }} />
            <h3 className="text-base font-extrabold" style={{ color: 'var(--text-primary)' }}>
              奖杯陈列室（共 {trophies.length} 座）
            </h3>
          </div>
          <span className="font-display text-2xl font-bold leading-none tabular-nums" style={{ color: 'var(--accent-gold)' }}>
            {trophies.length}
          </span>
        </div>
        <div
          className="grid grid-cols-1 md:grid-cols-3 gap-4 md:gap-0 md:divide-x rounded-xl p-4"
          style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
        >
          {renderTrophyGroup('传奇殿堂级', legendaryTrophies, 'var(--accent-gold)')}
          {renderTrophyGroup('重要赛事锦标', majorTrophies, 'var(--accent-emerald)')}
          {renderTrophyGroup('个人年度大奖', individualTrophies, 'var(--accent-sky)')}
        </div>
      </div>

      {/* Career Memories Hall of Highlights */}
      <div
        className="rounded-2xl border p-5 space-y-4"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Star className="h-4 w-4 shrink-0" style={{ color: 'var(--accent-gold)' }} />
            <h3 className="text-base font-extrabold" style={{ color: 'var(--text-primary)' }}>
              生涯高光与难忘记忆
            </h3>
          </div>
          <span className="text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
            已铭记 {safeMemories.length} 段关键夜晚
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {renderMemorySpotlight(
            '最辉煌的夜晚 · Greatest Night',
            <Sparkles className="h-3.5 w-3.5 shrink-0" />,
            memorySummary.greatestNight,
            'var(--accent-gold)',
            '尚未写下封神之夜。继续踏上决赛与国家队大战，书写属于你的传奇时刻。',
          )}
          {renderMemorySpotlight(
            '最大的遗憾 · Biggest Regret',
            <CloudRain className="h-3.5 w-3.5 shrink-0" />,
            memorySummary.biggestRegret,
            'var(--accent-crimson)',
            '至今未留下重大遗憾时刻——保持这份冷静与好运！',
          )}
        </div>

        <div className="space-y-2 pt-1">
          <div className="text-xs font-bold border-b pb-1.5" style={{ color: 'var(--text-secondary)', borderColor: 'var(--border-subtle)' }}>
            生涯最重要的 5 场比赛（Top 5 Matches）
          </div>
          {memorySummary.topFiveMatches.length === 0 ? (
            <div
              className="rounded-xl py-6 text-center text-xs"
              style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-muted)' }}
            >
              关键战役的高光与转折记忆将在此永久陈列。
            </div>
          ) : (
            <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
              {memorySummary.topFiveMatches.map((mem, idx) => {
                const tagMeta = safeGet(MEMORY_TAG_META, mem.tag) ?? {
                  label: mem.tag,
                  color: 'var(--text-secondary)',
                };
                return (
                  <div
                    key={mem.id}
                    className="py-2.5 flex flex-wrap items-center justify-between gap-2 min-w-0"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                      <span
                        className="font-display w-5 h-5 rounded-md text-xs font-bold tabular-nums flex items-center justify-center shrink-0 mt-0.5"
                        style={{
                          backgroundColor:
                            idx === 0
                              ? 'color-mix(in srgb, var(--accent-gold) 22%, transparent)'
                              : 'var(--bg-elevated)',
                          color: idx === 0 ? 'var(--accent-gold)' : 'var(--text-secondary)',
                        }}
                      >
                        {idx + 1}
                      </span>
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className="rounded px-1.5 py-0.5 text-[10px] font-bold shrink-0"
                            style={{
                              backgroundColor: `color-mix(in srgb, ${tagMeta.color} 16%, transparent)`,
                              color: tagMeta.color,
                            }}
                          >
                            {tagMeta.label}
                          </span>
                          <span className="text-xs font-bold break-words" style={{ color: 'var(--text-primary)' }}>
                            {mem.headline}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                          <span>{formatSeasonLabel(mem.season)} W{mem.week}</span>
                          <span>{mem.competitionName}</span>
                          <span>vs {mem.opponentName}</span>
                          {mem.minute > 0 && <span>{mem.minute}&apos;</span>}
                        </div>
                      </div>
                    </div>
                    <span
                      className="font-display rounded-lg px-2.5 py-1 text-base font-bold tabular-nums leading-none shrink-0"
                      style={{
                        backgroundColor: 'var(--bg-elevated)',
                        color: tagMeta.color,
                      }}
                    >
                      {mem.scoreline}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Cross-Season Causal Echoes Ledger */}
      <div
        className="rounded-2xl border p-5 space-y-3 min-w-0"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
      >
        <div
          className="flex flex-wrap items-center justify-between gap-2 border-b pb-3"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center gap-2">
            <GitBranch className="h-4 w-4 shrink-0" style={{ color: 'var(--accent-sky)' }} />
            <h3 className="text-base font-extrabold" style={{ color: 'var(--text-primary)' }}>
              跨赛季因果回响录
            </h3>
          </div>
          <span className="font-display text-sm font-bold tabular-nums" style={{ color: 'var(--text-muted)' }}>
            共 {causalEchoes.length} 段回响
          </span>
        </div>

        {causalEchoes.length === 0 ? (
          <div
            className="rounded-xl py-8 px-4 text-center text-xs"
            style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-muted)' }}
          >
            过往的抉择、旧友与遗憾正在岁月里沉淀，跨赛季的因果回响将陆续在此铭刻。
          </div>
        ) : (
          <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
            {causalEchoes.map((echo) => (
              <div
                key={echo.id}
                className="py-3 first:pt-1 last:pb-1 space-y-1.5 min-w-0"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span
                    className="text-sm font-bold break-words min-w-0"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    {echo.title}
                  </span>
                  <span
                    className="font-display rounded-md px-2 py-0.5 text-xs font-bold tabular-nums shrink-0"
                    style={{
                      color: 'var(--accent-sky)',
                      backgroundColor: 'color-mix(in srgb, var(--accent-sky) 12%, transparent)',
                    }}
                  >
                    {formatSeasonLabel(echo.sourceSeason)} → {formatSeasonLabel(echo.triggeredSeason)}
                  </span>
                </div>
                <div className="space-y-1 text-xs leading-relaxed break-words">
                  <p style={{ color: 'var(--text-secondary)' }}>
                    <span className="font-bold mr-1" style={{ color: 'var(--text-muted)' }}>
                      起因：
                    </span>
                    {echo.originSummary}
                  </p>
                  <p style={{ color: 'var(--text-primary)' }}>
                    <span className="font-bold mr-1" style={{ color: 'var(--accent-gold)' }}>
                      回响：
                    </span>
                    {echo.echoSummary}
                  </p>
                </div>
                {sanitizeOptionalDisplayText(echo.choiceLabel) && (
                  <div className="pt-0.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span
                      className="rounded px-2 py-0.5 font-semibold break-words"
                      style={{
                        color: 'var(--accent-emerald)',
                        backgroundColor: 'color-mix(in srgb, var(--accent-emerald) 14%, transparent)',
                      }}
                    >
                      玩家抉择：{sanitizeOptionalDisplayText(echo.choiceLabel)}
                    </span>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Milestones & Story Arcs */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Milestones Timeline */}
        <div
          className="lg:col-span-7 rounded-2xl border p-5"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="mb-3 flex items-center gap-2 border-b pb-3" style={{ borderColor: 'var(--border-subtle)' }}>
            <Milestone className="h-4 w-4 shrink-0" style={{ color: 'var(--accent-emerald)' }} />
            <h3 className="text-base font-extrabold" style={{ color: 'var(--text-primary)' }}>
              生涯大事记时间线
            </h3>
          </div>
          {milestones.length === 0 ? (
            <div className="rounded-xl py-10 text-center text-xs" style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-muted)' }}>
              你的职业生涯第一页才刚刚翻开。
            </div>
          ) : (
            <div className="relative pl-5 max-h-[420px] overflow-y-auto">
              <div
                className="absolute left-1.5 top-3 bottom-3 w-px"
                style={{ backgroundColor: 'var(--border-strong)' }}
              />
              <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                {[...milestones].reverse().map((m, idx) => {
                  const badge = safeGet(MILESTONE_LABELS, m.category) ?? {
                    label: '纪事',
                    color: 'var(--text-secondary)',
                  };
                  return (
                    <div key={`${m.season}-${m.week}-${idx}`} className="relative py-2.5 first:pt-1 last:pb-1" style={{ borderColor: 'var(--border-subtle)' }}>
                      <span
                        className="absolute -left-[18px] top-3.5 h-2.5 w-2.5 rounded-full border-2"
                        style={{
                          backgroundColor: badge.color,
                          borderColor: 'var(--bg-surface)',
                        }}
                      />
                      <div>
                        <div className="flex flex-wrap items-center justify-between gap-2 mb-0.5">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className="rounded px-1.5 py-0.5 text-[10px] font-bold shrink-0"
                              style={{
                                backgroundColor: `color-mix(in srgb, ${badge.color} 18%, transparent)`,
                                color: badge.color,
                              }}
                            >
                              {badge.label}
                            </span>
                            <span className="text-xs sm:text-sm font-bold break-words" style={{ color: 'var(--text-primary)' }}>
                              {m.title}
                            </span>
                          </div>
                          <span className="font-display text-sm font-bold tabular-nums shrink-0" style={{ color: 'var(--text-muted)' }}>
                            {formatSeasonLabel(m.season)} W{m.week}
                          </span>
                        </div>
                        <p className="text-xs leading-relaxed break-words" style={{ color: 'var(--text-secondary)' }}>{m.detail}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Story Arcs */}
        <div
          className="lg:col-span-5 rounded-2xl border p-5"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="mb-3 flex items-center gap-2 border-b pb-3" style={{ borderColor: 'var(--border-subtle)' }}>
            <BookOpen className="h-4 w-4 shrink-0" style={{ color: 'var(--accent-amber)' }} />
            <h3 className="text-base font-extrabold" style={{ color: 'var(--text-primary)' }}>
              生涯剧情弧概览
            </h3>
          </div>
          <div className="divide-y max-h-[420px] overflow-y-auto" style={{ borderColor: 'var(--border-subtle)' }}>
            {storyArcs.map(({ meta, progress, status }) => {
              const statusMeta =
                status === 'completed'
                  ? { label: '已完结', color: 'var(--accent-gold)' }
                  : status === 'active'
                    ? { label: `进行中 · 第${progress.stage}/${meta.totalStages}幕`, color: 'var(--accent-emerald)' }
                    : { label: '未触发', color: 'var(--text-muted)' };
              const pct = meta.totalStages > 0 ? Math.min(100, Math.round((progress.stage / meta.totalStages) * 100)) : 0;
              return (
                <div
                  key={meta.arcId}
                  className="py-3 first:pt-1 last:pb-1"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="text-xs sm:text-sm font-bold flex items-center gap-1.5 min-w-0" style={{ color: 'var(--text-primary)' }}>
                      {status === 'completed' ? (
                        <Sparkles className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-gold)' }} />
                      ) : status === 'active' ? (
                        <Flag className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-emerald)' }} />
                      ) : null}
                      <span className="truncate">{meta.title}</span>
                    </span>
                    <span className="text-[10px] font-bold shrink-0" style={{ color: statusMeta.color }}>
                      {statusMeta.label}
                    </span>
                  </div>
                  <p className="text-[11px] mb-2 leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                    {meta.description}
                  </p>
                  <div className="h-1.5 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bg-elevated)' }}>
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${status === 'completed' ? 100 : pct}%`,
                        backgroundColor: status === 'completed' ? 'var(--accent-gold)' : 'var(--accent-emerald)',
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};

export default CareerArchiveTab;
