import React, { useId, useMemo, useState } from 'react';
import { Activity, AlertTriangle, CheckCircle2, ShieldAlert } from 'lucide-react';
import type { BodyPart, CoreAttributes, MedicalProfile } from '../../engine/types';
import { ATTR_LABELS_OUTFIELD, BODY_PART_META } from '../../engine/constants';

export interface BodyInjuryMapProps {
  medical: MedicalProfile;
  selectedPart?: BodyPart | null;
  onSelectPart?: (part: BodyPart) => void;
  className?: string;
}

type PartStatus = 'healthy' | 'chronic' | 'injured';

interface HotspotDef {
  part: BodyPart;
  shortLabel: string;
  sideNote?: string;
  coords: { x: number; y: number }[];
  r: number;
  posterior?: boolean;
}

const HOTSPOTS: HotspotDef[] = [
  {
    part: 'shoulder',
    shortLabel: '肩部',
    coords: [
      { x: 74, y: 86 },
      { x: 166, y: 86 },
    ],
    r: 8.5,
  },
  {
    part: 'back',
    shortLabel: '腰背',
    sideNote: '后侧',
    coords: [{ x: 120, y: 132 }],
    r: 9,
    posterior: true,
  },
  {
    part: 'groin',
    shortLabel: '腹股沟',
    coords: [{ x: 120, y: 186 }],
    r: 8.5,
  },
  {
    part: 'quadriceps',
    shortLabel: '股四头肌',
    coords: [
      { x: 100, y: 222 },
      { x: 140, y: 222 },
    ],
    r: 8,
  },
  {
    part: 'hamstring',
    shortLabel: '腿筋',
    sideNote: '后侧',
    coords: [
      { x: 78, y: 242 },
      { x: 162, y: 242 },
    ],
    r: 7.5,
    posterior: true,
  },
  {
    part: 'knee_meniscus',
    shortLabel: '半月板',
    coords: [
      { x: 109, y: 274 },
      { x: 131, y: 274 },
    ],
    r: 6.5,
  },
  {
    part: 'knee_acl',
    shortLabel: '十字韧带',
    coords: [
      { x: 88, y: 274 },
      { x: 152, y: 274 },
    ],
    r: 6.8,
  },
  {
    part: 'calf',
    shortLabel: '小腿',
    coords: [
      { x: 94, y: 314 },
      { x: 146, y: 314 },
    ],
    r: 7.8,
  },
  {
    part: 'ankle',
    shortLabel: '脚踝',
    coords: [
      { x: 96, y: 352 },
      { x: 144, y: 352 },
    ],
    r: 6.8,
  },
  {
    part: 'foot',
    shortLabel: '足部跖骨',
    coords: [
      { x: 90, y: 374 },
      { x: 150, y: 374 },
    ],
    r: 6.8,
  },
];

function getChronicRiskLabel(chronicRisk: number, count: number): {
  label: string;
  accentVar: string;
} {
  if (chronicRisk >= 0.45 || count >= 3) {
    return { label: '高危复发部位', accentVar: 'var(--accent-crimson)' };
  }
  if (chronicRisk >= 0.2 || count >= 2) {
    return { label: '慢性隐患偏高', accentVar: 'var(--accent-amber)' };
  }
  if (chronicRisk > 0 || count === 1) {
    return { label: '轻微旧伤需留意', accentVar: 'var(--accent-gold)' };
  }
  return { label: '状态良好 · 无隐患', accentVar: 'var(--accent-emerald)' };
}

function getStatusAccent(status: PartStatus): string {
  if (status === 'injured') return 'var(--accent-crimson)';
  if (status === 'chronic') return 'var(--accent-amber)';
  return 'var(--accent-emerald)';
}

function formatPenaltyEntries(penalty: Partial<CoreAttributes>): { key: string; label: string; value: number }[] {
  return (Object.keys(penalty) as (keyof CoreAttributes)[])
    .filter((k) => {
      const v = penalty[k];
      return typeof v === 'number' && v !== 0;
    })
    .map((k) => ({
      key: k,
      label: ATTR_LABELS_OUTFIELD[k],
      value: Math.round(penalty[k] as number),
    }));
}

