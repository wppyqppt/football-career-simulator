// ============================================================================
// Procedural SVG Match Jersey Visual (Wave 10A)
// Live personalized player back/front kit with surname, condensed number,
// club primary/secondary colors & deterministic kit pattern — ZERO engine RNG.
// ============================================================================

import React from 'react';

export interface KitVisualProps {
  clubId?: string;
  clubName?: string;
  playerName?: string;
  shirtNumber?: number;
  primaryColor?: string;
  secondaryColor?: string;
  isFreeAgent?: boolean;
  size?: 'sm' | 'md' | 'lg' | 'hero';
  className?: string;
}

const HEX_COLOR_RE = /^#[0-9a-fA-F]{3,8}$/;

function safeColor(raw: unknown, fallback: string): string {
  return typeof raw === 'string' && HEX_COLOR_RE.test(raw.trim()) ? raw.trim() : fallback;
}

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function getLuminance(hex: string): number {
  let raw = hex.replace('#', '');
  if (raw.length === 3) {
    raw = raw
      .split('')
      .map((c) => c + c)
      .join('');
  }
  if (raw.length < 6) return 0.3;
  const r = parseInt(raw.slice(0, 2), 16) / 255;
  const g = parseInt(raw.slice(2, 4), 16) / 255;
  const b = parseInt(raw.slice(4, 6), 16) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const SIZE_MAP: Record<NonNullable<KitVisualProps['size']>, { w: number; h: number }> = {
  sm: { w: 72, h: 78 },
  md: { w: 112, h: 122 },
  lg: { w: 152, h: 164 },
  hero: { w: 204, h: 220 },
};

export const KitVisual: React.FC<KitVisualProps> = ({
  clubId = 'pitchside_default',
  playerName = 'PITCHSIDE',
  shirtNumber = 10,
  primaryColor = '#1e3a8a',
  secondaryColor = '#f4c868',
  isFreeAgent = false,
  size = 'md',
  className = '',
}) => {
  const safeClubId = typeof clubId === 'string' && clubId.trim() ? clubId.trim() : 'pitchside_default';
  const safeNum =
    typeof shirtNumber === 'number' && Number.isFinite(shirtNumber)
      ? Math.max(1, Math.min(99, Math.round(shirtNumber)))
      : 10;
  const rawName = typeof playerName === 'string' && playerName.trim() ? playerName.trim() : 'PLAYER';
  const hasCjk = /[\u4e00-\u9fff]/.test(rawName);
  const safeDisplayName = rawName.toUpperCase().slice(0, hasCjk ? 6 : 10);

  const pColor = isFreeAgent ? '#1e293b' : safeColor(primaryColor, '#1e3a8a');
  const sColor = isFreeAgent ? '#94a3b8' : safeColor(secondaryColor, '#f4c868');
  const seed = hashString(safeClubId);
  const patternVariant = isFreeAgent ? 0 : seed % 4; // 0: clean + contrast sleeves, 1: vertical stripes, 2: diagonal sash, 3: chest hoop
  const clipId = `kit_clip_${seed.toString(36)}_${size}`;
  const isLightBody = getLuminance(pColor) > 0.62;
  const numberInk = isLightBody ? '#0b1220' : '#f8fafc';
  const numberStroke = isLightBody ? 'rgba(255,255,255,0.65)' : 'rgba(7,11,20,0.65)';
  const dims = SIZE_MAP[size];

  // Crisp realistic tailored football jersey silhouette
  const jerseyPath =
    'M62 18 L84 12 C90 22 110 22 116 12 L138 18 L184 54 L166 94 L144 82 L144 198 C144 202 140 205 135 205 L65 205 C60 205 56 202 56 198 L56 82 L34 94 L16 54 Z';

  return (
    <svg
      width={dims.w}
      height={dims.h}
      viewBox="0 0 200 216"
      aria-hidden="true"
      className={`shrink-0 select-none drop-shadow-[0_18px_28px_rgba(0,0,0,0.55)] ${className}`}
    >
      <defs>
        <clipPath id={clipId}>
          <path d={jerseyPath} />
        </clipPath>
        <linearGradient id={`${clipId}_fold`} x1="0" y1="0" x2="1" y2="0.9">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.18" />
          <stop offset="35%" stopColor="#ffffff" stopOpacity="0.02" />
          <stop offset="72%" stopColor="#000000" stopOpacity="0.12" />
          <stop offset="100%" stopColor="#000000" stopOpacity="0.34" />
        </linearGradient>
        <linearGradient id={`${clipId}_topLight`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.22" />
          <stop offset="28%" stopColor="#ffffff" stopOpacity="0" />
          <stop offset="100%" stopColor="#000000" stopOpacity="0.24" />
        </linearGradient>
      </defs>

      <g clipPath={`url(#${clipId})`}>
        {/* Base kit fabric */}
        <rect x="0" y="0" width="200" height="216" fill={pColor} />

        {/* Kit patterns */}
        {patternVariant === 0 && (
          <>
            {/* Contrast raglan sleeves */}
            <polygon points="0,10 62,18 56,96 0,96" fill={sColor} fillOpacity="0.26" />
            <polygon points="200,10 138,18 144,96 200,96" fill={sColor} fillOpacity="0.26" />
          </>
        )}
        {patternVariant === 1 && (
          <>
            {/* Classic vertical club stripes */}
            <rect x="64" y="0" width="16" height="216" fill={sColor} fillOpacity="0.32" />
            <rect x="92" y="0" width="16" height="216" fill={sColor} fillOpacity="0.32" />
            <rect x="120" y="0" width="16" height="216" fill={sColor} fillOpacity="0.32" />
          </>
        )}
        {patternVariant === 2 && (
          /* Diagonal sash */
          <polygon points="35,216 145,0 175,0 65,216" fill={sColor} fillOpacity="0.30" />
        )}
        {patternVariant === 3 && (
          /* Athletic chest band */
          <rect x="0" y="62" width="200" height="32" fill={sColor} fillOpacity="0.30" />
        )}

        {/* Sleeve cuffs & hem trim */}
        <polygon points="14,50 38,94 30,98 8,56" fill={sColor} fillOpacity="0.92" />
        <polygon points="186,50 162,94 170,98 192,56" fill={sColor} fillOpacity="0.92" />
        <rect x="50" y="197" width="100" height="9" fill={sColor} fillOpacity="0.88" />

        {/* Subtle athletic fabric shading */}
        <rect x="0" y="0" width="200" height="216" fill={`url(#${clipId}_fold)`} />
        <rect x="0" y="0" width="200" height="216" fill={`url(#${clipId}_topLight)`} />
      </g>

      {/* Collar detail */}
      <path
        d="M82 12 C90 25 110 25 118 12"
        fill="none"
        stroke={sColor}
        strokeWidth="5"
        strokeLinecap="round"
      />
      <path
        d="M84 12 C91 21 109 21 116 12"
        fill="rgba(7, 11, 20, 0.55)"
      />

      {/* Crisp jersey outline */}
      <path
        d={jerseyPath}
        fill="none"
        stroke="rgba(255, 255, 255, 0.24)"
        strokeWidth="2"
      />

      {/* Back-of-shirt player nameplate (shown cleanly on md/lg/hero) */}
      {size !== 'sm' && (
        <text
          x="100"
          y="63"
          textAnchor="middle"
          fill={numberInk}
          stroke={numberStroke}
          strokeWidth="2.4"
          paintOrder="stroke"
          fontSize={safeDisplayName.length > 6 ? '13.5' : '15.5'}
          fontWeight="800"
          letterSpacing="0.12em"
          style={{ fontFamily: '"Inter", "PingFang SC", sans-serif' }}
        >
          {safeDisplayName}
        </text>
      )}

      {/* Iconic Giant Condensed Squad Number */}
      <text
        x="100"
        y={size === 'sm' ? '144' : '154'}
        textAnchor="middle"
        fill={numberInk}
        stroke={numberStroke}
        strokeWidth="4.5"
        paintOrder="stroke"
        fontSize={size === 'sm' ? '82' : '90'}
        fontWeight="900"
        letterSpacing="-0.03em"
        style={{
          fontFamily: '"DIN Condensed", "Barlow Condensed", "Bahnschrift", "Arial Narrow", sans-serif',
        }}
      >
        {safeNum}
      </text>

      {/* Tiny collar crest pip */}
      <circle cx="100" cy="34" r="4" fill={sColor} stroke="rgba(255,255,255,0.45)" strokeWidth="1" />
    </svg>
  );
};
