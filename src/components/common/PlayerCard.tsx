import React from 'react';
import { Award, Sparkles, Star } from 'lucide-react';
import type {
  CareerImprint,
  FootPreference,
  Position,
  ScoutAccuracyLevel,
  WeakFootLevel,
} from '../../engine/types';
import { POSITION_META } from '../../engine/constants';
import { sanitizeDisplayInt, sanitizeOptionalDisplayText } from '../../engine/careerMuseum';
import { safeGet } from '../../engine/safeLookup';
import { ClubCrest } from './ClubCrest';
import { KitVisual } from './KitVisual';

export interface PlayerCardProps {
  name: string;
  nationality: string;
  nationalityLabel?: string;
  position: Position;
  shirtNumber: number;
  age: number;
  ovr: number;
  preferredFoot: FootPreference;
  weakFoot: WeakFootLevel;
  roleName?: string;
  clubId?: string;
  clubName?: string;
  clubPrimaryColor?: string;
  clubSecondaryColor?: string;
  isFreeAgent?: boolean;
  leagueName?: string;
  potentialLabel?: string;
  potentialTier?: 1 | 2 | 3 | 4 | 5;
  scoutAccuracy?: ScoutAccuracyLevel;
  imprints?: CareerImprint[];
  isBallonDorWinner?: boolean;
  marketValueLabel?: string;
  compact?: boolean;
  className?: string;
}

type CardTier = 'bronze' | 'silver' | 'gold' | 'legend';

const HEX_COLOR_RE = /^#[0-9a-fA-F]{3,8}$/;

function safeHexColor(raw: unknown, fallback: string): string {
  return typeof raw === 'string' && HEX_COLOR_RE.test(raw.trim()) ? raw.trim() : fallback;
}

const TIER_META: Record<
  CardTier,
  { className: string; label: string; accentVar: string }
> = {
  bronze: {
    className: 'card-tier-bronze',
    label: '青铜新星',
    accentVar: '#cd853f',
  },
  silver: {
    className: 'card-tier-silver',
    label: '白银球员',
    accentVar: 'var(--text-secondary)',
  },
  gold: {
    className: 'card-tier-gold',
    label: '黄金球星',
    accentVar: 'var(--accent-gold)',
  },
  legend: {
    className: 'card-tier-legend',
    label: '传奇殿堂',
    accentVar: 'var(--accent-emerald)',
  },
};

function resolveTier(ovr: number, isBallonDorWinner?: boolean): CardTier {
  if (ovr >= 88 || isBallonDorWinner) return 'legend';
  if (ovr >= 80) return 'gold';
  if (ovr >= 70) return 'silver';
  return 'bronze';
}

function getGroupAccentVar(pos: Position): string {
  const g = safeGet(POSITION_META, pos)?.group ?? 'ATT';
  if (g === 'ATT') return 'var(--accent-crimson)';
  if (g === 'MID') return 'var(--accent-emerald)';
  if (g === 'DEF') return 'var(--accent-sky)';
  return 'var(--accent-amber)';
}

function getImprintAccent(polarity: CareerImprint['polarity']): string {
  if (polarity === 'positive') return 'var(--accent-emerald)';
  if (polarity === 'negative') return 'var(--accent-crimson)';
  return 'var(--accent-amber)';
}

