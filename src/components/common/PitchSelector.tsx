import React, { useId } from 'react';
import type { Position, PositionGroup } from '../../engine/types';
import { POSITION_META } from '../../engine/constants';

export interface PitchSelectorProps {
  value: Position;
  onChange: (position: Position) => void;
  disabled?: boolean;
  className?: string;
}

const POSITIONS: Position[] = [
  'ST',
  'LW',
  'RW',
  'CAM',
  'LM',
  'RM',
  'CM',
  'CDM',
  'LB',
  'RB',
  'CB',
  'GK',
];

const GROUP_META: Record<
  PositionGroup,
  { label: string; accentVar: string; desc: string; bandY: number; bandH: number }
> = {
  ATT: {
    label: '锋线攻击群',
    accentVar: 'var(--accent-crimson)',
    desc: '终结得分与撕裂防线，巅峰速度型通常更早进入黄金期',
    bandY: 22,
    bandH: 112,
  },
  MID: {
    label: '中场枢纽群',
    accentVar: 'var(--accent-emerald)',
    desc: '串联攻防与掌控节奏，视野与体能覆盖决定成长上限',
    bandY: 134,
    bandH: 148,
  },
  DEF: {
    label: '后防稳固群',
    accentVar: 'var(--accent-sky)',
    desc: '防守拦截与由守转攻，成熟稳定且中卫职业寿命较长',
    bandY: 282,
    bandH: 88,
  },
  GK: {
    label: '门线守护者',
    accentVar: 'var(--accent-amber)',
    desc: '最后一道防线，反应与心理素质出众，可奋战至 40+ 岁',
    bandY: 370,
    bandH: 48,
  },
};

const PITCH_X = 20;
const PITCH_Y = 22;
const PITCH_W = 280;
const PITCH_H = 396;

