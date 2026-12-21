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
import { useGameStore } from '../../store/useGameStore';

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

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 overflow-y-auto"
      style={{ backgroundColor: 'rgba(4, 10, 7, 0.84)', backdropFilter: 'blur(10px)' }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="season-summary-headline"
    >
      <div
        ref={dialogPanelRef}
        tabIndex={-1}
        className="relative my-auto w-full max-w-3xl max-h-[92dvh] overflow-y-auto rounded-2xl border shadow-2xl outline-none"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'color-mix(in srgb, var(--accent-gold) 45%, var(--border-strong))',
        }}
      >
        {/* Editorial Newspaper Masthead */}
        <div
          className="border-b-2 px-5 py-4 sm:px-8 sm:py-5"
          style={{
            borderColor: 'var(--accent-gold)',
            background:
              'linear-gradient(135deg, color-mix(in srgb, var(--accent-gold) 12%, var(--bg-elevated)) 0%, var(--bg-surface) 70%)',
          }}
        >
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold uppercase tracking-[0.22em]" style={{ color: 'var(--accent-gold)' }}>
            <span className="inline-flex items-center gap-1.5">
              <Newspaper className="h-3.5 w-3.5" />
              绿茵年终特刊 · SEASON REVIEW
            </span>
            <span className="tabular-nums">ISSUE {seasonLabel}</span>
          </div>

          <h2
            id="season-summary-headline"
            className="text-2xl sm:text-3xl font-black tracking-tight leading-tight mb-2"
            style={{ color: 'var(--text-primary)' }}
          >
            {summary.narrativeHeadline}
          </h2>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
            <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
              {playerName}
            </span>
            <span>·</span>
            <span>{summary.clubName}</span>
            <span>·</span>
            <span>{summary.leagueName}</span>
            <span>·</span>
            <span className="font-bold tabular-nums" style={{ color: 'var(--accent-emerald)' }}>
              第 {summary.leagueFinish} 名
            </span>
          </div>
        </div>

        {/* Main Content */}
        <div className="space-y-5 px-5 py-5 sm:px-8 sm:py-6">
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
              <span>{summary.promotedOrRelegated}</span>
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
              <span>{summary.contractWarning}</span>
            </div>
          )}

          {/* Narrative Column */}
          <p
            className="border-l-4 pl-4 text-sm sm:text-[15px] leading-relaxed"
            style={{
              borderColor: 'var(--border-strong)',
              color: 'var(--text-secondary)',
            }}
          >
            {summary.narrativeBody}
          </p>

          {/* Core Season KPIs */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            {[
              { label: '出场 / 首发', value: `${summary.stats.appearances} / ${summary.stats.starts}` },
              { label: '总进球', value: String(summary.stats.goals), accent: 'var(--accent-emerald)' },
              { label: '总助攻', value: String(summary.stats.assists), accent: 'var(--accent-sky)' },
              { label: '场均评分', value: summary.stats.avgRating.toFixed(2), accent: 'var(--accent-gold)' },
              { label: 'xG / xA', value: `${summary.stats.xg.toFixed(1)} / ${summary.stats.xa.toFixed(1)}` },
              { label: '全场最佳', value: `${summary.stats.manOfTheMatch} 次` },
            ].map((kpi) => (
              <div
                key={kpi.label}
                className="rounded-xl border px-3 py-2.5 text-center"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <div className="text-[11px] font-medium mb-1" style={{ color: 'var(--text-muted)' }}>
                  {kpi.label}
                </div>
                <div
                  className="text-base sm:text-lg font-black tabular-nums leading-none"
                  style={{ color: kpi.accent ?? 'var(--text-primary)' }}
                >
                  {kpi.value}
                </div>
              </div>
            ))}
          </div>

          {/* OVR & Attribute Deltas */}
          <div
            className="rounded-xl border p-4"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
                年度能力演变
              </span>
              <span
                className="inline-flex items-center gap-1 rounded-full border px-3 py-0.5 text-xs font-black tabular-nums"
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
                        : 'var(--bg-surface)',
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

            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
              {deltaEntries.map(({ key, label, delta }) => {
                const positive = delta > 0;
                const negative = delta < 0;
                return (
                  <div
                    key={key}
                    className="rounded-lg border px-2 py-2 text-center"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: positive
                        ? 'color-mix(in srgb, var(--accent-emerald) 32%, transparent)'
                        : negative
                          ? 'color-mix(in srgb, var(--accent-crimson) 32%, transparent)'
                          : 'var(--border-subtle)',
                    }}
                  >
                    <div className="text-[11px] truncate mb-0.5" style={{ color: 'var(--text-muted)' }}>
                      {label}
                    </div>
                    <div
                      className="text-sm font-bold tabular-nums"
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
              <p className="mt-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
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
                  backgroundColor: 'color-mix(in srgb, var(--accent-gold) 7%, var(--bg-elevated))',
                  borderColor: 'color-mix(in srgb, var(--accent-gold) 28%, transparent)',
                }}
              >
                <div className="mb-2 flex items-center gap-1.5 text-xs font-bold" style={{ color: 'var(--accent-gold)' }}>
                  <Trophy className="h-4 w-4" />
                  团队锦标
                </div>
                {summary.trophiesWon.length > 0 ? (
                  <ul className="space-y-1">
                    {summary.trophiesWon.map((t, i) => (
                      <li key={`${t}-${i}`} className="text-sm font-semibold flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
                        <Sparkles className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-gold)' }} />
                        <span>{t}</span>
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
                  backgroundColor: 'color-mix(in srgb, var(--accent-sky) 7%, var(--bg-elevated))',
                  borderColor: 'color-mix(in srgb, var(--accent-sky) 28%, transparent)',
                }}
              >
                <div className="mb-2 flex items-center gap-1.5 text-xs font-bold" style={{ color: 'var(--accent-sky)' }}>
                  <Award className="h-4 w-4" />
                  个人荣誉
                </div>
                {summary.individualAwards.length > 0 ? (
                  <ul className="space-y-1">
                    {summary.individualAwards.map((a, i) => (
                      <li key={`${a}-${i}`} className="text-sm font-semibold flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
                        <Zap className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-sky)' }} />
                        <span>{a}</span>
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
                backgroundColor: 'color-mix(in srgb, var(--accent-emerald) 9%, var(--bg-elevated))',
                borderColor: 'color-mix(in srgb, var(--accent-emerald) 32%, transparent)',
              }}
            >
              <div className="mb-2 flex items-center gap-1.5 text-xs font-bold" style={{ color: 'var(--accent-emerald)' }}>
                <Sparkles className="h-4 w-4" />
                特性进化突破
              </div>
              <div className="flex flex-wrap gap-2">
                {summary.traitEvolutions.map((evo, i) => (
                  <span
                    key={`${evo}-${i}`}
                    className="rounded-lg border px-2.5 py-1 text-xs font-semibold"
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
              className="flex w-full items-center justify-center gap-2 rounded-xl px-6 py-3.5 text-sm sm:text-base font-extrabold tracking-wide transition-transform active:scale-[0.99] cursor-pointer"
              style={{
                backgroundColor: 'var(--accent-emerald)',
                color: '#06150e',
                boxShadow: '0 8px 24px -8px color-mix(in srgb, var(--accent-emerald) 55%, transparent)',
              }}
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
