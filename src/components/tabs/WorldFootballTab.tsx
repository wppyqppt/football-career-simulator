import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Award,
  Crown,
  Flag,
  Globe,
  Layers,
  Shield,
  Sparkles,
  Table2,
  TrendingUp,
  Trophy,
} from 'lucide-react';
import type { ContinentalCompetitionState, DomesticCupTie, LeagueData } from '../../engine/types';
import { COUNTRIES_MAP } from '../../data/countries';
import { formatSeasonLabel, getRegisteredClubId } from '../../engine/constants';
import { sortStandings } from '../../engine/worldSim';
import { useGameStore } from '../../store/useGameStore';

type WorldSubView = 'leagues' | 'continental' | 'awards';
type LeagueGroupId = 'top5' | 'tier2' | 'springboard' | 'global';

const LEAGUE_GROUPS: { id: LeagueGroupId; label: string; ids: string[] }[] = [
  { id: 'top5', label: '欧洲五大顶级', ids: ['eng_1', 'esp_1', 'ita_1', 'ger_1', 'fra_1'] },
  { id: 'tier2', label: '欧洲五大次级', ids: ['eng_2', 'esp_2', 'ita_2', 'ger_2', 'fra_2'] },
  { id: 'springboard', label: '欧洲跳板', ids: ['por_1', 'ned_1', 'tur_1', 'sco_1', 'bel_1'] },
  { id: 'global', label: '全球联赛', ids: ['bra_1', 'arg_1', 'ksa_1', 'usa_1', 'jpn_1', 'chn_1'] },
];

const COMP_ORDER: ContinentalCompetitionState['id'][] = [
  'ucl',
  'uel',
  'uecl',
  'libertadores',
  'afc_cl',
];

function findLeagueGroup(leagueId: string): LeagueGroupId {
  for (const g of LEAGUE_GROUPS) {
    if (g.ids.includes(leagueId)) return g.id;
  }
  return 'top5';
}

function getZoneColor(
  pos: number,
  total: number,
  league: LeagueData,
): { color: string | null; label: string | null } {
  const { promotionSlots, playoffSlots, relegationSlots, uclSlots, uelSlots, ueclSlots } = league.rules;

  if (league.tier === 2) {
    if (promotionSlots > 0 && pos <= promotionSlots) {
      return { color: 'var(--accent-emerald)', label: '直接升级区' };
    }
    if (playoffSlots > 0 && pos <= promotionSlots + playoffSlots) {
      return { color: 'var(--accent-sky)', label: '升级附加赛' };
    }
  } else {
    if (uclSlots > 0 && pos <= uclSlots) {
      return { color: 'var(--accent-emerald)', label: '欧冠席位' };
    }
    if (uelSlots > 0 && pos <= uclSlots + uelSlots) {
      return { color: 'var(--accent-sky)', label: '欧联席位' };
    }
    if (ueclSlots > 0 && pos <= uclSlots + uelSlots + ueclSlots) {
      return { color: 'var(--accent-gold)', label: '欧协联席位' };
    }
  }

  if (relegationSlots > 0 && pos > total - relegationSlots) {
    return { color: 'var(--accent-crimson)', label: '降级区' };
  }
  return { color: null, label: null };
}

function formatUclFormatLabel(format: ContinentalCompetitionState['format']): string {
  if (format === 'swiss_36') return '36队瑞士轮（2024/25起新制）';
  if (format === 'group_32') return '32队小组赛（经典赛制）';
  return '单败淘汰制';
}