export const PitchSelector: React.FC<PitchSelectorProps> = ({
  value,
  onChange,
  disabled = false,
  className = '',
}) => {
  const svgUid = useId().replace(/:/g, '');
  const selectedMeta = POSITION_META[value];
  const selectedGroup = GROUP_META[selectedMeta.group];

  return (
    <div className={`w-full flex flex-col items-center gap-3 ${className}`}>
      <div
        className="w-full max-w-[332px] rounded-2xl border p-2.5 shadow-sm"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <svg
          viewBox="0 0 320 440"
          className="w-full h-auto block select-none"
          role="radiogroup"
          aria-label="选择球员场上位置"
        >
          <defs>
            <linearGradient id={`pitch-base-${svgUid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="color-mix(in srgb, var(--accent-emerald) 16%, var(--bg-elevated))" />
              <stop offset="50%" stopColor="color-mix(in srgb, var(--accent-emerald) 11%, var(--bg-elevated))" />
              <stop offset="100%" stopColor="color-mix(in srgb, var(--accent-emerald) 16%, var(--bg-elevated))" />
            </linearGradient>
            <clipPath id={`pitch-clip-${svgUid}`}>
              <rect x={PITCH_X} y={PITCH_Y} width={PITCH_W} height={PITCH_H} rx="6" />
            </clipPath>
          </defs>

          {/* Outer surround */}
          <rect
            x="4"
            y="6"
            width="312"
            height="428"
            rx="12"
            fill="var(--bg-elevated)"
          />

          {/* Turf base */}
          <rect
            x={PITCH_X}
            y={PITCH_Y}
            width={PITCH_W}
            height={PITCH_H}
            rx="6"
            fill={`url(#pitch-base-${svgUid})`}
          />

          {/* Alternating grass mowing stripes */}
          <g clipPath={`url(#pitch-clip-${svgUid})`}>
            {Array.from({ length: 10 }).map((_, i) =>
              i % 2 === 0 ? (
                <rect
                  key={i}
                  x={PITCH_X}
                  y={PITCH_Y + i * (PITCH_H / 10)}
                  width={PITCH_W}
                  height={PITCH_H / 10}
                  fill="var(--text-primary)"
                  opacity="0.03"
                />
              ) : null,
            )}

            {/* Highlight selected zone band */}
            <rect
              x={PITCH_X}
              y={selectedGroup.bandY}
              width={PITCH_W}
              height={selectedGroup.bandH}
              fill={selectedGroup.accentVar}
              opacity="0.085"
              style={{ transition: 'y 260ms ease, height 260ms ease, fill 260ms ease' }}
            />
          </g>

          {/* Pitch Markings */}
          <g
            fill="none"
            stroke="color-mix(in srgb, var(--text-primary) 30%, transparent)"
            strokeWidth="1.4"
          >
            {/* Touchline */}
            <rect x={PITCH_X} y={PITCH_Y} width={PITCH_W} height={PITCH_H} rx="4" />

            {/* Halfway line & Center circle */}
            <line x1={PITCH_X} y1={PITCH_Y + PITCH_H / 2} x2={PITCH_X + PITCH_W} y2={PITCH_Y + PITCH_H / 2} />
            <circle cx={PITCH_X + PITCH_W / 2} cy={PITCH_Y + PITCH_H / 2} r="36" />
            <circle
              cx={PITCH_X + PITCH_W / 2}
              cy={PITCH_Y + PITCH_H / 2}
              r="2.6"
              fill="color-mix(in srgb, var(--text-primary) 42%, transparent)"
              stroke="none"
            />

            {/* Top Penalty Area & Goal Box */}
            <rect x="86" y={PITCH_Y} width="148" height="62" />
            <rect x="122" y={PITCH_Y} width="76" height="22" />
            <path d="M 134 84 A 30 30 0 0 0 186 84" />
            <circle cx="160" cy={PITCH_Y + 46} r="2.2" fill="color-mix(in srgb, var(--text-primary) 38%, transparent)" stroke="none" />
            {/* Top Goal */}
            <rect x="136" y={PITCH_Y - 10} width="48" height="10" rx="1.5" strokeDasharray="3 2" opacity="0.7" />

            {/* Bottom Penalty Area & Goal Box */}
            <rect x="86" y={PITCH_Y + PITCH_H - 62} width="148" height="62" />
            <rect x="122" y={PITCH_Y + PITCH_H - 22} width="76" height="22" />
            <path d="M 134 356 A 30 30 0 0 1 186 356" />
            <circle cx="160" cy={PITCH_Y + PITCH_H - 46} r="2.2" fill="color-mix(in srgb, var(--text-primary) 38%, transparent)" stroke="none" />
            {/* Bottom Goal */}
            <rect x="136" y={PITCH_Y + PITCH_H} width="48" height="10" rx="1.5" strokeDasharray="3 2" opacity="0.7" />

            {/* Corner arcs */}
            <path d={`M ${PITCH_X} ${PITCH_Y + 8} A 8 8 0 0 0 ${PITCH_X + 8} ${PITCH_Y}`} />
            <path d={`M ${PITCH_X + PITCH_W - 8} ${PITCH_Y} A 8 8 0 0 0 ${PITCH_X + PITCH_W} ${PITCH_Y + 8}`} />
            <path d={`M ${PITCH_X} ${PITCH_Y + PITCH_H - 8} A 8 8 0 0 1 ${PITCH_X + 8} ${PITCH_Y + PITCH_H}`} />
            <path d={`M ${PITCH_X + PITCH_W - 8} ${PITCH_Y + PITCH_H} A 8 8 0 0 1 ${PITCH_X + PITCH_W} ${PITCH_Y + PITCH_H - 8}`} />
          </g>

          {/* Attack direction label */}
          <text
            x="160"
            y="16"
            textAnchor="middle"
            fontSize="8.5"
            fontWeight="600"
            fill="var(--text-muted)"
            letterSpacing="1.2"
            pointerEvents="none"
            className="pointer-events-none select-none"
          >
            ▲ 进攻方向
          </text>

          {/* Position Nodes */}
          {POSITIONS.map((pos) => {
            const meta = POSITION_META[pos];
            const grp = GROUP_META[meta.group];
            const cx = PITCH_X + (meta.x / 100) * PITCH_W;
            const cy = PITCH_Y + (meta.y / 100) * PITCH_H;
            const isSelected = value === pos;

            return (
              <g
                key={pos}
                role="radio"
                aria-checked={isSelected}
                aria-label={`${meta.name} (${pos})`}
                tabIndex={disabled ? -1 : 0}
                className={disabled ? 'cursor-not-allowed opacity-70' : 'cursor-pointer focus:outline-none'}
                onClick={() => {
                  if (!disabled) onChange(pos);
                }}
                onKeyDown={(e) => {
                  if (!disabled && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault();
                    onChange(pos);
                  }
                }}
              >
                {/* Unified transparent hit target so text/rings never block clicks */}
                <circle
                  cx={cx}
                  cy={cy}
                  r="22"
                  fill="transparent"
                  pointerEvents="all"
                />

                {/* Animated glow halo when selected */}
                {isSelected && (
                  <g pointerEvents="none" className="pointer-events-none">
                    <circle
                      cx={cx}
                      cy={cy}
                      r="20"
                      fill="none"
                      stroke={grp.accentVar}
                      strokeWidth="1.8"
                      opacity="0.7"
                    >
                      <animate
                        attributeName="r"
                        values="18;27;18"
                        dur="1.9s"
                        repeatCount="indefinite"
                      />
                      <animate
                        attributeName="opacity"
                        values="0.8;0.1;0.8"
                        dur="1.9s"
                        repeatCount="indefinite"
                      />
                    </circle>
                    <circle
                      cx={cx}
                      cy={cy}
                      r="21"
                      fill={grp.accentVar}
                      opacity="0.22"
                    />
                  </g>
                )}

                {/* Node body */}
                <circle
                  cx={cx}
                  cy={cy}
                  r={isSelected ? 17.5 : 14.5}
                  fill={isSelected ? grp.accentVar : 'var(--bg-surface)'}
                  stroke={isSelected ? 'var(--text-primary)' : grp.accentVar}
                  strokeWidth={isSelected ? 2 : 1.5}
                  pointerEvents="none"
                  className="pointer-events-none"
                  style={{ transition: 'r 180ms ease, fill 180ms ease' }}
                />

                {/* Position code */}
                <text
                  x={cx}
                  y={cy + 3.8}
                  textAnchor="middle"
                  fontSize={isSelected ? '10.5' : '9.5'}
                  fontWeight="800"
                  letterSpacing="0.2"
                  fill={isSelected ? '#ffffff' : 'var(--text-primary)'}
                  pointerEvents="none"
                  className="pointer-events-none select-none"
                >
                  {pos}
                </text>

                {/* Small Chinese label below selected node */}
                {isSelected && (
                  <g pointerEvents="none" className="pointer-events-none select-none">
                    <rect
                      x={cx - 24}
                      y={cy + 20}
                      width="48"
                      height="15"
                      rx="4"
                      fill="var(--bg-surface)"
                      stroke={grp.accentVar}
                      strokeWidth="1"
                      opacity="0.95"
                    />
                    <text
                      x={cx}
                      y={cy + 30.5}
                      textAnchor="middle"
                      fontSize="9"
                      fontWeight="700"
                      fill="var(--text-primary)"
                    >
                      {meta.name}
                    </text>
                  </g>
                )}
              </g>
            );
          })}
        </svg>
      </div>

      {/* Selected Position Summary Strip */}
      <div
        className="w-full max-w-[332px] rounded-xl border px-3.5 py-2.5 flex items-center justify-between gap-3"
        style={{
          backgroundColor: 'var(--bg-elevated)',
          borderColor: `color-mix(in srgb, ${selectedGroup.accentVar} 42%, var(--border-subtle))`,
        }}
      >
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span
              className="px-1.5 py-0.5 rounded text-[11px] font-extrabold tracking-wider"
              style={{
                color: selectedGroup.accentVar,
                backgroundColor: `color-mix(in srgb, ${selectedGroup.accentVar} 14%, transparent)`,
              }}
            >
              {value}
            </span>
            <span className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>
              {selectedMeta.name}
            </span>
            <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              · {selectedGroup.label}
            </span>
          </div>
          <p className="mt-1 text-[11px] leading-snug" style={{ color: 'var(--text-secondary)' }}>
            {selectedGroup.desc}
          </p>
        </div>
      </div>
    </div>
  );
};

export default PitchSelector;
