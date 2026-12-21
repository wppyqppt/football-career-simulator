import React, { useMemo } from 'react';
import { Activity, AlertTriangle, ShieldCheck } from 'lucide-react';
import type { MedicalProfile } from '../../engine/types';
import { clamp } from '../../engine/constants';

export interface AcwrGaugeProps {
  medical: MedicalProfile;
  compact?: boolean;
  className?: string;
}

interface AcwrZone {
  id: 'under' | 'sweet' | 'caution' | 'danger';
  label: string;
  range: string;
  hint: string;
  accentVar: string;
}

const ZONES: AcwrZone[] = [
  {
    id: 'under',
    label: '负荷不足',
    range: '< 0.8',
    hint: '比赛节奏偏冷，建议适度提升强度',
    accentVar: 'var(--accent-sky)',
  },
  {
    id: 'sweet',
    label: '科学甜区',
    range: '0.8–1.3',
    hint: '成长效率与伤病风险达到最佳平衡',
    accentVar: 'var(--accent-emerald)',
  },
  {
    id: 'caution',
    label: '警戒区',
    range: '1.3–1.5',
    hint: '肌肉微疲劳堆积，留意双赛轮换',
    accentVar: 'var(--accent-amber)',
  },
  {
    id: 'danger',
    label: '高危拉伤区',
    range: '> 1.5',
    hint: '拉伤概率陡增，强烈建议降强度恢复',
    accentVar: 'var(--accent-crimson)',
  },
];

function getAcwrZone(acwr: number): AcwrZone {
  if (acwr < 0.8) return ZONES[0];
  if (acwr <= 1.3) return ZONES[1];
  if (acwr <= 1.5) return ZONES[2];
  return ZONES[3];
}

// Convert polar angle (180 = left, 0 = right) to SVG cartesian on center (CX, CY)
const CX = 140;
const CY = 132;
const R = 98;
const MAX_ACWR = 2.0;

function polarToCartesian(angleDeg: number, radius = R): { x: number; y: number } {
  const rad = (angleDeg * Math.PI) / 180;
  return {
    x: CX + Math.cos(rad) * radius,
    y: CY - Math.sin(rad) * radius,
  };
}

function describeArc(startVal: number, endVal: number): string {
  const aStart = 180 - (clamp(startVal, 0, MAX_ACWR) / MAX_ACWR) * 180;
  const aEnd = 180 - (clamp(endVal, 0, MAX_ACWR) / MAX_ACWR) * 180;
  const s = polarToCartesian(aStart);
  const e = polarToCartesian(aEnd);
  return `M ${s.x.toFixed(2)} ${s.y.toFixed(2)} A ${R} ${R} 0 0 1 ${e.x.toFixed(2)} ${e.y.toFixed(2)}`;
}

