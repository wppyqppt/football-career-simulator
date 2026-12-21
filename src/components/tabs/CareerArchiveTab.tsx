import React, { useMemo, useState } from 'react';
import {
  Award,
  BookOpen,
  Calendar,
  CloudRain,
  Crown,
  Flag,
  GitBranch,
  History,
  LogOut,
  Milestone,
  Sparkles,
  Star,
  Trophy,
} from 'lucide-react';
import type { CareerMatchMemory, CareerMemoryTag, SeasonStats, TrophyRecord } from '../../engine/types';
import { COUNTRIES_MAP } from '../../data/countries';
import { formatSeasonLabel, POSITION_META } from '../../engine/constants';
import { summarizeCareerMemories } from '../../engine/careerMemories';
import { getStoryArcSummaries } from '../../engine/narrativeEngine';
import { useGameStore } from '../../store/useGameStore';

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

export const CareerArchiveTab: React.FC = () => {
  const game = useGameStore((s) => s.game);
  const lastHallOfFameEntry = useGameStore((s) => s.lastHallOfFameEntry);
  const retireCareer = useGameStore((s) => s.retireCareer);
  const returnToTitle = useGameStore((s) => s.returnToTitle);

  const [confirmRetire, setConfirmRetire] = useState(false);
  const [retireReason, setRetireReason] = useState(RETIRE_REASONS[0]);
  const [retiring, setRetiring] = useState(false);

  const storyArcs = useMemo(() => (game ? getStoryArcSummaries(game) : []), [game]);
  const memorySummary = useMemo(
    () => summarizeCareerMemories(game?.player.careerMemories),
    [game?.player.careerMemories],
  );
  const causalEchoes = useMemo(
    () => [...(game?.causalEchoes ?? [])].reverse(),
    [game?.causalEchoes],
  );

  const combinedRows: (SeasonStats & { isCurrent?: boolean })[] = useMemo(() => {
    if (!game) return [];
    const hist = game.seasonHistory.map((s) => ({ ...s, isCurrent: false }));
    const cur = game.player.currentSeasonStats;
    const alreadyIn = hist.some((s) => s.season === cur.season && s.clubId === cur.clubId);
    if (!game.player.retired && !alreadyIn) {
      hist.push({ ...cur, isCurrent: true });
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

  const { player, trophies, milestones } = game;
  const legendaryTrophies = trophies.filter((t) => t.tier === 'legendary');
  const majorTrophies = trophies.filter((t) => t.tier === 'major' || t.tier === 'minor');
  const individualTrophies = trophies.filter((t) => t.tier === 'individual');

  const hofCard = lastHallOfFameEntry;
  const countryName = COUNTRIES_MAP[player.nationality]?.name ?? player.nationality;
  const posName = POSITION_META[player.position]?.name ?? player.position;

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

  const renderMemorySpotlight = (
    title: string,
    icon: React.ReactNode,
    memory: CareerMatchMemory | null,
    accent: string,
    emptyText: string,
  ) => (
    <div
      className="rounded-xl border p-4 flex flex-col gap-2.5"
      style={{
        backgroundColor: 'var(--bg-elevated)',
        borderColor: memory
          ? `color-mix(in srgb, ${accent} 42%, transparent)`
          : 'var(--border-subtle)',
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-extrabold" style={{ color: accent }}>
          {icon}
          {title}
        </span>
        {memory && (
          <span
            className="rounded px-1.5 py-0.5 text-[10px] font-bold"
            style={{
              backgroundColor: `color-mix(in srgb, ${MEMORY_TAG_META[memory.tag]?.color ?? accent} 16%, transparent)`,
              color: MEMORY_TAG_META[memory.tag]?.color ?? accent,
            }}
          >
            {MEMORY_TAG_META[memory.tag]?.label ?? memory.tag}
          </span>
        )}
      </div>
      {memory ? (
        <div className="space-y-1.5">
          <div className="text-sm font-black leading-snug" style={{ color: 'var(--text-primary)' }}>
            {memory.headline}
          </div>
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] tabular-nums" style={{ color: 'var(--text-secondary)' }}>
            <span>{formatSeasonLabel(memory.season)} · W{memory.week}</span>
            <span>{memory.competitionName}</span>
            <span>vs {memory.opponentName}</span>
            <span className="font-bold" style={{ color: accent }}>比分 {memory.scoreline}</span>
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
      className="rounded-xl border p-4"
      style={{
        backgroundColor: 'var(--bg-elevated)',
        borderColor: items.length > 0 ? `color-mix(in srgb, ${accent} 32%, transparent)` : 'var(--border-subtle)',
      }}
    >
      <div className="mb-3 flex items-center justify-between">
        <span className="inline-flex items-center gap-1.5 text-xs font-bold" style={{ color: accent }}>
          <Trophy className="h-3.5 w-3.5" />
          {title}
        </span>
        <span className="text-xs font-black tabular-nums" style={{ color: 'var(--text-muted)' }}>
          {items.length}
        </span>
      </div>
      {items.length === 0 ? (
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>暂未斩获此类荣誉</p>
      ) : (
        <div className="space-y-2">
          {items.map((t) => (
            <div
              key={t.id}
              className="rounded-lg border px-3 py-2 flex items-center justify-between gap-2"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
            >
              <div className="min-w-0">
                <div className="text-xs font-bold truncate" style={{ color: 'var(--text-primary)' }}>
                  {t.name}
                </div>
                <div className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                  {t.clubName}
                </div>
              </div>
              <span className="shrink-0 text-[11px] font-bold tabular-nums" style={{ color: accent }}>
                {formatSeasonLabel(t.season)}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-5">
      {/* Retired Biography Special Edition */}
      {player.retired && (
        <div
          className="overflow-hidden rounded-2xl border-2 shadow-2xl"
          style={{
            borderColor: 'var(--accent-gold)',
            background:
              'linear-gradient(145deg, color-mix(in srgb, var(--accent-gold) 14%, var(--bg-surface)) 0%, var(--bg-surface) 58%, color-mix(in srgb, var(--accent-emerald) 10%, var(--bg-surface)) 100%)',
          }}
        >
          <div className="border-b px-6 py-4 flex flex-wrap items-center justify-between gap-3" style={{ borderColor: 'color-mix(in srgb, var(--accent-gold) 30%, transparent)' }}>
            <div>
              <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.22em] mb-1" style={{ color: 'var(--accent-gold)' }}>
                <Crown className="h-3.5 w-3.5" />
                <span>退役人物志 · LEGENDARY FAREWELL</span>
              </div>
              <h2 className="text-2xl sm:text-3xl font-black tracking-tight" style={{ color: 'var(--text-primary)' }}>
                {player.name} 绿茵谢幕专刊
              </h2>
              <p className="text-xs mt-1" style={{ color: 'var(--text-secondary)' }}>
                {countryName} · {posName} · {player.age} 岁挂靴 · {player.retirementReason ?? '在掌声中告别赛场'}
              </p>
            </div>
            {hofCard && (
              <div
                className="rounded-2xl border px-4 py-2.5 text-center"
                style={{
                  backgroundColor: 'color-mix(in srgb, var(--accent-gold) 14%, var(--bg-elevated))',
                  borderColor: 'color-mix(in srgb, var(--accent-gold) 50%, transparent)',
                }}
              >
                <div className="text-[10px] font-bold uppercase tracking-widest" style={{ color: 'var(--accent-gold)' }}>
                  殿堂评级
                </div>
                <div className="text-lg font-black" style={{ color: 'var(--text-primary)' }}>
                  {hofCard.legacyTier}
                </div>
                <div className="text-[11px] font-bold tabular-nums" style={{ color: 'var(--accent-emerald)' }}>
                  传奇指数 {hofCard.legacyScore}
                </div>
              </div>
            )}
          </div>

          <div className="p-6 space-y-5">
            {player.retirementBiography && (
              <div
                className="rounded-xl border-l-4 p-5 text-sm sm:text-[15px] leading-8 whitespace-pre-line"
                style={{
                  borderLeftColor: 'var(--accent-gold)',
                  backgroundColor: 'var(--bg-elevated)',
                  color: 'var(--text-primary)',
                }}
              >
                {player.retirementBiography}
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
              {[
                { label: '总出场', value: String(totals.appearances) },
                { label: '总进球', value: String(totals.goals), color: 'var(--accent-emerald)' },
                { label: '总助攻', value: String(totals.assists), color: 'var(--accent-sky)' },
                { label: '国家队出场', value: String(player.nationalTeamCaps) },
                { label: '奖杯总数', value: String(trophies.length), color: 'var(--accent-gold)' },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="rounded-xl border p-3 text-center"
                  style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
                >
                  <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{stat.label}</div>
                  <div className="text-xl font-black tabular-nums mt-0.5" style={{ color: stat.color ?? 'var(--text-primary)' }}>
                    {stat.value}
                  </div>
                </div>
              ))}
            </div>

            {causalEchoes.length > 0 && (
              <div
                className="rounded-xl border p-4 space-y-2.5 min-w-0"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'color-mix(in srgb, var(--accent-gold) 32%, transparent)',
                }}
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
                <div className="space-y-2">
                  {causalEchoes.slice(0, 3).map((echo) => (
                    <div
                      key={echo.id}
                      className="rounded-lg border px-3 py-2 space-y-1 min-w-0"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <span
                          className="text-xs font-bold break-words"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          {echo.title}
                        </span>
                        <span
                          className="rounded px-1.5 py-0.5 text-[10px] font-bold tabular-nums shrink-0"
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
                      {echo.choiceLabel && (
                        <div className="text-[10.5px] break-words" style={{ color: 'var(--accent-emerald)' }}>
                          抉择：{echo.choiceLabel}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-wrap justify-end gap-3">
              <button
                type="button"
                onClick={returnToTitle}
                className="inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-bold cursor-pointer"
                style={{ backgroundColor: 'var(--accent-gold)', color: '#141003' }}
              >
                <Crown className="h-4 w-4" />
                返回标题页查看传奇殿堂
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Active Career Header */}
      <div
        className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border p-5"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
      >
        <div>
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest mb-1" style={{ color: 'var(--accent-gold)' }}>
            <History className="h-3.5 w-3.5" />
            <span>生涯档案室 · CAREER ARCHIVE</span>
          </div>
          <h2 className="text-xl font-extrabold" style={{ color: 'var(--text-primary)' }}>
            {player.name} 的职业履历
          </h2>
          <p className="text-xs mt-1 tabular-nums" style={{ color: 'var(--text-secondary)' }}>
            {countryName} · {posName} · 国家队 {player.nationalTeamCaps} 场 / {player.nationalTeamGoals} 球 / {player.nationalTeamAssists} 助
          </p>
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
                    <td className="py-2.5 px-2 text-right font-bold tabular-nums" style={{ color: 'var(--accent-emerald)' }}>
                      {row.goals}
                    </td>
                    <td className="py-2.5 px-2 text-right font-bold tabular-nums" style={{ color: 'var(--accent-sky)' }}>
                      {row.assists}
                    </td>
                    <td className="py-2.5 px-2 text-right font-bold tabular-nums" style={{ color: 'var(--accent-gold)' }}>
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
                <td className="py-3 px-2 text-right tabular-nums">
                  {totals.appearances}/{totals.starts}
                </td>
                <td className="py-3 px-2 text-right tabular-nums" style={{ color: 'var(--accent-emerald)' }}>
                  {totals.goals}
                </td>
                <td className="py-3 px-2 text-right tabular-nums" style={{ color: 'var(--accent-sky)' }}>
                  {totals.assists}
                </td>
                <td className="py-3 px-2 text-right tabular-nums" style={{ color: 'var(--accent-gold)' }}>
                  {totals.appearances > 0 ? totals.avgRating.toFixed(2) : '—'}
                </td>
                <td className="py-3 px-2 text-right tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                  {totals.xg.toFixed(1)}/{totals.xa.toFixed(1)}
                </td>
                <td className="py-3 pl-2 pr-4 tabular-nums" style={{ color: 'var(--accent-gold)' }}>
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
        <div className="flex items-center gap-2">
          <Award className="h-4 w-4" style={{ color: 'var(--accent-gold)' }} />
          <h3 className="text-base font-extrabold" style={{ color: 'var(--text-primary)' }}>
            奖杯陈列室（共 {trophies.length} 座）
          </h3>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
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
            <Star className="h-4 w-4" style={{ color: 'var(--accent-gold)' }} />
            <h3 className="text-base font-extrabold" style={{ color: 'var(--text-primary)' }}>
              生涯高光与难忘记忆
            </h3>
          </div>
          <span className="text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
            已铭记 {player.careerMemories?.length ?? 0} 段关键夜晚
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {renderMemorySpotlight(
            '最辉煌的夜晚 · Greatest Night',
            <Sparkles className="h-3.5 w-3.5" />,
            memorySummary.greatestNight,
            'var(--accent-gold)',
            '尚未写下封神之夜。继续踏上决赛与国家队大战，书写属于你的传奇时刻。',
          )}
          {renderMemorySpotlight(
            '最大的遗憾 · Biggest Regret',
            <CloudRain className="h-3.5 w-3.5" />,
            memorySummary.biggestRegret,
            'var(--accent-crimson)',
            '至今未留下重大遗憾时刻——保持这份冷静与好运！',
          )}
        </div>

        <div className="space-y-2">
          <div className="text-xs font-bold" style={{ color: 'var(--text-secondary)' }}>
            生涯最重要的 5 场比赛（Top 5 Matches）
          </div>
          {memorySummary.topFiveMatches.length === 0 ? (
            <div
              className="rounded-xl border border-dashed py-6 text-center text-xs"
              style={{ borderColor: 'var(--border-strong)', color: 'var(--text-muted)' }}
            >
              关键战役的高光与转折记忆将在此永久陈列。
            </div>
          ) : (
            <div className="space-y-2">
              {memorySummary.topFiveMatches.map((mem, idx) => {
                const tagMeta = MEMORY_TAG_META[mem.tag] ?? {
                  label: mem.tag,
                  color: 'var(--text-secondary)',
                };
                return (
                  <div
                    key={mem.id}
                    className="rounded-xl border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                      <span
                        className="w-5 h-5 rounded-md text-[11px] font-black tabular-nums flex items-center justify-center shrink-0 mt-0.5"
                        style={{
                          backgroundColor:
                            idx === 0
                              ? 'color-mix(in srgb, var(--accent-gold) 22%, transparent)'
                              : 'var(--bg-surface)',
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
                      className="rounded-lg border px-2.5 py-1 text-xs font-black tabular-nums shrink-0"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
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
        className="rounded-2xl border p-5 space-y-4 min-w-0"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <GitBranch className="h-4 w-4" style={{ color: 'var(--accent-sky)' }} />
            <h3 className="text-base font-extrabold" style={{ color: 'var(--text-primary)' }}>
              跨赛季因果回响录
            </h3>
          </div>
          <span className="text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
            共 {causalEchoes.length} 段回响
          </span>
        </div>

        {causalEchoes.length === 0 ? (
          <div
            className="rounded-xl border border-dashed py-8 px-4 text-center text-xs"
            style={{ borderColor: 'var(--border-strong)', color: 'var(--text-muted)' }}
          >
            过往的抉择、旧友与遗憾正在岁月里沉淀，跨赛季的因果回响将陆续在此铭刻。
          </div>
        ) : (
          <div className="space-y-2.5">
            {causalEchoes.map((echo) => (
              <div
                key={echo.id}
                className="rounded-xl border p-3.5 space-y-2 min-w-0"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span
                    className="text-sm font-bold break-words min-w-0"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    {echo.title}
                  </span>
                  <span
                    className="rounded-md px-2 py-0.5 text-[10.5px] font-bold tabular-nums shrink-0 border"
                    style={{
                      color: 'var(--accent-sky)',
                      backgroundColor: 'color-mix(in srgb, var(--accent-sky) 12%, transparent)',
                      borderColor: 'color-mix(in srgb, var(--accent-sky) 35%, transparent)',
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
                {echo.choiceLabel && (
                  <div className="pt-1 flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span
                      className="rounded px-2 py-0.5 font-semibold break-words"
                      style={{
                        color: 'var(--accent-emerald)',
                        backgroundColor: 'color-mix(in srgb, var(--accent-emerald) 14%, transparent)',
                      }}
                    >
                      玩家抉择：{echo.choiceLabel}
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
          <div className="mb-4 flex items-center gap-2">
            <Milestone className="h-4 w-4" style={{ color: 'var(--accent-emerald)' }} />
            <h3 className="text-base font-extrabold" style={{ color: 'var(--text-primary)' }}>
              生涯大事记时间线
            </h3>
          </div>
          {milestones.length === 0 ? (
            <div className="rounded-xl border border-dashed py-10 text-center text-xs" style={{ borderColor: 'var(--border-strong)', color: 'var(--text-muted)' }}>
              你的职业生涯第一页才刚刚翻开。
            </div>
          ) : (
            <div className="relative space-y-3 pl-5 max-h-[420px] overflow-y-auto">
              <div
                className="absolute left-1.5 top-2 bottom-2 w-0.5"
                style={{ backgroundColor: 'var(--border-strong)' }}
              />
              {[...milestones].reverse().map((m, idx) => {
                const badge = MILESTONE_LABELS[m.category] ?? { label: '纪事', color: 'var(--text-secondary)' };
                return (
                  <div key={`${m.season}-${m.week}-${idx}`} className="relative">
                    <span
                      className="absolute -left-[17px] top-2 h-2.5 w-2.5 rounded-full border-2"
                      style={{
                        backgroundColor: badge.color,
                        borderColor: 'var(--bg-surface)',
                      }}
                    />
                    <div
                      className="rounded-xl border p-3"
                      style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                        <div className="flex items-center gap-2">
                          <span
                            className="rounded px-1.5 py-0.5 text-[10px] font-bold"
                            style={{
                              backgroundColor: `color-mix(in srgb, ${badge.color} 18%, transparent)`,
                              color: badge.color,
                            }}
                          >
                            {badge.label}
                          </span>
                          <span className="text-xs sm:text-sm font-bold" style={{ color: 'var(--text-primary)' }}>
                            {m.title}
                          </span>
                        </div>
                        <span className="text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                          {formatSeasonLabel(m.season)} W{m.week}
                        </span>
                      </div>
                      <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>{m.detail}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Story Arcs */}
        <div
          className="lg:col-span-5 rounded-2xl border p-5"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="mb-4 flex items-center gap-2">
            <BookOpen className="h-4 w-4" style={{ color: 'var(--accent-amber)' }} />
            <h3 className="text-base font-extrabold" style={{ color: 'var(--text-primary)' }}>
              生涯剧情弧概览
            </h3>
          </div>
          <div className="space-y-2.5 max-h-[420px] overflow-y-auto">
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
                  className="rounded-xl border p-3"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor:
                      status === 'active'
                        ? 'color-mix(in srgb, var(--accent-emerald) 38%, transparent)'
                        : status === 'completed'
                          ? 'color-mix(in srgb, var(--accent-gold) 35%, transparent)'
                          : 'var(--border-subtle)',
                  }}
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="text-xs sm:text-sm font-bold flex items-center gap-1.5" style={{ color: 'var(--text-primary)' }}>
                      {status === 'completed' ? (
                        <Sparkles className="h-3.5 w-3.5" style={{ color: 'var(--accent-gold)' }} />
                      ) : status === 'active' ? (
                        <Flag className="h-3.5 w-3.5" style={{ color: 'var(--accent-emerald)' }} />
                      ) : null}
                      {meta.title}
                    </span>
                    <span className="text-[10px] font-bold shrink-0" style={{ color: statusMeta.color }}>
                      {statusMeta.label}
                    </span>
                  </div>
                  <p className="text-[11px] mb-2" style={{ color: 'var(--text-secondary)' }}>
                    {meta.description}
                  </p>
                  <div className="h-1.5 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bg-surface)' }}>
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
