import React, { useId, useMemo } from 'react';
import type { CoreAttributes, Position } from '../../engine/types';
import { clamp, getAttrLabels } from '../../engine/constants';

export interface RadarChartProps {
  attributes: CoreAttributes;
  position: Position;
  label?: string;
  compareAttributes?: CoreAttributes;
  compareLabel?: string;
  size?: number;
  showLegend?: boolean;
  showValues?: boolean;
  className?: string;
}

const ATTR_ORDER: (keyof CoreAttributes)[] = [
  'pace',
  'shooting',
  'passing',
  'dribbling',
  'defending',
  'physical',
];

const RINGS = [20, 40, 60, 80, 100];
const VIEW_W = 396;
const VIEW_H = 316;
const CX = VIEW_W / 2;
const CY = 156;
const MAX_R = 92;

function getVertex(index: number, value: number): { x: number; y: number } {
  // Start from top (-90 deg) and go clockwise in 60-degree steps
  const angle = (-90 + index * 60) * (Math.PI / 180);
  const r = (clamp(value, 0, 100) / 100) * MAX_R;
  return {
    x: CX + Math.cos(angle) * r,
    y: CY + Math.sin(angle) * r,
  };
}

function buildPolygonPoints(attrs: CoreAttributes): string {
  return ATTR_ORDER.map((key, i) => {
    const pt = getVertex(i, attrs[key]);
    return `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`;
  }).join(' ');
}

function getLabelAnchor(index: number): {
  x: number;
  y: number;
  textAnchor: 'middle' | 'start' | 'end';
  dyOffset: number;
} {
  const angleDeg = -90 + index * 60;
  const angle = angleDeg * (Math.PI / 180);
  const dist = MAX_R + 22;
  const x = CX + Math.cos(angle) * dist;
  const y = CY + Math.sin(angle) * dist;

  if (index === 0) return { x, y: y - 4, textAnchor: 'middle', dyOffset: 0 };
  if (index === 3) return { x, y: y + 6, textAnchor: 'middle', dyOffset: 0 };
  if (index === 1 || index === 2) {
    return { x: x + 2, y: y + 2, textAnchor: 'start', dyOffset: 0 };
  }
  return { x: x - 2, y: y + 2, textAnchor: 'end', dyOffset: 0 };
}