export const AcwrGauge: React.FC<AcwrGaugeProps> = ({
  medical,
  compact = false,
  className = '',
}) => {
  const acwr = Number.isFinite(medical.acwr) ? medical.acwr : 0;
  const clampedAcwr = clamp(acwr, 0, MAX_ACWR);
  const zone = getAcwrZone(acwr);

  // Needle rotates from -90 deg (left, value=0) to +90 deg (right, value=2.0)
  const needleRotation = -90 + (clampedAcwr / MAX_ACWR) * 180;

  const condition = Math.round(clamp(Number.isFinite(medical.condition) ? medical.condition : 0, 0, 100));
  const sharpness = Math.round(clamp(Number.isFinite(medical.sharpness) ? medical.sharpness : 0, 0, 100));
  const acuteLoad7d = Number.isFinite(medical.acuteLoad7d) ? medical.acuteLoad7d : 0;
  const chronicLoad28d = Number.isFinite(medical.chronicLoad28d) ? medical.chronicLoad28d : 0;

  const history = useMemo(() => {
    const rawList = Array.isArray(medical.weeklyLoadHistory) ? medical.weeklyLoadHistory : [];
    const raw = rawList.slice(-8).map((v) => (Number.isFinite(v) ? Math.max(0, v) : 0));
    const padCount = Math.max(0, 8 - raw.length);
    return [...Array(padCount).fill(0), ...raw];
  }, [medical.weeklyLoadHistory]);

  const maxLoad = useMemo(() => {
    const m = Math.max(100, chronicLoad28d * 1.45, ...history);
    return Math.ceil(m / 10) * 10;
  }, [history, chronicLoad28d]);

  const chronicLinePct = clamp((chronicLoad28d / maxLoad) * 100, 0, 100);

  return (
    <div
      className={`glass-hud rounded-2xl ${compact ? 'p-3.5' : 'p-4 sm:p-5'} flex flex-col gap-3.5 ${className}`}
    >
      {/* Header */}
      <div
        className="flex items-center justify-between gap-2 pb-2.5 border-b"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex items-center gap-2">
          <Activity className="w-4 h-4 shrink-0" style={{ color: zone.accentVar }} />
          <h3
            className="text-xs font-bold tracking-wider uppercase"
            style={{ color: 'var(--text-secondary)' }}
          >
            ACWR 急慢性负荷比
          </h3>
        </div>
        <span
          className="px-2.5 py-0.5 rounded-full text-[10.5px] font-bold border inline-flex items-center gap-1 shrink-0"
          style={{
            color: zone.accentVar,
            backgroundColor: `color-mix(in srgb, ${zone.accentVar} 14%, transparent)`,
            borderColor: `color-mix(in srgb, ${zone.accentVar} 38%, transparent)`,
          }}
        >
          {zone.id === 'sweet' ? (
            <ShieldCheck className="w-3 h-3" />
          ) : zone.id === 'danger' || zone.id === 'caution' ? (
            <AlertTriangle className="w-3 h-3" />
          ) : null}
          {zone.label}
        </span>
      </div>

      {/* Semi-circular SVG Gauge */}
      <div className="flex flex-col items-center">
        <svg
          viewBox="0 0 280 202"
          className="w-full h-auto block max-w-[276px] select-none overflow-visible"
          role="meter"
          aria-valuenow={Number(clampedAcwr.toFixed(2))}
          aria-valuemin={0}
          aria-valuemax={2}
          aria-label={`ACWR 负荷比 ${acwr.toFixed(2)}，处于${zone.label}`}
        >
          {/* Background track */}
          <path
            d={describeArc(0, 2.0)}
            fill="none"
            stroke="var(--bg-elevated)"
            strokeWidth="18"
            strokeLinecap="round"
          />

          {/* 4 Color-coded Zone Arcs (spotlight active zone while keeping all zones legible) */}
          <path
            d={describeArc(0, 0.79)}
            fill="none"
            stroke="var(--accent-sky)"
            strokeWidth="15"
            opacity={zone.id === 'under' ? 1 : 0.62}
          />
          <path
            d={describeArc(0.81, 1.29)}
            fill="none"
            stroke="var(--accent-emerald)"
            strokeWidth="15"
            opacity={zone.id === 'sweet' ? 1 : 0.66}
          />
          <path
            d={describeArc(1.31, 1.49)}
            fill="none"
            stroke="var(--accent-amber)"
            strokeWidth="15"
            opacity={zone.id === 'caution' ? 1 : 0.66}
          />
          <path
            d={describeArc(1.51, 2.0)}
            fill="none"
            stroke="var(--accent-crimson)"
            strokeWidth="15"
            opacity={zone.id === 'danger' ? 1 : 0.66}
          />

          {/* Threshold tick labels */}
          {[0, 0.8, 1.3, 1.5, 2.0].map((val) => {
            const angle = 180 - (val / MAX_ACWR) * 180;
            const inner = polarToCartesian(angle, R - 13);
            const outer = polarToCartesian(angle, R + 12);
            const lbl = polarToCartesian(angle, R + 22);
            return (
              <g key={val}>
                <line
                  x1={inner.x}
                  y1={inner.y}
                  x2={outer.x}
                  y2={outer.y}
                  stroke="var(--bg-surface)"
                  strokeWidth="1.6"
                />
                <text
                  x={lbl.x}
                  y={lbl.y + 3}
                  textAnchor="middle"
                  fontSize="9.5"
                  fontWeight="600"
                  className="font-display tabular-nums"
                  fill="var(--text-muted)"
                >
                  {val.toFixed(1)}
                </text>
              </g>
            );
          })}

          {/* Needle indicator */}
          <g
            transform={`rotate(${needleRotation.toFixed(2)} ${CX} ${CY})`}
            style={{ transition: 'transform 360ms cubic-bezier(0.22, 1, 0.36, 1)' }}
          >
            <polygon
              points={`${CX - 3.5},${CY} ${CX + 3.5},${CY} ${CX},${CY - R + 10}`}
              fill="var(--text-primary)"
              opacity="0.94"
            />
            <circle
              cx={CX}
              cy={CY}
              r="7.5"
              fill="var(--bg-surface)"
              stroke={zone.accentVar}
              strokeWidth="3"
            />
          </g>

          {/* Numeric readout placed clearly below pivot with generous spacing */}
          <text
            x={CX}
            y={CY + 42}
            textAnchor="middle"
            fontSize="36"
            fontWeight="800"
            className="font-display tabular-nums select-none"
            fill={zone.accentVar}
          >
            {acwr.toFixed(2)}
          </text>
          <text
            x={CX}
            y={CY + 61}
            textAnchor="middle"
            fontSize="10.5"
            fontWeight="500"
            className="select-none"
            fill="var(--text-muted)"
          >
            急性 / 慢性负荷比
          </text>
        </svg>

        <p
          className="text-[11.5px] text-center leading-snug mt-0.5"
          style={{ color: 'var(--text-secondary)' }}
        >
          {zone.hint}
        </p>

        {/* Rehab / Injury quick callout */}
        {(medical.activeInjury || medical.rehabObservationWeeks > 0) && (
          <div
            className="mt-2.5 w-full rounded-xl border-l-2 px-3 py-1.5 text-[11px] font-medium flex items-center justify-center gap-1.5"
            style={{
              color: medical.activeInjury ? 'var(--accent-crimson)' : 'var(--accent-amber)',
              backgroundColor: medical.activeInjury
                ? 'color-mix(in srgb, var(--accent-crimson) 11%, transparent)'
                : 'color-mix(in srgb, var(--accent-amber) 11%, transparent)',
              borderLeftColor: medical.activeInjury
                ? 'var(--accent-crimson)'
                : 'var(--accent-amber)',
            }}
          >
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            {medical.activeInjury
              ? `当前伤停：${medical.activeInjury.name}（剩余 ${medical.activeInjury.weeksRemaining} 周）`
              : `伤愈复出观察期：剩余 ${medical.rehabObservationWeeks} 周（请控负荷）`}
          </div>
        )}
      </div>

      {/* Acute vs Chronic Hairline Readout Strip (zero nested boxes) */}
      <div
        className="grid grid-cols-2 border-y py-2.5"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <div className="pr-3 flex items-baseline justify-between gap-2">
          <span className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
            7日急性
          </span>
          <span
            className="font-display text-xl font-bold leading-none tabular-nums"
            style={{ color: 'var(--text-primary)' }}
          >
            {Math.round(acuteLoad7d)}
          </span>
        </div>
        <div
          className="pl-3 border-l flex items-baseline justify-between gap-2"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <span className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
            28日慢性
          </span>
          <span
            className="font-display text-xl font-bold leading-none tabular-nums"
            style={{ color: 'var(--text-primary)' }}
          >
            {Math.round(chronicLoad28d)}
          </span>
        </div>
      </div>

      {/* Condition & Sharpness Bars */}
      <div className="flex flex-col gap-2.5">
        <div>
          <div className="flex items-baseline justify-between text-[11px] mb-1.5">
            <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>
              体能储备 (Condition)
            </span>
            <span
              className="font-display text-base font-bold leading-none tabular-nums"
              style={{
                color:
                  condition >= 80
                    ? 'var(--accent-emerald)'
                    : condition >= 60
                      ? 'var(--accent-amber)'
                      : 'var(--accent-crimson)',
              }}
            >
              {condition}
            </span>
          </div>
          <div
            className="h-1.5 rounded-full overflow-hidden"
            style={{ backgroundColor: 'var(--bg-elevated)' }}
          >
            <div
              className="h-full rounded-full transition-all duration-300"
              style={{
                width: `${condition}%`,
                backgroundColor:
                  condition >= 80
                    ? 'var(--accent-emerald)'
                    : condition >= 60
                      ? 'var(--accent-amber)'
                      : 'var(--accent-crimson)',
              }}
            />
          </div>
        </div>

        <div>
          <div className="flex items-baseline justify-between text-[11px] mb-1.5">
            <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>
              竞技状态 (Sharpness)
            </span>
            <span
              className="font-display text-base font-bold leading-none tabular-nums"
              style={{
                color:
                  sharpness >= 75
                    ? 'var(--accent-sky)'
                    : sharpness >= 50
                      ? 'var(--accent-gold)'
                      : 'var(--text-muted)',
              }}
            >
              {sharpness}
            </span>
          </div>
          <div
            className="h-1.5 rounded-full overflow-hidden"
            style={{ backgroundColor: 'var(--bg-elevated)' }}
          >
            <div
              className="h-full rounded-full transition-all duration-300"
              style={{
                width: `${sharpness}%`,
                backgroundColor:
                  sharpness >= 75
                    ? 'var(--accent-sky)'
                    : sharpness >= 50
                      ? 'var(--accent-gold)'
                      : 'var(--text-muted)',
              }}
            />
          </div>
        </div>
      </div>

      {/* 8-Week Load Trend Mini Bar Chart */}
      <div
        className="pt-3 border-t"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex items-center justify-between text-[10.5px] mb-2">
          <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>
            近 8 周负荷趋势
          </span>
          <span className="tabular-nums" style={{ color: 'var(--text-muted)' }}>
            虚线：慢性均值 ({Math.round(chronicLoad28d)})
          </span>
        </div>

        <div className="relative h-16 flex items-end gap-1.5 pt-2 px-0.5">
          {/* Chronic baseline dashed line */}
          <div
            aria-hidden="true"
            className="absolute inset-x-0 border-t border-dashed pointer-events-none"
            style={{
              bottom: `${chronicLinePct}%`,
              borderColor: 'var(--text-muted)',
              opacity: 0.65,
            }}
          />

          {history.map((load, idx) => {
            const pct = clamp((load / maxLoad) * 100, 3, 100);
            const ratio = chronicLoad28d > 0 ? load / chronicLoad28d : 1;
            const barAccent =
              load === 0
                ? 'var(--border-subtle)'
                : ratio > 1.5
                  ? 'var(--accent-crimson)'
                  : ratio > 1.3
                    ? 'var(--accent-amber)'
                    : ratio < 0.8
                      ? 'var(--accent-sky)'
                      : 'var(--accent-emerald)';
            const isLatest = idx === history.length - 1;

            return (
              <div
                key={idx}
                className="flex-1 h-full flex flex-col items-center justify-end gap-1 group"
                title={`W-${7 - idx} 负荷：${Math.round(load)}`}
              >
                <div
                  className="w-full rounded-t-[3px] transition-all duration-300"
                  style={{
                    height: `${pct}%`,
                    backgroundColor: barAccent,
                    opacity: isLatest ? 1 : 0.72,
                    border: isLatest ? '1px solid var(--text-primary)' : 'none',
                  }}
                />
              </div>
            );
          })}
        </div>

        <div
          className="mt-1.5 flex items-center justify-between text-[9.5px] tabular-nums"
          style={{ color: 'var(--text-muted)' }}
        >
          <span>8周前</span>
          <span>4周前</span>
          <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>
            本周
          </span>
        </div>
      </div>

      {/* Compact Zone Legend */}
      {!compact && (
        <div
          className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 pt-2.5 border-t text-[10px]"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          {ZONES.map((z) => {
            const active = z.id === zone.id;
            return (
              <div
                key={z.id}
                className="rounded-lg px-2 py-1 flex items-center justify-between gap-1 border"
                style={{
                  borderColor: active ? `color-mix(in srgb, ${z.accentVar} 50%, transparent)` : 'transparent',
                  backgroundColor: active
                    ? `color-mix(in srgb, ${z.accentVar} 12%, transparent)`
                    : 'transparent',
                }}
              >
                <span
                  className="inline-flex items-center gap-1 font-medium"
                  style={{ color: active ? z.accentVar : 'var(--text-secondary)' }}
                >
                  <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: z.accentVar }} />
                  {z.label}
                </span>
                <span className="font-display tabular-nums font-bold" style={{ color: 'var(--text-muted)' }}>
                  {z.range}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default AcwrGauge;