export const WorldFootballTab: React.FC = () => {
  const game = useGameStore((s) => s.game);

  const registeredClubId = game ? getRegisteredClubId(game.player) : null;
  const playerClub = registeredClubId && game ? game.world.clubs[registeredClubId] : undefined;
  const defaultLeagueId = playerClub?.leagueId ?? 'eng_1';

  const [subView, setSubView] = useState<WorldSubView>('leagues');
  const [group, setGroup] = useState<LeagueGroupId>(() => findLeagueGroup(defaultLeagueId));
  const [selectedLeagueId, setSelectedLeagueId] = useState<string>(defaultLeagueId);
  const [selectedCompId, setSelectedCompId] = useState<ContinentalCompetitionState['id']>('ucl');

  const availableGroupLeagues = useMemo(() => {
    if (!game) return [];
    const grp = LEAGUE_GROUPS.find((g) => g.id === group) ?? LEAGUE_GROUPS[0];
    return grp.ids
      .map((id) => game.world.leagues[id])
      .filter((l): l is LeagueData => Boolean(l));
  }, [game, group]);

  if (!game) return null;

  const { world, season } = game;
  const activeLeague =
    world.leagues[selectedLeagueId] ??
    availableGroupLeagues[0] ??
    Object.values(world.leagues)[0];

  const activeRows = activeLeague
    ? sortStandings(world.standings[activeLeague.id] ?? [], world.clubs)
    : [];
  const activeCountry = activeLeague ? COUNTRIES_MAP[activeLeague.countryCode] : undefined;
  const activeCup = activeLeague
    ? world.domesticCups?.[activeLeague.countryCode] ??
      (playerClub ? world.domesticCups?.[playerClub.countryCode] : undefined)
    : playerClub
      ? world.domesticCups?.[playerClub.countryCode]
      : undefined;
  const cupRounds = (() => {
    if (!activeCup) return [] as { roundIndex: number; roundName: string; ties: DomesticCupTie[] }[];
    const byRound = new Map<number, { roundIndex: number; roundName: string; ties: DomesticCupTie[] }>();
    for (const tie of activeCup.ties) {
      let bucket = byRound.get(tie.roundIndex);
      if (!bucket) {
        bucket = { roundIndex: tie.roundIndex, roundName: tie.roundName, ties: [] };
        byRound.set(tie.roundIndex, bucket);
      }
      bucket.ties.push(tie);
    }
    return Array.from(byRound.values()).sort((a, b) => a.roundIndex - b.roundIndex);
  })();

  const handleGroupChange = (nextGroup: LeagueGroupId) => {
    setGroup(nextGroup);
    const ids = LEAGUE_GROUPS.find((g) => g.id === nextGroup)?.ids ?? [];
    const firstValid = ids.find((id) => world.leagues[id]);
    if (firstValid) setSelectedLeagueId(firstValid);
  };

  const continentalList = COMP_ORDER.map((id) => world.continental[id]).filter(
    (c): c is ContinentalCompetitionState => Boolean(c),
  );
  const activeComp =
    world.continental[selectedCompId] ?? continentalList[0] ?? null;
  const intl = world.internationalTournament;
  const awardsDesc = [...world.awardsHistory].sort((a, b) => b.season - a.season);
  const transfersDesc = [...world.transferLog].sort(
    (a, b) => b.season - a.season || b.week - a.week,
  );

  return (
    <div className="space-y-5">
      {/* Header & Subview Switcher */}
      <div
        className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4 sm:p-5"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
      >
        <div>
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest mb-1" style={{ color: 'var(--accent-emerald)' }}>
            <Globe className="h-3.5 w-3.5" />
            <span>世界足坛版图 · {formatSeasonLabel(season)} 赛季</span>
          </div>
          <h2 className="text-xl font-extrabold tracking-tight" style={{ color: 'var(--text-primary)' }}>
            全球 21 联赛 · 洲际杯赛与荣誉殿堂
          </h2>
        </div>

        <div
          className="inline-flex flex-wrap rounded-xl border p-1 gap-1"
          style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
        >
          {[
            { id: 'leagues' as const, label: '多国联赛积分榜', icon: Table2 },
            { id: 'continental' as const, label: '洲际杯赛与国家队', icon: Layers },
            { id: 'awards' as const, label: '转会动态与年度奖项', icon: Trophy },
          ].map((item) => {
            const Icon = item.icon;
            const active = subView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSubView(item.id)}
                className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold transition-colors cursor-pointer"
                style={{
                  backgroundColor: active ? 'var(--accent-emerald)' : 'transparent',
                  color: active ? '#06150e' : 'var(--text-secondary)',
                }}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* =================== SUBVIEW 1: LEAGUES =================== */}
      {subView === 'leagues' && activeLeague && (
        <div className="space-y-4">
          {/* Group selector */}
          <div className="flex flex-wrap gap-2">
            {LEAGUE_GROUPS.map((g) => {
              const active = group === g.id;
              return (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => handleGroupChange(g.id)}
                  className="rounded-xl border px-3.5 py-2 text-xs font-bold transition-colors cursor-pointer"
                  style={{
                    backgroundColor: active
                      ? 'color-mix(in srgb, var(--accent-emerald) 16%, var(--bg-surface))'
                      : 'var(--bg-surface)',
                    borderColor: active
                      ? 'color-mix(in srgb, var(--accent-emerald) 48%, transparent)'
                      : 'var(--border-subtle)',
                    color: active ? 'var(--accent-emerald)' : 'var(--text-secondary)',
                  }}
                >
                  {g.label}
                </button>
              );
            })}
            {playerClub && playerClub.leagueId !== activeLeague.id && (
              <button
                type="button"
                onClick={() => {
                  setGroup(findLeagueGroup(playerClub.leagueId));
                  setSelectedLeagueId(playerClub.leagueId);
                }}
                className="ml-auto inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold cursor-pointer"
                style={{
                  backgroundColor: 'color-mix(in srgb, var(--accent-gold) 12%, transparent)',
                  borderColor: 'color-mix(in srgb, var(--accent-gold) 36%, transparent)',
                  color: 'var(--accent-gold)',
                }}
              >
                <Shield className="h-3.5 w-3.5" />
                回到母队联赛
              </button>
            )}
          </div>

          {/* League pills within group */}
          <div className="flex flex-wrap gap-2">
            {availableGroupLeagues.map((lg) => {
              const active = lg.id === activeLeague.id;
              const isPlayerLeague = playerClub?.leagueId === lg.id;
              return (
                <button
                  key={lg.id}
                  type="button"
                  onClick={() => setSelectedLeagueId(lg.id)}
                  className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer"
                  style={{
                    backgroundColor: active ? 'var(--bg-elevated)' : 'var(--bg-surface)',
                    borderColor: active ? 'var(--border-strong)' : 'var(--border-subtle)',
                    color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                  }}
                >
                  <span>{lg.shortName}</span>
                  {isPlayerLeague && (
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: 'var(--accent-emerald)' }}
                      title="玩家所在联赛"
                    />
                  )}
                </button>
              );
            })}
          </div>

          {/* Standings Card */}
          <div
            className="overflow-hidden rounded-2xl border"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
          >
            <div
              className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4"
              style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-elevated)' }}
            >
              <div>
                <h3 className="text-base sm:text-lg font-extrabold flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
                  <span>{activeLeague.name}</span>
                  <span
                    className="rounded px-1.5 py-0.5 text-[10px] font-bold"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      color: 'var(--text-secondary)',
                      border: '1px solid var(--border-subtle)',
                    }}
                  >
                    T{activeLeague.tier} · {activeCountry?.name ?? activeLeague.countryCode}
                  </span>
                </h3>
                <p className="mt-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  声望 {activeLeague.reputation} · 金球权重 ×{activeLeague.rules.ballonDorLeagueWeight.toFixed(2)} · 边际税率{' '}
                  {Math.round((activeCountry?.taxRate ?? 0.42) * 100)}% · 杯赛：{activeLeague.cupName}
                </p>
              </div>

              {/* Zone Legend */}
              <div className="flex flex-wrap items-center gap-3 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                {activeLeague.tier === 2 ? (
                  <>
                    {activeLeague.rules.promotionSlots > 0 && (
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2.5 w-1.5 rounded-sm" style={{ backgroundColor: 'var(--accent-emerald)' }} />
                        升级
                      </span>
                    )}
                    {activeLeague.rules.playoffSlots > 0 && (
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2.5 w-1.5 rounded-sm" style={{ backgroundColor: 'var(--accent-sky)' }} />
                        附加赛
                      </span>
                    )}
                  </>
                ) : (
                  <>
                    {activeLeague.rules.uclSlots > 0 && (
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2.5 w-1.5 rounded-sm" style={{ backgroundColor: 'var(--accent-emerald)' }} />
                        欧冠
                      </span>
                    )}
                    {activeLeague.rules.uelSlots > 0 && (
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2.5 w-1.5 rounded-sm" style={{ backgroundColor: 'var(--accent-sky)' }} />
                        欧联
                      </span>
                    )}
                    {activeLeague.rules.ueclSlots > 0 && (
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2.5 w-1.5 rounded-sm" style={{ backgroundColor: 'var(--accent-gold)' }} />
                        欧协联
                      </span>
                    )}
                  </>
                )}
                {activeLeague.rules.relegationSlots > 0 && (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-1.5 rounded-sm" style={{ backgroundColor: 'var(--accent-crimson)' }} />
                    降级
                  </span>
                )}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[580px] border-collapse text-xs sm:text-[13px]">
                <thead>
                  <tr
                    className="border-b text-[11px] font-semibold uppercase tracking-wider"
                    style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}
                  >
                    <th className="py-2.5 pl-4 pr-2 text-left w-12">排名</th>
                    <th className="py-2.5 px-2 text-left">球队</th>
                    <th className="py-2.5 px-2 text-right">赛</th>
                    <th className="py-2.5 px-2 text-right">胜</th>
                    <th className="py-2.5 px-2 text-right">平</th>
                    <th className="py-2.5 px-2 text-right">负</th>
                    <th className="py-2.5 px-2 text-right">进 / 失</th>
                    <th className="py-2.5 px-2 text-right">净胜</th>
                    <th className="py-2.5 pl-2 pr-4 text-right">积分</th>
                  </tr>
                </thead>
                <tbody>
                  {activeRows.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-10 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                        新赛季积分榜尚未开赛，推进赛程后自动更新。
                      </td>
                    </tr>
                  ) : (
                    activeRows.map((row, idx) => {
                      const pos = idx + 1;
                      const club = world.clubs[row.clubId];
                      const isPlayer = registeredClubId !== null && row.clubId === registeredClubId;
                      const zone = getZoneColor(pos, activeRows.length, activeLeague);
                      const gd = row.gf - row.ga;
                      return (
                        <tr
                          key={row.clubId}
                          className="border-b transition-colors last:border-b-0"
                          style={{
                            borderColor: 'var(--border-subtle)',
                            backgroundColor: isPlayer
                              ? 'color-mix(in srgb, var(--accent-emerald) 12%, transparent)'
                              : 'transparent',
                            boxShadow: zone.color ? `inset 3px 0 0 ${zone.color}` : undefined,
                          }}
                        >
                          <td className="py-2.5 pl-4 pr-2 font-bold tabular-nums" style={{ color: zone.color ?? 'var(--text-secondary)' }}>
                            {pos}
                          </td>
                          <td className="py-2.5 px-2">
                            <div className="flex items-center gap-2">
                              <span
                                className="inline-block h-2.5 w-2.5 shrink-0 rounded-full border border-white/20"
                                style={{ backgroundColor: club?.primaryColor ?? 'var(--accent-emerald)' }}
                              />
                              <span
                                className={isPlayer ? 'font-black' : 'font-medium'}
                                style={{ color: isPlayer ? 'var(--accent-emerald)' : 'var(--text-primary)' }}
                              >
                                {club?.name ?? row.clubId}
                              </span>
                              {isPlayer && (
                                <span
                                  className="rounded px-1.5 py-0.5 text-[10px] font-bold"
                                  style={{
                                    backgroundColor: 'var(--accent-emerald)',
                                    color: '#06150e',
                                  }}
                                >
                                  母队
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-2.5 px-2 text-right tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                            {row.played}
                          </td>
                          <td className="py-2.5 px-2 text-right tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                            {row.won}
                          </td>
                          <td className="py-2.5 px-2 text-right tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                            {row.drawn}
                          </td>
                          <td className="py-2.5 px-2 text-right tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                            {row.lost}
                          </td>
                          <td className="py-2.5 px-2 text-right tabular-nums" style={{ color: 'var(--text-muted)' }}>
                            {row.gf}/{row.ga}
                          </td>
                          <td
                            className="py-2.5 px-2 text-right font-semibold tabular-nums"
                            style={{
                              color:
                                gd > 0
                                  ? 'var(--accent-emerald)'
                                  : gd < 0
                                    ? 'var(--accent-crimson)'
                                    : 'var(--text-muted)',
                            }}
                          >
                            {gd > 0 ? `+${gd}` : gd}
                          </td>
                          <td className="py-2.5 pl-2 pr-4 text-right font-black tabular-nums" style={{ color: 'var(--text-primary)' }}>
                            {row.points}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Domestic Cup Knockout Bracket Card */}
          {activeCup && cupRounds.length > 0 && (
            <div
              className="overflow-hidden rounded-2xl border"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
            >
              <div
                className="flex flex-wrap items-center justify-between gap-2 border-b px-5 py-3.5"
                style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-elevated)' }}
              >
                <div className="flex items-center gap-2">
                  <Trophy className="h-4 w-4" style={{ color: 'var(--accent-gold)' }} />
                  <h3 className="text-sm sm:text-base font-extrabold" style={{ color: 'var(--text-primary)' }}>
                    {activeCup.name} · 淘汰赛赛程
                  </h3>
                  <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    {COUNTRIES_MAP[activeCup.countryCode]?.name ?? activeCup.countryCode} · {formatSeasonLabel(activeCup.season)}
                  </span>
                </div>
                {activeCup.championClubId ? (
                  <span
                    className="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold"
                    style={{
                      color: 'var(--accent-gold)',
                      backgroundColor: 'color-mix(in srgb, var(--accent-gold) 14%, transparent)',
                      borderColor: 'color-mix(in srgb, var(--accent-gold) 36%, transparent)',
                    }}
                  >
                    <Crown className="h-3.5 w-3.5" />
                    冠军：{world.clubs[activeCup.championClubId]?.name ?? activeCup.championClubId}
                  </span>
                ) : (
                  <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    进行中（16强 → 决赛）
                  </span>
                )}
              </div>

              <div className="p-4 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
                {cupRounds.map((round) => (
                  <div
                    key={round.roundIndex}
                    className="rounded-xl border p-3 space-y-2"
                    style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
                  >
                    <div className="flex items-center justify-between text-[11px] font-bold" style={{ color: 'var(--accent-gold)' }}>
                      <span>{round.roundName}</span>
                      <span className="tabular-nums font-normal" style={{ color: 'var(--text-muted)' }}>
                        W{round.ties[0]?.week}
                      </span>
                    </div>
                    <div className="space-y-1.5">
                      {round.ties.map((tie) => {
                        const home = world.clubs[tie.homeClubId]?.shortName ?? world.clubs[tie.homeClubId]?.name ?? tie.homeClubId;
                        const away = world.clubs[tie.awayClubId]?.shortName ?? world.clubs[tie.awayClubId]?.name ?? tie.awayClubId;
                        const involvesPlayer =
                          registeredClubId !== null &&
                          (tie.homeClubId === registeredClubId || tie.awayClubId === registeredClubId);
                        const homeWon = tie.played && tie.winnerClubId === tie.homeClubId;
                        const awayWon = tie.played && tie.winnerClubId === tie.awayClubId;
                        return (
                          <div
                            key={tie.id}
                            className="rounded-lg border px-2.5 py-1.5 text-[11px]"
                            style={{
                              backgroundColor: involvesPlayer
                                ? 'color-mix(in srgb, var(--accent-emerald) 12%, var(--bg-surface))'
                                : 'var(--bg-surface)',
                              borderColor: involvesPlayer
                                ? 'color-mix(in srgb, var(--accent-emerald) 40%, transparent)'
                                : 'var(--border-subtle)',
                            }}
                          >
                            <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-1.5">
                              <span
                                className={`truncate text-right ${homeWon ? 'font-black' : ''}`}
                                style={{ color: homeWon ? 'var(--accent-emerald)' : tie.played && !homeWon ? 'var(--text-muted)' : 'var(--text-primary)' }}
                              >
                                {home}
                              </span>
                              <span className="font-bold tabular-nums px-1.5 py-0.5 rounded text-[10px]" style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)' }}>
                                {tie.played ? `${tie.homeScore}:${tie.awayScore}` : 'vs'}
                              </span>
                              <span
                                className={`truncate text-left ${awayWon ? 'font-black' : ''}`}
                                style={{ color: awayWon ? 'var(--accent-emerald)' : tie.played && !awayWon ? 'var(--text-muted)' : 'var(--text-primary)' }}
                              >
                                {away}
                              </span>
                            </div>
                            {tie.played && tie.decidedByPenalties && (
                              <div className="text-center text-[9.5px] mt-0.5" style={{ color: 'var(--accent-amber)' }}>
                                点球大战晋级
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* =================== SUBVIEW 2: CONTINENTAL & INTL =================== */}
      {subView === 'continental' && (
        <div className="space-y-4">
          {/* UCL Format Evolution Banner */}
          {world.continental.ucl && (
            <div
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4"
              style={{
                background:
                  'linear-gradient(120deg, color-mix(in srgb, var(--accent-sky) 12%, var(--bg-surface)) 0%, var(--bg-surface) 75%)',
                borderColor: 'color-mix(in srgb, var(--accent-sky) 36%, transparent)',
              }}
            >
              <div className="flex items-start gap-3">
                <span
                  className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border"
                  style={{
                    color: 'var(--accent-sky)',
                    backgroundColor: 'color-mix(in srgb, var(--accent-sky) 14%, transparent)',
                    borderColor: 'color-mix(in srgb, var(--accent-sky) 35%, transparent)',
                  }}
                >
                  <Sparkles className="h-5 w-5" />
                </span>
                <div>
                  <div className="flex flex-wrap items-center gap-2 mb-0.5">
                    <span className="text-sm font-extrabold" style={{ color: 'var(--text-primary)' }}>
                      欧冠赛制历史演进
                    </span>
                    <span
                      className="rounded-full border px-2.5 py-0.5 text-[11px] font-bold"
                      style={{
                        color: 'var(--accent-sky)',
                        backgroundColor: 'color-mix(in srgb, var(--accent-sky) 14%, transparent)',
                        borderColor: 'color-mix(in srgb, var(--accent-sky) 36%, transparent)',
                      }}
                    >
                      当前：{formatUclFormatLabel(world.continental.ucl.format)}
                    </span>
                  </div>
                  <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                    2024/25 赛季前采用传统 <strong>32队小组赛</strong>；2024/25 赛季起欧足联正式改制为{' '}
                    <strong>36队瑞士轮</strong> 单一大联赛阶段。当前处于 {formatSeasonLabel(season)} 赛季。
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Competition Selector */}
          <div className="flex flex-wrap gap-2">
            {continentalList.map((comp) => {
              const active = activeComp?.id === comp.id;
              return (
                <button
                  key={comp.id}
                  type="button"
                  onClick={() => setSelectedCompId(comp.id)}
                  className="inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold transition-colors cursor-pointer"
                  style={{
                    backgroundColor: active
                      ? 'color-mix(in srgb, var(--accent-emerald) 16%, var(--bg-surface))'
                      : 'var(--bg-surface)',
                    borderColor: active
                      ? 'color-mix(in srgb, var(--accent-emerald) 48%, transparent)'
                      : 'var(--border-subtle)',
                    color: active ? 'var(--accent-emerald)' : 'var(--text-secondary)',
                  }}
                >
                  <Trophy className="h-3.5 w-3.5" />
                  <span>{comp.name}</span>
                </button>
              );
            })}
          </div>

          {/* Active Competition Details */}
          {activeComp && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div
                className="lg:col-span-7 overflow-hidden rounded-2xl border"
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
              >
                <div
                  className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3.5"
                  style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-elevated)' }}
                >
                  <div>
                    <h3 className="text-sm sm:text-base font-extrabold" style={{ color: 'var(--text-primary)' }}>
                      {activeComp.name} · 积分排名表
                    </h3>
                    <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      赛制：{activeComp.format === 'swiss_36' ? '36队瑞士轮' : activeComp.format === 'group_32' ? '32队小组赛' : '淘汰赛'} · 参赛 {activeComp.participants.length} 队
                    </p>
                  </div>
                  {activeComp.championClubId && (
                    <span
                      className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-bold"
                      style={{
                        color: 'var(--accent-gold)',
                        backgroundColor: 'color-mix(in srgb, var(--accent-gold) 14%, transparent)',
                        borderColor: 'color-mix(in srgb, var(--accent-gold) 36%, transparent)',
                      }}
                    >
                      <Crown className="h-3.5 w-3.5" />
                      冠军：{world.clubs[activeComp.championClubId]?.name ?? activeComp.championClubId}
                    </span>
                  )}
                </div>

                {activeComp.format === 'group_32' && activeComp.groups && activeComp.groups.length > 0 ? (
                  <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-[540px] overflow-y-auto">
                    {activeComp.groups.map((grp) => {
                      const rows = sortStandings(grp.table, world.clubs);
                      return (
                        <div
                          key={grp.groupId}
                          className="rounded-xl border overflow-hidden"
                          style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
                        >
                          <div
                            className="px-3 py-1.5 text-[11px] font-extrabold border-b flex items-center justify-between"
                            style={{ borderColor: 'var(--border-subtle)', color: 'var(--accent-sky)', backgroundColor: 'var(--bg-surface)' }}
                          >
                            <span>{grp.groupId} 组</span>
                            <span className="text-[10px] font-normal" style={{ color: 'var(--text-muted)' }}>
                              前2晋级淘汰赛
                            </span>
                          </div>
                          <table className="w-full border-collapse text-[11px]">
                            <thead>
                              <tr className="border-b text-[10px]" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}>
                                <th className="py-1 pl-2.5 pr-1 text-left">#</th>
                                <th className="py-1 px-1 text-left">球队</th>
                                <th className="py-1 px-1 text-right">赛</th>
                                <th className="py-1 px-1 text-right">净</th>
                                <th className="py-1 pl-1 pr-2.5 text-right">分</th>
                              </tr>
                            </thead>
                            <tbody>
                              {rows.map((row, idx) => {
                                const club = world.clubs[row.clubId];
                                const isPlayer = registeredClubId !== null && row.clubId === registeredClubId;
                                const gd = row.gf - row.ga;
                                const qualifies = idx < 2;
                                return (
                                  <tr
                                    key={row.clubId}
                                    className="border-b last:border-b-0"
                                    style={{
                                      borderColor: 'var(--border-subtle)',
                                      backgroundColor: isPlayer
                                        ? 'color-mix(in srgb, var(--accent-emerald) 14%, transparent)'
                                        : 'transparent',
                                      boxShadow: qualifies ? 'inset 3px 0 0 var(--accent-emerald)' : undefined,
                                    }}
                                  >
                                    <td className="py-1.5 pl-2.5 pr-1 font-bold tabular-nums" style={{ color: qualifies ? 'var(--accent-emerald)' : 'var(--text-muted)' }}>
                                      {idx + 1}
                                    </td>
                                    <td className={`py-1.5 px-1 truncate max-w-[110px] ${isPlayer ? 'font-black' : 'font-medium'}`} style={{ color: isPlayer ? 'var(--accent-emerald)' : 'var(--text-primary)' }}>
                                      {club?.shortName ?? club?.name ?? row.clubId}
                                    </td>
                                    <td className="py-1.5 px-1 text-right tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                                      {row.played}
                                    </td>
                                    <td className="py-1.5 px-1 text-right tabular-nums" style={{ color: gd >= 0 ? 'var(--accent-emerald)' : 'var(--accent-crimson)' }}>
                                      {gd > 0 ? `+${gd}` : gd}
                                    </td>
                                    <td className="py-1.5 pl-1 pr-2.5 text-right font-black tabular-nums" style={{ color: 'var(--text-primary)' }}>
                                      {row.points}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <>
                    {activeComp.format === 'swiss_36' && (
                      <div
                        className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2 text-[11px] border-b"
                        style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
                      >
                        <span className="inline-flex items-center gap-1.5">
                          <span className="h-2.5 w-1.5 rounded-sm" style={{ backgroundColor: 'var(--accent-emerald)' }} />
                          1–8 名：直通 16 强
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <span className="h-2.5 w-1.5 rounded-sm" style={{ backgroundColor: 'var(--accent-sky)' }} />
                          9–24 名：淘汰赛附加赛
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <span className="h-2.5 w-1.5 rounded-sm" style={{ backgroundColor: 'var(--border-strong)' }} />
                          25–36 名：直接出局
                        </span>
                        <span className="ml-auto text-[10px]" style={{ color: 'var(--text-muted)' }}>
                          36 队 · 8 轮单联赛阶段
                        </span>
                      </div>
                    )}
                    <div className="overflow-x-auto max-h-[480px]">
                      <table className="w-full border-collapse text-xs">
                        <thead className="sticky top-0" style={{ backgroundColor: 'var(--bg-surface)' }}>
                          <tr className="border-b text-[11px]" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}>
                            <th className="py-2 pl-4 pr-2 text-left">#</th>
                            <th className="py-2 px-2 text-left">球队</th>
                            <th className="py-2 px-2 text-right">赛</th>
                            <th className="py-2 px-2 text-right">胜/平/负</th>
                            <th className="py-2 px-2 text-right">净胜</th>
                            <th className="py-2 pl-2 pr-4 text-right">分</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(() => {
                            const compRows = sortStandings(activeComp.leaguePhaseTable, world.clubs);
                            if (compRows.length === 0) {
                              return (
                                <tr>
                                  <td colSpan={6} className="py-10 text-center" style={{ color: 'var(--text-muted)' }}>
                                    赛事阶段尚未生成积分数据。
                                  </td>
                                </tr>
                              );
                            }
                            return compRows.map((row, i) => {
                              const pos = i + 1;
                              const club = world.clubs[row.clubId];
                              const isPlayer = registeredClubId !== null && row.clubId === registeredClubId;
                              const gd = row.gf - row.ga;
                              const swissColor =
                                activeComp.format === 'swiss_36'
                                  ? pos <= 8
                                    ? 'var(--accent-emerald)'
                                    : pos <= 24
                                      ? 'var(--accent-sky)'
                                      : null
                                  : null;
                              const isDivider = activeComp.format === 'swiss_36' && (pos === 8 || pos === 24);
                              return (
                                <tr
                                  key={row.clubId}
                                  className="last:border-b-0"
                                  style={{
                                    borderBottom: isDivider
                                      ? `2px dashed ${pos === 8 ? 'var(--accent-emerald)' : 'var(--accent-sky)'}`
                                      : '1px solid var(--border-subtle)',
                                    backgroundColor: isPlayer
                                      ? 'color-mix(in srgb, var(--accent-emerald) 12%, transparent)'
                                      : 'transparent',
                                    boxShadow: swissColor ? `inset 3px 0 0 ${swissColor}` : undefined,
                                    opacity: activeComp.format === 'swiss_36' && pos > 24 && !isPlayer ? 0.72 : 1,
                                  }}
                                >
                                  <td className="py-2 pl-4 pr-2 tabular-nums font-bold" style={{ color: swissColor ?? 'var(--text-secondary)' }}>
                                    {pos}
                                  </td>
                                  <td className="py-2 px-2 font-semibold" style={{ color: isPlayer ? 'var(--accent-emerald)' : 'var(--text-primary)' }}>
                                    {club?.name ?? row.clubId}
                                  </td>
                                  <td className="py-2 px-2 text-right tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                                    {row.played}
                                  </td>
                                  <td className="py-2 px-2 text-right tabular-nums" style={{ color: 'var(--text-muted)' }}>
                                    {row.won}/{row.drawn}/{row.lost}
                                  </td>
                                  <td className="py-2 px-2 text-right tabular-nums" style={{ color: gd >= 0 ? 'var(--accent-emerald)' : 'var(--accent-crimson)' }}>
                                    {gd > 0 ? `+${gd}` : gd}
                                  </td>
                                  <td className="py-2 pl-2 pr-4 text-right font-black tabular-nums" style={{ color: 'var(--text-primary)' }}>
                                    {row.points}
                                  </td>
                                </tr>
                              );
                            });
                          })()}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </div>

              <div
                className="lg:col-span-5 rounded-2xl border overflow-hidden"
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
              >
                <div
                  className="border-b px-4 py-3.5"
                  style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-elevated)' }}
                >
                  <h3 className="text-sm sm:text-base font-extrabold" style={{ color: 'var(--text-primary)' }}>
                    淘汰赛对阵与赛果
                  </h3>
                </div>
                <div className="p-4 space-y-2.5 max-h-[420px] overflow-y-auto">
                  {(() => {
                    const koFixtures = (activeComp.fixtures ?? []).filter(
                      (f) =>
                        f.stage === 'playoff' ||
                        f.stage === 'r16' ||
                        f.stage === 'qf' ||
                        f.stage === 'sf' ||
                        f.stage === 'final',
                    );
                    const hasTwoLegged = koFixtures.some((f) => f.leg === 1 || f.leg === 2);

                    if (hasTwoLegged) {
                      return koFixtures.map((fx) => {
                        const home = world.clubs[fx.homeClubId]?.name ?? fx.homeClubId;
                        const away = world.clubs[fx.awayClubId]?.name ?? fx.awayClubId;
                        const involvesPlayer =
                          registeredClubId !== null &&
                          (fx.homeClubId === registeredClubId || fx.awayClubId === registeredClubId);
                        const homeWon = fx.played && fx.winnerClubId === fx.homeClubId;
                        const awayWon = fx.played && fx.winnerClubId === fx.awayClubId;
                        return (
                          <div
                            key={fx.id}
                            className="rounded-xl border p-3"
                            style={{
                              backgroundColor: involvesPlayer
                                ? 'color-mix(in srgb, var(--accent-emerald) 10%, var(--bg-elevated))'
                                : 'var(--bg-elevated)',
                              borderColor: involvesPlayer
                                ? 'color-mix(in srgb, var(--accent-emerald) 40%, transparent)'
                                : 'var(--border-subtle)',
                            }}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1.5">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--accent-gold)' }}>
                                  {fx.roundName}
                                </span>
                                {fx.leg && (
                                  <span
                                    className="rounded px-1.5 py-0.5 text-[9.5px] font-bold"
                                    style={{
                                      color: fx.leg === 1 ? 'var(--accent-sky)' : 'var(--accent-amber)',
                                      backgroundColor:
                                        fx.leg === 1
                                          ? 'color-mix(in srgb, var(--accent-sky) 14%, transparent)'
                                          : 'color-mix(in srgb, var(--accent-amber) 14%, transparent)',
                                    }}
                                  >
                                    {fx.leg === 1 ? '首回合' : '次回合'}
                                  </span>
                                )}
                                {fx.played && fx.decidedByPenalties && (
                                  <span
                                    className="rounded px-1.5 py-0.5 text-[9.5px] font-bold"
                                    style={{
                                      color: 'var(--accent-crimson)',
                                      backgroundColor: 'color-mix(in srgb, var(--accent-crimson) 14%, transparent)',
                                    }}
                                  >
                                    点球
                                  </span>
                                )}
                              </div>
                              <span className="text-[10px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                                W{fx.week}
                              </span>
                            </div>
                            <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 text-xs">
                              <span
                                className={`truncate text-right ${homeWon ? 'font-black' : fx.played && !homeWon ? 'font-medium opacity-70' : 'font-medium'}`}
                                style={{ color: homeWon ? 'var(--accent-emerald)' : 'var(--text-primary)' }}
                              >
                                {home}
                              </span>
                              <span
                                className="rounded px-2 py-0.5 font-black tabular-nums"
                                style={{ backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)' }}
                              >
                                {fx.played && typeof fx.homeScore === 'number' && typeof fx.awayScore === 'number'
                                  ? `${fx.homeScore} : ${fx.awayScore}`
                                  : 'vs'}
                              </span>
                              <span
                                className={`truncate text-left ${awayWon ? 'font-black' : fx.played && !awayWon ? 'font-medium opacity-70' : 'font-medium'}`}
                                style={{ color: awayWon ? 'var(--accent-emerald)' : 'var(--text-primary)' }}
                              >
                                {away}
                              </span>
                            </div>
                          </div>
                        );
                      });
                    }

                    if (activeComp.knockoutRounds.length === 0) {
                      return (
                        <div className="rounded-xl border border-dashed py-10 text-center text-xs" style={{ borderColor: 'var(--border-strong)', color: 'var(--text-muted)' }}>
                          淘汰赛阶段尚未开打，赛季后半程自动结算。
                        </div>
                      );
                    }

                    return activeComp.knockoutRounds.map((match, idx) => {
                      const home = world.clubs[match.homeClubId]?.name ?? match.homeClubId;
                      const away = world.clubs[match.awayClubId]?.name ?? match.awayClubId;
                      const homeWon = match.winnerClubId === match.homeClubId;
                      const involvesPlayer =
                        registeredClubId !== null &&
                        (match.homeClubId === registeredClubId || match.awayClubId === registeredClubId);
                      return (
                        <div
                          key={`${match.round}-${idx}`}
                          className="rounded-xl border p-3"
                          style={{
                            backgroundColor: involvesPlayer
                              ? 'color-mix(in srgb, var(--accent-emerald) 10%, var(--bg-elevated))'
                              : 'var(--bg-elevated)',
                            borderColor: involvesPlayer
                              ? 'color-mix(in srgb, var(--accent-emerald) 40%, transparent)'
                              : 'var(--border-subtle)',
                          }}
                        >
                          <div className="text-[10px] font-bold uppercase tracking-wider mb-1.5" style={{ color: 'var(--accent-gold)' }}>
                            {match.round}
                          </div>
                          <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 text-xs">
                            <span
                              className={`truncate text-right ${homeWon ? 'font-black' : 'font-medium opacity-70'}`}
                              style={{ color: homeWon ? 'var(--accent-emerald)' : 'var(--text-primary)' }}
                            >
                              {home}
                            </span>
                            <span
                              className="rounded px-2 py-0.5 font-black tabular-nums"
                              style={{ backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)' }}
                            >
                              {match.homeScore} : {match.awayScore}
                            </span>
                            <span
                              className={`truncate text-left ${!homeWon ? 'font-black' : 'font-medium opacity-70'}`}
                              style={{ color: !homeWon ? 'var(--accent-emerald)' : 'var(--text-primary)' }}
                            >
                              {away}
                            </span>
                          </div>
                        </div>
                      );
                    });
                  })()}
                </div>
              </div>
            </div>
          )}

          {/* International Tournament Card */}
          <div
            className="rounded-2xl border p-5"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: intl ? 'color-mix(in srgb, var(--accent-gold) 36%, transparent)' : 'var(--border-subtle)',
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
              <div className="flex items-center gap-2.5">
                <span
                  className="inline-flex h-10 w-10 items-center justify-center rounded-xl border"
                  style={{
                    color: 'var(--accent-gold)',
                    backgroundColor: 'color-mix(in srgb, var(--accent-gold) 14%, transparent)',
                    borderColor: 'color-mix(in srgb, var(--accent-gold) 36%, transparent)',
                  }}
                >
                  <Flag className="h-5 w-5" />
                </span>
                <div>
                  <h3 className="text-base font-extrabold" style={{ color: 'var(--text-primary)' }}>
                    {intl ? `${intl.year} ${intl.name}` : '国家队洲际/世界大赛'}
                  </h3>
                  <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                    {intl
                      ? `世界杯 / 欧洲杯 / 美洲杯 / 亚洲杯 / 非洲杯周期赛事`
                      : '本赛季暂无大型国家队杯赛决赛圈，国家队集训窗口照常推进。'}
                  </p>
                </div>
              </div>
              {intl && (
                <span
                  className="rounded-full border px-3 py-1 text-xs font-bold"
                  style={{
                    color: intl.calledUp ? 'var(--accent-emerald)' : 'var(--text-muted)',
                    backgroundColor: intl.calledUp
                      ? 'color-mix(in srgb, var(--accent-emerald) 14%, transparent)'
                      : 'var(--bg-elevated)',
                    borderColor: intl.calledUp
                      ? 'color-mix(in srgb, var(--accent-emerald) 38%, transparent)'
                      : 'var(--border-subtle)',
                  }}
                >
                  {intl.calledUp ? '已入选大名单' : '未获本届征召'}
                </span>
              )}
            </div>

            {intl && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-xl border p-3" style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}>
                  <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>本国止步阶段</div>
                  <div className="mt-1 text-sm font-bold" style={{ color: 'var(--text-primary)' }}>{intl.stageReached}</div>
                </div>
                <div className="rounded-xl border p-3" style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}>
                  <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>本届冠军</div>
                  <div className="mt-1 text-sm font-bold" style={{ color: 'var(--accent-gold)' }}>
                    {intl.championCountryCode
                      ? COUNTRIES_MAP[intl.championCountryCode]?.name ?? intl.championCountryCode
                      : '尚未决出'}
                  </div>
                </div>
                <div className="rounded-xl border p-3" style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}>
                  <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>个人出场 / 进球</div>
                  <div className="mt-1 text-sm font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>
                    {intl.playerMatches} 场 · {intl.playerGoals} 球
                  </div>
                </div>
                <div className="rounded-xl border p-3" style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}>
                  <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>个人助攻</div>
                  <div className="mt-1 text-sm font-bold tabular-nums" style={{ color: 'var(--accent-sky)' }}>
                    {intl.playerAssists} 次
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* =================== SUBVIEW 3: TRANSFERS & AWARDS =================== */}
      {subView === 'awards' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          {/* Global Transfer Log */}
          <div
            className="xl:col-span-5 rounded-2xl border overflow-hidden"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
          >
            <div
              className="flex items-center justify-between border-b px-5 py-4"
              style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-elevated)' }}
            >
              <div className="flex items-center gap-2">
                <TrendingUp className="h-4 w-4" style={{ color: 'var(--accent-emerald)' }} />
                <h3 className="text-sm sm:text-base font-extrabold" style={{ color: 'var(--text-primary)' }}>
                  全球重磅转会日志
                </h3>
              </div>
              <span className="text-[11px] font-semibold tabular-nums" style={{ color: 'var(--text-muted)' }}>
                {transfersDesc.length} 笔
              </span>
            </div>

            <div className="p-4 space-y-2.5 max-h-[600px] overflow-y-auto">
              {transfersDesc.length === 0 ? (
                <div className="rounded-xl border border-dashed py-12 text-center text-xs" style={{ borderColor: 'var(--border-strong)', color: 'var(--text-muted)' }}>
                  转会窗尚未产生重磅交易记录。
                </div>
              ) : (
                transfersDesc.slice(0, 40).map((t, i) => (
                  <div
                    key={`${t.season}-${t.week}-${t.playerName}-${i}`}
                    className="rounded-xl border p-3.5"
                    style={{
                      backgroundColor: t.isPlayer
                        ? 'color-mix(in srgb, var(--accent-emerald) 10%, var(--bg-elevated))'
                        : 'var(--bg-elevated)',
                      borderColor: t.isPlayer
                        ? 'color-mix(in srgb, var(--accent-emerald) 40%, transparent)'
                        : 'var(--border-subtle)',
                    }}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="text-sm font-bold" style={{ color: t.isPlayer ? 'var(--accent-emerald)' : 'var(--text-primary)' }}>
                        {t.playerName}
                        {t.isPlayer && (
                          <span className="ml-1.5 text-[10px] font-bold">（你）</span>
                        )}
                      </span>
                      <span
                        className="rounded-md px-2 py-0.5 text-xs font-black tabular-nums"
                        style={{
                          backgroundColor: 'color-mix(in srgb, var(--accent-gold) 16%, transparent)',
                          color: 'var(--accent-gold)',
                        }}
                      >
                        €{t.feeMillion.toFixed(1)}M
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                      <span>{t.fromClubName}</span>
                      <ArrowRight className="h-3 w-3 shrink-0" style={{ color: 'var(--text-muted)' }} />
                      <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>{t.toClubName}</span>
                      <span className="ml-auto text-[10px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                        {formatSeasonLabel(t.season)} W{t.week}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* World Awards History */}
          <div
            className="xl:col-span-7 rounded-2xl border overflow-hidden"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
          >
            <div
              className="flex flex-wrap items-center justify-between gap-2 border-b px-5 py-4"
              style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-elevated)' }}
            >
              <div className="flex items-center gap-2">
                <Award className="h-4 w-4" style={{ color: 'var(--accent-gold)' }} />
                <h3 className="text-sm sm:text-base font-extrabold" style={{ color: 'var(--text-primary)' }}>
                  历年世界年度大奖荣誉榜
                </h3>
              </div>
              <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                金球评分含联赛权重折算（五大顶级 ≈1.0，次级/非欧折算）
              </span>
            </div>

            <div className="p-4 space-y-4 max-h-[600px] overflow-y-auto">
              {awardsDesc.length === 0 ? (
                <div className="rounded-xl border border-dashed py-12 text-center text-xs" style={{ borderColor: 'var(--border-strong)', color: 'var(--text-muted)' }}>
                  首赛季结束后将在此揭晓金球奖、金童奖与欧洲金靴！
                </div>
              ) : (
                awardsDesc.map((entry) => (
                  <div
                    key={entry.season}
                    className="rounded-2xl border p-4 space-y-3"
                    style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-black tabular-nums" style={{ color: 'var(--accent-gold)' }}>
                        {formatSeasonLabel(entry.season)} 年度盛典
                      </span>
                      <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        权重校准评选
                      </span>
                    </div>

                    {/* Ballon d'Or Top 5 */}
                    <div>
                      <div className="mb-1.5 text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
                        金球奖前五（含联赛权重）
                      </div>
                      <div className="space-y-1.5">
                        {entry.ballonDor.slice(0, 5).map((item, idx) => (
                          <div
                            key={`${item.name}-${idx}`}
                            className="flex items-center justify-between gap-2 rounded-lg border px-3 py-1.5 text-xs"
                            style={{
                              backgroundColor: item.isPlayer
                                ? 'color-mix(in srgb, var(--accent-gold) 15%, var(--bg-surface))'
                                : 'var(--bg-surface)',
                              borderColor: item.isPlayer
                                ? 'color-mix(in srgb, var(--accent-gold) 48%, transparent)'
                                : 'var(--border-subtle)',
                            }}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className="w-5 text-center font-black tabular-nums"
                                style={{ color: idx === 0 ? 'var(--accent-gold)' : 'var(--text-muted)' }}
                              >
                                {idx + 1}
                              </span>
                              <span className="truncate font-bold" style={{ color: item.isPlayer ? 'var(--accent-gold)' : 'var(--text-primary)' }}>
                                {item.name}
                                {item.isPlayer && ' ★'}
                              </span>
                              <span className="hidden sm:inline truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>
                                {item.clubName} · {COUNTRIES_MAP[item.countryCode]?.name ?? item.countryCode}
                              </span>
                            </div>
                            <span className="font-mono font-bold tabular-nums shrink-0" style={{ color: 'var(--text-secondary)' }}>
                              {item.score.toFixed(1)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Golden Boy & European Golden Shoe */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div
                        className="rounded-xl border p-3"
                        style={{
                          backgroundColor: entry.goldenBoy.isPlayer
                            ? 'color-mix(in srgb, var(--accent-emerald) 14%, var(--bg-surface))'
                            : 'var(--bg-surface)',
                          borderColor: entry.goldenBoy.isPlayer
                            ? 'color-mix(in srgb, var(--accent-emerald) 40%, transparent)'
                            : 'var(--border-subtle)',
                        }}
                      >
                        <div className="text-[10px] font-bold uppercase tracking-wider mb-1" style={{ color: 'var(--accent-emerald)' }}>
                          欧洲金童奖
                        </div>
                        <div className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>
                          {entry.goldenBoy.name}
                        </div>
                        <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                          {entry.goldenBoy.clubName} · {COUNTRIES_MAP[entry.goldenBoy.countryCode]?.name ?? entry.goldenBoy.countryCode}
                        </div>
                      </div>

                      <div
                        className="rounded-xl border p-3"
                        style={{
                          backgroundColor: entry.europeanGoldenShoe.isPlayer
                            ? 'color-mix(in srgb, var(--accent-sky) 14%, var(--bg-surface))'
                            : 'var(--bg-surface)',
                          borderColor: entry.europeanGoldenShoe.isPlayer
                            ? 'color-mix(in srgb, var(--accent-sky) 40%, transparent)'
                            : 'var(--border-subtle)',
                        }}
                      >
                        <div className="text-[10px] font-bold uppercase tracking-wider mb-1" style={{ color: 'var(--accent-sky)' }}>
                          欧洲金靴奖
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-bold truncate" style={{ color: 'var(--text-primary)' }}>
                            {entry.europeanGoldenShoe.name}
                          </span>
                          <span className="text-sm font-black tabular-nums shrink-0" style={{ color: 'var(--accent-sky)' }}>
                            {entry.europeanGoldenShoe.goals} 球
                          </span>
                        </div>
                        <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                          {entry.europeanGoldenShoe.clubName}
                        </div>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default WorldFootballTab;
