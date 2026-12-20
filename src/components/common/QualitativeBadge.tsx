import React from 'react';
import type { QualitativeOdds } from '../../engine/types';

export interface QualitativeBadgeProps {
  odds: QualitativeOdds;
  size?: 'sm' | 'md' | 'lg';
  showBars?: boolean;
  className?: string;
}

interface OddsVisualConfig {
  level: 1 | 2 | 3 | 4 | 5;
  accentVar: string;
  title: string;
}

const ODDS_CONFIG: Record<QualitativeOdds, OddsVisualConfig> = {
  十拿九稳: {
    level: 5,
    accentVar: 'var(--accent-emerald)',
    title: '成功把握极高',
  },
  颇有把握: {
    level: 4,
    accentVar: 'var(--accent-sky)',
    title: '整体占优',
  },
  五五开: {
    level: 3,
    accentVar: 'var(--accent-gold)',
    title: '胜负难料',
  },
  冒险一搏: {
    level: 2,
    accentVar: 'var(--accent-amber)',
    title: '存在较高风险',
  },
  孤注一掷: {
    level: 1,
    accentVar: 'var(--accent-crimson)',
    title: '极高风险博弈',
  },
};

const SIZE_CLASSES: Record<
  NonNullable<QualitativeBadgeProps['size']>,
  { wrapper: string; text: string; barW: string; barH: string; gap: string }
> = {
  sm: {
    wrapper: 'px-2 py-0.5 rounded-md gap-1.5',
    text: 'text-[11px] font-medium leading-none tracking-wide',
    barW: 'w-1',
    barH: 'h-2.5',
    gap: 'gap-[2px]',
  },
  md: {
    wrapper: 'px-2.5 py-1 rounded-lg gap-2',
    text: 'text-xs font-semibold leading-none tracking-wide',
    barW: 'w-1.5',
    barH: 'h-3',
    gap: 'gap-[3px]',
  },
  lg: {
    wrapper: 'px-3 py-1.5 rounded-lg gap-2.5',
    text: 'text-sm font-semibold leading-none tracking-wide',
    barW: 'w-1.5',
    barH: 'h-3.5',
    gap: 'gap-[3px]',
  },
};

export const QualitativeBadge: React.FC<QualitativeBadgeProps> = ({
  odds,
  size = 'md',
  showBars = true,
  className = '',
}) => {
  const cfg = ODDS_CONFIG[odds];
  const sz = SIZE_CLASSES[size];

  return (
    <span
      title={cfg.title}
      aria-label={`把握评估：${odds}`}
      className={`inline-flex items-center whitespace-nowrap select-none border transition-colors ${sz.wrapper} ${className}`}
      style={{
        color: cfg.accentVar,
        backgroundColor: `color-mix(in srgb, ${cfg.accentVar} 12%, transparent)`,
        borderColor: `color-mix(in srgb, ${cfg.accentVar} 34%, transparent)`,
      }}
    >
      <span className={sz.text}>{odds}</span>
      {showBars && (
        <span className={`inline-flex items-end ${sz.gap}`} aria-hidden="true">
          {[1, 2, 3, 4, 5].map((idx) => {
            const active = idx <= cfg.level;
            return (
              <span
                key={idx}
                className={`${sz.barW} ${sz.barH} rounded-[1.5px] transition-opacity`}
                style={{
                  backgroundColor: active
                    ? cfg.accentVar
                    : `color-mix(in srgb, ${cfg.accentVar} 20%, transparent)`,
                  opacity: active ? 1 : 0.75,
                }}
              />
            );
          })}
        </span>
      )}
    </span>
  );
};

export default QualitativeBadge;
