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
  if (trait.stage === 3) {
    return { pct: 100, label: '已达化境 MAX' };
  }
  if (trait.stage === 2) {
    const cur = Math.max(0, trait.xp - 100);
    return { pct: Math.min(100, Math.round((cur / 150) * 100)), label: `${Math.round(trait.xp)} / 250 XP` };
  }
  return { pct: Math.min(100, Math.round((trait.xp / 100) * 100)), label: `${Math.round(trait.xp)} / 100 XP` };
}

export interface LeftDossierProps {
  compact?: boolean;
  className?: string;
}

export const LeftDossier: React.FC<LeftDossierProps> = ({ compact = false, className = '' }) => {
  const game = useGameStore((s) => s.game);
  const [expandedTraitId, setExpandedTraitId] = useState<string | null>(null);

  const isBallonDorWinner = useMemo(() => {
    if (!game) return false;
    return game.trophies.some((t) => t.name.includes('金球奖'));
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

  const acwrMeta = getAcwrMeta(player.medical.acwr);
  const conditionColor =
    player.medical.condition >= 75
      ? 'var(--accent-emerald)'
      : player.medical.condition >= 50
        ? 'var(--accent-amber)'
        : 'var(--accent-crimson)';
  const sharpnessColor =
    player.medical.sharpness >= 75
      ? 'var(--accent-sky)'
      : player.medical.sharpness >= 45
        ? 'var(--accent-gold)'
        : 'var(--text-muted)';

  const contractExpiringThisSeason = player.contract.endSeason <= season;
  const contractRemainingLabel = contractExpiringThisSeason
    ? '本季到期'
    : `剩余 ${player.contract.endSeason - season + 1} 季`;
  const pendingSuspensions = getPendingSuspensionSummary(player);
  const promise = player.lockerRoom.promiseTracker;
  const promisedMeta = SQUAD_STATUS_META[promise.promisedStatus];
  const hasPlayingTimeWarning =
    promise.matchesEvaluated >= 4 &&
    (promise.actualStartRatio < promisedMeta.expectedStartRatio - 0.15 ||
      promise.consecutiveWeeksBroken >= 2);

  const lockerTier = LOCKER_TIER_META[player.lockerRoom.tier];
  const lifestyle = LIFESTYLE_META[player.finance.lifestyleTier];

  return (
    <aside className={`space-y-3.5 ${className}`}>
      {/* Dynamic Metallic Player Card */}
      <PlayerCard
        name={sanitizeOptionalDisplayText(player.name) ?? '无名球员'}
        nationality={sanitizeOptionalDisplayText(player.nationality) ?? 'ENG'}
        nationalityLabel={country?.name ?? sanitizeOptionalDisplayText(player.nationality) ?? '未知'}
        position={player.position}
        shirtNumber={sanitizeDisplayInt(player.shirtNumber, 9, 1, 99)}
        age={sanitizeDisplayInt(player.age, 18, 14, 99)}
        ovr={sanitizeDisplayInt(player.ovr, 60, 1, 99)}
        preferredFoot={player.preferredFoot}
        weakFoot={player.weakFoot}
        roleName={role?.name}
        clubName={isFreeAgent ? '自由球员' : club?.shortName ?? club?.name}
        clubPrimaryColor={isFreeAgent ? '#64748b' : club?.primaryColor}
        clubSecondaryColor={isFreeAgent ? '#334155' : club?.secondaryColor}
        leagueName={isFreeAgent ? '待签约' : league?.shortName ?? league?.name}
        potentialLabel={player.scoutReport.perceivedPotentialLabel}
        potentialTier={player.scoutReport.perceivedPotentialTier}
        scoutAccuracy={player.scoutReport.accuracyLevel}
        imprints={player.imprints}
        isBallonDorWinner={isBallonDorWinner}
        marketValueLabel={formatMoney(sanitizeDisplayInt(player.marketValue, 0, 0, 1_000_000_000))}
        compact={compact}
      />

      {/* Compact Radar Chart */}
      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
        <RadarChart
          attributes={player.attributes}
          position={player.position}
          label="当前六维"
          size={compact ? 190 : 210}
          showLegend={false}
        />
      </div>

      {/* Physical Status & ACWR */}
      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold text-[var(--text-primary)] flex items-center gap-1.5">
            <Activity className="w-3.5 h-3.5 text-[var(--accent-emerald)]" />
            身体状态与负荷
          </span>
          <span
            className="px-2 py-0.5 rounded text-[10px] font-semibold tabular-nums border"
            style={{
              color: acwrMeta.color,
              borderColor: `color-mix(in srgb, ${acwrMeta.color} 35%, transparent)`,
              backgroundColor: `color-mix(in srgb, ${acwrMeta.color} 10%, transparent)`,
            }}
          >
            ACWR {player.medical.acwr.toFixed(2)} · {acwrMeta.label}
          </span>
        </div>

        {/* Condition */}
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-[var(--text-secondary)]">体能 Condition</span>
            <span className="font-bold tabular-nums" style={{ color: conditionColor }}>
              {Math.round(player.medical.condition)}%
            </span>
          </div>
          <div className="h-1.5 rounded-full bg-[var(--bg-elevated)] overflow-hidden">
            <div
              className="h-full rounded-full transition-all"
              style={{
                width: `${Math.max(0, Math.min(100, player.medical.condition))}%`,
                backgroundColor: conditionColor,
              }}
            />
          </div>
        </div>

        {/* Sharpness */}
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-[var(--text-secondary)]">竞技状态 Sharpness</span>
            <span className="font-bold tabular-nums" style={{ color: sharpnessColor }}>
              {Math.round(player.medical.sharpness)}%
            </span>
          </div>
          <div className="h-1.5 rounded-full bg-[var(--bg-elevated)] overflow-hidden">
            <div
              className="h-full rounded-full transition-all"
              style={{
                width: `${Math.max(0, Math.min(100, player.medical.sharpness))}%`,
                backgroundColor: sharpnessColor,
              }}
            />
          </div>
        </div>

        {/* Active Injury Alert */}
        {player.medical.activeInjury ? (
          <div
            className="rounded-xl border p-2.5 flex items-start gap-2 text-xs"
            style={{
              borderColor: 'color-mix(in srgb, var(--accent-crimson) 45%, transparent)',
              backgroundColor: 'color-mix(in srgb, var(--accent-crimson) 10%, transparent)',
              color: 'var(--accent-crimson)',
            }}
          >
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="min-w-0 leading-snug">
              <div className="font-bold">{player.medical.activeInjury.name}</div>
              <div className="text-[11px] opacity-90 tabular-nums">
                部位：{BODY_PART_META[player.medical.activeInjury.bodyPart]?.label} · 预计还需{' '}
                {player.medical.activeInjury.weeksRemaining} 周
              </div>
            </div>
          </div>
        ) : player.medical.rehabObservationWeeks > 0 ? (
          <div
            className="rounded-xl border p-2 text-[11px] flex items-center gap-1.5"
            style={{
              borderColor: 'color-mix(in srgb, var(--accent-amber) 40%, transparent)',
              backgroundColor: 'color-mix(in srgb, var(--accent-amber) 10%, transparent)',
              color: 'var(--accent-amber)',
            }}
          >
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span className="tabular-nums">
              伤愈观察期：未来 {player.medical.rehabObservationWeeks} 周需防范二次拉伤
            </span>
          </div>
        ) : null}

        {/* Disciplinary Suspension Badges */}
        {pendingSuspensions.length > 0 && (
          <div
            className="rounded-xl border p-2 flex flex-wrap items-center gap-1.5 text-[11px]"
            style={{
              borderColor: 'color-mix(in srgb, var(--accent-crimson) 42%, transparent)',
              backgroundColor: 'color-mix(in srgb, var(--accent-crimson) 10%, transparent)',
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
                  backgroundColor: 'color-mix(in srgb, var(--accent-crimson) 16%, transparent)',
                }}
              >
                {s.label} 余{s.games}场
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Club & Contract Summary */}
      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-bold text-[var(--text-primary)] flex items-center gap-1.5">
            <Briefcase className="w-3.5 h-3.5 text-[var(--accent-gold)]" />
            俱乐部与合同
          </span>
          {!isFreeAgent && player.contract.isLoan && (
            <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[var(--bg-elevated)] text-[var(--accent-sky)]">
              租借效力
            </span>
          )}
        </div>

        {isFreeAgent ? (
          <div className="space-y-1.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-[var(--accent-amber)]">自由球员 · 零周薪</span>
              <span className="text-[11px] text-[var(--text-muted)] shrink-0">待签约</span>
            </div>
            <div className="flex items-center justify-between tabular-nums text-[11px] text-[var(--text-secondary)]">
              <span>税后周薪</span>
              <span className="font-semibold text-[var(--text-primary)]">
                {formatWage(0)}/周
              </span>
            </div>
            <div
              className="rounded-lg border px-2.5 py-1.5 text-[11px] flex items-center gap-1.5"
              style={{
                borderColor: 'color-mix(in srgb, var(--accent-amber) 38%, transparent)',
                backgroundColor: 'color-mix(in srgb, var(--accent-amber) 10%, transparent)',
                color: 'var(--accent-amber)',
              }}
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>自由球员 · 零周薪（生活棘轮开销照扣）</span>
            </div>
          </div>
        ) : (
          <>
            <div className="space-y-1 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-[var(--text-primary)] truncate">{club?.name ?? registeredClubId}</span>
                <span className="text-[11px] text-[var(--text-muted)] shrink-0">{league?.shortName}</span>
              </div>
              <div className="flex items-center justify-between tabular-nums text-[11px] text-[var(--text-secondary)]">
                <span>税后周薪</span>
                <span className="font-semibold text-[var(--text-primary)]">
                  {formatWage(player.contract.weeklyWageNet)}/周
                </span>
              </div>
              <div className="flex items-center justify-between tabular-nums text-[11px] text-[var(--text-secondary)]">
                <span>合同剩余</span>
                <span
                  className="font-semibold"
                  style={{
                    color:
                      player.contract.endSeason <= season + 1
                        ? 'var(--accent-amber)'
                        : 'var(--text-primary)',
                  }}
                >
                  {contractRemainingLabel}（至 {player.contract.endSeason + 1}夏）
                </span>
              </div>
              <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
                <span>承诺地位</span>
                <span className="font-semibold text-[var(--text-primary)]">{promisedMeta.label}</span>
              </div>
            </div>

            {hasPlayingTimeWarning && (
              <div
                className="rounded-lg border px-2.5 py-1.5 text-[11px] flex items-center gap-1.5 tabular-nums"
                style={{
                  borderColor: 'color-mix(in srgb, var(--accent-amber) 40%, transparent)',
                  backgroundColor: 'color-mix(in srgb, var(--accent-amber) 10%, transparent)',
                  color: 'var(--accent-amber)',
                }}
              >
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>
                  出场率 {Math.round(promise.actualStartRatio * 100)}% 低于承诺预期
                  {promise.justifiedTransferUnlocked ? '（已解锁正当转会申请）' : ''}
                </span>
              </div>
            )}
          </>
        )}
      </div>

      {/* Manager Trust & Locker Room Tier */}
      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-bold text-[var(--text-primary)] flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5 text-[var(--accent-sky)]" />
            {isFreeAgent ? '个人状态与声望' : '教练信任与更衣室'}
          </span>
          {!isFreeAgent && (
            <span
              className="px-2 py-0.5 rounded-full text-[10px] font-semibold"
              style={{
                color: 'var(--accent-emerald)',
                backgroundColor: 'color-mix(in srgb, var(--accent-emerald) 12%, transparent)',
              }}
            >
              {lockerTier.label}
            </span>
          )}
        </div>

        {isFreeAgent ? (
          <div className="rounded-lg border border-dashed border-[var(--border-strong)] px-2.5 py-2 text-[11px] text-[var(--text-muted)]">
            待签约求职期，暂无所属俱乐部教练组与更衣室关系。
          </div>
        ) : (
          <>
            {manager && (
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-[var(--text-secondary)] truncate flex items-center gap-1">
                    <UserCheck className="w-3 h-3 text-[var(--text-muted)]" />
                    {manager.name}
                    <span className="text-[var(--text-muted)]">({manager.relationshipTag})</span>
                  </span>
                  <span className="font-bold tabular-nums text-[var(--text-primary)]">
                    {Math.round(manager.trustInPlayer)}
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-[var(--bg-elevated)] overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{
                      width: `${Math.max(0, Math.min(100, manager.trustInPlayer))}%`,
                      backgroundColor:
                        manager.trustInPlayer >= 70
                          ? 'var(--accent-emerald)'
                          : manager.trustInPlayer >= 40
                            ? 'var(--accent-gold)'
                            : 'var(--accent-crimson)',
                    }}
                  />
                </div>
              </div>
            )}

            <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)] tabular-nums">
              <span>更衣室支持度</span>
              <span className="font-semibold text-[var(--text-primary)]">
                {Math.round(player.lockerRoom.dressingRoomSupport)} / 100
              </span>
            </div>
          </>
        )}
        <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)] tabular-nums">
          <span>士气 / 声望</span>
          <span className="font-semibold text-[var(--text-primary)]">
            {Math.round(player.morale)} / {Math.round(player.reputation)}
          </span>
        </div>
      </div>

      {/* Traits Capsule List */}
      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 space-y-2.5">
        <div className="text-xs font-bold text-[var(--text-primary)] flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5 text-[var(--accent-gold)]" />
          球员特性（{player.traits.length}）
        </div>

        {player.traits.length === 0 ? (
          <p className="text-[11px] text-[var(--text-muted)]">尚未觉醒专属特性。</p>
        ) : (
          <div className="space-y-1.5">
            {player.traits.map((pt) => {
              const def = TRAITS_MAP[pt.id];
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
                <div
                  key={pt.id}
                  className="rounded-xl border transition-colors overflow-hidden"
                  style={{
                    borderColor: expanded
                      ? `color-mix(in srgb, ${catColor} 45%, transparent)`
                      : 'var(--border-subtle)',
                    backgroundColor: 'var(--bg-elevated)',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => setExpandedTraitId(expanded ? null : pt.id)}
                    className="w-full px-2.5 py-2 flex items-center justify-between gap-2 text-left cursor-pointer hover:bg-[var(--bg-hover)]"
                    title={def?.stageEffects[pt.stage - 1] ?? def?.description}
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-xs font-semibold truncate" style={{ color: catColor }}>
                        {def?.name ?? pt.id}
                      </span>
                      <span
                        className="px-1.5 py-0.5 rounded text-[10px] font-bold shrink-0"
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
                    <div className="px-2.5 pb-2.5 pt-1 border-t border-[var(--border-subtle)] space-y-2 text-[11px]">
                      <p className="text-[var(--text-secondary)] leading-relaxed">
                        {def?.stageEffects[pt.stage - 1] ?? def?.description}
                      </p>
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[10px] text-[var(--text-muted)] tabular-nums">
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
      </div>

      {/* Career Imprints & Personal Finance */}
      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 space-y-3">
        {player.imprints.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-xs font-bold text-[var(--text-primary)] flex items-center gap-1.5">
              <Shield className="w-3.5 h-3.5 text-[var(--accent-gold)]" />
              生涯印记
            </div>
            <div className="flex flex-wrap gap-1.5">
              {player.imprints.map((imp) => {
                const catalog = CAREER_IMPRINT_CATALOG[imp.id];
                const tint =
                  imp.polarity === 'positive'
                    ? 'var(--accent-emerald)'
                    : imp.polarity === 'negative'
                      ? 'var(--accent-crimson)'
                      : 'var(--accent-amber)';
                return (
                  <span
                    key={`${imp.id}-${imp.earnedSeason}`}
                    title={imp.description || catalog?.description}
                    className="px-2 py-0.5 rounded-full text-[10px] font-semibold border"
                    style={{
                      color: tint,
                      borderColor: `color-mix(in srgb, ${tint} 36%, transparent)`,
                      backgroundColor: `color-mix(in srgb, ${tint} 10%, transparent)`,
                    }}
                  >
                    {imp.name || catalog?.name}
                  </span>
                );
              })}
            </div>
          </div>
        )}

        <div className={player.imprints.length > 0 ? 'pt-2.5 border-t border-[var(--border-subtle)]' : ''}>
          <div className="flex items-center justify-between text-xs mb-1">
            <span className="text-[var(--text-secondary)] flex items-center gap-1">
              <Banknote className="w-3.5 h-3.5 text-[var(--accent-emerald)]" />
              个人存款
            </span>
            <span className="font-bold tabular-nums text-[var(--text-primary)]">
              {formatMoney(player.finance.balance)}
            </span>
          </div>
          <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)] tabular-nums">
            <span>生活方式：{lifestyle.label}</span>
            <span>周开销 {formatMoney(player.finance.weeklyExpense)}</span>
          </div>
        </div>
      </div>
    </aside>
  );
};

export default LeftDossier;
