import React, { useEffect, useRef } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Award,
  Newspaper,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Trophy,
  Zap,
} from 'lucide-react';
import type { CoreAttributes } from '../../engine/types';
import { formatSeasonLabel, getAttrLabels } from '../../engine/constants';
import { safeGet } from '../../engine/safeLookup';
import { useGameStore } from '../../store/useGameStore';
import { ClubCrest } from '../common/ClubCrest';
import { KitVisual } from '../common/KitVisual';

const ATTR_KEYS: (keyof CoreAttributes)[] = [
  'pace',
  'shooting',
  'passing',
  'dribbling',
  'defending',
  'physical',
];

export const SeasonSummaryModal: React.FC = () => {
  const summary = useGameStore((s) => s.game?.pendingSeasonSummary ?? null);
  const position = useGameStore((s) => s.game?.player.position ?? 'CM');
  const playerName = useGameStore((s) => s.game?.player.name ?? '');
  const playerClubId = useGameStore((s) => s.game?.player.clubId ?? '');
  const isFreeAgent = useGameStore((s) => Boolean(s.game?.player.isFreeAgent));
  const shirtNumber = useGameStore((s) => s.game?.player.shirtNumber ?? 10);
  const clubs = useGameStore((s) => s.game?.world.clubs);
  const seasonHistory = useGameStore((s) => s.game?.seasonHistory);
  const confirmSeasonSummary = useGameStore((s) => s.confirmSeasonSummary);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const dialogPanelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!summary) return;
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const raf = window.requestAnimationFrame(() => {
      dialogPanelRef.current?.focus({ preventScroll: true });
      if (dialogPanelRef.current) {
        dialogPanelRef.current.scrollTop = 0;
      }
    });
    return () => {
      window.cancelAnimationFrame(raf);
      const prev = previousFocusRef.current;
      previousFocusRef.current = null;
      if (prev && prev.isConnected) {
        prev.focus();
      }
    };
  }, [summary]);

  if (!summary) return null;

  const seasonLabel = formatSeasonLabel(summary.season);
  const attrLabels = getAttrLabels(position);
  const deltaEntries = ATTR_KEYS.map((key) => ({
    key,
    label: attrLabels[key],
    delta: Math.round((summary.attributeDeltas[key] ?? 0) * 10) / 10,
  }));

  const hasAnyAttrDelta = deltaEntries.some((d) => d.delta !== 0);

  const summaryClubId = summary.stats.clubId || playerClubId;
  const club = summaryClubId ? safeGet(clubs, summaryClubId) : undefined;
  const effectiveIsFreeAgent = !club && isFreeAgent;

  const peakOvr = Math.max(
    summary.stats.endOvr,
    ...(seasonHistory?.map((h) => h.endOvr) ?? []),
  );

  const HEX_COLOR_RE = /^#[0-9a-fA-F]{3,8}$/;
  const safeHexColor = (raw: unknown, fallback: string): string =>
    typeof raw === 'string' && HEX_COLOR_RE.test(raw.trim()) ? raw.trim() : fallback;

  const panelClubStyle =
    club && !effectiveIsFreeAgent
      ? ({
          '--club-glow-primary': safeHexColor(club.primaryColor, '#2dd48f'),
          '--club-glow-secondary': safeHexColor(club.secondaryColor, '#5593ff'),
          borderColor: 'color-mix(in srgb, var(--accent-gold) 40%, var(--glass-border))',
        } as React.CSSProperties)
      : ({
          borderColor: 'color-mix(in srgb, var(--accent-gold) 40%, var(--glass-border))',
        } as React.CSSProperties);

  const broadcastStats = [
    {
      label: '出场',
      value: String(summary.stats.appearances),
      accent: 'var(--text-primary)',
      spanClass: 'col-span-2 sm:col-span-1',
    },
    {
      label: '进球',
      value: String(summary.stats.goals),
      accent: 'var(--accent-emerald)',
      spanClass: 'col-span-2 sm:col-span-1',
    },
    {
      label: '助攻',
      value: String(summary.stats.assists),
      accent: 'var(--accent-sky)',
      spanClass: 'col-span-2 sm:col-span-1',
    },
    {
      label: '场均评分',
      value: summary.stats.avgRating.toFixed(2),
      accent: 'var(--accent-gold)',
      spanClass: 'col-span-3 sm:col-span-1',
    },
    {
      label: '巅峰 OVR',
      value: String(peakOvr),
      accent: 'var(--accent-lime)',
      spanClass: 'col-span-3 sm:col-span-1',
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 overflow-y-auto"
      style={{ backgroundColor: 'rgba(4, 8, 18, 0.84)', backdropFilter: 'blur(12px)' }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="season-summary-headline"
    >
      <div
        ref={dialogPanelRef}
        tabIndex={-1}
        className="glass-hero animate-stage-in relative my-auto w-full max-w-3xl max-h-[92dvh] overflow-y-auto overflow-x-hidden rounded-2xl border shadow-2xl outline-none"
        style={panelClubStyle}
      >
        {/* Top Collector's Edition Gold Accent Hairline */}
        <div
          className="h-1 w-full"
          style={{
            background:
              'linear-gradient(90deg, var(--accent-gold) 0%, color-mix(in srgb, var(--accent-lime) 55%, var(--accent-gold)) 52%, transparent 100%)',
          }}
        />

        {/* Editorial Collector's Season Masthead */}
        <div
          className="relative overflow-hidden border-b px-4 py-4 sm:px-8 sm:py-6"
          style={{
            borderColor: 'color-mix(in srgb, var(--accent-gold) 36%, var(--border-subtle))',
          }}
        >
          {/* Subtle broadcast spotlight wash */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-full"
            style={{
              background:
                'radial-gradient(ellipse 75% 110% at 88% 0%, color-mix(in srgb, var(--accent-gold) 18%, transparent), transparent 68%), radial-gradient(ellipse 65% 100% at 8% -10%, color-mix(in srgb, var(--club-glow-primary) 16%, transparent), transparent 65%)',
            }}
          />

          <div className="relative flex items-start justify-between gap-3 sm:gap-5">
            <div className="min-w-0 flex-1">
              <div className="mb-3 flex items-center gap-3 min-w-0">
                <ClubCrest
                  clubId={summaryClubId || 'club'}
                  clubName={summary.clubName}
                  primaryColor={club?.primaryColor}
                  secondaryColor={club?.secondaryColor}
                  size={42}
                  isFreeAgent={effectiveIsFreeAgent}
                />
                <div className="min-w-0">
                  <div
                    className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-bold uppercase tracking-[0.16em]"
                    style={{ color: 'var(--accent-gold)' }}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <Newspaper className="h-3.5 w-3.5 shrink-0" />
                      绿茵年终特刊 · SEASON REVIEW
                    </span>
                  </div>
                  <div
                    className="font-display mt-0.5 text-sm font-bold tracking-[0.14em] tabular-nums"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    ISSUE {seasonLabel} · 第 {summary.leagueFinish} 名
                  </div>
                </div>
              </div>

              <h2
                id="season-summary-headline"
                className="text-xl sm:text-3xl font-black tracking-tight leading-tight mb-2 break-words"
                style={{ color: 'var(--text-primary)' }}
              >
                {summary.narrativeHeadline}
              </h2>

              <div
                className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs"
                style={{ color: 'var(--text-secondary)' }}
              >
                <span className="font-bold" style={{ color: 'var(--text-primary)' }}>
                  {playerName}
                </span>
                <span style={{ color: 'var(--border-strong)' }}>|</span>
                <span className="truncate">{summary.clubName}</span>
                <span style={{ color: 'var(--border-strong)' }}>|</span>
                <span className="truncate">{summary.leagueName}</span>
              </div>
            </div>

            <div className="shrink-0 pt-0.5">
              <KitVisual
                clubId={summaryClubId || 'pitchside_default'}
                clubName={summary.clubName}
                playerName={playerName}
                shirtNumber={shirtNumber}
                primaryColor={club?.primaryColor}
                secondaryColor={club?.secondaryColor}
                isFreeAgent={effectiveIsFreeAgent}
                size="sm"
              />
            </div>
          </div>
        </div>

        {/* Main Content */}
        <div className="space-y-5 px-4 py-5 sm:px-8 sm:py-6">
          {/* Promotion / Relegation Banner */}
          {summary.promotedOrRelegated && (
            <div
              className="flex items-start gap-3 rounded-xl border px-4 py-3 text-sm font-semibold"
              style={{
                backgroundColor: summary.promotedOrRelegated.includes('降级')
                  ? 'color-mix(in srgb, var(--accent-crimson) 12%, transparent)'
                  : 'color-mix(in srgb, var(--accent-emerald) 12%, transparent)',
                borderColor: summary.promotedOrRelegated.includes('降级')
                  ? 'color-mix(in srgb, var(--accent-crimson) 38%, transparent)'
                  : 'color-mix(in srgb, var(--accent-emerald) 38%, transparent)',
                color: summary.promotedOrRelegated.includes('降级')
                  ? 'var(--accent-crimson)'
                  : 'var(--accent-emerald)',
              }}
            >
              {summary.promotedOrRelegated.includes('降级') ? (
                <ArrowDownRight className="h-5 w-5 shrink-0 mt-0.5" />
              ) : (
                <ArrowUpRight className="h-5 w-5 shrink-0 mt-0.5" />
              )}
              <span className="min-w-0 break-words">{summary.promotedOrRelegated}</span>
            </div>
          )}

          {/* Contract Expiry Warning */}
          {summary.contractWarning && (
            <div
              className="flex items-start gap-3 rounded-xl border px-4 py-3 text-xs sm:text-sm"
              style={{
                backgroundColor: 'color-mix(in srgb, var(--accent-amber) 12%, transparent)',
                borderColor: 'color-mix(in srgb, var(--accent-amber) 40%, transparent)',
                color: 'var(--accent-amber)',
              }}
            >
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <span className="min-w-0 break-words">{summary.contractWarning}</span>
            </div>
          )}

          {/* Hairline-Divided Broadcast Season Stat Strip */}
          <div
            className="overflow-hidden rounded-2xl border"
            style={{
              backgroundColor: 'color-mix(in srgb, var(--bg-surface) 78%, transparent)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <div className="grid grid-cols-6 sm:grid-cols-5">
              {broadcastStats.map((stat, idx) => {
                const dividerClass =
                  idx === 0
                    ? ''
                    : idx === 3
                      ? 'border-t sm:border-t-0 sm:border-l'
                      : idx === 4
                        ? 'border-t border-l sm:border-t-0'
                        : 'border-l';
                return (
                  <div
                    key={stat.label}
                    className={`${stat.spanClass} ${dividerClass} flex flex-col items-center justify-center px-2 py-3.5 sm:py-4 text-center`}
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    <div
                      className="font-display text-[32px] sm:text-[42px] font-black leading-none tracking-tight tabular-nums"
                      style={{ color: stat.accent }}
                    >
                      {stat.value}
                    </div>
                    <div
                      className="mt-1.5 text-[11px] font-semibold tracking-wide"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {stat.label}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Quiet secondary broadcast hairline metadata */}
            <div
              className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 border-t px-4 py-2 text-[11.5px] tabular-nums"
              style={{
                borderColor: 'var(--border-subtle)',
                backgroundColor: 'color-mix(in srgb, var(--bg-elevated) 55%, transparent)',
                color: 'var(--text-secondary)',
              }}
            >
              <span>
                首发 <strong style={{ color: 'var(--text-primary)' }}>{summary.stats.starts}</strong>
              </span>
              <span style={{ color: 'var(--border-strong)' }}>·</span>
              <span>
                xG / xA{' '}
                <strong style={{ color: 'var(--text-primary)' }}>
                  {summary.stats.xg.toFixed(1)} / {summary.stats.xa.toFixed(1)}
                </strong>
              </span>
              <span style={{ color: 'var(--border-strong)' }}>·</span>
              <span>
                全场最佳{' '}
                <strong style={{ color: 'var(--text-primary)' }}>{summary.stats.manOfTheMatch} 次</strong>
              </span>
            </div>
          </div>

          {/* Narrative Column */}
          <p
            className="border-l-[3px] pl-4 text-[14.5px] sm:text-[15px] leading-[1.7] break-words"
            style={{
              borderLeftColor: 'var(--accent-gold)',
              color: 'var(--text-secondary)',
            }}
          >
            {summary.narrativeBody}
          </p>

          {/* OVR & Attribute Deltas (Clean Hairline Section) */}
          <div
            className="border-t border-b py-4"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <span
                className="text-xs font-bold uppercase tracking-[0.14em]"
                style={{ color: 'var(--text-secondary)' }}
              >
                年度能力演变
              </span>
              <span
                className="inline-flex items-center gap-1 rounded-full border px-3 py-0.5 text-xs font-extrabold tabular-nums"
                style={{
                  color:
                    summary.ovrDelta > 0
                      ? 'var(--accent-emerald)'
                      : summary.ovrDelta < 0
                        ? 'var(--accent-crimson)'
                        : 'var(--text-secondary)',
                  backgroundColor:
                    summary.ovrDelta > 0
                      ? 'color-mix(in srgb, var(--accent-emerald) 14%, transparent)'
                      : summary.ovrDelta < 0
                        ? 'color-mix(in srgb, var(--accent-crimson) 14%, transparent)'
                        : 'var(--bg-elevated)',
                  borderColor:
                    summary.ovrDelta > 0
                      ? 'color-mix(in srgb, var(--accent-emerald) 38%, transparent)'
                      : summary.ovrDelta < 0
                        ? 'color-mix(in srgb, var(--accent-crimson) 38%, transparent)'
                        : 'var(--border-strong)',
                }}
              >
                {summary.ovrDelta > 0 ? (
                  <TrendingUp className="h-3.5 w-3.5" />
                ) : summary.ovrDelta < 0 ? (
                  <TrendingDown className="h-3.5 w-3.5" />
                ) : null}
                总评 OVR {summary.stats.endOvr}（{summary.ovrDelta >= 0 ? `+${summary.ovrDelta}` : summary.ovrDelta}）
              </span>
            </div>

            <div className="grid grid-cols-3 sm:grid-cols-6 gap-y-3">
              {deltaEntries.map(({ key, label, delta }, idx) => {
                const positive = delta > 0;
                const negative = delta < 0;
                const attrDividerClass =
                  idx === 0 ? '' : idx === 3 ? 'sm:border-l' : 'border-l';
                return (
                  <div
                    key={key}
                    className={`${attrDividerClass} px-2 py-1 text-center`}
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    <div className="text-[11px] truncate mb-1" style={{ color: 'var(--text-muted)' }}>
                      {label}
                    </div>
                    <div
                      className="font-display text-2xl font-black leading-none tabular-nums"
                      style={{
                        color: positive
                          ? 'var(--accent-emerald)'
                          : negative
                            ? 'var(--accent-crimson)'
                            : 'var(--text-muted)',
                      }}
                    >
                      {positive ? `+${delta}` : delta === 0 ? '—' : delta}
                    </div>
                  </div>
                );
              })}
            </div>
            {!hasAnyAttrDelta && (
              <p className="mt-2 text-[11px] text-center" style={{ color: 'var(--text-muted)' }}>
                本赛季六维能力整体维持稳健。
              </p>
            )}
          </div>

          {/* Trophies & Awards */}
          {(summary.trophiesWon.length > 0 || summary.individualAwards.length > 0) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div
                className="rounded-xl border p-4"
                style={{
                  backgroundColor: 'color-mix(in srgb, var(--accent-gold) 8%, transparent)',
                  borderColor: 'color-mix(in srgb, var(--accent-gold) 28%, transparent)',
                }}
              >
                <div className="mb-2 flex items-center gap-1.5 text-xs font-bold" style={{ color: 'var(--accent-gold)' }}>
                  <Trophy className="h-4 w-4 shrink-0" />
                  团队锦标
                </div>
                {summary.trophiesWon.length > 0 ? (
                  <ul className="space-y-1">
                    {summary.trophiesWon.map((t, i) => (
                      <li key={`${t}-${i}`} className="text-sm font-semibold flex items-center gap-2 min-w-0" style={{ color: 'var(--text-primary)' }}>
                        <Sparkles className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-gold)' }} />
                        <span className="min-w-0 break-words">{t}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                    本季暂未捧起团队奖杯，来季再战。
                  </p>
                )}
              </div>

              <div
                className="rounded-xl border p-4"
                style={{
                  backgroundColor: 'color-mix(in srgb, var(--accent-sky) 8%, transparent)',
                  borderColor: 'color-mix(in srgb, var(--accent-sky) 28%, transparent)',
                }}
              >
                <div className="mb-2 flex items-center gap-1.5 text-xs font-bold" style={{ color: 'var(--accent-sky)' }}>
                  <Award className="h-4 w-4 shrink-0" />
                  个人荣誉
                </div>
                {summary.individualAwards.length > 0 ? (
                  <ul className="space-y-1">
                    {summary.individualAwards.map((a, i) => (
                      <li key={`${a}-${i}`} className="text-sm font-semibold flex items-center gap-2 min-w-0" style={{ color: 'var(--text-primary)' }}>
                        <Zap className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-sky)' }} />
                        <span className="min-w-0 break-words">{a}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                    暂无个人年度大奖入账。
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Trait Evolutions */}
          {summary.traitEvolutions.length > 0 && (
            <div
              className="rounded-xl border p-4"
              style={{
                backgroundColor: 'color-mix(in srgb, var(--accent-emerald) 9%, transparent)',
                borderColor: 'color-mix(in srgb, var(--accent-emerald) 32%, transparent)',
              }}
            >
              <div className="mb-2 flex items-center gap-1.5 text-xs font-bold" style={{ color: 'var(--accent-emerald)' }}>
                <Sparkles className="h-4 w-4 shrink-0" />
                特性进化突破
              </div>
              <div className="flex flex-wrap gap-2">
                {summary.traitEvolutions.map((evo, i) => (
                  <span
                    key={`${evo}-${i}`}
                    className="rounded-lg border px-2.5 py-1 text-xs font-semibold break-words"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'color-mix(in srgb, var(--accent-emerald) 34%, transparent)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    {evo}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Action CTA */}
          <div className="pt-1 pb-[env(safe-area-inset-bottom,0px)]">
            <button
              type="button"
              onClick={confirmSeasonSummary}
              className="cta-stadium flex w-full items-center justify-center gap-2 rounded-xl px-6 py-3.5 text-sm sm:text-base font-extrabold tracking-wide cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-lime)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-canvas)]"
            >
              <span>迈入新赛季</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default SeasonSummaryModal;
