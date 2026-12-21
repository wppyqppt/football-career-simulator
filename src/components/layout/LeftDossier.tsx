import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Banknote,
  Briefcase,
  ChevronDown,
  ChevronUp,
  Shield,
  Sparkles,
  UserCheck,
  Users,
} from 'lucide-react';
import type { PlayerTrait } from '../../engine/types';
import {
  BODY_PART_META,
  LIFESTYLE_META,
  LOCKER_TIER_META,
  SQUAD_STATUS_META,
  formatMoney,
  formatWage,
  getRegisteredClubId,
} from '../../engine/constants';
import { COUNTRIES_MAP } from '../../data/countries';
import { safeGet } from '../../engine/safeLookup';
import { getPendingSuspensionSummary } from '../../engine/discipline';
import { CAREER_IMPRINT_CATALOG, TRAITS_MAP, getRoleById } from '../../data/rolesAndTraits';
import { sanitizeDisplayInt, sanitizeOptionalDisplayText } from '../../engine/careerMuseum';
import { useGameStore } from '../../store/useGameStore';
import { PlayerCard } from '../common/PlayerCard';
import { RadarChart } from '../common/RadarChart';

function safeFinite(raw: unknown, fallback = 0): number {
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : fallback;
}

function clampPct(raw: unknown): number {
  return Math.max(0, Math.min(100, safeFinite(raw, 0)));
}

function getAcwrMeta(acwr: number): { label: string; color: string } {
  if (acwr < 0.8) return { label: '负荷不足', color: 'var(--accent-sky)' };
  if (acwr <= 1.3) return { label: '科学甜区', color: 'var(--accent-emerald)' };
  if (acwr <= 1.5) return { label: '警戒区', color: 'var(--accent-amber)' };
  return { label: '高危拉伤', color: 'var(--accent-crimson)' };
}

function getTraitStageMeta(stage: PlayerTrait['stage']): { label: string; color: string } {
  if (stage === 3) return { label: '化境', color: 'var(--accent-gold)' };
  if (stage === 2) return { label: '招牌', color: 'var(--accent-sky)' };
  return { label: '熟练', color: 'var(--text-secondary)' };
}

function getTraitXpProgress(trait: PlayerTrait): { pct: number; label: string } {
  const xp = Math.max(0, safeFinite(trait.xp, 0));
  if (trait.stage === 3) {
    return { pct: 100, label: '已达化境 MAX' };
  }
  if (trait.stage === 2) {
    const cur = Math.max(0, xp - 100);
    return { pct: Math.min(100, Math.round((cur / 150) * 100)), label: `${Math.round(xp)} / 250 XP` };
  }
  return { pct: Math.min(100, Math.round((xp / 100) * 100)), label: `${Math.round(xp)} / 100 XP` };
}

interface MeterBarProps {
  label: string;
  value: number;
  color: string;
  suffix?: string;
}

const MeterBar: React.FC<MeterBarProps> = ({ label, value, color, suffix = '%' }) => {
  const clamped = clampPct(value);
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[11.5px]">
        <span className="text-[var(--text-secondary)]">{label}</span>
        <span className="font-display font-bold text-[13px] leading-none tabular-nums" style={{ color }}>
          {Math.round(clamped)}
          {suffix}
        </span>
      </div>
      <div className="h-1.5 rounded-full bg-[var(--bg-elevated)] overflow-hidden">
        <div
          className="h-full rounded-full transition-all duration-300"
          style={{ width: `${clamped}%`, backgroundColor: color }}
        />
      </div>
    </div>
  );
};

export interface LeftDossierProps {
  compact?: boolean;
  className?: string;
}