export const RadarChart: React.FC<RadarChartProps> = ({
  attributes,
  position,
  label = '当前能力',
  compareAttributes,
  compareLabel = '竞争对手',
  size = 268,
  showLegend = true,
  showValues = true,
  className = '',
}) => {
  const gradId = useId().replace(/:/g, '');
  const labels = useMemo(() => getAttrLabels(position), [position]);

  const primaryPoly = useMemo(() => buildPolygonPoints(attributes), [attributes]);
  const comparePoly = useMemo(
    () => (compareAttributes ? buildPolygonPoints(compareAttributes) : null),
    [compareAttributes],
  );

  const primaryVertices = useMemo(
    () => ATTR_ORDER.map((key, i) => ({ key, val: Math.round(attributes[key]), ...getVertex(i, attributes[key]) })),
    [attributes],
  );

  const compareVertices = useMemo(
    () =>
      compareAttributes
        ? ATTR_ORDER.map((key, i) => ({
            key,
            val: Math.round(compareAttributes[key]),
            ...getVertex(i, compareAttributes[key]),
          }))
        : null,
    [compareAttributes],
  );

  return (
    <div className={`w-full flex flex-col items-center select-none ${className}`}>
      <svg
        viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
        className="w-full h-auto block overflow-visible"
        style={{ maxWidth: `${size * 1.25}px` }}
        role="img"
        aria-label={
          compareAttributes
            ? `${label}与${compareLabel}六维能力对比雷达图`
            : `${label}六维能力雷达图`
        }
      >
        <defs>
          <radialGradient id={`radar-fill-${gradId}`} cx="50%" cy="50%" r="60%">
            <stop offset="0%" stopColor="var(--accent-emerald)" stopOpacity="0.42" />
            <stop offset="100%" stopColor="var(--accent-emerald)" stopOpacity="0.14" />
          </radialGradient>
          <radialGradient id={`radar-cmp-${gradId}`} cx="50%" cy="50%" r="60%">
            <stop offset="0%" stopColor="var(--accent-amber)" stopOpacity="0.28" />
            <stop offset="100%" stopColor="var(--accent-amber)" stopOpacity="0.08" />
          </radialGradient>
        </defs>

        {/* Concentric hexagon grid rings */}
        {RINGS.map((ring) => {
          const pts = ATTR_ORDER.map((_, i) => {
            const p = getVertex(i, ring);
            return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
          }).join(' ');
          const isOuter = ring === 100;
          return (
            <polygon
              key={ring}
              points={pts}
              fill={isOuter ? 'color-mix(in srgb, var(--bg-elevated) 55%, transparent)' : 'none'}
              stroke={isOuter ? 'var(--border-strong)' : 'var(--border-subtle)'}
              strokeWidth={isOuter ? 1.2 : 0.9}
              strokeDasharray={ring === 60 || ring === 80 ? '3 3' : undefined}
            />
          );
        })}

        {/* Radial spokes */}
        {ATTR_ORDER.map((key, i) => {
          const outer = getVertex(i, 100);
          return (
            <line
              key={key}
              x1={CX}
              y1={CY}
              x2={outer.x}
              y2={outer.y}
              stroke="var(--border-subtle)"
              strokeWidth={1}
            />
          );
        })}

        {/* Subtle ring scale labels along top axis */}
        {[40, 60, 80].map((tick) => {
          const pt = getVertex(0, tick);
          return (
            <text
              key={tick}
              x={pt.x + 5}
              y={pt.y + 3}
              fontSize="8.5"
              fill="var(--text-muted)"
              className="tabular-nums"
              style={{ opacity: 0.72 }}
            >
              {tick}
            </text>
          );
        })}

        {/* Comparison player polygon (rendered below primary stroke) */}
        {comparePoly && (
          <polygon
            points={comparePoly}
            fill={`url(#radar-cmp-${gradId})`}
            stroke="var(--accent-amber)"
            strokeWidth={1.8}
            strokeDasharray="5 3"
            strokeLinejoin="round"
            style={{ transition: 'points 280ms ease' }}
          />
        )}

        {/* Primary player polygon */}
        <polygon
          points={primaryPoly}
          fill={`url(#radar-fill-${gradId})`}
          stroke="var(--accent-emerald)"
          strokeWidth={2.2}
          strokeLinejoin="round"
          style={{ transition: 'points 280ms ease' }}
        />

        {/* Comparison vertices */}
        {compareVertices?.map((v) => (
          <circle
            key={`cmp-${v.key}`}
            cx={v.x}
            cy={v.y}
            r={2.8}
            fill="var(--bg-surface)"
            stroke="var(--accent-amber)"
            strokeWidth={1.6}
          />
        ))}

        {/* Primary vertices */}
        {primaryVertices.map((v) => (
          <circle
            key={`pri-${v.key}`}
            cx={v.x}
            cy={v.y}
            r={3.5}
            fill="var(--accent-emerald)"
            stroke="var(--bg-surface)"
            strokeWidth={1.5}
          />
        ))}

        {/* Center anchor dot */}
        <circle cx={CX} cy={CY} r={1.8} fill="var(--border-strong)" />

        {/* Axis labels & numeric values */}
        {ATTR_ORDER.map((key, i) => {
          const pos = getLabelAnchor(i);
          const myVal = Math.round(attributes[key]);
          const cmpVal = compareAttributes ? Math.round(compareAttributes[key]) : null;
          const diff = cmpVal !== null ? myVal - cmpVal : 0;

          return (
            <g key={`lbl-${key}`}>
              <text
                x={pos.x}
                y={pos.y - (showValues ? 5 : 0)}
                textAnchor={pos.textAnchor}
                fontSize="11.5"
                fontWeight="600"
                fill="var(--text-secondary)"
              >
                {labels[key]}
              </text>
              {showValues && (
                <text
                  x={pos.x}
                  y={pos.y + 11}
                  textAnchor={pos.textAnchor}
                  fontSize="12"
                  fontWeight="700"
                  className="tabular-nums"
                  fill="var(--text-primary)"
                >
                  {myVal}
                  {cmpVal !== null && (
                    <>
                      <tspan fill="var(--text-muted)" fontWeight="500" fontSize="10.5">
                        {' '}
                        / {cmpVal}
                      </tspan>
                      {diff !== 0 && (
                        <tspan
                          fontSize="9.5"
                          fontWeight="600"
                          fill={diff > 0 ? 'var(--accent-emerald)' : 'var(--accent-crimson)'}
                        >
                          {diff > 0 ? ` +${diff}` : ` ${diff}`}
                        </tspan>
                      )}
                    </>
                  )}
                </text>
              )}
            </g>
          );
        })}
      </svg>

      {showLegend && compareAttributes && (
        <div className="mt-1 flex flex-wrap items-center justify-center gap-4 text-[11px]">
          <span
            className="inline-flex items-center gap-1.5 font-medium"
            style={{ color: 'var(--text-secondary)' }}
          >
            <span
              className="inline-block w-3 h-2 rounded-[2px] border"
              style={{
                backgroundColor: 'color-mix(in srgb, var(--accent-emerald) 30%, transparent)',
                borderColor: 'var(--accent-emerald)',
              }}
            />
            {label}
          </span>
          <span
            className="inline-flex items-center gap-1.5 font-medium"
            style={{ color: 'var(--text-secondary)' }}
          >
            <span
              className="inline-block w-3 h-2 rounded-[2px] border border-dashed"
              style={{
                backgroundColor: 'color-mix(in srgb, var(--accent-amber) 22%, transparent)',
                borderColor: 'var(--accent-amber)',
              }}
            />
            {compareLabel}
          </span>
        </div>
      )}
    </div>
  );
};

export default RadarChart;