export const PlayerCard: React.FC<PlayerCardProps> = ({
  name,
  nationality,
  nationalityLabel,
  position,
  shirtNumber,
  age,
  ovr,
  preferredFoot,
  weakFoot,
  roleName,
  clubId,
  clubName,
  clubPrimaryColor = '#10b981',
  clubSecondaryColor = '#064e3b',
  isFreeAgent = false,
  leagueName,
  potentialLabel,
  potentialTier,
  scoutAccuracy,
  imprints = [],
  isBallonDorWinner = false,
  marketValueLabel,
  compact = false,
  className = '',
}) => {
  const safeOvr = sanitizeDisplayInt(ovr, 60, 1, 99);
  const safeAge = sanitizeDisplayInt(age, 18, 14, 99);
  const safeShirtNum = sanitizeDisplayInt(shirtNumber, 10, 1, 99);
  const safeWeakFoot = sanitizeDisplayInt(weakFoot, 3, 1, 5);
  const safeName = sanitizeOptionalDisplayText(name) ?? '无名球员';
  const safeNationality = sanitizeOptionalDisplayText(nationalityLabel ?? nationality) ?? '未知';
  const safeClubName = sanitizeOptionalDisplayText(clubName);
  const resolvedClubName = safeClubName ?? '自由球员';
  const resolvedIsFreeAgent = isFreeAgent || !safeClubName || resolvedClubName === '自由球员';
  const resolvedClubId = sanitizeOptionalDisplayText(clubId) ?? resolvedClubName;
  const safeLeagueName = sanitizeOptionalDisplayText(leagueName);
  const safeMarketValue = sanitizeOptionalDisplayText(marketValueLabel);
  const safePotentialLabel = sanitizeOptionalDisplayText(potentialLabel) ?? '评估中';
  const safeScoutAccuracy = sanitizeOptionalDisplayText(scoutAccuracy);
  const safePosition = (sanitizeOptionalDisplayText(position) ?? 'ST') as Position;
  const posMeta = safeGet(POSITION_META, safePosition) ?? POSITION_META.ST;
  const safeRoleName = sanitizeOptionalDisplayText(roleName) ?? posMeta.name;
  const safePrimary = resolvedIsFreeAgent ? '#475569' : safeHexColor(clubPrimaryColor, '#10b981');
  const safeSecondary = resolvedIsFreeAgent
    ? '#1e293b'
    : safeHexColor(clubSecondaryColor, '#064e3b');
  const safeImprints = Array.isArray(imprints)
    ? imprints.filter((imp) => imp && typeof imp === 'object')
    : [];

  const tier = resolveTier(safeOvr, isBallonDorWinner);
  const tierCfg = TIER_META[tier];
  const groupAccent = getGroupAccentVar(safePosition);

  return (
    <div
      className={`relative overflow-hidden rounded-2xl transition-all duration-300 ${tierCfg.className} ${
        compact ? 'p-3.5' : 'p-4 sm:p-5'
      } ${className}`}
      style={{ color: 'var(--text-primary)' }}
    >
      {/* Dynamic club-color corner floodlight glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -left-10 -top-12 w-56 h-56 rounded-full"
        style={{
          background: `radial-gradient(circle, color-mix(in srgb, ${safePrimary} 34%, transparent) 0%, transparent 70%)`,
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-12 -bottom-14 w-48 h-48 rounded-full"
        style={{
          background: `radial-gradient(circle, color-mix(in srgb, ${safeSecondary} 24%, transparent) 0%, transparent 72%)`,
        }}
      />

      {/* Subtle tactical pitch circle watermark */}
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute -right-6 -top-8 w-44 h-44 opacity-[0.06]"
        viewBox="0 0 160 160"
      >
        <circle cx="80" cy="80" r="64" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <circle cx="80" cy="80" r="42" fill="none" stroke="currentColor" strokeWidth="1" strokeDasharray="4 4" />
        <line x1="8" y1="80" x2="152" y2="80" stroke="currentColor" strokeWidth="1" />
        <line x1="80" y1="8" x2="80" y2="152" stroke="currentColor" strokeWidth="1" />
      </svg>

      {/* Crisp top specular edge */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-px opacity-65"
        style={{
          background: `linear-gradient(90deg, ${safePrimary} 0%, ${tierCfg.accentVar} 50%, transparent 100%)`,
        }}
      />

      <div className="relative">
        {/* Top Broadcast Header: Giant Display OVR + Identity + Subtle Mini Jersey */}
        <div className="flex items-start justify-between gap-2.5">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <div className="flex flex-col items-center justify-center shrink-0 min-w-[46px]">
              <span
                className={`font-display font-bold leading-[0.88] tracking-tight tabular-nums ${
                  compact ? 'text-5xl' : 'text-[54px]'
                }`}
                style={{
                  color:
                    tier === 'legend' || tier === 'gold'
                      ? tierCfg.accentVar
                      : 'var(--text-primary)',
                }}
              >
                {safeOvr}
              </span>
              <span
                className="mt-1 px-2 py-0.5 rounded text-[11px] font-display font-bold tracking-wider uppercase leading-none border"
                style={{
                  color: groupAccent,
                  backgroundColor: `color-mix(in srgb, ${groupAccent} 14%, transparent)`,
                  borderColor: `color-mix(in srgb, ${groupAccent} 36%, transparent)`,
                }}
              >
                {safePosition}
              </span>
            </div>

            <div className="min-w-0 flex-1 flex flex-col">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span
                  className="inline-flex items-center gap-1 text-[11.5px] font-semibold leading-none px-2 py-0.5 rounded border"
                  style={{
                    color: tierCfg.accentVar,
                    borderColor: `color-mix(in srgb, ${tierCfg.accentVar} 35%, transparent)`,
                    backgroundColor: `color-mix(in srgb, ${tierCfg.accentVar} 10%, transparent)`,
                  }}
                >
                  {tier === 'legend' && <Sparkles className="w-3 h-3" />}
                  {isBallonDorWinner ? '金球传奇' : tierCfg.label}
                </span>
                <span
                  className="font-display text-sm font-bold leading-none tabular-nums px-1.5 py-0.5 rounded"
                  style={{
                    color: 'var(--text-secondary)',
                    backgroundColor: 'color-mix(in srgb, var(--bg-elevated) 75%, transparent)',
                  }}
                >
                  #{safeShirtNum}
                </span>
              </div>

              <h2
                className={`mt-1.5 font-extrabold tracking-tight truncate ${
                  compact ? 'text-base' : 'text-lg'
                }`}
                style={{ color: 'var(--text-primary)' }}
                title={safeName}
              >
                {safeName}
              </h2>

              <div
                className="mt-0.5 flex flex-col text-xs leading-snug"
                style={{ color: 'var(--text-secondary)' }}
              >
                <div className="flex items-center gap-1.5 whitespace-nowrap">
                  <span className="font-medium">{safeNationality}</span>
                  <span style={{ color: 'var(--text-muted)' }}>·</span>
                  <span className="tabular-nums font-medium">{safeAge} 岁</span>
                </div>
                <span className="truncate text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                  {safeRoleName}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-col items-end gap-1.5 shrink-0">
            {isBallonDorWinner && (
              <div
                className="w-7 h-7 rounded-full flex items-center justify-center border"
                title="金球奖得主"
                style={{
                  color: 'var(--accent-gold)',
                  borderColor: 'color-mix(in srgb, var(--accent-gold) 50%, transparent)',
                  backgroundColor: 'color-mix(in srgb, var(--accent-gold) 15%, transparent)',
                }}
              >
                <Award className="w-4 h-4" />
              </div>
            )}
            {!compact && (
              <div className="hidden sm:flex items-center justify-center -mr-1 -mt-0.5 opacity-95">
                <KitVisual
                  clubId={resolvedClubId}
                  clubName={resolvedClubName}
                  playerName={safeName}
                  shirtNumber={safeShirtNum}
                  primaryColor={safePrimary}
                  secondaryColor={safeSecondary}
                  isFreeAgent={resolvedIsFreeAgent}
                  size="sm"
                />
              </div>
            )}
          </div>
        </div>

        {/* Club Crest & Market Value Bar */}
        {(safeClubName || safeMarketValue || resolvedIsFreeAgent) && (
          <div
            className="mt-3 pt-2.5 border-t flex items-center justify-between gap-2.5"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <ClubCrest
                clubId={resolvedClubId}
                clubName={resolvedClubName}
                primaryColor={safePrimary}
                secondaryColor={safeSecondary}
                isFreeAgent={resolvedIsFreeAgent}
                size={compact ? 30 : 38}
              />
              <div className="min-w-0 flex flex-col leading-tight">
                <span
                  className="text-sm font-bold truncate"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {resolvedClubName}
                </span>
                {safeLeagueName && (
                  <span
                    className="text-[11.5px] truncate mt-0.5"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {safeLeagueName}
                  </span>
                )}
              </div>
            </div>
            {safeMarketValue && (
              <span
                className="shrink-0 font-display font-bold tabular-nums text-base"
                style={{ color: 'var(--accent-emerald)' }}
                title="预估身价"
              >
                {safeMarketValue}
              </span>
            )}
          </div>
        )}

        {/* Foot / Weak Foot & Scout Potential (Fog of War — NO numeric PA!) */}
        <div
          className="mt-2.5 pt-2.5 border-t grid grid-cols-2 gap-2.5 text-xs"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          {/* Foot & Weak Foot */}
          <div className="flex flex-col gap-1 min-w-0">
            <span className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
              惯用脚 / 逆足
            </span>
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                {preferredFoot === 'left' ? '左脚' : '右脚'}
              </span>
              <span className="inline-flex items-center gap-0.5" aria-label={`逆足 ${safeWeakFoot} 星`}>
                {[1, 2, 3, 4, 5].map((star) => (
                  <Star
                    key={star}
                    className="w-3 h-3"
                    style={{
                      color: star <= safeWeakFoot ? 'var(--accent-gold)' : 'var(--text-muted)',
                      fill: star <= safeWeakFoot ? 'var(--accent-gold)' : 'transparent',
                      opacity: star <= safeWeakFoot ? 1 : 0.4,
                    }}
                  />
                ))}
              </span>
            </div>
          </div>

          {/* Scout Potential Tier */}
          <div className="flex flex-col gap-1 items-end text-right min-w-0">
            <span
              className="flex items-center gap-1 text-[11.5px] flex-wrap justify-end"
              style={{ color: 'var(--text-muted)' }}
            >
              球探潜力
              {safeScoutAccuracy && (
                <span
                  className="text-[11px] px-1.5 py-px rounded leading-tight"
                  style={{
                    backgroundColor: 'color-mix(in srgb, var(--bg-elevated) 85%, transparent)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  {safeScoutAccuracy}
                </span>
              )}
            </span>
            <div className="flex items-center justify-end gap-1.5 flex-wrap max-w-full">
              {potentialTier ? (
                <span className="inline-flex items-center gap-[2px] shrink-0" aria-hidden="true">
                  {[1, 2, 3, 4, 5].map((pip) => (
                    <span
                      key={pip}
                      className="w-1.5 h-2.5 rounded-[1.5px]"
                      style={{
                        backgroundColor:
                          pip <= potentialTier
                            ? tierCfg.accentVar
                            : 'color-mix(in srgb, var(--border-strong) 55%, transparent)',
                      }}
                    />
                  ))}
                </span>
              ) : null}
              <span
                className="font-semibold text-right break-words"
                style={{ color: 'var(--text-primary)' }}
              >
                {safePotentialLabel}
              </span>
            </div>
          </div>
        </div>

        {/* Career Imprints */}
        {safeImprints.length > 0 && (
          <div
            className="mt-2.5 pt-2.5 border-t flex flex-wrap gap-1.5"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            {safeImprints.slice(0, 4).map((imp, idx) => {
              const impName = sanitizeOptionalDisplayText(imp.name);
              if (!impName) return null;
              const accent = getImprintAccent(imp.polarity);
              return (
                <span
                  key={sanitizeOptionalDisplayText(imp.id) ?? `${impName}_${idx}`}
                  title={sanitizeOptionalDisplayText(imp.description) ?? impName}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11.5px] font-semibold border"
                  style={{
                    color: accent,
                    backgroundColor: `color-mix(in srgb, ${accent} 11%, transparent)`,
                    borderColor: `color-mix(in srgb, ${accent} 32%, transparent)`,
                  }}
                >
                  {impName}
                </span>
              );
            })}
            {safeImprints.length > 4 && (
              <span
                className="inline-flex items-center px-2 py-0.5 rounded-full text-[11.5px] font-medium tabular-nums"
                style={{
                  color: 'var(--text-muted)',
                  backgroundColor: 'color-mix(in srgb, var(--bg-elevated) 70%, transparent)',
                }}
              >
                +{safeImprints.length - 4}
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default PlayerCard;