export const LeftDossier: React.FC<LeftDossierProps> = ({ compact = false, className = '' }) => {
  const game = useGameStore((s) => s.game);
  const [expandedTraitId, setExpandedTraitId] = useState<string | null>(null);

  const isBallonDorWinner = useMemo(() => {
    if (!game) return false;
    return game.trophies.some(
      (t) => typeof t?.name === 'string' && t.name.includes('金球奖'),
    );
  }, [game]);

  if (!game) return null;

  const { player, world, season } = game;
  const registeredClubId = getRegisteredClubId(player);
  const isFreeAgent = registeredClubId === null;
  const club = registeredClubId ? safeGet(world.clubs, registeredClubId) : undefined;
  const league = club ? safeGet(world.leagues, club.leagueId) : undefined;
  const country = safeGet(COUNTRIES_MAP, player.nationality);
  const role = getRoleById(player.roleId);

  const manager = registeredClubId
    ? Object.values(world.managers).find((m) => m.currentClubId === registeredClubId) ?? null
    : null;

  const safeAge = sanitizeDisplayInt(player.age, 18, 14, 99);
  const safeOvr = sanitizeDisplayInt(player.ovr, 60, 1, 99);
  const safeMarketValue = sanitizeDisplayInt(player.marketValue, 0, 0, 1_000_000_000);
  const safeApps = sanitizeDisplayInt(player.currentSeasonStats?.appearances, 0, 0, 200);
  const safeGoals = sanitizeDisplayInt(player.currentSeasonStats?.goals, 0, 0, 300);
  const safeAssists = sanitizeDisplayInt(player.currentSeasonStats?.assists, 0, 0, 300);
  const rawAvgRating = player.currentSeasonStats?.avgRating;
  const avgRatingLabel =
    safeApps > 0 && typeof rawAvgRating === 'number' && Number.isFinite(rawAvgRating)
      ? rawAvgRating.toFixed(2)
      : '—';

  const safeCondition = clampPct(player.medical.condition);
  const safeSharpness = clampPct(player.medical.sharpness);
  const safeMorale = clampPct(player.morale);
  const safeReputation = clampPct(player.reputation);
  const safeAcwr = Math.max(0, safeFinite(player.medical.acwr, 1.0));
  const acwrMeta = getAcwrMeta(safeAcwr);

  const conditionColor =
    safeCondition >= 75
      ? 'var(--accent-emerald)'
      : safeCondition >= 50
        ? 'var(--accent-amber)'
        : 'var(--accent-crimson)';
  const sharpnessColor =
    safeSharpness >= 75
      ? 'var(--accent-sky)'
      : safeSharpness >= 45
        ? 'var(--accent-gold)'
        : 'var(--text-muted)';
  const moraleColor =
    safeMorale >= 70
      ? 'var(--accent-emerald)'
      : safeMorale >= 45
        ? 'var(--accent-gold)'
        : 'var(--accent-crimson)';
  const repColor = safeReputation >= 75 ? 'var(--accent-gold)' : 'var(--accent-sky)';

  const contractExpiringThisSeason = player.contract.endSeason <= season;
  const contractRemainingLabel = contractExpiringThisSeason
    ? '本季到期'
    : `剩余 ${Math.max(1, sanitizeDisplayInt(player.contract.endSeason - season + 1, 1, 1, 20))} 季`;
  const pendingSuspensions = getPendingSuspensionSummary(player);
  const promise = player.lockerRoom.promiseTracker;
  const promisedMeta = safeGet(SQUAD_STATUS_META, promise.promisedStatus);
  const hasPlayingTimeWarning =
    Boolean(promisedMeta) &&
    promise.matchesEvaluated >= 4 &&
    (promise.actualStartRatio < promisedMeta!.expectedStartRatio - 0.15 ||
      promise.consecutiveWeeksBroken >= 2);

  const lockerTier = safeGet(LOCKER_TIER_META, player.lockerRoom.tier);
  const lifestyle = safeGet(LIFESTYLE_META, player.finance.lifestyleTier);
  const safeClubName = isFreeAgent
    ? '自由球员'
    : sanitizeOptionalDisplayText(club?.name ?? registeredClubId) ?? '未知俱乐部';
  const safeClubShortName = isFreeAgent
    ? '自由球员'
    : sanitizeOptionalDisplayText(club?.shortName ?? club?.name) ?? '未知俱乐部';
  const safeLeagueName = isFreeAgent
    ? '待签约'
    : sanitizeOptionalDisplayText(league?.shortName ?? league?.name) ?? '';
  const safeManagerName = sanitizeOptionalDisplayText(manager?.name) ?? '主教练';
  const safeManagerTag = sanitizeOptionalDisplayText(manager?.relationshipTag) ?? '';
  const safeBalance = safeFinite(player.finance.balance, 0);
  const safeWeeklyExpense = Math.max(0, safeFinite(player.finance.weeklyExpense, 0));
  const safeWeeklyWage = Math.max(0, safeFinite(player.contract.weeklyWageNet, 0));
  const safeSupport = clampPct(player.lockerRoom.dressingRoomSupport);
  const safeManagerTrust = clampPct(manager?.trustInPlayer ?? 0);

  return (
    <aside className={`space-y-3.5 ${className}`}>
      {/* Dynamic Metallic Broadcast Player Card */}
      <PlayerCard
        name={sanitizeOptionalDisplayText(player.name) ?? '无名球员'}
        nationality={sanitizeOptionalDisplayText(player.nationality) ?? 'ENG'}
        nationalityLabel={country?.name ?? sanitizeOptionalDisplayText(player.nationality) ?? '未知'}
        position={player.position}
        shirtNumber={sanitizeDisplayInt(player.shirtNumber, 9, 1, 99)}
        age={safeAge}
        ovr={safeOvr}
        preferredFoot={player.preferredFoot}
        weakFoot={player.weakFoot}
        roleName={role?.name}
        clubId={registeredClubId ?? undefined}
        clubName={safeClubShortName}
        clubPrimaryColor={isFreeAgent ? '#475569' : club?.primaryColor}
        clubSecondaryColor={isFreeAgent ? '#334155' : club?.secondaryColor}
        isFreeAgent={isFreeAgent}
        leagueName={safeLeagueName}
        potentialLabel={player.scoutReport.perceivedPotentialLabel}
        potentialTier={player.scoutReport.perceivedPotentialTier}
        scoutAccuracy={player.scoutReport.accuracyLevel}
        imprints={player.imprints}
        isBallonDorWinner={isBallonDorWinner}
        marketValueLabel={formatMoney(safeMarketValue)}
        compact={compact}
      />

      {/* Unified Matte Dossier Sheet (hairline dividers, zero nested card-soup) */}
      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden divide-y divide-[var(--border-subtle)]">
        {/* Section 1: Season Glance (Display Numerals) */}
        <section className="p-3.5 space-y-2.5" aria-label="本季核心数据">
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl bg-[var(--bg-elevated)]/70 py-2 px-1.5">
              <div className="font-display text-2xl font-bold leading-none text-[var(--text-primary)] tabular-nums">
                {safeGoals}
              </div>
              <div className="mt-1 text-[11.5px] text-[var(--text-muted)]">进球</div>
            </div>
            <div className="rounded-xl bg-[var(--bg-elevated)]/70 py-2 px-1.5">
              <div className="font-display text-2xl font-bold leading-none text-[var(--text-primary)] tabular-nums">
                {safeAssists}
              </div>
              <div className="mt-1 text-[11.5px] text-[var(--text-muted)]">助攻</div>
            </div>
            <div className="rounded-xl bg-[var(--bg-elevated)]/70 py-2 px-1.5">
              <div className="font-display text-2xl font-bold leading-none text-[var(--accent-gold)] tabular-nums">
                {avgRatingLabel}
              </div>
              <div className="mt-1 text-[11.5px] text-[var(--text-muted)]">场均评分</div>
            </div>
          </div>

          <div className="flex items-center justify-between text-[11.5px] text-[var(--text-secondary)] px-0.5">
            <span>
              <span className="font-display font-bold text-[13px] text-[var(--text-primary)] mr-1">{safeAge}</span>
              岁 · OVR{' '}
              <span className="font-display font-bold text-[13px] text-[var(--text-primary)]">{safeOvr}</span>
            </span>
            <span className="tabular-nums">
              出场 <strong className="font-display text-[13px] text-[var(--text-primary)]">{safeApps}</strong>
              <span className="mx-1.5 text-[var(--text-muted)]">·</span>
              <strong className="font-display text-[13px] text-[var(--accent-emerald)]">
                {formatMoney(safeMarketValue)}
              </strong>
            </span>
          </div>
        </section>

        {/* Section 2: Physical & Mental Status Bars */}
        <section className="p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-[var(--text-primary)] flex items-center gap-1.5">
              <Activity className="w-3.5 h-3.5 text-[var(--accent-emerald)]" />
              状态与负荷
            </span>
            <span
              className="px-2 py-0.5 rounded-full text-[11.5px] font-semibold tabular-nums"
              style={{
                color: acwrMeta.color,
                backgroundColor: `color-mix(in srgb, ${acwrMeta.color} 14%, transparent)`,
              }}
            >
              ACWR {safeAcwr.toFixed(2)} · {acwrMeta.label}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-x-3.5 gap-y-2.5">
            <MeterBar label="体力" value={safeCondition} color={conditionColor} />
            <MeterBar label="状态" value={safeSharpness} color={sharpnessColor} />
            <MeterBar label="士气" value={safeMorale} color={moraleColor} suffix="" />
            <MeterBar label="声望" value={safeReputation} color={repColor} suffix="" />
          </div>

          {/* Active Injury Alert */}
          {player.medical.activeInjury ? (
            <div
              className="rounded-xl px-2.5 py-2 flex items-start gap-2 text-xs"
              style={{
                backgroundColor: 'color-mix(in srgb, var(--accent-crimson) 12%, transparent)',
                color: 'var(--accent-crimson)',
              }}
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="min-w-0 leading-snug">
                <div className="font-bold">
                  {sanitizeOptionalDisplayText(player.medical.activeInjury.name) ?? '伤病休养中'}
                </div>
                <div className="text-[11.5px] opacity-90 tabular-nums">
                  部位：{safeGet(BODY_PART_META, player.medical.activeInjury.bodyPart)?.label ?? '未知'} ·
                  预计还需 {sanitizeDisplayInt(player.medical.activeInjury.weeksRemaining, 1, 0, 104)} 周
                </div>
              </div>
            </div>
          ) : player.medical.rehabObservationWeeks > 0 ? (
            <div
              className="rounded-xl px-2.5 py-1.5 text-[11.5px] flex items-center gap-1.5"
              style={{
                backgroundColor: 'color-mix(in srgb, var(--accent-amber) 12%, transparent)',
                color: 'var(--accent-amber)',
              }}
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span className="tabular-nums">
                伤愈观察期：未来 {sanitizeDisplayInt(player.medical.rehabObservationWeeks, 0, 0, 52)} 周需防二次拉伤
              </span>
            </div>
          ) : null}

          {/* Disciplinary Suspension Badges */}
          {pendingSuspensions.length > 0 && (
            <div
              className="rounded-xl px-2.5 py-1.5 flex flex-wrap items-center gap-1.5 text-[11.5px]"
              style={{
                backgroundColor: 'color-mix(in srgb, var(--accent-crimson) 12%, transparent)',
                color: 'var(--accent-crimson)',
              }}
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span className="font-bold">停赛中：</span>
              {pendingSuspensions.map((s) => (
                <span
                  key={s.bucket}
                  className="px-1.5 py-0.5 rounded font-semibold tabular-nums"
                  style={{
                    backgroundColor: 'color-mix(in srgb, var(--accent-crimson) 18%, transparent)',
                  }}
                >
                  {s.label} 余{s.games}场
                </span>
              ))}
            </div>
          )}
        </section>

        {/* Section 3: Radar Chart */}
        <section className="p-3 flex justify-center">
          <RadarChart
            attributes={player.attributes}
            position={player.position}
            label="当前六维"
            size={compact ? 186 : 208}
            showLegend={false}
          />
        </section>

        {/* Section 4: Club, Contract, Tactical Role & Locker Room */}
        <section className="p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-[var(--text-primary)] flex items-center gap-1.5">
              <Briefcase className="w-3.5 h-3.5 text-[var(--accent-gold)]" />
              合同与战术定位
            </span>
            {!isFreeAgent && player.contract.isLoan && (
              <span className="px-2 py-0.5 rounded-full text-[11.5px] font-semibold bg-[var(--bg-elevated)] text-[var(--accent-sky)]">
                租借效力
              </span>
            )}
          </div>

          {isFreeAgent ? (
            <div className="space-y-2 text-[12px]">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-[var(--accent-amber)]">自由球员 · 零周薪</span>
                <span className="text-[11.5px] text-[var(--text-muted)] shrink-0">待签约</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[var(--text-secondary)]">战术角色</span>
                <span className="font-semibold text-[var(--text-primary)]">
                  {sanitizeOptionalDisplayText(role?.name) ?? player.position}
                </span>
              </div>
              <div
                className="rounded-xl px-2.5 py-1.5 text-[11.5px] flex items-center gap-1.5"
                style={{
                  backgroundColor: 'color-mix(in srgb, var(--accent-amber) 12%, transparent)',
                  color: 'var(--accent-amber)',
                }}
              >
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>生活棘轮开销仍在扣款，请尽快签约</span>
              </div>
            </div>
          ) : (
            <div className="space-y-1.5 text-[12px]">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-[var(--text-primary)] truncate">{safeClubName}</span>
                <span className="text-[11.5px] text-[var(--text-muted)] shrink-0">{safeLeagueName}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[var(--text-secondary)]">战术角色</span>
                <span className="font-semibold text-[var(--text-primary)]">
                  {sanitizeOptionalDisplayText(role?.name) ?? player.position}
                </span>
              </div>
              <div className="flex items-center justify-between tabular-nums">
                <span className="text-[var(--text-secondary)]">税后周薪</span>
                <span className="font-display font-bold text-[14px] text-[var(--text-primary)]">
                  {formatWage(safeWeeklyWage)}/周
                </span>
              </div>
              <div className="flex items-center justify-between tabular-nums">
                <span className="text-[var(--text-secondary)]">合同剩余</span>
                <span
                  className="font-semibold"
                  style={{
                    color:
                      player.contract.endSeason <= season + 1
                        ? 'var(--accent-amber)'
                        : 'var(--text-primary)',
                  }}
                >
                  {contractRemainingLabel}（至 {sanitizeDisplayInt(player.contract.endSeason + 1, season + 1, 1900, 2300)}夏）
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[var(--text-secondary)]">承诺地位</span>
                <span className="font-semibold text-[var(--text-primary)]">
                  {promisedMeta?.label ?? '—'}
                </span>
              </div>

              {hasPlayingTimeWarning && (
                <div
                  className="mt-1 rounded-xl px-2.5 py-1.5 text-[11.5px] flex items-center gap-1.5 tabular-nums"
                  style={{
                    backgroundColor: 'color-mix(in srgb, var(--accent-amber) 12%, transparent)',
                    color: 'var(--accent-amber)',
                  }}
                >
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    出场率 {Math.round(clampPct(promise.actualStartRatio * 100))}% 低于承诺预期
                    {promise.justifiedTransferUnlocked ? '（已解锁正当转会申请）' : ''}
                  </span>
                </div>
              )}

              {/* Manager & Locker Room Sub-section */}
              <div className="pt-2.5 mt-2 border-t border-[var(--border-subtle)] space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11.5px] font-semibold text-[var(--text-secondary)] flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-[var(--accent-sky)]" />
                    更衣室定位
                  </span>
                  {lockerTier && (
                    <span
                      className="px-2 py-0.5 rounded-full text-[11.5px] font-semibold"
                      style={{
                        color: 'var(--accent-emerald)',
                        backgroundColor: 'color-mix(in srgb, var(--accent-emerald) 12%, transparent)',
                      }}
                    >
                      {lockerTier.label}
                    </span>
                  )}
                </div>

                {manager && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11.5px]">
                      <span className="text-[var(--text-secondary)] truncate flex items-center gap-1">
                        <UserCheck className="w-3 h-3 text-[var(--text-muted)] shrink-0" />
                        <span className="truncate">{safeManagerName}</span>
                        {safeManagerTag && (
                          <span className="text-[var(--text-muted)] shrink-0">({safeManagerTag})</span>
                        )}
                      </span>
                      <span className="font-display font-bold text-[13px] tabular-nums text-[var(--text-primary)] shrink-0 ml-1">
                        {Math.round(safeManagerTrust)}
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-[var(--bg-elevated)] overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${safeManagerTrust}%`,
                          backgroundColor:
                            safeManagerTrust >= 70
                              ? 'var(--accent-emerald)'
                              : safeManagerTrust >= 40
                                ? 'var(--accent-gold)'
                                : 'var(--accent-crimson)',
                        }}
                      />
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-between text-[11.5px] text-[var(--text-secondary)] tabular-nums">
                  <span>支持度</span>
                  <span className="font-display font-bold text-[13px] text-[var(--text-primary)]">
                    {Math.round(safeSupport)} / 100
                  </span>
                </div>
              </div>
            </div>
          )}
        </section>

        {/* Section 5: Traits & Career Imprints */}
        <section className="p-3.5 space-y-2.5">
          <div className="text-xs font-bold text-[var(--text-primary)] flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-[var(--accent-gold)]" />
            球员特性（{player.traits.length}）
          </div>

          {player.traits.length === 0 ? (
            <p className="text-[11.5px] text-[var(--text-muted)]">尚未觉醒专属特性。</p>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)] -mx-1">
              {player.traits.map((pt) => {
                const def = safeGet(TRAITS_MAP, pt.id);
                const stageMeta = getTraitStageMeta(pt.stage);
                const xpMeta = getTraitXpProgress(pt);
                const expanded = expandedTraitId === pt.id;
                const catColor =
                  def?.category === 'positive'
                    ? 'var(--accent-emerald)'
                    : def?.category === 'negative'
                      ? 'var(--accent-crimson)'
                      : 'var(--accent-amber)';

                return (
                  <div key={pt.id} className={expanded ? 'rounded-xl bg-[var(--bg-elevated)]/65' : ''}>
                    <button
                      type="button"
                      onClick={() => setExpandedTraitId(expanded ? null : pt.id)}
                      className="w-full px-2 py-2 flex items-center justify-between gap-2 text-left cursor-pointer hover:bg-[var(--bg-hover)]/60 rounded-lg transition-colors"
                      title={def?.stageEffects[pt.stage - 1] ?? def?.description}
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-xs font-semibold truncate" style={{ color: catColor }}>
                          {def?.name ?? sanitizeOptionalDisplayText(pt.id) ?? '未知特性'}
                        </span>
                        <span
                          className="px-1.5 py-0.5 rounded text-[11px] font-bold shrink-0"
                          style={{
                            color: stageMeta.color,
                            backgroundColor: `color-mix(in srgb, ${stageMeta.color} 14%, transparent)`,
                          }}
                        >
                          {stageMeta.label}
                        </span>
                      </div>
                      {expanded ? (
                        <ChevronUp className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                      )}
                    </button>

                    {expanded && (
                      <div className="px-2 pb-2.5 pt-0.5 space-y-2 text-[11.5px]">
                        <p className="text-[var(--text-secondary)] leading-relaxed">
                          {def?.stageEffects[pt.stage - 1] ?? def?.description}
                        </p>
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[11.5px] text-[var(--text-muted)] tabular-nums">
                            <span>下一阶段进度</span>
                            <span>{xpMeta.label}</span>
                          </div>
                          <div className="h-1.5 rounded-full bg-[var(--bg-surface)] overflow-hidden">
                            <div
                              className="h-full rounded-full transition-all"
                              style={{ width: `${xpMeta.pct}%`, backgroundColor: stageMeta.color }}
                            />
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {player.imprints.length > 0 && (
            <div className="pt-2.5 border-t border-[var(--border-subtle)] space-y-1.5">
              <div className="text-xs font-bold text-[var(--text-primary)] flex items-center gap-1.5">
                <Shield className="w-3.5 h-3.5 text-[var(--accent-gold)]" />
                生涯印记
              </div>
              <div className="flex flex-wrap gap-1.5">
                {player.imprints.map((imp) => {
                  const catalog = safeGet(CAREER_IMPRINT_CATALOG, imp.id);
                  const tint =
                    imp.polarity === 'positive'
                      ? 'var(--accent-emerald)'
                      : imp.polarity === 'negative'
                        ? 'var(--accent-crimson)'
                        : 'var(--accent-amber)';
                  return (
                    <span
                      key={`${imp.id}-${imp.earnedSeason}`}
                      title={sanitizeOptionalDisplayText(imp.description) ?? catalog?.description}
                      className="px-2 py-0.5 rounded-full text-[11.5px] font-semibold"
                      style={{
                        color: tint,
                        backgroundColor: `color-mix(in srgb, ${tint} 12%, transparent)`,
                      }}
                    >
                      {sanitizeOptionalDisplayText(imp.name) ?? catalog?.name ?? '印记'}
                    </span>
                  );
                })}
              </div>
            </div>
          )}
        </section>

        {/* Section 6: Personal Finance Footer */}
        <section className="px-3.5 py-3 bg-[var(--bg-elevated)]/35">
          <div className="flex items-center justify-between text-xs mb-1">
            <span className="text-[var(--text-secondary)] flex items-center gap-1.5">
              <Banknote className="w-3.5 h-3.5 text-[var(--accent-emerald)]" />
              个人存款
            </span>
            <span className="font-display font-bold text-lg leading-none tabular-nums text-[var(--text-primary)]">
              {formatMoney(safeBalance)}
            </span>
          </div>
          <div className="flex items-center justify-between text-[11.5px] text-[var(--text-muted)] tabular-nums">
            <span>生活方式：{lifestyle?.label ?? '—'}</span>
            <span>周开销 {formatMoney(safeWeeklyExpense)}</span>
          </div>
        </section>
      </div>
    </aside>
  );
};

export default LeftDossier;
