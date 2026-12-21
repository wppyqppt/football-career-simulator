// ============================================================================
// Procedural Original Geometric Football Club Crest (Wave 10A)
// Pure deterministic SVG derived from clubId + club colors — ZERO engine RNG,
// zero copyrighted logos, prototype-safe, works for all 394 clubs & free agent.
// ============================================================================

import React from 'react';

export interface ClubCrestProps {
  clubId?: string;
  clubName?: string;
  primaryColor?: string;
  secondaryColor?: string;
  size?: number;
  isFreeAgent?: boolean;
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

function extractMonogram(name: string): string {
  const cleaned = name.replace(/[^\p{L}\p{N}]/gu, '').trim();
  if (!cleaned) return 'FC';
  // If Latin characters exist, take up to 3 uppercase letters
  const latin = cleaned.replace(/[^A-Za-z0-9]/g, '');
  if (latin.length >= 2) return latin.slice(0, 3).toUpperCase();
  // Otherwise take first 2 CJK chars
  return cleaned.slice(0, 2);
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

export const ClubCrest: React.FC<ClubCrestProps> = ({
  clubId = 'club',
  clubName = 'FC',
  primaryColor = '#2dd48f',
  secondaryColor = '#0f172a',
  size = 40,
  isFreeAgent = false,
  className = '',
}) => {
  const safeId = typeof clubId === 'string' && clubId.trim() ? clubId.trim() : 'club';
  const safeName = typeof clubName === 'string' && clubName.trim() ? clubName.trim() : 'FC';
  const pColor = isFreeAgent ? '#334155' : safeColor(primaryColor, '#2dd48f');
  const sColor = isFreeAgent ? '#0f172a' : safeColor(secondaryColor, '#0f172a');
  const seed = hashString(safeId);
  const shapeVariant = isFreeAgent ? 0 : seed % 3; // 0: heater shield, 1: classic crest, 2: roundel
  const patternVariant = isFreeAgent ? 0 : (seed >>> 3) % 4; // 0: vertical split, 1: stripes, 2: diagonal sash, 3: chevron
  const clipId = `crest_clip_${seed.toString(36)}_${size}`;
  const monogram = isFreeAgent ? 'FA' : extractMonogram(safeName);
  const inkColor = getLuminance(pColor) > 0.62 ? '#0b1220' : '#f8fafc';

  const shieldPath =
    shapeVariant === 1
      ? 'M32 4 L56 12 L54 34 C53 47 43 56 32 60 C21 56 11 47 10 34 L8 12 Z'
      : shapeVariant === 2
        ? 'M32 5 A27 27 0 1 1 31.99 5 Z'
        : 'M12 6 H52 V31 C52 46 42 55 32 60 C22 55 12 46 12 31 Z';

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      aria-hidden="true"
      className={`shrink-0 select-none ${className}`}
    >
      <defs>
        <clipPath id={clipId}>
          <path d={shieldPath} />
        </clipPath>
        <linearGradient id={`${clipId}_sheen`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.28" />
          <stop offset="45%" stopColor="#ffffff" stopOpacity="0.04" />
          <stop offset="100%" stopColor="#000000" stopOpacity="0.24" />
        </linearGradient>
      </defs>

      <g clipPath={`url(#${clipId})`}>
        <rect x="0" y="0" width="64" height="64" fill={pColor} />
        {patternVariant === 0 && (
          <rect x="32" y="0" width="32" height="64" fill={sColor} fillOpacity="0.82" />
        )}
        {patternVariant === 1 && (
          <>
            <rect x="14" y="0" width="9" height="64" fill={sColor} fillOpacity="0.82" />
            <rect x="32" y="0" width="9" height="64" fill={sColor} fillOpacity="0.82" />
            <rect x="50" y="0" width="9" height="64" fill={sColor} fillOpacity="0.82" />
          </>
        )}
        {patternVariant === 2 && (
          <polygon points="-8,52 52,-8 68,8 8,68" fill={sColor} fillOpacity="0.85" />
        )}
        {patternVariant === 3 && (
          <polygon points="0,24 32,42 64,24 64,38 32,56 0,38" fill={sColor} fillOpacity="0.85" />
        )}
        {/* Glossy broadcast sheen */}
        <rect x="0" y="0" width="64" height="64" fill={`url(#${clipId}_sheen)`} />
      </g>

      {/* Center badge plate for legibility */}
      <circle
        cx="32"
        cy="32"
        r="14.5"
        fill="rgba(7, 11, 20, 0.56)"
        stroke="rgba(255, 255, 255, 0.28)"
        strokeWidth="1.2"
      />
      <text
        x="32"
        y="36.5"
        textAnchor="middle"
        fill={isFreeAgent ? '#cbd5e1' : '#f8fafc'}
        fontSize={monogram.length >= 3 ? '10.5' : '11.5'}
        fontWeight="800"
        letterSpacing="0.03em"
        style={{ fontFamily: '"Inter", "PingFang SC", sans-serif' }}
      >
        {monogram}
      </text>

      {/* Outer crisp metallic rim */}
      <path
        d={shieldPath}
        fill="none"
        stroke={inkColor === '#0b1220' ? 'rgba(15, 23, 42, 0.42)' : 'rgba(255, 255, 255, 0.48)'}
        strokeWidth="2.2"
      />
    </svg>
  );
};