export const BodyInjuryMap: React.FC<BodyInjuryMapProps> = ({
  medical,
  selectedPart: controlledSelected,
  onSelectPart,
  className = '',
}) => {
  const gridId = useId().replace(/:/g, '');
  const [internalSelected, setInternalSelected] = useState<BodyPart | null>(
    medical.activeInjury?.bodyPart ?? null,
  );
  const [hoveredPart, setHoveredPart] = useState<BodyPart | null>(null);

  const selected = controlledSelected !== undefined ? controlledSelected : internalSelected;
  const activeInspectPart: BodyPart =
    hoveredPart ?? selected ?? medical.activeInjury?.bodyPart ?? 'hamstring';

  const handleSelect = (part: BodyPart) => {
    setInternalSelected(part);
    onSelectPart?.(part);
  };

  const partStatuses = useMemo(() => {
    const map = {} as Record<BodyPart, PartStatus>;
    for (const h of HOTSPOTS) {
      const hist = medical.bodyPartHistory[h.part];
      if (medical.activeInjury?.bodyPart === h.part) {
        map[h.part] = 'injured';
      } else if (hist && (hist.count > 0 || hist.chronicRisk > 0)) {
        map[h.part] = 'chronic';
      } else {
        map[h.part] = 'healthy';
      }
    }
    return map;
  }, [medical.activeInjury, medical.bodyPartHistory]);

  const inspectHistory = medical.bodyPartHistory[activeInspectPart] ?? {
    count: 0,
    totalWeeksMissed: 0,
    chronicRisk: 0,
    permanentPenalty: {},
  };
  const inspectStatus = partStatuses[activeInspectPart];
  const inspectMeta = BODY_PART_META[activeInspectPart];
  const inspectRisk = getChronicRiskLabel(inspectHistory.chronicRisk, inspectHistory.count);
  const inspectPenalties = formatPenaltyEntries(inspectHistory.permanentPenalty);
  const inspectIsActiveInjury = medical.activeInjury?.bodyPart === activeInspectPart;
  const inspectHotspot = HOTSPOTS.find((h) => h.part === activeInspectPart);

  return (
    <div
      className={`rounded-2xl border p-4 flex flex-col md:flex-row gap-4 items-stretch ${className}`}
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      {/* Left: Anatomical Tactical Silhouette SVG */}
      <div className="flex flex-col items-center justify-center shrink-0 md:w-[228px]">
        <div
          className="relative w-full max-w-[236px] rounded-xl border p-2 overflow-hidden"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <svg
            viewBox="0 0 240 392"
            className="w-full h-auto block select-none"
            role="img"
            aria-label="人体解剖伤病部位分布图"
          >
            {/* Subtle medical lab grid */}
            <defs>
              <pattern id={`med-grid-${gridId}`} width="20" height="20" patternUnits="userSpaceOnUse">
                <path
                  d="M 20 0 L 0 0 0 20"
                  fill="none"
                  stroke="var(--border-subtle)"
                  strokeWidth="0.6"
                  opacity="0.55"
                />
              </pattern>
            </defs>
            <rect x="0" y="0" width="240" height="392" fill={`url(#med-grid-${gridId})`} />
            <line
              x1="120"
              y1="10"
              x2="120"
              y2="386"
              stroke="var(--border-strong)"
              strokeWidth="0.8"
              strokeDasharray="3 4"
              opacity="0.45"
            />

            {/* Human Anatomical Silhouette */}
            <g
              fill="color-mix(in srgb, var(--text-muted) 18%, transparent)"
              stroke="var(--border-strong)"
              strokeWidth="1.25"
              strokeLinejoin="round"
              strokeLinecap="round"
            >
              {/* Head */}
              <ellipse cx="120" cy="36" rx="17" ry="21" />
              {/* Neck */}
              <path d="M 111 55 L 111 66 L 129 66 L 129 55" />
              {/* Torso + Shoulders + Arms */}
              <path d="M 111 66 C 95 68 78 72 68 82 C 60 90 54 114 48 148 L 41 190 C 39 197 44 202 50 201 C 54 200 57 195 58 188 L 66 146 C 69 130 74 114 78 106 L 80 158 C 80 172 82 184 85 196 L 155 196 C 158 184 160 172 160 158 L 162 106 C 166 114 171 130 174 146 L 182 188 C 183 195 186 200 190 201 C 196 202 201 197 199 190 L 192 148 C 186 114 180 90 172 82 C 162 72 145 68 129 66 Z" />
              {/* Pelvis & Legs */}
              <path d="M 85 196 C 81 218 78 242 82 268 C 83 280 82 296 84 316 L 89 354 L 82 372 C 80 378 86 382 95 381 C 102 380 107 377 107 371 L 106 353 L 111 312 C 113 294 113 280 113 268 C 114 246 117 222 120 208 C 123 222 126 246 127 268 C 127 280 127 294 129 312 L 134 353 L 133 371 C 133 377 138 380 145 381 C 154 382 160 378 158 372 L 151 354 L 156 316 C 158 296 157 280 158 268 C 162 242 159 218 155 196 Z" />
            </g>

            {/* Subtle internal anatomical reference lines */}
            <g stroke="var(--border-subtle)" strokeWidth="0.9" fill="none" opacity="0.65">
              <path d="M 90 104 Q 120 114 150 104" />
              <line x1="120" y1="88" x2="120" y2="178" strokeDasharray="2 3" />
              <path d="M 94 274 L 109 274" />
              <path d="M 131 274 L 146 274" />
            </g>

            {/* Side indicators */}
            <text x="12" y="18" fontSize="9" fill="var(--text-muted)" fontWeight="600">
              正面剪影
            </text>
            <text x="228" y="18" textAnchor="end" fontSize="8.5" fill="var(--text-muted)">
              虚线=后侧肌群
            </text>

            {/* Hotspot Nodes */}
            {HOTSPOTS.map((h) => {
              const status = partStatuses[h.part];
              const accent = getStatusAccent(status);
              const isFocused = activeInspectPart === h.part;

              return (
                <g
                  key={h.part}
                  role="button"
                  tabIndex={0}
                  aria-label={`${BODY_PART_META[h.part].label}，${
                    status === 'injured'
                      ? '当前受伤'
                      : status === 'chronic'
                        ? '存在历史隐患'
                        : '正常'
                  }`}
                  className="cursor-pointer focus:outline-none"
                  onMouseEnter={() => setHoveredPart(h.part)}
                  onMouseLeave={() => setHoveredPart(null)}
                  onClick={() => handleSelect(h.part)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleSelect(h.part);
                    }
                  }}
                >
                  {h.coords.map((pt, idx) => (
                    <g key={idx}>
                      {/* Pulse rings for injured & chronic */}
                      {status === 'injured' && (
                        <>
                          <circle
                            cx={pt.x}
                            cy={pt.y}
                            r={h.r + 3}
                            fill="none"
                            stroke={accent}
                            strokeWidth="1.6"
                            opacity="0.7"
                          >
                            <animate
                              attributeName="r"
                              values={`${h.r + 2};${h.r + 11};${h.r + 2}`}
                              dur="1.5s"
                              repeatCount="indefinite"
                            />
                            <animate
                              attributeName="opacity"
                              values="0.85;0.05;0.85"
                              dur="1.5s"
                              repeatCount="indefinite"
                            />
                          </circle>
                          <circle
                            cx={pt.x}
                            cy={pt.y}
                            r={h.r + 5}
                            fill={accent}
                            opacity="0.18"
                          />
                        </>
                      )}

                      {status === 'chronic' && (
                        <circle
                          cx={pt.x}
                          cy={pt.y}
                          r={h.r + 2}
                          fill="none"
                          stroke={accent}
                          strokeWidth="1.3"
                          opacity="0.55"
                        >
                          <animate
                            attributeName="r"
                            values={`${h.r + 1};${h.r + 7};${h.r + 1}`}
                            dur="2.6s"
                            repeatCount="indefinite"
                          />
                          <animate
                            attributeName="opacity"
                            values="0.6;0.08;0.6"
                            dur="2.6s"
                            repeatCount="indefinite"
                          />
                        </circle>
                      )}

                      {/* Focus ring */}
                      {isFocused && (
                        <circle
                          cx={pt.x}
                          cy={pt.y}
                          r={h.r + 4.5}
                          fill="none"
                          stroke="var(--text-primary)"
                          strokeWidth="1.4"
                          strokeDasharray="2 2"
                        />
                      )}

                      {/* Visible node */}
                      <circle
                        cx={pt.x}
                        cy={pt.y}
                        r={h.r}
                        fill={
                          status === 'healthy'
                            ? `color-mix(in srgb, ${accent} ${isFocused ? '42%' : '22%'}, var(--bg-surface))`
                            : `color-mix(in srgb, ${accent} ${status === 'injured' ? '72%' : '46%'}, var(--bg-surface))`
                        }
                        stroke={accent}
                        strokeWidth={isFocused ? 2 : 1.4}
                        strokeDasharray={h.posterior ? '2.5 1.8' : undefined}
                      />

                      {/* Center pin dot */}
                      <circle
                        cx={pt.x}
                        cy={pt.y}
                        r={status === 'injured' ? 2.5 : 1.8}
                        fill={status === 'injured' ? '#ffffff' : accent}
                      />

                      {/* Expanded hit area for touch/mouse comfort */}
                      <circle cx={pt.x} cy={pt.y} r={h.r + 7} fill="transparent" />
                    </g>
                  ))}
                </g>
              );
            })}
          </svg>
        </div>

        {/* Status Legend */}
        <div
          className="mt-2.5 flex items-center justify-center gap-3 text-[10.5px]"
          style={{ color: 'var(--text-secondary)' }}
        >
          <span className="inline-flex items-center gap-1">
            <span
              className="w-2 h-2 rounded-full"
              style={{ backgroundColor: 'var(--accent-emerald)' }}
            />
            正常
          </span>
          <span className="inline-flex items-center gap-1">
            <span
              className="w-2 h-2 rounded-full"
              style={{ backgroundColor: 'var(--accent-amber)' }}
            />
            隐患
          </span>
          <span className="inline-flex items-center gap-1">
            <span
              className="w-2 h-2 rounded-full"
              style={{ backgroundColor: 'var(--accent-crimson)' }}
            />
            伤停
          </span>
        </div>
      </div>

      {/* Right: Body Part Selector Pills + Diagnostic Detail Panel */}
      <div className="flex-1 min-w-0 flex flex-col justify-between gap-3">
        {/* Quick part chips */}
        <div>
          <div className="flex items-center justify-between gap-2 mb-2">
            <h3
              className="text-xs font-bold tracking-wider uppercase"
              style={{ color: 'var(--text-secondary)' }}
            >
              全身 10 部位伤病档案
            </h3>
            <span
              className="text-[11px] tabular-nums"
              style={{ color: 'var(--text-muted)' }}
            >
              累计 {medical.totalInjuries} 次 · 缺阵 {medical.totalWeeksInjured} 周
            </span>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {HOTSPOTS.map((h) => {
              const status = partStatuses[h.part];
              const accent = getStatusAccent(status);
              const isSelected = activeInspectPart === h.part;
              return (
                <button
                  key={h.part}
                  type="button"
                  onMouseEnter={() => setHoveredPart(h.part)}
                  onMouseLeave={() => setHoveredPart(null)}
                  onClick={() => handleSelect(h.part)}
                  className="px-2 py-1 rounded-lg text-[11px] font-medium border transition-colors inline-flex items-center gap-1 cursor-pointer"
                  style={{
                    color: isSelected ? 'var(--text-primary)' : 'var(--text-secondary)',
                    backgroundColor: isSelected
                      ? `color-mix(in srgb, ${accent} 18%, var(--bg-elevated))`
                      : 'var(--bg-elevated)',
                    borderColor: isSelected
                      ? accent
                      : status !== 'healthy'
                        ? `color-mix(in srgb, ${accent} 45%, transparent)`
                        : 'var(--border-subtle)',
                  }}
                >
                  <span
                    className="w-1.5 h-1.5 rounded-full shrink-0"
                    style={{ backgroundColor: accent }}
                  />
                  {h.shortLabel}
                  {h.sideNote && (
                    <span className="text-[9.5px]" style={{ color: 'var(--text-muted)' }}>
                      ({h.sideNote})
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Detail Card */}
        <div
          className="rounded-xl border p-3.5 flex flex-col gap-3 flex-1"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor:
              inspectStatus === 'injured'
                ? 'color-mix(in srgb, var(--accent-crimson) 45%, transparent)'
                : inspectStatus === 'chronic'
                  ? 'color-mix(in srgb, var(--accent-amber) 40%, transparent)'
                  : 'var(--border-subtle)',
          }}
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h4
                  className="text-sm font-bold"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {inspectMeta.label}
                </h4>
                {inspectHotspot?.posterior && (
                  <span
                    className="text-[10px] px-1.5 py-0.5 rounded border"
                    style={{
                      color: 'var(--text-muted)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    后侧肌群
                  </span>
                )}
              </div>
              <p
                className="mt-1 text-xs font-medium inline-flex items-center gap-1"
                style={{ color: inspectRisk.accentVar }}
              >
                {inspectStatus === 'injured' ? (
                  <ShieldAlert className="w-3.5 h-3.5" />
                ) : inspectStatus === 'chronic' ? (
                  <AlertTriangle className="w-3.5 h-3.5" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                )}
                {inspectIsActiveInjury ? '当前伤停中' : inspectRisk.label}
              </p>
            </div>

            {inspectIsActiveInjury && medical.activeInjury && (
              <span
                className="shrink-0 px-2 py-1 rounded-lg text-[11px] font-bold tabular-nums border"
                style={{
                  color: 'var(--accent-crimson)',
                  backgroundColor: 'color-mix(in srgb, var(--accent-crimson) 14%, transparent)',
                  borderColor: 'color-mix(in srgb, var(--accent-crimson) 40%, transparent)',
                }}
              >
                还需 {medical.activeInjury.weeksRemaining} 周
              </span>
            )}
          </div>

          {/* Active Injury Callout */}
          {inspectIsActiveInjury && medical.activeInjury && (
            <div
              className="rounded-lg border px-3 py-2 text-xs"
              style={{
                backgroundColor: 'color-mix(in srgb, var(--accent-crimson) 9%, transparent)',
                borderColor: 'color-mix(in srgb, var(--accent-crimson) 30%, transparent)',
                color: 'var(--text-primary)',
              }}
            >
              <div className="font-semibold flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5" style={{ color: 'var(--accent-crimson)' }} />
                {medical.activeInjury.name}
              </div>
              <div
                className="mt-1 text-[11px] flex flex-wrap gap-x-3 gap-y-0.5 tabular-nums"
                style={{ color: 'var(--text-secondary)' }}
              >
                <span>
                  进度：{medical.activeInjury.totalWeeks - medical.activeInjury.weeksRemaining} /{' '}
                  {medical.activeInjury.totalWeeks} 周
                </span>
                <span>
                  打封闭强行出战：
                  {medical.activeInjury.canPlayWithInjection ? '可行（高复发风险）' : '队医严禁'}
                </span>
              </div>
            </div>
          )}

          {/* Metrics Grid */}
          <div className="grid grid-cols-2 gap-2.5">
            <div
              className="rounded-lg border px-3 py-2"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <div className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                历史受伤次数
              </div>
              <div
                className="mt-0.5 text-lg font-extrabold tabular-nums"
                style={{ color: 'var(--text-primary)' }}
              >
                {inspectHistory.count}
                <span className="text-xs font-medium ml-1" style={{ color: 'var(--text-muted)' }}>
                  次
                </span>
              </div>
            </div>

            <div
              className="rounded-lg border px-3 py-2"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <div className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                累计缺阵时长
              </div>
              <div
                className="mt-0.5 text-lg font-extrabold tabular-nums"
                style={{ color: 'var(--text-primary)' }}
              >
                {inspectHistory.totalWeeksMissed}
                <span className="text-xs font-medium ml-1" style={{ color: 'var(--text-muted)' }}>
                  周
                </span>
              </div>
            </div>
          </div>

          {/* Permanent Attribute Penalties */}
          <div
            className="pt-2 border-t text-xs"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <div className="text-[10.5px] mb-1.5" style={{ color: 'var(--text-muted)' }}>
              永久属性折损记录
            </div>
            {inspectPenalties.length === 0 ? (
              <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                暂无永久性能力折损
              </div>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {inspectPenalties.map((p) => (
                  <span
                    key={p.key}
                    className="px-2 py-0.5 rounded-md text-[11px] font-semibold tabular-nums border"
                    style={{
                      color: 'var(--accent-crimson)',
                      backgroundColor: 'color-mix(in srgb, var(--accent-crimson) 12%, transparent)',
                      borderColor: 'color-mix(in srgb, var(--accent-crimson) 32%, transparent)',
                    }}
                  >
                    {p.label} {p.value > 0 ? `+${p.value}` : p.value}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default BodyInjuryMap;
