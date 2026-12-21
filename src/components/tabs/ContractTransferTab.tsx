import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Banknote,
  Briefcase,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Coins,
  Compass,
  FileSignature,
  Lock,
  PhoneCall,
  Scale,
  ShieldAlert,
  Sparkles,
  TrendingUp,
  Users,
  Wallet,
  XCircle,
} from 'lucide-react';
import type {
  AcquisitionRoute,
  ContractTerms,
  LifestyleTier,
  LoanOptionType,
  ReleaseClauseType,
  SquadStatus,
  TransferOffer,
  WinterExitPath,
} from '../../engine/types';
import { COUNTRIES_MAP } from '../../data/countries';
import {
  LIFESTYLE_META,
  SQUAD_STATUS_META,
  calculateContractEndSeason,
  clamp,
  formatMoney,
  formatSeasonLabel,
  formatWage,
  getRegisteredClubId,
  isSummerWindow,
  isWinterWindow,
  patienceToQualitativeLabel,
} from '../../engine/constants';
import {
  PRIVATE_STAFF_UPGRADE_COSTS,
  PRIVATE_STAFF_WEEKLY_FEES,
  computeNetWage,
  type PrivateStaffType,
} from '../../engine/contractAndTransfer';
import {
  evaluateEmergentCareerPath,
  getCareerPathNegotiationHint,
} from '../../engine/careerPaths';
import { useGameStore } from '../../store/useGameStore';
import { ClubCrest } from '../common/ClubCrest';
import { RadarChart } from '../common/RadarChart';

const STATUS_OPTIONS: SquadStatus[] = [
  'key_player',
  'first_team',
  'rotation',
  'impact_sub',
  'youth',
];

const CLAUSE_LABELS: Record<ReleaseClauseType, string> = {
  none: '无解约金',
  standard: '普通解约金',
  relegation: '降级解约金',
  ucl_only: '欧冠专属解约金',
};

const EXT_LABELS: Record<ContractTerms['extensionOption'], string> = {
  none: '无续约选项',
  club_1yr: '俱乐部 +1 年',
  player_1yr: '球员 +1 年',
};

const LOAN_LABELS: Record<LoanOptionType, string> = {
  pure: '纯租借',
  buy_option: '选择买断租借',
  mandatory_buy: '强制买断租借',
};

const ACQUISITION_ROUTE_META: Record<
  AcquisitionRoute,
  { label: string; color: string; highlight?: boolean }
> = {
  negotiated: { label: '常规谈判', color: 'var(--accent-emerald)' },
  release_clause: { label: '🔥 砸解约金', color: 'var(--accent-crimson)', highlight: true },
  relegation_clause: { label: '降级违约金', color: 'var(--accent-amber)', highlight: true },
  ucl_clause: { label: '欧冠专属违约金', color: 'var(--accent-sky)', highlight: true },
  bosman: { label: '博斯曼免签', color: 'var(--accent-gold)', highlight: true },
  free_agent: { label: '自由身试训', color: 'var(--accent-emerald)', highlight: true },
};

const LIFESTYLE_ORDER: LifestyleTier[] = ['frugal', 'comfortable', 'luxury', 'extravagant'];

const LIFESTYLE_DESC: Record<LifestyleTier, string> = {
  frugal: '专注足球本业，极低开销但社媒商业曝光有限。',
  comfortable: '均衡舒适的中产球员水准，维持正常商业形象。',
  luxury: '豪宅名车加持，商业代言与粉丝增速显著跃升。',
  extravagant: '顶级顶流排场，极致吸金倍率但高昂开销难以回调。',
};

const STAFF_META: {
  type: PrivateStaffType;
  field: 'physioLevel' | 'fitnessCoachLevel' | 'prTeamLevel';
  label: string;
  desc: string;
}[] = [
  { type: 'physio', field: 'physioLevel', label: '私人理疗师', desc: '加速伤病康复并缓解慢性旧患复发风险。' },
  { type: 'fitnessCoach', field: 'fitnessCoachLevel', label: '私人体能教练', desc: '改善体能恢复效率并提升负荷耐受阈值。' },
  { type: 'prTeam', field: 'prTeamLevel', label: '私人公关团队', desc: '放大社媒涨粉与商业代言收入，对冲舆论风波。' },
];

const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

function isValidStaffLevel(raw: unknown): raw is 0 | 1 | 2 | 3 {
  return typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 && raw <= 3;
}

function normalizeStaffLevel(raw: unknown): 0 | 1 | 2 | 3 {
  if (!isValidStaffLevel(raw)) return 0;
  return raw;
}

function getStaffWeeklyFee(type: PrivateStaffType, rawLevel: unknown): number {
  const lvl = normalizeStaffLevel(rawLevel);
  const fees = safeGet(PRIVATE_STAFF_WEEKLY_FEES, type);
  const val = fees ? fees[lvl] : undefined;
  return typeof val === 'number' && Number.isFinite(val) ? val : 0;
}

function getStaffUpgradeCost(type: PrivateStaffType, rawLevel: unknown): number {
  const lvl = normalizeStaffLevel(rawLevel);
  if (lvl === 3) return 0;
  const costs = safeGet(PRIVATE_STAFF_UPGRADE_COSTS, type);
  const val = costs ? costs[lvl] : undefined;
  return typeof val === 'number' && Number.isFinite(val) ? val : 0;
}

function safeGet<T>(
  record: Record<string, T> | null | undefined,
  key: string | null | undefined,
): T | undefined {
  if (!record || typeof key !== 'string' || !key) return undefined;
  return Object.prototype.hasOwnProperty.call(record, key) ? record[key] : undefined;
}

function safeHexColor(raw: unknown, fallback: string): string {
  return typeof raw === 'string' && HEX_COLOR_RE.test(raw.trim()) ? raw.trim() : fallback;
}

function formatFollowers(n: number): string {
  if (n >= 100_000_000) return `${(n / 100_000_000).toFixed(2)}亿`;
  if (n >= 10_000) return `${(n / 10_000).toFixed(1)}万`;
  return Math.round(n).toLocaleString();
}

const CORRUPTED_NEG_HISTORY_RE = /\[object Object\]|\bNaN\b|\b(?:-)?Infinity\b|\bundefined\b/g;

