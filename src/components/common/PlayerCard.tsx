import React from 'react';
import { Award, Shield, Sparkles, Star } from 'lucide-react';
import type {
  CareerImprint,
  FootPreference,
  Position,
  ScoutAccuracyLevel,
  WeakFootLevel,
} from '../../engine/types';
import { POSITION_META } from '../../engine/constants';
import { sanitizeDisplayInt, sanitizeOptionalDisplayText } from '../../engine/careerMuseum';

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
  clubName?: string;
  clubPrimaryColor?: string;
  clubSecondaryColor?: string;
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
    accentVar: '#94a3b8',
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
  const g = POSITION_META[pos].group;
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
  clubName,
  clubPrimaryColor = '#10b981',
  clubSecondaryColor = '#064e3b',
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
  const tier = resolveTier(ovr, isBallonDorWinner);
  const tierCfg = TIER_META[tier];
  const posMeta = POSITION_META[position];
  const groupAccent = getGroupAccentVar(position);

  return (
    <div
      className={`relative overflow-hidden rounded-2xl transition-all duration-300 ${tierCfg.className} ${
        compact ? 'p-3.5' : 'p-4 sm:p-5'
      } ${className}`}
      style={{ color: 'var(--text-primary)' }}
    >
      {/* Club primary/secondary vertical stripe */}
      <div
        aria-hidden="true"
        className="absolute inset-y-0 left-0 w-1.5 flex flex-col"
      >
        <span className="flex-[3]" style={{ backgroundColor: clubPrimaryColor }} />
        <span className="flex-[1]" style={{ backgroundColor: clubSecondaryColor }} />
      </div>

      {/* Subtle diagonal tactical texture overlay */}
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute -right-6 -top-8 w-44 h-44 opacity-[0.07]"
        viewBox="0 0 160 160"
      >
        <circle cx="80" cy="80" r="64" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <circle cx="80" cy="80" r="42" fill="none" stroke="currentColor" strokeWidth="1" strokeDasharray="4 4" />
        <line x1="8" y1="80" x2="152" y2="80" stroke="currentColor" strokeWidth="1" />
        <line x1="80" y1="8" x2="80" y2="152" stroke="currentColor" strokeWidth="1" />
      </svg>

      {/* Faint metallic top sheen */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-px opacity-60"
        style={{
          background: `linear-gradient(90deg, transparent 0%, ${tierCfg.accentVar} 50%, transparent 100%)`,
        }}
      />

      <div className="relative pl-2">
        {/* Top Row: OVR + Position + Tier & Shirt Number */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex flex-col items-center justify-center shrink-0">
              <span
                className={`font-black leading-none tracking-tight tabular-nums ${
                  compact ? 'text-4xl' : 'text-[44px]'
                }`}
                style={{
                  color: tier === 'legend' || tier === 'gold' ? tierCfg.accentVar : 'var(--text-primary)',
                }}
              >
                {Math.round(ovr)}
              </span>
              <span
                className="mt-1 px-1.5 py-0.5 rounded text-[10px] font-bold tracking-wider uppercase leading-none border"
                style={{
                  color: groupAccent,
                  backgroundColor: `color-mix(in srgb, ${groupAccent} 14%, transparent)`,
                  borderColor: `color-mix(in srgb, ${groupAccent} 36%, transparent)`,
                }}
              >
                {position}
              </span>
            </div>

            <div className="min-w-0 flex flex-col">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span
                  className="inline-flex items-center gap-1 text-[10px] font-semibold tracking-wider uppercase px-1.5 py-0.5 rounded border"
                  style={{
                    color: tierCfg.accentVar,
                    borderColor: `color-mix(in srgb, ${tierCfg.accentVar} 35%, transparent)`,
                    backgroundColor: `color-mix(in srgb, ${tierCfg.accentVar} 10%, transparent)`,
                  }}
                >
                  {tier === 'legend' && <Sparkles className="w-2.5 h-2.5" />}
                  {isBallonDorWinner ? '金球传奇' : tierCfg.label}
                </span>
                <span
                  className="text-[11px] font-bold tabular-nums px-1.5 py-0.5 rounded"
                  style={{
                    color: 'var(--text-secondary)',
                    backgroundColor: 'color-mix(in srgb, var(--bg-elevated) 75%, transparent)',
                  }}
                >
                  #{shirtNumber}
                </span>
              </div>

              <h2
                className={`mt-1.5 font-extrabold tracking-tight truncate ${
                  compact ? 'text-base' : 'text-lg'
                }`}
                style={{ color: 'var(--text-primary)' }}
                title={sanitizeOptionalDisplayText(name) ?? '无名球员'}
              >
                {sanitizeOptionalDisplayText(name) ?? '无名球员'}
              </h2>

              <div
                className="mt-0.5 flex items-center gap-1.5 text-xs flex-wrap"
                style={{ color: 'var(--text-secondary)' }}
              >
                <span className="font-medium">
                  {sanitizeOptionalDisplayText(nationalityLabel ?? nationality) ?? '未知'}
                </span>
                <span style={{ color: 'var(--text-muted)' }}>·</span>
                <span className="tabular-nums font-medium">{sanitizeDisplayInt(age, 18, 14, 99)} 岁</span>
                <span style={{ color: 'var(--text-muted)' }}>·</span>
                <span>{sanitizeOptionalDisplayText(roleName) ?? posMeta.name}</span>
              </div>
            </div>
          </div>

          {isBallonDorWinner && (
            <div
              className="shrink-0 w-7 h-7 rounded-full flex items-center justify-center border"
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
        </div>

        {/* Club Bar */}
        {(clubName || marketValueLabel) && (
          <div
            className="mt-3 pt-2.5 border-t flex items-center justify-between gap-2 text-xs"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <Shield
                className="w-3.5 h-3.5 shrink-0"
                style={{ color: clubPrimaryColor }}
              />
              <span className="font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                {clubName ?? '自由球员'}
              </span>
              {leagueName && (
                <span className="truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  ({leagueName})
                </span>
              )}
            </div>
            {marketValueLabel && (
              <span
                className="shrink-0 font-bold tabular-nums text-[11px]"
                style={{ color: 'var(--accent-emerald)' }}
                title="预估身价"
              >
                {marketValueLabel}
              </span>
            )}
          </div>
        )}

        {/* Foot / Weak Foot & Scout Potential (Fog of War — NO numeric PA!) */}
        <div
          className="mt-2.5 pt-2.5 border-t grid grid-cols-2 gap-2.5 text-[11px]"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          {/* Foot & Weak Foot */}
          <div className="flex flex-col gap-1">
            <span style={{ color: 'var(--text-muted)' }}>惯用脚 / 逆足</span>
            <div className="flex items-center gap-1.5">
              <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                {preferredFoot === 'left' ? '左脚' : '右脚'}
              </span>
              <span className="inline-flex items-center gap-0.5" aria-label={`逆足 ${weakFoot} 星`}>
                {[1, 2, 3, 4, 5].map((star) => (
                  <Star
                    key={star}
                    className="w-3 h-3"
                    style={{
                      color: star <= weakFoot ? 'var(--accent-gold)' : 'var(--text-muted)',
                      fill: star <= weakFoot ? 'var(--accent-gold)' : 'transparent',
                      opacity: star <= weakFoot ? 1 : 0.4,
                    }}
                  />
                ))}
              </span>
            </div>
          </div>

          {/* Scout Potential Tier */}
          <div className="flex flex-col gap-1 items-end text-right">
            <span className="flex items-center gap-1" style={{ color: 'var(--text-muted)' }}>
              球探潜力
              {scoutAccuracy && (
                <span
                  className="text-[9.5px] px-1 py-[1px] rounded"
                  style={{
                    backgroundColor: 'color-mix(in srgb, var(--bg-elevated) 85%, transparent)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  {scoutAccuracy}
                </span>
              )}
            </span>
            <div className="flex items-center gap-1.5">
              {potentialTier ? (
                <span className="inline-flex items-center gap-[2px]" aria-hidden="true">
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
              <span className="font-semibold truncate max-w-[100px]" style={{ color: 'var(--text-primary)' }}>
                {potentialLabel ?? '评估中'}
              </span>
            </div>
          </div>
        </div>

        {/* Career Imprints */}
        {imprints.length > 0 && (
          <div
            className="mt-2.5 pt-2.5 border-t flex flex-wrap gap-1.5"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            {imprints.slice(0, 4).map((imp) => {
              const accent = getImprintAccent(imp.polarity);
              return (
                <span
                  key={imp.id}
                  title={imp.description}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold border"
                  style={{
                    color: accent,
                    backgroundColor: `color-mix(in srgb, ${accent} 11%, transparent)`,
                    borderColor: `color-mix(in srgb, ${accent} 32%, transparent)`,
                  }}
                >
                  {imp.name}
                </span>
              );
            })}
            {imprints.length > 4 && (
              <span
                className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-medium tabular-nums"
                style={{
                  color: 'var(--text-muted)',
                  backgroundColor: 'color-mix(in srgb, var(--bg-elevated) 70%, transparent)',
                }}
              >
                +{imprints.length - 4}
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default PlayerCard;