function sanitizeNegotiationHistorySummary(raw: unknown): string {
  if (typeof raw !== 'string') return '双方就合同条款交换了意见。';
  const cleaned = raw
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(CORRUPTED_NEG_HISTORY_RE, '')
    .replace(
      /[，,]?\s*(?:对方)?(?:谈判)?耐心骤降\s*\d+\s*([。.]?)/g,
      (_m, period: string) => `，对方谈判意愿明显转冷${period || ''}`,
    )
    .replace(/[，,]?\s*(?:对方)?(?:谈判)?耐心\s*([-+])\s*\d+/g, (_m, sign: string) =>
      sign === '+' ? '，对方谈判意愿有所缓和' : '，对方谈判意愿明显转冷',
    )
    .replace(/^[，,]\s*/, '')
    .replace(/[，,]\s*[，,]+/g, '，')
    .replace(/([。；;])[。；;]+/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned && cleaned !== 'null' ? cleaned : '双方就合同条款交换了意见。';
}

function getWageStep(current: number): number {
  if (current < 5_000) return 500;
  if (current < 25_000) return 1_000;
  if (current < 100_000) return 2_500;
  return 5_000;
}

export const ContractTransferTab: React.FC = () => {
  const game = useGameStore((s) => s.game);
  const startRenewal = useGameStore((s) => s.startRenewal);
  const startOfferNegotiation = useGameStore((s) => s.startOfferNegotiation);
  const submitCounterOffer = useGameStore((s) => s.submitCounterOffer);
  const acceptDeal = useGameStore((s) => s.acceptDeal);
  const walkAwayDeal = useGameStore((s) => s.walkAwayDeal);
  const declineOffer = useGameStore((s) => s.declineOffer);
  const submitTransferRequest = useGameStore((s) => s.submitTransferRequest);
  const submitWinterExitRequest = useGameStore((s) => s.submitWinterExitRequest);
  const setLifestyle = useGameStore((s) => s.setLifestyle);
  const upgradeStaff = useGameStore((s) => s.upgradeStaff);

  const activeNeg = game?.activeNegotiation ?? null;
  const [demand, setDemand] = useState<ContractTerms | null>(() =>
    activeNeg?.playerDemand ? { ...activeNeg.playerDemand } : null,
  );
  const [expandedOfferId, setExpandedOfferId] = useState<string | null>(null);
  const [showOfferCompare, setShowOfferCompare] = useState(true);
  const [selectedCompareIds, setSelectedCompareIds] = useState<string[]>([]);
  const [selectedCompetitorIdx, setSelectedCompetitorIdx] = useState<Record<string, number>>({});

  useEffect(() => {
    if (activeNeg) {
      setDemand({ ...activeNeg.playerDemand });
    } else {
      setDemand(null);
    }
  }, [activeNeg?.id, activeNeg?.round]);

  const emergentPath = useMemo(
    () => (game ? evaluateEmergentCareerPath(game) : null),
    [game],
  );

  if (!game) return null;

  const { player, world, pendingOffers, season, week } = game;
  const registeredClubId = getRegisteredClubId(player);
  const isFreeAgent = registeredClubId === null;
  const club = safeGet(world.clubs, registeredClubId);
  const contract = player.contract;
  const pt = player.lockerRoom.promiseTracker;
  const fin = player.finance;
  const taxRate = safeGet(COUNTRIES_MAP, club?.countryCode)?.taxRate ?? contract.taxRate;

  const promisedStatusMeta = safeGet(SQUAD_STATUS_META, pt.promisedStatus) ?? SQUAD_STATUS_META.rotation;
  const contractStatusMeta = safeGet(SQUAD_STATUS_META, contract.squadStatus) ?? SQUAD_STATUS_META.rotation;
  const expectedRatio = promisedStatusMeta.expectedStartRatio;
  const actualPct = Math.round(pt.actualStartRatio * 100);
  const expectedPct = Math.round(expectedRatio * 100);
  const contractYearsLeft = contract.endSeason - season;
  const contractRemainingLabel =
    contract.endSeason <= season
      ? '本季到期'
      : `剩余 ${contract.endSeason - season + 1} 季`;

  const displayWageGross = isFreeAgent ? 0 : contract.weeklyWageGross;
  const displayWageNet = isFreeAgent ? 0 : contract.weeklyWageNet;
  const staffWeeklyTotal =
    getStaffWeeklyFee('physio', fin.privateStaff?.physioLevel) +
    getStaffWeeklyFee('fitnessCoach', fin.privateStaff?.fitnessCoachLevel) +
    getStaffWeeklyFee('prTeam', fin.privateStaff?.prTeamLevel);
  const weeklyNetFlow =
    displayWageNet + fin.weeklySponsorshipIncome - staffWeeklyTotal - fin.weeklyExpense;

  const summerOpen = isSummerWindow(week);
  const winterOpen = isWinterWindow(week);
  const bosmanOpen = !isFreeAgent && contract.endSeason <= season && week >= 27;

  // Negotiation helpers
  const negClub = activeNeg ? safeGet(world.clubs, activeNeg.clubId) : undefined;
  const negTaxRate = activeNeg
    ? safeGet(COUNTRIES_MAP, negClub?.countryCode)?.taxRate ?? activeNeg.clubOffer.taxRate
    : taxRate;
  const negMaxWage = activeNeg
    ? Math.max(
        50_000,
        Math.round(activeNeg.clubOffer.weeklyWageGross * 2.5),
        activeNeg.agentAdvice.recommendedWageGross * 2,
      )
    : 100_000;

  const negGlowPrimary = safeHexColor(negClub?.primaryColor, '#f4c868');
  const negGlowSecondary = safeHexColor(negClub?.secondaryColor, '#f4c868');

  const updateDemand = <K extends keyof ContractTerms>(key: K, value: ContractTerms[K]) => {
    setDemand((prev) => {
      if (!prev) return prev;
      const next: ContractTerms = { ...prev, [key]: value };
      if (key === 'weeklyWageGross') {
        next.taxRate = negTaxRate;
        next.weeklyWageNet = computeNetWage(Number(value), negTaxRate);
      }
      if (key === 'years') {
        next.endSeason = calculateContractEndSeason(next.startSeason, Number(value));
      }
      if (key === 'releaseClauseType' && value === 'none') {
        next.releaseClauseAmount = 0;
      }
      return next;
    });
  };

  const renderOfferTypeBadge = (offer: TransferOffer) => {
    if (offer.acquisitionRoute && offer.acquisitionRoute !== 'negotiated') {
      return safeGet(ACQUISITION_ROUTE_META, offer.acquisitionRoute) ?? ACQUISITION_ROUTE_META.negotiated;
    }
    if (offer.type === 'bosman') {
      return ACQUISITION_ROUTE_META.bosman;
    }
    if (offer.type === 'loan') {
      return {
        label: safeGet(LOAN_LABELS, offer.loanOptionType) ?? '租借报价',
        color: 'var(--accent-sky)',
      };
    }
    return { label: '永久转会', color: 'var(--accent-emerald)' };
  };

  const currentLifestyleMeta = safeGet(LIFESTYLE_META, fin.lifestyleTier) ?? LIFESTYLE_META.comfortable;
  const preSignedClub = player.preSignedContract
    ? safeGet(world.clubs, player.preSignedContract.clubId)
    : undefined;
  const parentClub = contract.parentClubId
    ? safeGet(world.clubs, contract.parentClubId)
    : undefined;
  const frozenParentClub = player.parentContract
    ? safeGet(world.clubs, player.parentContract.clubId)
    : undefined;

  return (
    <div className="space-y-5 animate-stage-in">
      {/* =============== ACTIVE MULTI-ROUND NEGOTIATION DESK (GLASS HERO) =============== */}
      {activeNeg && demand && (
        <div
          className="glass-hero animate-hero-reveal overflow-hidden rounded-2xl"
          style={
            {
              '--club-glow-primary': negGlowPrimary,
              '--club-glow-secondary': negGlowSecondary,
              borderColor: 'color-mix(in srgb, var(--accent-gold) 44%, var(--glass-border))',
            } as React.CSSProperties
          }
        >
          {/* Header with ClubCrest + Qualitative Attitude Bar */}
          <div
            className="border-b px-5 py-4 space-y-3.5"
            style={{
              borderColor: 'var(--border-subtle)',
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <ClubCrest
                  clubId={activeNeg.clubId}
                  clubName={negClub?.name ?? activeNeg.clubName}
                  primaryColor={negClub?.primaryColor}
                  secondaryColor={negClub?.secondaryColor}
                  size={38}
                />
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <FileSignature className="h-4 w-4 shrink-0" style={{ color: 'var(--accent-gold)' }} />
                    <h2 className="text-base sm:text-lg font-black truncate" style={{ color: 'var(--text-primary)' }}>
                      合同谈判桌 · {activeNeg.clubName}
                    </h2>
                    <span
                      className="rounded-full border px-2.5 py-0.5 text-[11px] font-bold"
                      style={{
                        color: 'var(--accent-gold)',
                        backgroundColor: 'color-mix(in srgb, var(--accent-gold) 14%, transparent)',
                        borderColor: 'color-mix(in srgb, var(--accent-gold) 36%, transparent)',
                      }}
                    >
                      {activeNeg.type === 'renewal'
                        ? '续约谈判'
                        : activeNeg.type === 'bosman'
                          ? '免签预协议'
                          : activeNeg.type === 'loan'
                            ? '租借条款'
                            : '转会签约'}
                    </span>
                    <span
                      className="rounded-full border px-2.5 py-0.5 text-[11px] font-bold tabular-nums"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      第 {activeNeg.round} 轮
                    </span>
                  </div>
                </div>
              </div>
              <div className="text-xs font-semibold tabular-nums shrink-0" style={{ color: 'var(--text-secondary)' }}>
                适用边际税率：
                <strong className="font-display text-sm ml-0.5 tabular-nums" style={{ color: 'var(--text-primary)' }}>
                  {Math.round(negTaxRate * 100)}%
                </strong>
              </div>
            </div>

            {/* Qualitative Negotiation Attitude Meter (fog-of-war safe, zero raw number) */}
            {(() => {
              const attitude = patienceToQualitativeLabel(activeNeg.patience);
              const toneColor =
                attitude.tone === 'emerald'
                  ? 'var(--accent-emerald)'
                  : attitude.tone === 'sky'
                    ? 'var(--accent-sky)'
                    : attitude.tone === 'amber'
                      ? 'var(--accent-amber)'
                      : 'var(--accent-crimson)';
              const ambientPct =
                attitude.tone === 'emerald'
                  ? 88
                  : attitude.tone === 'sky'
                    ? 62
                    : attitude.tone === 'amber'
                      ? 36
                      : 16;
              return (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-bold gap-2">
                    <span style={{ color: 'var(--text-secondary)' }}>俱乐部谈判态度</span>
                    <span
                      className="rounded-full border px-2.5 py-0.5 text-[11px] font-bold"
                      style={{
                        color: toneColor,
                        borderColor: `color-mix(in srgb, ${toneColor} 40%, transparent)`,
                        backgroundColor: `color-mix(in srgb, ${toneColor} 12%, transparent)`,
                      }}
                    >
                      {attitude.label}
                    </span>
                  </div>
                  <div
                    className="h-2 w-full overflow-hidden rounded-full"
                    style={{ backgroundColor: 'var(--bg-surface)' }}
                  >
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${ambientPct}%`,
                        backgroundColor: toneColor,
                      }}
                    />
                  </div>
                </div>
              );
            })()}
          </div>

          <div className="p-5 space-y-4">
            {/* Agent Advice Strip */}
            <div
              className="rounded-xl border px-4 py-3.5 flex flex-wrap items-start gap-3"
              style={{
                backgroundColor: 'color-mix(in srgb, var(--accent-sky) 8%, var(--bg-surface))',
                borderColor: 'color-mix(in srgb, var(--accent-sky) 30%, var(--border-subtle))',
              }}
            >
              <Briefcase className="h-4 w-4 shrink-0 mt-0.5" style={{ color: 'var(--accent-sky)' }} />
              <div className="flex-1 min-w-0 space-y-1 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold" style={{ color: 'var(--accent-sky)' }}>
                    经纪人 {player.agent.name} 谈判建言
                  </span>
                  <span
                    className="rounded border px-2 py-0.5 font-bold tabular-nums"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    建议周薪{' '}
                    <span className="font-display text-[13px] tabular-nums">
                      {formatWage(activeNeg.agentAdvice.recommendedWageGross)}
                    </span>
                    （税前）
                  </span>
                  <span
                    className="rounded border px-2 py-0.5 font-bold"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--accent-gold)',
                    }}
                  >
                    建议地位：
                    {(safeGet(SQUAD_STATUS_META, activeNeg.agentAdvice.recommendedStatus) ?? SQUAD_STATUS_META.rotation).label}
                  </span>
                </div>
                <p style={{ color: 'var(--text-primary)' }}>{activeNeg.agentAdvice.assessment}</p>
                <p style={{ color: 'var(--text-secondary)' }}>筹码提示：{activeNeg.agentAdvice.leverageNote}</p>
              </div>
            </div>

            {/* Qualitative Emergent Career Path Negotiation Hint (context-aware: hidden when neutral e.g. free agent / loan) */}
            {emergentPath && (() => {
              const activePathHint = getCareerPathNegotiationHint(game, activeNeg.type, activeNeg.clubId);
              if (!activePathHint) return null;
              const hintAccent =
                emergentPath.pathId === 'one_club_icon'
                  ? 'var(--accent-gold)'
                  : 'var(--accent-sky)';
              return (
                <div
                  data-testid="negotiation-path-hint"
                  className="rounded-xl border px-4 py-3 flex flex-wrap items-start gap-2.5 min-w-0"
                  style={{
                    backgroundColor: `color-mix(in srgb, ${hintAccent} 8%, var(--bg-surface))`,
                    borderColor: `color-mix(in srgb, ${hintAccent} 34%, var(--border-subtle))`,
                  }}
                >
                  <Compass className="h-4 w-4 shrink-0 mt-0.5" style={{ color: hintAccent }} />
                  <div className="flex-1 min-w-0 space-y-1 text-xs">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <span className="font-bold" style={{ color: hintAccent }}>
                        路线博弈风向
                      </span>
                      <span
                        className="rounded-full border px-2 py-0.5 text-[10.5px] font-bold break-words max-w-full"
                        style={{
                          backgroundColor: 'var(--bg-elevated)',
                          borderColor: 'var(--border-subtle)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        {emergentPath.badgeText}
                      </span>
                    </div>
                    <p className="leading-relaxed break-words" style={{ color: 'var(--text-secondary)' }}>
                      {activePathHint}
                    </p>
                  </div>
                </div>
              );
            })()}

            {/* Side-by-Side: Counter Demand Editor + Club Offer Comparison */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              {/* Counter Editor (Matte surface, hairline internal separation) */}
              <div
                className="lg:col-span-8 rounded-xl border p-4 space-y-4"
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                  <span className="text-xs font-extrabold uppercase tracking-wider" style={{ color: 'var(--accent-emerald)' }}>
                    拟定你的反提案条款
                  </span>
                  <span className="text-xs flex items-baseline gap-1.5" style={{ color: 'var(--text-muted)' }}>
                    <span>预期税后净周薪</span>
                    <strong
                      className="font-display text-lg font-bold leading-none tabular-nums"
                      style={{ color: 'var(--accent-emerald)' }}
                    >
                      {formatWage(computeNetWage(demand.weeklyWageGross, negTaxRate))}
                    </strong>
                  </span>
                </div>

                {/* Gross Weekly Wage Slider + Quick Buttons (hairline separated, no nested box) */}
                <div className="pb-4 border-b space-y-2.5" style={{ borderColor: 'var(--border-subtle)' }}>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-bold" style={{ color: 'var(--text-primary)' }}>税前周薪</span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          updateDemand(
                            'weeklyWageGross',
                            Math.max(300, demand.weeklyWageGross - getWageStep(demand.weeklyWageGross)),
                          )
                        }
                        className="h-7 w-7 inline-flex items-center justify-center rounded-lg border font-bold cursor-pointer transition-colors hover:bg-[var(--bg-hover)]"
                        style={{
                          borderColor: 'var(--border-strong)',
                          backgroundColor: 'var(--bg-elevated)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        -
                      </button>
                      <span
                        className="min-w-[104px] text-center font-display text-2xl font-bold leading-none tabular-nums"
                        style={{ color: 'var(--accent-gold)' }}
                      >
                        {formatWage(demand.weeklyWageGross)}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          updateDemand(
                            'weeklyWageGross',
                            Math.min(negMaxWage, demand.weeklyWageGross + getWageStep(demand.weeklyWageGross)),
                          )
                        }
                        className="h-7 w-7 inline-flex items-center justify-center rounded-lg border font-bold cursor-pointer transition-colors hover:bg-[var(--bg-hover)]"
                        style={{
                          borderColor: 'var(--border-strong)',
                          backgroundColor: 'var(--bg-elevated)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        +
                      </button>
                    </div>
                  </div>
                  <input
                    type="range"
                    min={300}
                    max={negMaxWage}
                    step={demand.weeklyWageGross >= 20_000 ? 500 : 100}
                    value={clamp(demand.weeklyWageGross, 300, negMaxWage)}
                    onChange={(e) => updateDemand('weeklyWageGross', Number(e.target.value))}
                    className="w-full accent-emerald-500"
                  />
                  <div className="flex flex-wrap justify-between gap-2 text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                    <span>
                      俱乐部当前报价：
                      <strong className="font-display text-xs ml-0.5 tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                        {formatWage(activeNeg.clubOffer.weeklyWageGross)}
                      </strong>
                    </span>
                    <span>
                      税后实拿：
                      <strong className="font-display text-xs ml-0.5 tabular-nums" style={{ color: 'var(--accent-emerald)' }}>
                        {formatWage(computeNetWage(demand.weeklyWageGross, negTaxRate))}
                      </strong>
                    </span>
                  </div>
                </div>

                {/* Grid Controls */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                  <label className="space-y-1">
                    <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>合同年限 (1–5年)</span>
                    <select
                      value={demand.years}
                      onChange={(e) => updateDemand('years', Number(e.target.value))}
                      className="w-full rounded-lg border px-2.5 py-2 outline-none"
                      style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
                    >
                      {[1, 2, 3, 4, 5].map((y) => (
                        <option key={y} value={y}>
                          {y} 年（至 {calculateContractEndSeason(demand.startSeason, y) + 1}夏）
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="space-y-1">
                    <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>承诺地位</span>
                    <select
                      value={demand.squadStatus}
                      onChange={(e) => updateDemand('squadStatus', e.target.value as SquadStatus)}
                      className="w-full rounded-lg border px-2.5 py-2 outline-none"
                      style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
                    >
                      {STATUS_OPTIONS.map((st) => (
                        <option key={st} value={st}>
                          {(safeGet(SQUAD_STATUS_META, st) ?? SQUAD_STATUS_META.rotation).label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="space-y-1">
                    <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>签字费 (€)</span>
                    <input
                      type="number"
                      min={0}
                      step={50_000}
                      value={demand.signingBonus}
                      onChange={(e) => updateDemand('signingBonus', Math.max(0, Number(e.target.value)))}
                      className="w-full rounded-lg border px-2.5 py-2 tabular-nums outline-none"
                      style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>解约金类型</span>
                    <select
                      value={demand.releaseClauseType}
                      onChange={(e) => updateDemand('releaseClauseType', e.target.value as ReleaseClauseType)}
                      className="w-full rounded-lg border px-2.5 py-2 outline-none"
                      style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
                    >
                      {(Object.keys(CLAUSE_LABELS) as ReleaseClauseType[]).map((ct) => (
                        <option key={ct} value={ct}>
                          {safeGet(CLAUSE_LABELS, ct) ?? '无解约金'}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="space-y-1">
                    <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>解约金金额 (€)</span>
                    <input
                      type="number"
                      min={0}
                      step={1_000_000}
                      disabled={demand.releaseClauseType === 'none'}
                      value={demand.releaseClauseAmount}
                      onChange={(e) => updateDemand('releaseClauseAmount', Math.max(0, Number(e.target.value)))}
                      className="w-full rounded-lg border px-2.5 py-2 tabular-nums outline-none disabled:opacity-40"
                      style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>+1 年续约选项</span>
                    <select
                      value={demand.extensionOption}
                      onChange={(e) =>
                        updateDemand('extensionOption', e.target.value as ContractTerms['extensionOption'])
                      }
                      className="w-full rounded-lg border px-2.5 py-2 outline-none"
                      style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
                    >
                      {(Object.keys(EXT_LABELS) as ContractTerms['extensionOption'][]).map((ext) => (
                        <option key={ext} value={ext}>
                          {safeGet(EXT_LABELS, ext) ?? '无续约选项'}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="space-y-1">
                    <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>
                      {player.position === 'GK' || player.position === 'CB' ? '零封奖 (€/场)' : '进球奖 (€/球)'}
                    </span>
                    <input
                      type="number"
                      min={0}
                      step={1_000}
                      value={demand.goalBonus}
                      onChange={(e) => updateDemand('goalBonus', Math.max(0, Number(e.target.value)))}
                      className="w-full rounded-lg border px-2.5 py-2 tabular-nums outline-none"
                      style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>出场费 (€/场)</span>
                    <input
                      type="number"
                      min={0}
                      step={1_000}
                      value={demand.appearanceFee}
                      onChange={(e) => updateDemand('appearanceFee', Math.max(0, Number(e.target.value)))}
                      className="w-full rounded-lg border px-2.5 py-2 tabular-nums outline-none"
                      style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>夺冠奖 (€)</span>
                    <input
                      type="number"
                      min={0}
                      step={50_000}
                      value={demand.trophyBonus}
                      onChange={(e) => updateDemand('trophyBonus', Math.max(0, Number(e.target.value)))}
                      className="w-full rounded-lg border px-2.5 py-2 tabular-nums outline-none"
                      style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>年涨薪 (%)</span>
                    <input
                      type="number"
                      min={0}
                      max={15}
                      step={1}
                      value={demand.annualWageRisePercent}
                      onChange={(e) =>
                        updateDemand('annualWageRisePercent', clamp(Number(e.target.value), 0, 15))
                      }
                      className="w-full rounded-lg border px-2.5 py-2 tabular-nums outline-none"
                      style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
                    />
                  </label>

                  <label className="space-y-1 sm:col-span-2">
                    <span className="font-semibold flex justify-between" style={{ color: 'var(--text-secondary)' }}>
                      <span>肖像权归属比例</span>
                      <span className="font-display text-sm font-bold tabular-nums" style={{ color: 'var(--accent-sky)' }}>
                        {demand.imageRightsPercent}%
                      </span>
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      value={demand.imageRightsPercent}
                      onChange={(e) => updateDemand('imageRightsPercent', Number(e.target.value))}
                      className="w-full accent-sky-400 mt-1"
                    />
                  </label>
                </div>
              </div>

              {/* Club Offer Comparison Column (Matte surface, clean hairline dividers) */}
              <div
                className="lg:col-span-4 rounded-xl border p-4 flex flex-col"
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
              >
                <div className="flex items-center justify-between pb-2.5 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                  <span className="text-xs font-extrabold uppercase tracking-wider" style={{ color: 'var(--accent-amber)' }}>
                    俱乐部当前报价 vs 反提案
                  </span>
                </div>
                <div
                  className="grid grid-cols-[68px_1fr_1fr] gap-1 py-1.5 text-[10px] font-bold uppercase tracking-wider border-b"
                  style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}
                >
                  <span>条款</span>
                  <span className="text-right">俱乐部报价</span>
                  <span className="text-right">反提案</span>
                </div>
                <div className="divide-y text-[11px] tabular-nums" style={{ borderColor: 'var(--border-subtle)' }}>
                  {(
                    [
                      ['税前周薪', formatWage(activeNeg.clubOffer.weeklyWageGross), formatWage(demand.weeklyWageGross), true],
                      [
                        '税后净周薪',
                        formatWage(computeNetWage(activeNeg.clubOffer.weeklyWageGross, negTaxRate)),
                        formatWage(computeNetWage(demand.weeklyWageGross, negTaxRate)),
                        true,
                      ],
                      ['年限', `${activeNeg.clubOffer.years} 年`, `${demand.years} 年`, false],
                      [
                        '承诺地位',
                        (safeGet(SQUAD_STATUS_META, activeNeg.clubOffer.squadStatus) ?? SQUAD_STATUS_META.rotation).label,
                        (safeGet(SQUAD_STATUS_META, demand.squadStatus) ?? SQUAD_STATUS_META.rotation).label,
                        false,
                      ],
                      ['签字费', formatMoney(activeNeg.clubOffer.signingBonus), formatMoney(demand.signingBonus), false],
                      [
                        '解约金',
                        activeNeg.clubOffer.releaseClauseType === 'none'
                          ? '无'
                          : `${safeGet(CLAUSE_LABELS, activeNeg.clubOffer.releaseClauseType) ?? '解约金'} ${formatMoney(activeNeg.clubOffer.releaseClauseAmount)}`,
                        demand.releaseClauseType === 'none'
                          ? '无'
                          : `${safeGet(CLAUSE_LABELS, demand.releaseClauseType) ?? '解约金'} ${formatMoney(demand.releaseClauseAmount)}`,
                        false,
                      ],
                      ['进球/零封奖', formatMoney(activeNeg.clubOffer.goalBonus), formatMoney(demand.goalBonus), false],
                      ['出场费', formatMoney(activeNeg.clubOffer.appearanceFee), formatMoney(demand.appearanceFee), false],
                      ['夺冠奖', formatMoney(activeNeg.clubOffer.trophyBonus), formatMoney(demand.trophyBonus), false],
                      ['年涨薪', `${activeNeg.clubOffer.annualWageRisePercent}%`, `${demand.annualWageRisePercent}%`, false],
                      ['肖像权', `${activeNeg.clubOffer.imageRightsPercent}%`, `${demand.imageRightsPercent}%`, false],
                      [
                        '续约选项',
                        safeGet(EXT_LABELS, activeNeg.clubOffer.extensionOption) ?? '无续约选项',
                        safeGet(EXT_LABELS, demand.extensionOption) ?? '无续约选项',
                        false,
                      ],
                    ] as [string, string, string, boolean][]
                  ).map(([k, clubVal, myVal, isDisplayNum]) => {
                    const diff = clubVal !== myVal;
                    return (
                      <div
                        key={k}
                        className="grid grid-cols-[68px_1fr_1fr] items-center gap-1 py-1.5"
                        style={{ borderColor: 'var(--border-subtle)' }}
                      >
                        <span style={{ color: 'var(--text-muted)' }}>{k}</span>
                        <span
                          className={`text-right truncate ${isDisplayNum ? 'font-display text-[13px] font-bold tabular-nums' : ''}`}
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          {clubVal}
                        </span>
                        <span
                          className={`text-right truncate font-bold ${isDisplayNum ? 'font-display text-[13px] tabular-nums' : ''}`}
                          style={{ color: diff ? 'var(--accent-gold)' : 'var(--accent-emerald)' }}
                        >
                          {myVal}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Negotiation History */}
            {activeNeg.history.length > 0 && (
              <div
                className="rounded-xl border px-4 py-3 space-y-2 max-h-[160px] overflow-y-auto"
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
              >
                <div className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                  谈判轮次交锋记录
                </div>
                {activeNeg.history.map((h, i) => {
                  if (!h || typeof h !== 'object') return null;
                  const actor = h.actor === 'club' || h.actor === 'agent' ? h.actor : 'player';
                  const round =
                    typeof h.round === 'number' && Number.isFinite(h.round) ? Math.trunc(h.round) : i + 1;
                  const patienceDelta =
                    typeof h.patienceDelta === 'number' && Number.isFinite(h.patienceDelta)
                      ? h.patienceDelta
                      : 0;
                  return (
                    <div
                      key={i}
                      className="flex flex-wrap items-center justify-between gap-2 text-xs border-b pb-1.5 last:border-b-0 last:pb-0 min-w-0"
                      style={{ borderColor: 'var(--border-subtle)' }}
                    >
                      <span className="min-w-0 break-words" style={{ color: 'var(--text-primary)' }}>
                        <strong
                          className="mr-1.5"
                          style={{
                            color:
                              actor === 'club'
                                ? 'var(--accent-amber)'
                                : actor === 'agent'
                                  ? 'var(--accent-sky)'
                                  : 'var(--accent-emerald)',
                          }}
                        >
                          [R{round} {actor === 'club' ? '俱乐部' : actor === 'agent' ? '经纪人' : '你'}]
                        </strong>
                        {sanitizeNegotiationHistorySummary(h.summary)}
                      </span>
                      {patienceDelta !== 0 && (
                        <span
                          className="font-bold text-[11px] shrink-0"
                          style={{ color: patienceDelta > 0 ? 'var(--accent-emerald)' : 'var(--accent-crimson)' }}
                        >
                          {patienceDelta > 0 ? '态度有所缓和' : '态度有所转冷'}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* 3 Negotiation Action Buttons */}
            <div className="flex flex-wrap gap-2.5 pt-1">
              <button
                type="button"
                onClick={() =>
                  submitCounterOffer({
                    ...demand,
                    taxRate: negTaxRate,
                    weeklyWageNet: computeNetWage(demand.weeklyWageGross, negTaxRate),
                  })
                }
                className="flex-1 min-w-[160px] inline-flex items-center justify-center gap-2 rounded-xl border px-4 py-3 text-sm font-bold cursor-pointer transition-colors hover:bg-[var(--bg-hover)]"
                style={{
                  borderColor: 'color-mix(in srgb, var(--accent-sky) 55%, var(--border-strong))',
                  backgroundColor: 'color-mix(in srgb, var(--accent-sky) 14%, var(--bg-surface))',
                  color: 'var(--text-primary)',
                }}
              >
                <Scale className="h-4 w-4" style={{ color: 'var(--accent-sky)' }} />
                提交反提案
              </button>
              <button
                type="button"
                onClick={acceptDeal}
                className="cta-stadium flex-1 min-w-[160px] inline-flex items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-black cursor-pointer"
              >
                <CheckCircle2 className="h-4 w-4" />
                接受当前报价
              </button>
              <button
                type="button"
                onClick={walkAwayDeal}
                className="inline-flex items-center justify-center gap-2 rounded-xl border px-4 py-3 text-sm font-bold cursor-pointer transition-colors"
                style={{
                  borderColor: 'color-mix(in srgb, var(--accent-crimson) 48%, transparent)',
                  color: 'var(--accent-crimson)',
                  backgroundColor: 'color-mix(in srgb, var(--accent-crimson) 10%, var(--bg-surface))',
                }}
              >
                <XCircle className="h-4 w-4" />
                终止谈判离席
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =============== FREE AGENT STATUS BANNER =============== */}
      {isFreeAgent && (
        <div
          className="rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-3"
          style={{
            backgroundColor: 'color-mix(in srgb, var(--accent-crimson) 10%, var(--bg-surface))',
            borderColor: 'color-mix(in srgb, var(--accent-crimson) 42%, transparent)',
          }}
        >
          <div className="flex items-start gap-2.5 text-sm">
            <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5" style={{ color: 'var(--accent-crimson)' }} />
            <div>
              <div className="font-extrabold" style={{ color: 'var(--accent-crimson)' }}>
                当前自由球员（零周薪，生活棘轮开销照扣）
              </div>
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                当前每周仍需承担{' '}
                <strong className="font-display text-sm tabular-nums" style={{ color: 'var(--text-primary)' }}>
                  {formatMoney(fin.weeklyExpense + staffWeeklyTotal)}
                </strong>{' '}
                支出，请优先评估下方免签/自由身试训报价尽快签约！
              </p>
            </div>
          </div>
          <span
            className="rounded-full border px-3 py-1 text-xs font-bold tabular-nums"
            style={{
              color: 'var(--accent-gold)',
              borderColor: 'color-mix(in srgb, var(--accent-gold) 40%, transparent)',
              backgroundColor: 'var(--bg-surface)',
            }}
          >
            可用报价：{pendingOffers.length} 份
          </span>
        </div>
      )}

      {/* =============== PRE-SIGNED BOSMAN NOTICE =============== */}
      {player.preSignedContract && (
        <div
          className="rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-2"
          style={{
            backgroundColor: 'color-mix(in srgb, var(--accent-gold) 10%, var(--bg-surface))',
            borderColor: 'color-mix(in srgb, var(--accent-gold) 42%, transparent)',
          }}
        >
          <div className="flex items-center gap-2.5 text-sm font-bold" style={{ color: 'var(--accent-gold)' }}>
            <Sparkles className="h-4 w-4 shrink-0" />
            <span>
              已预签博斯曼协议：将于 {formatSeasonLabel(player.preSignedContract.startSeason)} 免签加盟{' '}
              {preSignedClub?.name ?? player.preSignedContract.clubId}
              （税前周薪{' '}
              <span className="font-display text-base tabular-nums">
                {formatWage(player.preSignedContract.weeklyWageGross)}
              </span>
              ）
            </span>
          </div>
        </div>
      )}

      {/* =============== ROW 1: CURRENT CONTRACT (MATTE) + PROMISE TRACKER (GLASS HUD) =============== */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Current Contract Detail */}
        <div
          className="xl:col-span-7 rounded-2xl border p-5 space-y-4"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <ClubCrest
                clubId={club?.id ?? contract.clubId}
                clubName={club?.name ?? (isFreeAgent ? '自由身' : contract.clubId)}
                primaryColor={club?.primaryColor}
                secondaryColor={club?.secondaryColor}
                size={34}
                isFreeAgent={isFreeAgent}
              />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <FileSignature className="h-4 w-4 shrink-0" style={{ color: 'var(--accent-emerald)' }} />
                  <h3 className="text-base font-extrabold truncate" style={{ color: 'var(--text-primary)' }}>
                    当前效力合同详单
                  </h3>
                </div>
                <div className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                  {isFreeAgent
                    ? '自由球员 · 等待新合约'
                    : `${club?.name ?? contract.clubId} · ${formatSeasonLabel(contract.startSeason)} → ${contract.endSeason}`}
                </div>
              </div>
            </div>
            <span
              className="rounded-full border px-2.5 py-0.5 text-[11px] font-bold tabular-nums shrink-0"
              style={{
                color: isFreeAgent
                  ? 'var(--accent-crimson)'
                  : contractYearsLeft <= 1
                    ? 'var(--accent-amber)'
                    : 'var(--accent-emerald)',
                backgroundColor: isFreeAgent
                  ? 'color-mix(in srgb, var(--accent-crimson) 14%, transparent)'
                  : contractYearsLeft <= 1
                    ? 'color-mix(in srgb, var(--accent-amber) 14%, transparent)'
                    : 'color-mix(in srgb, var(--accent-emerald) 14%, transparent)',
                borderColor: isFreeAgent
                  ? 'color-mix(in srgb, var(--accent-crimson) 38%, transparent)'
                  : contractYearsLeft <= 1
                    ? 'color-mix(in srgb, var(--accent-amber) 38%, transparent)'
                    : 'color-mix(in srgb, var(--accent-emerald) 38%, transparent)',
              }}
            >
              {isFreeAgent ? '自由身无合同' : contractRemainingLabel}
            </span>
          </div>

          {isFreeAgent ? (
            <div
              className="border-t pt-4 space-y-2"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <div className="text-sm font-black" style={{ color: 'var(--text-primary)' }}>
                当前无有效俱乐部合同（自由身求职状态）
              </div>
              <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                原合同权益（解约金、进球/出场/夺冠奖金、续约选项与队内承诺地位）已全部终止并清零。当前俱乐部周薪为 €0，请从下方转会与免签市场尽快签署新合约重返赛场。
              </p>
            </div>
          ) : (
            <>
              {/* Hairline-divided Top Headline Metrics (zero redundant nested boxes) */}
              <div
                className="grid grid-cols-1 sm:grid-cols-3 border-y divide-y sm:divide-y-0 sm:divide-x"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <div className="py-3 sm:pr-4" style={{ borderColor: 'var(--border-subtle)' }}>
                  <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>所属俱乐部 / 起止</div>
                  <div className="mt-1 text-base font-black truncate" style={{ color: 'var(--text-primary)' }}>
                    {club?.name ?? contract.clubId}
                  </div>
                  <div className="text-[11px] tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                    {formatSeasonLabel(contract.startSeason)} → {contract.endSeason}
                  </div>
                </div>

                <div className="py-3 sm:px-4" style={{ borderColor: 'var(--border-subtle)' }}>
                  <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    税前周薪（税率 {Math.round(taxRate * 100)}%）
                  </div>
                  <div
                    className="mt-1 font-display text-2xl font-bold leading-none tabular-nums"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    {formatWage(displayWageGross)}
                  </div>
                  <div className="mt-1 text-[11px] tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                    经纪人抽成 {contract.agentFeePercent}%
                  </div>
                </div>

                <div className="py-3 sm:pl-4" style={{ borderColor: 'var(--border-subtle)' }}>
                  <div className="text-[11px] font-semibold" style={{ color: 'var(--accent-emerald)' }}>
                    税后净周薪
                  </div>
                  <div
                    className="mt-1 font-display text-2xl font-bold leading-none tabular-nums"
                    style={{ color: 'var(--accent-emerald)' }}
                  >
                    {formatWage(displayWageNet)}
                  </div>
                  <div className="mt-1 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                    承诺地位：{contractStatusMeta.label}
                  </div>
                </div>
              </div>

              {/* Clean Hairline Contract Clauses Matrix */}
              <div
                className="grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-3 text-xs"
              >
                {[
                  ['签字费', formatMoney(contract.signingBonus)],
                  [
                    '解约金',
                    contract.releaseClauseType === 'none'
                      ? '无'
                      : `${safeGet(CLAUSE_LABELS, contract.releaseClauseType) ?? '解约金'} ${formatMoney(contract.releaseClauseAmount)}`,
                  ],
                  ['进球/零封奖', formatMoney(contract.goalBonus)],
                  ['出场费', formatMoney(contract.appearanceFee)],
                  ['夺冠奖金', formatMoney(contract.trophyBonus)],
                  ['年涨薪比例', `${contract.annualWageRisePercent}%`],
                  ['肖像权归属', `${contract.imageRightsPercent}%`],
                  ['续约选项', safeGet(EXT_LABELS, contract.extensionOption) ?? '无续约选项'],
                ].map(([k, v]) => (
                  <div
                    key={k}
                    className="border-b pb-2"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    <div className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>{k}</div>
                    <div
                      className="mt-0.5 font-bold tabular-nums truncate"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {v}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          {contract.isLoan && (
            <div className="space-y-2.5 pt-1">
              <div
                className="rounded-xl border px-3.5 py-2.5 text-xs"
                style={{
                  backgroundColor: 'color-mix(in srgb, var(--accent-sky) 10%, transparent)',
                  borderColor: 'color-mix(in srgb, var(--accent-sky) 34%, transparent)',
                  color: 'var(--accent-sky)',
                }}
              >
                租借合同说明：{safeGet(LOAN_LABELS, contract.loanOptionType) ?? '租借中'}
                {contract.parentClubId && ` · 所有权母队：${parentClub?.name ?? contract.parentClubId}`}
                {contract.loanBuyFee && contract.loanBuyFee > 0 ? ` · 买断费用：${formatMoney(contract.loanBuyFee)}` : ''}
              </div>
              {player.parentContract && (
                <div
                  className="border-t pt-3 text-xs space-y-1.5"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-bold" style={{ color: 'var(--accent-gold)' }}>
                      <Lock className="h-3.5 w-3.5" />
                      冻结中的母队合同（租借结束后自动恢复）
                    </span>
                    <span className="text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                      到期：{formatSeasonLabel(player.parentContract.endSeason)} 赛季末
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px] tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                    <span>
                      母队：
                      <strong style={{ color: 'var(--text-primary)' }}>
                        {frozenParentClub?.name ?? player.parentContract.clubId}
                      </strong>
                    </span>
                    <span>
                      原周薪：
                      <strong style={{ color: 'var(--text-primary)' }}>
                        {formatWage(player.parentContract.weeklyWageGross)}
                      </strong>
                      （税后 {formatWage(player.parentContract.weeklyWageNet)}）
                    </span>
                    <span>
                      承诺地位：
                      <strong style={{ color: 'var(--text-primary)' }}>
                        {(safeGet(SQUAD_STATUS_META, player.parentContract.squadStatus) ?? SQUAD_STATUS_META.rotation).label}
                      </strong>
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Squad Status Promise Tracker (GLASS HUD) */}
        <div
          className="xl:col-span-5 glass-hud rounded-2xl p-5 flex flex-col justify-between gap-4"
          style={
            pt.justifiedTransferUnlocked
              ? { borderColor: 'color-mix(in srgb, var(--accent-crimson) 52%, transparent)' }
              : undefined
          }
        >
          <div className="space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldAlert
                  className="h-4 w-4"
                  style={{ color: pt.justifiedTransferUnlocked ? 'var(--accent-crimson)' : 'var(--accent-sky)' }}
                />
                <h3 className="text-base font-extrabold" style={{ color: 'var(--text-primary)' }}>
                  承诺地位履约追踪器
                </h3>
              </div>
              <span className="text-[11px] font-bold tabular-nums" style={{ color: 'var(--text-muted)' }}>
                评估 {pt.matchesEvaluated} 场
              </span>
            </div>

            <div className="border-t pt-3.5 space-y-3" style={{ borderColor: 'var(--border-subtle)' }}>
              <div className="flex items-center justify-between text-xs gap-2">
                <span style={{ color: 'var(--text-secondary)' }}>合同承诺地位</span>
                <span className="font-black" style={{ color: isFreeAgent ? 'var(--text-muted)' : 'var(--accent-gold)' }}>
                  {isFreeAgent
                    ? '无（自由身）'
                    : `${promisedStatusMeta.label}（预期 ≥${expectedPct}%）`}
                </span>
              </div>

              <div className="space-y-2">
                <div className="flex items-baseline justify-between text-xs">
                  <span style={{ color: 'var(--text-secondary)' }}>实际首发率</span>
                  <span
                    className="font-display text-2xl font-bold leading-none tabular-nums"
                    style={{
                      color: actualPct + 10 >= expectedPct ? 'var(--accent-emerald)' : 'var(--accent-crimson)',
                    }}
                  >
                    {actualPct}%
                  </span>
                </div>
                <div
                  className="relative h-2.5 w-full overflow-hidden rounded-full"
                  style={{ backgroundColor: 'var(--bg-surface)' }}
                >
                  <div
                    className="h-full rounded-full transition-all"
                    style={{
                      width: `${clamp(actualPct, 0, 100)}%`,
                      backgroundColor:
                        actualPct + 10 >= expectedPct ? 'var(--accent-emerald)' : 'var(--accent-crimson)',
                    }}
                  />
                  {/* Expected threshold marker */}
                  <div
                    className="absolute top-0 bottom-0 w-0.5"
                    style={{
                      left: `${clamp(expectedPct, 0, 100)}%`,
                      backgroundColor: 'var(--accent-gold)',
                    }}
                    title={`预期首发线 ${expectedPct}%`}
                  />
                </div>
                <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {pt.consecutiveWeeksBroken > 0
                    ? `连续违约观察：已持续 ${pt.consecutiveWeeksBroken} 周低于承诺线。`
                    : '俱乐部目前基本履行了你的上场时间承诺。'}
                </div>
              </div>
            </div>

            {pt.justifiedTransferUnlocked && !pt.transferRequested && (
              <div
                className="flex items-start gap-2 rounded-xl border p-3 text-xs"
                style={{
                  backgroundColor: 'color-mix(in srgb, var(--accent-crimson) 12%, transparent)',
                  borderColor: 'color-mix(in srgb, var(--accent-crimson) 40%, transparent)',
                  color: 'var(--accent-crimson)',
                }}
              >
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>俱乐部严重违背承诺地位！你现已解锁「正当理由申请离队」且可大幅降低球迷舆情反噬。</span>
              </div>
            )}
          </div>

          <div className="flex flex-col gap-2 pt-1">
            <button
              type="button"
              disabled={Boolean(activeNeg) || isFreeAgent}
              onClick={startRenewal}
              className="cta-stadium w-full inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-black cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <FileSignature className="h-4 w-4" />
              发起续约谈判
            </button>
            <button
              type="button"
              disabled={pt.transferRequested || isFreeAgent}
              onClick={submitTransferRequest}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-bold cursor-pointer transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              style={{
                borderColor: pt.justifiedTransferUnlocked
                  ? 'var(--accent-crimson)'
                  : 'var(--border-strong)',
                backgroundColor: pt.justifiedTransferUnlocked
                  ? 'color-mix(in srgb, var(--accent-crimson) 14%, var(--bg-surface))'
                  : 'var(--bg-surface)',
                color: pt.justifiedTransferUnlocked ? 'var(--accent-crimson)' : 'var(--text-secondary)',
              }}
            >
              <ArrowUpRight className="h-4 w-4" />
              {pt.transferRequested
                ? '已递交正式离队申请'
                : pt.justifiedTransferUnlocked
                  ? '正当理由申请离队（已解锁）'
                  : '主动递交转会申请'}
            </button>
          </div>
        </div>
      </div>

      {/* =============== WINTER WINDOW 3 EXIT PATHS =============== */}
      {winterOpen && !player.retired && !isFreeAgent && (
        <div
          className="rounded-2xl border p-4 sm:p-5 space-y-3"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'color-mix(in srgb, var(--accent-amber) 38%, var(--border-subtle))',
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ArrowUpRight className="h-4 w-4" style={{ color: 'var(--accent-amber)' }} />
              <h3 className="text-sm sm:text-base font-extrabold" style={{ color: 'var(--text-primary)' }}>
                冬窗离队策略（W27–W30 三路径博弈）
              </h3>
            </div>
            <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              权衡市场曝光度与更衣室/主帅信任代价
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            {(
              [
                {
                  path: 'private_loan' as WinterExitPath,
                  label: '私下请求租借',
                  tag: '稳妥保关系',
                  desc: '向教练组坦诚寻求半年租借锻炼，最大限度保留俱乐部好感。',
                  accent: 'var(--accent-emerald)',
                },
                {
                  path: 'agent_probe' as WinterExitPath,
                  label: '授权经纪人试探',
                  tag: '市场广但防泄露',
                  desc: '悄然向欧洲球会释放离队信号，报价机会更广，但需警惕风声走漏。',
                  accent: 'var(--accent-sky)',
                },
                {
                  path: 'public_request' as WinterExitPath,
                  label: '公开申请离队',
                  tag: '施压提速但伤信任',
                  desc: '公开表态逼迫俱乐部放人，加速转会落地但显著伤害信任与舆论。',
                  accent: 'var(--accent-crimson)',
                },
              ]
            ).map((opt) => (
              <button
                key={opt.path}
                type="button"
                onClick={() => submitWinterExitRequest(opt.path)}
                className="text-left rounded-xl border p-3.5 space-y-1.5 transition-all cursor-pointer hover:-translate-y-0.5 hover:bg-[var(--bg-hover)]"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: `color-mix(in srgb, ${opt.accent} 40%, var(--border-subtle))`,
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs sm:text-sm font-extrabold" style={{ color: 'var(--text-primary)' }}>
                    {opt.label}
                  </span>
                  <span
                    className="rounded px-1.5 py-0.5 text-[10px] font-bold shrink-0"
                    style={{
                      color: opt.accent,
                      backgroundColor: `color-mix(in srgb, ${opt.accent} 14%, transparent)`,
                    }}
                  >
                    {opt.tag}
                  </span>
                </div>
                <p className="text-[11px] leading-snug" style={{ color: 'var(--text-secondary)' }}>
                  {opt.desc}
                </p>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* =============== ROW 2: TRANSFER / LOAN / BOSMAN OFFERS (MATTE SURFACE) =============== */}
      <div
        className="rounded-2xl border p-5 space-y-4"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <TrendingUp className="h-4 w-4" style={{ color: 'var(--accent-sky)' }} />
            <h3 className="text-base font-extrabold" style={{ color: 'var(--text-primary)' }}>
              收到的转会 / 租借 / 博斯曼报价（{pendingOffers.length}）
            </h3>
          </div>
          <div className="flex flex-wrap gap-1.5 text-[11px]">
            <span
              className="rounded-full px-2.5 py-0.5 font-bold"
              style={{
                backgroundColor:
                  summerOpen || winterOpen
                    ? 'color-mix(in srgb, var(--accent-emerald) 16%, transparent)'
                    : 'var(--bg-elevated)',
                color: summerOpen || winterOpen ? 'var(--accent-emerald)' : 'var(--text-muted)',
              }}
            >
              {summerOpen ? '夏窗开启 (W1–9)' : winterOpen ? '冬窗开启 (W27–30)' : '转会窗关闭中'}
            </span>
            {bosmanOpen && (
              <span
                className="rounded-full px-2.5 py-0.5 font-bold"
                style={{
                  backgroundColor: 'color-mix(in srgb, var(--accent-gold) 18%, transparent)',
                  color: 'var(--accent-gold)',
                }}
              >
                博斯曼海外免签预签开放中
              </span>
            )}
            {pendingOffers.length >= 2 && (
              <button
                type="button"
                onClick={() => setShowOfferCompare((v) => !v)}
                className="rounded-full border px-2.5 py-0.5 font-bold cursor-pointer inline-flex items-center gap-1"
                style={{
                  backgroundColor: showOfferCompare
                    ? 'color-mix(in srgb, var(--accent-sky) 14%, transparent)'
                    : 'var(--bg-elevated)',
                  borderColor: showOfferCompare ? 'var(--accent-sky)' : 'var(--border-subtle)',
                  color: showOfferCompare ? 'var(--accent-sky)' : 'var(--text-secondary)',
                }}
              >
                {showOfferCompare ? '收起横向对比' : '展开横向对比'}
                {showOfferCompare ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
              </button>
            )}
          </div>
        </div>

        {/* Offer Comparison: Desktop Sticky-Column Table + Mobile Dual-Card Selector */}
        {pendingOffers.length >= 2 && showOfferCompare && (
          <>
            {/* Desktop Horizontal Comparison Table (Matte --bg-surface + hairline dividers + ClubCrest 18px) */}
            <div
              className="hidden sm:block overflow-x-auto border-y"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <table className="w-full min-w-[700px] border-collapse text-[11.5px] tabular-nums">
                <thead>
                  <tr
                    className="border-b text-[10.5px]"
                    style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}
                  >
                    <th
                      className="sticky left-0 z-10 py-2.5 pl-2 pr-2 text-left"
                      style={{ backgroundColor: 'var(--bg-surface)' }}
                    >
                      俱乐部
                    </th>
                    <th className="py-2.5 px-2 text-left">签约方式</th>
                    <th className="py-2.5 px-2 text-right">税后周薪</th>
                    <th className="py-2.5 px-2 text-center">年限</th>
                    <th className="py-2.5 px-2 text-center">承诺地位</th>
                    <th className="py-2.5 px-2 text-center">战术契合</th>
                    <th className="py-2.5 px-2 text-center">欧战</th>
                    <th className="py-2.5 px-2 text-right">解约金/费用</th>
                    <th className="py-2.5 pl-2 pr-2 text-right">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {pendingOffers.map((offer) => {
                    const badge = renderOfferTypeBadge(offer);
                    const offerClub = safeGet(world.clubs, offer.clubId);
                    const offerTax = safeGet(COUNTRIES_MAP, offer.countryCode)?.taxRate ?? offer.initialTerms.taxRate;
                    const netW = computeNetWage(offer.initialTerms.weeklyWageGross, offerTax);
                    const feeLabel =
                      offer.acquisitionRoute === 'free_agent' || offer.type === 'bosman'
                        ? '免签'
                        : offer.type === 'loan'
                          ? offer.loanBuyFee && offer.loanBuyFee > 0
                            ? `买断 ${formatMoney(offer.loanBuyFee)}`
                            : '纯租借'
                          : formatMoney(offer.transferFee);
                    return (
                      <tr
                        key={`cmp-${offer.id}`}
                        className="border-b last:border-b-0 hover:bg-[var(--bg-hover)] transition-colors"
                        style={{ borderColor: 'var(--border-subtle)' }}
                      >
                        <td
                          className="sticky left-0 z-10 py-2.5 pl-2 pr-2 font-bold"
                          style={{ backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)' }}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <ClubCrest
                              clubId={offer.clubId}
                              clubName={offerClub?.name ?? offer.clubName}
                              primaryColor={offerClub?.primaryColor}
                              secondaryColor={offerClub?.secondaryColor}
                              size={18}
                            />
                            <div className="min-w-0">
                              <div className="truncate">{offer.clubName}</div>
                              <div className="text-[10px] font-normal truncate" style={{ color: 'var(--text-muted)' }}>
                                {offer.leagueName}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-2.5 px-2">
                          <span
                            className="inline-block rounded px-1.5 py-0.5 text-[10px] font-bold whitespace-nowrap"
                            style={{
                              color: badge.color,
                              backgroundColor: `color-mix(in srgb, ${badge.color} 15%, transparent)`,
                            }}
                          >
                            {badge.label}
                          </span>
                        </td>
                        <td
                          className="py-2.5 px-2 text-right font-display text-sm font-bold tabular-nums"
                          style={{ color: 'var(--accent-emerald)' }}
                        >
                          {formatWage(netW)}
                        </td>
                        <td className="py-2.5 px-2 text-center" style={{ color: 'var(--text-primary)' }}>
                          {offer.initialTerms.years}年
                        </td>
                        <td className="py-2.5 px-2 text-center" style={{ color: 'var(--text-secondary)' }}>
                          {(safeGet(SQUAD_STATUS_META, offer.initialTerms.squadStatus) ?? SQUAD_STATUS_META.rotation).label}
                        </td>
                        <td
                          className="py-2.5 px-2 text-center font-display text-sm font-bold tabular-nums"
                          style={{ color: offer.tacticalFitScore >= 75 ? 'var(--accent-emerald)' : 'var(--text-primary)' }}
                        >
                          {offer.tacticalFitScore}
                        </td>
                        <td
                          className="py-2.5 px-2 text-center"
                          style={{
                            color: offer.continentalQualification === 'NONE' ? 'var(--text-muted)' : 'var(--accent-gold)',
                          }}
                        >
                          {offer.continentalQualification === 'NONE' ? '—' : offer.continentalQualification}
                        </td>
                        <td
                          className="py-2.5 px-2 text-right font-display text-sm font-bold tabular-nums"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          {feeLabel}
                        </td>
                        <td className="py-2.5 pl-2 pr-2 text-right">
                          <button
                            type="button"
                            disabled={Boolean(activeNeg)}
                            onClick={() => startOfferNegotiation(offer.id)}
                            className="cta-stadium rounded-md px-2.5 py-1 text-[10.5px] font-black cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            谈判
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Dual-Card Side-by-Side Comparison View */}
            {(() => {
              const validSelected = selectedCompareIds.filter((id) =>
                pendingOffers.some((o) => o.id === id),
              );
              const activePairIds =
                validSelected.length >= 2
                  ? validSelected.slice(0, 2)
                  : validSelected.length === 1
                    ? [
                        validSelected[0],
                        pendingOffers.find((o) => o.id !== validSelected[0])?.id ?? validSelected[0],
                      ]
                    : pendingOffers.slice(0, 2).map((o) => o.id);
              const pairOffers = activePairIds
                .map((id) => pendingOffers.find((o) => o.id === id))
                .filter((o): o is TransferOffer => Boolean(o));

              const toggleSelectOffer = (id: string) => {
                setSelectedCompareIds((prev) => {
                  const cleaned = prev.filter((x) => pendingOffers.some((o) => o.id === x));
                  if (cleaned.includes(id)) {
                    return cleaned.filter((x) => x !== id);
                  }
                  if (cleaned.length >= 2) {
                    return [cleaned[1], id];
                  }
                  return [...cleaned, id];
                });
              };

              return (
                <div
                  className="sm:hidden border-y py-3 space-y-3"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-bold" style={{ color: 'var(--text-primary)' }}>
                        双卡精选对比（勾选最多 2 份）
                      </span>
                      <span className="tabular-nums" style={{ color: 'var(--text-muted)' }}>
                        已选 {pairOffers.length}/2
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {pendingOffers.map((offer) => {
                        const checked = activePairIds.includes(offer.id);
                        return (
                          <button
                            key={`mob-sel-${offer.id}`}
                            type="button"
                            onClick={() => toggleSelectOffer(offer.id)}
                            aria-pressed={checked}
                            className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[10.5px] font-semibold cursor-pointer"
                            style={{
                              borderColor: checked ? 'var(--accent-emerald)' : 'var(--border-subtle)',
                              backgroundColor: checked
                                ? 'color-mix(in srgb, var(--accent-emerald) 16%, var(--bg-surface))'
                                : 'var(--bg-elevated)',
                              color: checked ? 'var(--accent-emerald)' : 'var(--text-secondary)',
                            }}
                          >
                            <span>{checked ? '✓' : '+'}</span>
                            <span className="truncate max-w-[120px]">{offer.clubName}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    {pairOffers.map((offer) => {
                      const offerClub = safeGet(world.clubs, offer.clubId);
                      const offerTax = safeGet(COUNTRIES_MAP, offer.countryCode)?.taxRate ?? offer.initialTerms.taxRate;
                      const netW = computeNetWage(offer.initialTerms.weeklyWageGross, offerTax);
                      const topComp = offer.competitors[0];
                      return (
                        <div
                          key={`mob-cmp-${offer.id}`}
                          className="rounded-xl border p-2.5 flex flex-col gap-2 text-[11px]"
                          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
                        >
                          <div className="flex items-center gap-1.5 min-w-0">
                            <ClubCrest
                              clubId={offer.clubId}
                              clubName={offerClub?.name ?? offer.clubName}
                              primaryColor={offerClub?.primaryColor}
                              secondaryColor={offerClub?.secondaryColor}
                              size={20}
                            />
                            <div className="min-w-0">
                              <div className="font-black text-xs truncate" style={{ color: 'var(--text-primary)' }}>
                                {offer.clubName}
                              </div>
                              <div className="text-[10px] truncate" style={{ color: 'var(--text-muted)' }}>
                                {offer.leagueName}
                              </div>
                            </div>
                          </div>

                          <div className="space-y-1.5 tabular-nums border-t pt-2" style={{ borderColor: 'var(--border-subtle)' }}>
                            <div className="flex justify-between gap-1 items-baseline">
                              <span style={{ color: 'var(--text-muted)' }}>税后周薪</span>
                              <span
                                className="font-display text-sm font-bold tabular-nums"
                                style={{ color: 'var(--accent-emerald)' }}
                              >
                                {formatWage(netW)}
                              </span>
                            </div>
                            <div>
                              <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>预期出场</div>
                              <div className="font-semibold leading-snug" style={{ color: 'var(--text-primary)' }}>
                                {offer.expectedPlayingTimeLabel}
                              </div>
                            </div>
                            <div className="flex justify-between gap-1">
                              <span style={{ color: 'var(--text-muted)' }}>战术契合</span>
                              <span
                                className="font-display text-xs font-bold tabular-nums"
                                style={{
                                  color: offer.tacticalFitScore >= 75 ? 'var(--accent-emerald)' : 'var(--text-primary)',
                                }}
                              >
                                {offer.tacticalFitScore}
                              </span>
                            </div>
                            <div className="flex justify-between gap-1">
                              <span style={{ color: 'var(--text-muted)' }}>欧战平台</span>
                              <span
                                className="font-bold"
                                style={{
                                  color:
                                    offer.continentalQualification === 'NONE'
                                      ? 'var(--text-muted)'
                                      : 'var(--accent-gold)',
                                }}
                              >
                                {offer.continentalQualification === 'NONE' ? '无' : offer.continentalQualification}
                              </span>
                            </div>
                            <div>
                              <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>竞争压力</div>
                              <div className="font-medium leading-snug" style={{ color: 'var(--text-secondary)' }}>
                                {offer.competitors.length} 人{topComp ? `（${topComp.ovrEstimate}）` : ''}
                              </div>
                            </div>
                          </div>

                          <button
                            type="button"
                            disabled={Boolean(activeNeg)}
                            onClick={() => startOfferNegotiation(offer.id)}
                            className="cta-stadium mt-auto w-full rounded-lg py-1.5 text-[11px] font-black cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            进入谈判
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })()}
          </>
        )}

        {pendingOffers.length === 0 ? (
          <div
            className="rounded-xl border border-dashed py-10 px-4 text-center text-xs space-y-1"
            style={{ borderColor: 'var(--border-strong)', color: 'var(--text-muted)' }}
          >
            <p className="font-bold" style={{ color: 'var(--text-secondary)' }}>当前暂无俱乐部正式报价</p>
            <p>夏窗（W1–W9）、冬窗（W27–W30）以及合同末年博斯曼窗口期，高光表现与优质经纪人将为你吸引更多豪门橄榄枝。</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {pendingOffers.map((offer) => {
              const badge = renderOfferTypeBadge(offer);
              const offerClub = safeGet(world.clubs, offer.clubId);
              const expanded = expandedOfferId === offer.id;
              const compIdx = safeGet(selectedCompetitorIdx, offer.id) ?? 0;
              const activeComp = offer.competitors[compIdx] ?? offer.competitors[0] ?? null;
              const offerTax = safeGet(COUNTRIES_MAP, offer.countryCode)?.taxRate ?? offer.initialTerms.taxRate;
              const offerCountryName = safeGet(COUNTRIES_MAP, offer.countryCode)?.name ?? offer.countryCode;

              return (
                <div
                  key={offer.id}
                  className="rounded-2xl border p-4 space-y-3 flex flex-col"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: offer.summonedByMentorName
                      ? 'color-mix(in srgb, var(--accent-gold) 52%, transparent)'
                      : 'var(--border-strong)',
                  }}
                >
                  {/* Top Title with ClubCrest 32px */}
                  <div className="flex flex-wrap items-start justify-between gap-2.5">
                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                      <ClubCrest
                        clubId={offer.clubId}
                        clubName={offerClub?.name ?? offer.clubName}
                        primaryColor={offerClub?.primaryColor}
                        secondaryColor={offerClub?.secondaryColor}
                        size={32}
                        className="mt-0.5"
                      />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 mb-1">
                          <span
                            className="rounded px-2 py-0.5 text-[10px] font-bold"
                            style={{
                              color: badge.color,
                              backgroundColor: `color-mix(in srgb, ${badge.color} 15%, transparent)`,
                            }}
                          >
                            {badge.label}
                          </span>
                          <span
                            className="rounded px-1.5 py-0.5 text-[10px] font-bold"
                            style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-secondary)' }}
                          >
                            {offer.continentalQualification === 'NONE' ? '无欧战' : offer.continentalQualification}
                          </span>
                          <span className="text-[10px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                            截止 W{offer.expiresWeek}
                          </span>
                        </div>
                        <h4 className="text-base font-black truncate" style={{ color: 'var(--text-primary)' }}>
                          {offer.clubName}
                        </h4>
                        <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                          {offer.leagueName} · {offerCountryName} · 财政{offer.clubFinancialHealth}
                        </div>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                        {offer.type === 'bosman' ? '免签转会费' : offer.type === 'loan' ? '买断费参考' : '转会费'}
                      </div>
                      <div
                        className="font-display text-lg font-bold leading-tight tabular-nums"
                        style={{ color: badge.color }}
                      >
                        {offer.type === 'bosman'
                          ? '€0 (免签)'
                          : offer.type === 'loan'
                            ? offer.loanBuyFee && offer.loanBuyFee > 0
                              ? formatMoney(offer.loanBuyFee)
                              : '无买断'
                            : formatMoney(offer.transferFee)}
                      </div>
                    </div>
                  </div>

                  {/* Mentor Summon Golden Badge */}
                  {offer.summonedByMentorName && (
                    <div
                      className="flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-bold"
                      style={{
                        color: 'var(--accent-gold)',
                        backgroundColor: 'color-mix(in srgb, var(--accent-gold) 12%, var(--bg-elevated))',
                        borderColor: 'color-mix(in srgb, var(--accent-gold) 45%, transparent)',
                      }}
                    >
                      <PhoneCall className="h-3.5 w-3.5 shrink-0" />
                      <span>恩师「{offer.summonedByMentorName}」亲自致电召唤你重聚！</span>
                    </div>
                  )}

                  <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                    {offer.reasonText}
                  </p>

                  {/* Hairline-divided Metrics Strip (zero redundant box-in-box) */}
                  <div
                    className="grid grid-cols-2 sm:grid-cols-[0.85fr_1.15fr_1.15fr] border-y py-2.5 gap-y-2 text-center text-[11px] sm:divide-x"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    <div className="px-2 flex flex-col justify-center" style={{ borderColor: 'var(--border-subtle)' }}>
                      <div style={{ color: 'var(--text-muted)' }}>战术契合</div>
                      <div
                        className="font-display text-base font-bold leading-tight tabular-nums mt-0.5"
                        style={{ color: 'var(--accent-emerald)' }}
                      >
                        {offer.tacticalFitScore} / 100
                      </div>
                    </div>
                    <div className="px-2 flex flex-col justify-center" style={{ borderColor: 'var(--border-subtle)' }}>
                      <div style={{ color: 'var(--text-muted)' }}>预期出场</div>
                      <div className="font-bold leading-snug break-words mt-0.5" style={{ color: 'var(--text-primary)' }}>
                        {offer.expectedPlayingTimeLabel}
                      </div>
                    </div>
                    <div
                      className="col-span-2 sm:col-span-1 px-2 flex flex-col justify-center border-t sm:border-t-0 pt-2 sm:pt-0"
                      style={{ borderColor: 'var(--border-subtle)' }}
                    >
                      <div style={{ color: 'var(--text-muted)' }}>首轮税前 / 税后</div>
                      <div
                        className="font-display text-sm font-bold tabular-nums leading-snug mt-0.5"
                        style={{ color: 'var(--accent-gold)' }}
                      >
                        {formatWage(offer.initialTerms.weeklyWageGross)} /{' '}
                        {formatWage(computeNetWage(offer.initialTerms.weeklyWageGross, offerTax))}
                      </div>
                    </div>
                  </div>

                  {/* Expandable Dual-Layer Competitor Radar Comparison */}
                  {activeComp && (
                    <div
                      className="rounded-xl border overflow-hidden"
                      style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
                    >
                      <button
                        type="button"
                        onClick={() => setExpandedOfferId(expanded ? null : offer.id)}
                        className="w-full flex items-center justify-between px-3 py-2 text-xs font-semibold cursor-pointer"
                        style={{ color: 'var(--accent-sky)' }}
                      >
                        <span className="inline-flex items-center gap-1.5">
                          <Users className="h-3.5 w-3.5" />
                          对比目标队同位置竞争者（{offer.competitors.length} 人）
                        </span>
                        {expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                      </button>

                      {expanded && (
                        <div className="border-t p-3 space-y-2.5" style={{ borderColor: 'var(--border-subtle)' }}>
                          {offer.competitors.length > 1 && (
                            <div className="flex flex-wrap gap-1.5">
                              {offer.competitors.map((comp, ci) => (
                                <button
                                  key={`${comp.name}-${ci}`}
                                  type="button"
                                  onClick={() =>
                                    setSelectedCompetitorIdx((prev) => ({ ...prev, [offer.id]: ci }))
                                  }
                                  className="rounded-md border px-2 py-1 text-[11px] font-semibold cursor-pointer"
                                  style={{
                                    backgroundColor:
                                      ci === compIdx
                                        ? 'color-mix(in srgb, var(--accent-amber) 18%, transparent)'
                                        : 'var(--bg-surface)',
                                    borderColor: ci === compIdx ? 'var(--accent-amber)' : 'var(--border-subtle)',
                                    color: ci === compIdx ? 'var(--accent-amber)' : 'var(--text-secondary)',
                                  }}
                                >
                                  {comp.name}
                                </button>
                              ))}
                            </div>
                          )}

                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs px-1">
                            <div>
                              <span className="font-bold" style={{ color: 'var(--text-primary)' }}>
                                {activeComp.name}
                              </span>
                              <span className="ml-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                                {activeComp.age}岁 · {activeComp.role}
                              </span>
                            </div>
                            <span
                              className="rounded-full px-2 py-0.5 text-[10px] font-bold"
                              style={{
                                backgroundColor: 'color-mix(in srgb, var(--accent-amber) 16%, transparent)',
                                color: 'var(--accent-amber)',
                              }}
                            >
                              球探迷雾评估：{activeComp.ovrEstimate}
                            </span>
                          </div>

                          <RadarChart
                            attributes={player.attributes}
                            position={player.position}
                            label={player.name}
                            compareAttributes={activeComp.radar}
                            compareLabel={activeComp.name}
                            size={220}
                          />
                        </div>
                      )}
                    </div>
                  )}

                  {/* Buttons */}
                  <div className="mt-auto flex gap-2 pt-1">
                    <button
                      type="button"
                      disabled={Boolean(activeNeg)}
                      onClick={() => startOfferNegotiation(offer.id)}
                      className="cta-stadium flex-1 rounded-xl px-4 py-2.5 text-xs font-black cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      进入谈判桌
                    </button>
                    <button
                      type="button"
                      disabled={activeNeg?.offerId === offer.id}
                      onClick={() => declineOffer(offer.id)}
                      title={
                        activeNeg?.offerId === offer.id
                          ? '该报价正在谈判中，如需放弃请先在谈判桌点击「终止谈判离席」'
                          : undefined
                      }
                      className="rounded-xl border px-4 py-2.5 text-xs font-bold cursor-pointer transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-45 disabled:cursor-not-allowed"
                      style={{
                        borderColor: 'var(--border-strong)',
                        backgroundColor: 'var(--bg-surface)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      {activeNeg?.offerId === offer.id ? '谈判中' : '婉拒'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* =============== ROW 3: PERSONAL FINANCES & LIFESTYLE RATCHET (MATTE SURFACE) =============== */}
      <div
        className="rounded-2xl border p-5 space-y-5"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Wallet className="h-4 w-4" style={{ color: 'var(--accent-gold)' }} />
            <h3 className="text-base font-extrabold" style={{ color: 'var(--text-primary)' }}>
              个人财务、私人团队与生活方式棘轮
            </h3>
          </div>
          <span className="inline-flex items-center gap-1.5 text-xs font-bold tabular-nums" style={{ color: 'var(--accent-sky)' }}>
            社媒粉丝：{formatFollowers(fin.socialFollowers)}
          </span>
        </div>

        {/* Summary KPIs (Hairline-divided strip, broadcast display numerals) */}
        <div
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 border-y divide-y sm:divide-y-0 lg:divide-x"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="py-3.5 sm:pr-4" style={{ borderColor: 'var(--border-subtle)' }}>
            <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>当前账户余额</div>
            <div
              className="mt-1 font-display text-2xl sm:text-[26px] font-bold leading-none tabular-nums"
              style={{ color: fin.balance >= 0 ? 'var(--accent-gold)' : 'var(--accent-crimson)' }}
            >
              {formatMoney(fin.balance)}
            </div>
          </div>
          <div
            className="py-3.5 sm:px-4 sm:border-l lg:border-l-0"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>生涯总净收入</div>
            <div
              className="mt-1 font-display text-2xl sm:text-[26px] font-bold leading-none tabular-nums"
              style={{ color: 'var(--text-primary)' }}
            >
              {formatMoney(fin.careerEarningsNet)}
            </div>
          </div>
          <div
            className="py-3.5 sm:pr-4 lg:px-4 sm:border-t lg:border-t-0"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <div className="flex items-center gap-1 text-[11px]" style={{ color: 'var(--accent-amber)' }}>
              <Lock className="h-3 w-3" />
              棘轮锁定最低周开销
            </div>
            <div
              className="mt-1 font-display text-2xl sm:text-[26px] font-bold leading-none tabular-nums"
              style={{ color: 'var(--accent-amber)' }}
            >
              {formatMoney(fin.ratchetFloorWeeklyExpense)} / 周
            </div>
          </div>
          <div
            className="py-3.5 sm:pl-4 sm:border-t sm:border-l lg:border-t-0 lg:border-l-0"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>本周预计净现金流</div>
            <div
              className="mt-1 font-display text-2xl sm:text-[26px] font-bold leading-none tabular-nums"
              style={{ color: weeklyNetFlow >= 0 ? 'var(--accent-emerald)' : 'var(--accent-crimson)' }}
            >
              {weeklyNetFlow >= 0 ? `+${formatMoney(weeklyNetFlow)}` : formatMoney(weeklyNetFlow)}
            </div>
          </div>
        </div>

        {/* Weekly Breakdown Hairline Strip */}
        <div
          className="border-b pb-3.5 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs tabular-nums"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <span className="inline-flex items-center gap-1 font-bold" style={{ color: 'var(--text-secondary)' }}>
            <Coins className="h-3.5 w-3.5" style={{ color: 'var(--accent-gold)' }} />
            本周收支明细：
          </span>
          <span style={{ color: 'var(--accent-emerald)' }}>+ 税后周薪 {formatWage(displayWageNet)}</span>
          <span style={{ color: 'var(--accent-sky)' }}>+ 商业代言 {formatMoney(fin.weeklySponsorshipIncome)}</span>
          <span style={{ color: 'var(--accent-amber)' }}>- 私人团队 {formatMoney(staffWeeklyTotal)}</span>
          <span style={{ color: 'var(--accent-crimson)' }}>- 生活开销 {formatMoney(fin.weeklyExpense)}</span>
        </div>

        {/* 4 Lifestyle Cards */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-bold" style={{ color: 'var(--text-secondary)' }}>生活消费档位切换</span>
            <span className="inline-flex items-center gap-1 text-[11px]" style={{ color: 'var(--accent-amber)' }}>
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              注意：受生活方式棘轮影响，主动降档将承受士气打击，且最低开销不会低于锁定底线
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {LIFESTYLE_ORDER.map((tier) => {
              const meta = safeGet(LIFESTYLE_META, tier) ?? LIFESTYLE_META.comfortable;
              const desc = safeGet(LIFESTYLE_DESC, tier) ?? '';
              const isCurrent = fin.lifestyleTier === tier;
              const isDowngrade = meta.rank < currentLifestyleMeta.rank;
              return (
                <button
                  key={tier}
                  type="button"
                  disabled={isCurrent}
                  onClick={() => setLifestyle(tier)}
                  className="text-left rounded-xl border p-3.5 space-y-1.5 transition-all cursor-pointer disabled:cursor-default hover:bg-[var(--bg-hover)] disabled:hover:bg-transparent"
                  style={{
                    backgroundColor: isCurrent
                      ? 'color-mix(in srgb, var(--accent-gold) 12%, var(--bg-surface))'
                      : 'var(--bg-surface)',
                    borderColor: isCurrent ? 'var(--accent-gold)' : 'var(--border-subtle)',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="text-sm font-black"
                      style={{ color: isCurrent ? 'var(--accent-gold)' : 'var(--text-primary)' }}
                    >
                      {meta.label}
                    </span>
                    {isCurrent ? (
                      <span className="text-[10px] font-bold" style={{ color: 'var(--accent-gold)' }}>
                        当前档位
                      </span>
                    ) : isDowngrade ? (
                      <span className="text-[10px] font-bold" style={{ color: 'var(--accent-crimson)' }}>
                        降档扣士气
                      </span>
                    ) : (
                      <span className="text-[10px] font-bold" style={{ color: 'var(--accent-emerald)' }}>
                        升级消费
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] leading-snug" style={{ color: 'var(--text-secondary)' }}>
                    {desc}
                  </p>
                  <div
                    className="pt-1 text-[10px] font-semibold tabular-nums flex flex-wrap gap-x-2"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <span>涨粉 ×{meta.followerMult}</span>
                    <span>代言 ×{meta.sponsorMult}</span>
                    <span>底线 ≥{formatMoney(meta.minWeeklyFloor)}</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Private Staff Quick Upgrades (Hairline-divided 3 columns) */}
        <div
          className="grid grid-cols-1 md:grid-cols-3 border-t pt-4 gap-4 md:gap-0 md:divide-x"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          {STAFF_META.map((st, idx) => {
            const rawLvl = fin.privateStaff?.[st.field];
            const validLvl = isValidStaffLevel(rawLvl);
            const lvl = normalizeStaffLevel(rawLvl);
            const isMax = lvl >= 3;
            const nextCost = getStaffUpgradeCost(st.type, rawLvl);
            const curFee = getStaffWeeklyFee(st.type, rawLvl);
            const canUpgrade =
              validLvl && !isMax && Number.isFinite(fin.balance) && fin.balance >= nextCost;
            return (
              <div
                key={st.type}
                className={`flex flex-col justify-between gap-2.5 ${
                  idx === 0 ? 'md:pr-4' : idx === 1 ? 'md:px-4' : 'md:pl-4'
                }`}
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span
                      className="text-xs sm:text-sm font-bold flex items-center gap-1.5"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      <Banknote className="h-3.5 w-3.5" style={{ color: 'var(--accent-emerald)' }} />
                      {st.label}
                    </span>
                    <span
                      className="rounded border px-1.5 py-0.5 text-[10px] font-black tabular-nums"
                      style={{
                        backgroundColor: 'var(--bg-elevated)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--accent-gold)',
                      }}
                    >
                      Lv.{lvl} / 3
                    </span>
                  </div>
                  <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                    {st.desc}
                  </p>
                </div>
                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <span className="text-[10px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                    周薪维护：{formatWage(curFee)}
                  </span>
                  <button
                    type="button"
                    disabled={!canUpgrade}
                    onClick={() => {
                      if (validLvl) upgradeStaff(st.type);
                    }}
                    className={
                      canUpgrade
                        ? 'cta-stadium rounded-lg px-2.5 py-1 text-[11px] font-black cursor-pointer'
                        : 'rounded-lg border px-2.5 py-1 text-[11px] font-bold opacity-50 cursor-not-allowed'
                    }
                    style={
                      canUpgrade
                        ? undefined
                        : {
                            backgroundColor: 'var(--bg-elevated)',
                            borderColor: 'var(--border-subtle)',
                            color: 'var(--text-muted)',
                          }
                    }
                  >
                    {isMax ? '已满级' : `升级 ${formatMoney(nextCost)}`}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default ContractTransferTab;
