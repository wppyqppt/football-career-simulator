import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  Award,
  BookOpen,
  Briefcase,
  CheckCircle2,
  Flag,
  MessageSquare,
  Newspaper,
  ShieldAlert,
  Sparkles,
  Swords,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import type { ActiveStoryEvent } from '../../engine/types';
import { safeGet } from '../../engine/safeLookup';
import { useGameStore } from '../../store/useGameStore';
import { QualitativeBadge } from '../common/QualitativeBadge';

type EventCategory = ActiveStoryEvent['category'];

const CATEGORY_META: Record<
  EventCategory,
  { label: string; accent: string; icon: React.ComponentType<{ className?: string }> }
> = {
  locker_room: { label: '更衣室风云', accent: 'var(--accent-amber)', icon: Users },
  media: { label: '媒体聚光灯', accent: 'var(--accent-sky)', icon: Newspaper },
  manager: { label: '主帅办公室', accent: 'var(--accent-emerald)', icon: UserCheck },
  agent: { label: '经纪人来电', accent: 'var(--accent-gold)', icon: Briefcase },
  personal: { label: '场外人生', accent: 'var(--accent-amber)', icon: Sparkles },
  national_team: { label: '国家队征召', accent: 'var(--accent-sky)', icon: Flag },
  rival: { label: '宿敌交锋', accent: 'var(--accent-crimson)', icon: Swords },
  medical: { label: '医疗室简报', accent: 'var(--accent-crimson)', icon: Activity },
  tutorial: { label: '生涯指引', accent: 'var(--accent-emerald)', icon: BookOpen },
};

interface ResolutionFeedback {
  eventTitle: string;
  category: EventCategory;
  choiceLabel: string;
  summary: string;
}

export const EventDecisionModal: React.FC = () => {
  const pendingEvent = useGameStore((s) => s.game?.pendingEvent ?? null);
  const chooseStoryOption = useGameStore((s) => s.chooseStoryOption);
  const [resolution, setResolution] = useState<ResolutionFeedback | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const dialogContainerRef = useRef<HTMLDivElement | null>(null);
  const isOpen = Boolean(pendingEvent || resolution);

  useEffect(() => {
    if (pendingEvent) {
      setResolution(null);
      setHoveredId(null);
      setFocusedId(null);
    }
  }, [pendingEvent?.id]);

  useEffect(() => {
    if (!isOpen) return;
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const raf = window.requestAnimationFrame(() => {
      const firstBtn = dialogContainerRef.current?.querySelector<HTMLElement>('button');
      firstBtn?.focus();
    });
    return () => {
      window.cancelAnimationFrame(raf);
      const prev = previousFocusRef.current;
      previousFocusRef.current = null;
      if (prev && prev.isConnected) {
        prev.focus();
      }
    };
  }, [isOpen]);

  useEffect(() => {
    if (pendingEvent || !resolution) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setResolution(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pendingEvent, resolution]);

  if (!pendingEvent && !resolution) {
    return null;
  }

  // Resolution epilogue screen after selecting a choice
  if (!pendingEvent && resolution) {
    const meta = safeGet(CATEGORY_META, resolution.category) ?? CATEGORY_META.personal;
    const Icon = meta.icon;
    return (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6"
        style={{ backgroundColor: 'rgba(4, 8, 18, 0.80)', backdropFilter: 'blur(10px)' }}
        role="dialog"
        aria-modal="true"
        aria-label="事件结果反馈"
      >
        <div
          ref={dialogContainerRef}
          className="glass-hero animate-stage-in relative w-full max-w-lg overflow-hidden rounded-2xl border shadow-2xl"
          style={{
            borderColor: `color-mix(in srgb, ${meta.accent} 34%, var(--glass-border))`,
          }}
        >
          {/* Category-tinted subtle top floodlight glow */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-44"
            style={{
              background: `radial-gradient(ellipse 85% 65% at 50% -20%, color-mix(in srgb, ${meta.accent} 24%, transparent), transparent 72%)`,
            }}
          />
          <div
            className="relative h-1 w-full"
            style={{
              background: `linear-gradient(90deg, ${meta.accent}, var(--accent-emerald), transparent)`,
            }}
          />
          <button
            type="button"
            onClick={() => setResolution(null)}
            className="absolute right-4 top-4 z-10 inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-colors hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-sky)] cursor-pointer"
            style={{
              color: 'var(--text-muted)',
              backgroundColor: 'color-mix(in srgb, var(--bg-elevated) 85%, transparent)',
              borderColor: 'var(--border-subtle)',
            }}
            aria-label="关闭"
          >
            <X className="h-4 w-4" />
          </button>

          <div className="relative p-5 sm:p-7">
            <div className="mb-5 flex items-start gap-3 pr-10">
              <span
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border"
                style={{
                  color: 'var(--accent-emerald)',
                  backgroundColor: 'color-mix(in srgb, var(--accent-emerald) 14%, transparent)',
                  borderColor: 'color-mix(in srgb, var(--accent-emerald) 34%, transparent)',
                }}
              >
                <CheckCircle2 className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <div
                  className="mb-1 flex items-center gap-1.5 text-[11px] font-bold tracking-[0.14em] uppercase"
                  style={{ color: meta.accent }}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{meta.label} · 抉择落定</span>
                </div>
                <h3
                  className="text-xl sm:text-2xl font-extrabold tracking-tight leading-snug break-words"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {resolution.eventTitle}
                </h3>
              </div>
            </div>

            <div
              className="mb-4 rounded-xl border px-4 py-3 text-xs sm:text-[13px] leading-relaxed break-words"
              style={{
                backgroundColor: 'color-mix(in srgb, var(--bg-elevated) 72%, transparent)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)',
              }}
            >
              <span className="font-bold" style={{ color: 'var(--text-primary)' }}>
                你的决定：
              </span>
              {resolution.choiceLabel}
            </div>

            <p
              className="mb-6 border-l-[3px] pl-4 text-[14.5px] sm:text-[15px] leading-[1.7] break-words"
              style={{
                borderLeftColor: 'var(--accent-emerald)',
                color: 'var(--text-primary)',
              }}
            >
              {resolution.summary}
            </p>

            <button
              type="button"
              onClick={() => setResolution(null)}
              className="cta-stadium w-full rounded-xl px-5 py-3.5 text-sm font-extrabold tracking-wide cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-lime)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-canvas)]"
            >
              继续职业生涯
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!pendingEvent) return null;

  const meta = safeGet(CATEGORY_META, pendingEvent.category) ?? CATEGORY_META.personal;
  const CategoryIcon = meta.icon;
  const speakerInitial = pendingEvent.speakerName?.trim().charAt(0) ?? '';

  const handleChoose = (choiceId: string, choiceLabel: string) => {
    const snapTitle = pendingEvent.title;
    const snapCategory = pendingEvent.category;
    const summary = chooseStoryOption(choiceId);
    if (summary) {
      setResolution({
        eventTitle: snapTitle,
        category: snapCategory,
        choiceLabel,
        summary,
      });
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 overflow-y-auto"
      style={{ backgroundColor: 'rgba(4, 8, 18, 0.80)', backdropFilter: 'blur(10px)' }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="event-decision-title"
    >
      <div
        ref={dialogContainerRef}
        className="glass-hero animate-stage-in relative my-auto w-full max-w-2xl max-h-[90dvh] overflow-y-auto overflow-x-hidden rounded-2xl border shadow-2xl"
        style={{
          borderColor: `color-mix(in srgb, ${meta.accent} 36%, var(--glass-border))`,
        }}
      >
        {/* Category-tinted subtle top floodlight glow */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-56"
          style={{
            background: `radial-gradient(ellipse 85% 70% at 50% -18%, color-mix(in srgb, ${meta.accent} 24%, transparent), transparent 72%)`,
          }}
        />

        {/* Top broadcast accent hairline */}
        <div
          className="relative h-1 w-full"
          style={{
            background: `linear-gradient(90deg, ${meta.accent} 0%, color-mix(in srgb, ${meta.accent} 45%, var(--accent-gold)) 58%, transparent 100%)`,
          }}
        />

        {/* Header */}
        <div
          className="relative border-b px-4 py-4 sm:px-7 sm:py-5"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="mb-2.5 flex flex-wrap items-center gap-2">
            <span
              className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold tracking-wider"
              style={{
                color: meta.accent,
                backgroundColor: `color-mix(in srgb, ${meta.accent} 14%, transparent)`,
                borderColor: `color-mix(in srgb, ${meta.accent} 36%, transparent)`,
              }}
            >
              <CategoryIcon className="h-3.5 w-3.5 shrink-0" />
              {meta.label}
            </span>
            {pendingEvent.arcId && (
              <span
                className="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold"
                style={{
                  color: 'var(--accent-gold)',
                  backgroundColor: 'color-mix(in srgb, var(--accent-gold) 12%, transparent)',
                  borderColor: 'color-mix(in srgb, var(--accent-gold) 34%, transparent)',
                }}
              >
                <Award className="h-3 w-3 shrink-0" />
                剧情弧 · 第 {pendingEvent.arcStage ?? 1} 幕
              </span>
            )}
          </div>

          <h2
            id="event-decision-title"
            className="text-xl sm:text-2xl font-extrabold tracking-tight leading-snug break-words"
            style={{ color: 'var(--text-primary)' }}
          >
            {pendingEvent.title}
          </h2>
        </div>

        {/* Body & Speaker */}
        <div className="relative px-4 py-5 sm:px-7 sm:py-6">
          {pendingEvent.speakerName && (
            <div className="mb-4 flex items-center gap-3 min-w-0">
              <div
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border text-base font-extrabold"
                style={{
                  color: meta.accent,
                  backgroundColor: `color-mix(in srgb, ${meta.accent} 14%, var(--bg-elevated))`,
                  borderColor: `color-mix(in srgb, ${meta.accent} 36%, transparent)`,
                }}
              >
                {speakerInitial}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-sm font-bold min-w-0" style={{ color: 'var(--text-primary)' }}>
                  <span className="truncate">{pendingEvent.speakerName}</span>
                  <MessageSquare className="h-3.5 w-3.5 shrink-0 opacity-60" />
                </div>
                {pendingEvent.speakerRole && (
                  <p className="truncate text-xs" style={{ color: 'var(--text-muted)' }}>
                    {pendingEvent.speakerRole}
                  </p>
                )}
              </div>
            </div>
          )}

          <div
            className="relative mb-6 rounded-r-xl border-l-[3px] px-4 py-3.5 sm:px-5 sm:py-4 text-[14.5px] sm:text-[15px] leading-[1.7] break-words"
            style={{
              borderLeftColor: meta.accent,
              backgroundColor: 'color-mix(in srgb, var(--bg-elevated) 72%, transparent)',
              color: 'var(--text-primary)',
            }}
          >
            {pendingEvent.body}
          </div>

          {/* Choice list */}
          <div className="space-y-3">
            <div
              className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.16em]"
              style={{ color: 'var(--text-muted)' }}
            >
              <ShieldAlert className="h-3.5 w-3.5 shrink-0" style={{ color: meta.accent }} />
              <span>作出你的抉择</span>
              <span className="h-px flex-1" style={{ backgroundColor: 'var(--border-subtle)' }} />
            </div>

            {pendingEvent.choices.map((choice, idx) => {
              const isActive = hoveredId === choice.id || focusedId === choice.id;
              return (
                <button
                  key={choice.id}
                  type="button"
                  onClick={() => handleChoose(choice.id, choice.label)}
                  onMouseEnter={() => setHoveredId(choice.id)}
                  onMouseLeave={() => setHoveredId((cur) => (cur === choice.id ? null : cur))}
                  onFocus={() => setFocusedId(choice.id)}
                  onBlur={() => setFocusedId((cur) => (cur === choice.id ? null : cur))}
                  className="group w-full min-w-0 rounded-xl border p-3.5 sm:p-4 text-left transition-all duration-150 cursor-pointer active:scale-[0.995] focus-visible:outline-none break-words"
                  style={{
                    backgroundColor: isActive
                      ? `color-mix(in srgb, ${meta.accent} 9%, var(--bg-elevated))`
                      : 'color-mix(in srgb, var(--bg-elevated) 78%, transparent)',
                    borderColor: isActive
                      ? `color-mix(in srgb, ${meta.accent} 62%, var(--border-strong))`
                      : 'var(--border-subtle)',
                    boxShadow: isActive
                      ? `0 0 0 1px color-mix(in srgb, ${meta.accent} 26%, transparent), 0 12px 28px -18px color-mix(in srgb, ${meta.accent} 65%, transparent)`
                      : undefined,
                  }}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2 mb-1.5 min-w-0">
                    <div className="flex items-start gap-2.5 flex-1 min-w-0">
                      <span
                        className="font-display mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-sm font-black leading-none tabular-nums transition-colors"
                        style={{
                          backgroundColor: isActive
                            ? `color-mix(in srgb, ${meta.accent} 20%, var(--bg-surface))`
                            : 'var(--bg-surface)',
                          color: isActive ? meta.accent : 'var(--text-secondary)',
                          border: `1px solid ${isActive ? meta.accent : 'var(--border-strong)'}`,
                        }}
                      >
                        {idx + 1}
                      </span>
                      <span
                        className="min-w-0 break-words text-[14.5px] sm:text-[15px] font-bold leading-snug"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        {choice.label}
                      </span>
                    </div>
                    {choice.oddsLabel && (
                      <div className="shrink-0 pl-8 sm:pl-0">
                        <QualitativeBadge odds={choice.oddsLabel} size="sm" />
                      </div>
                    )}
                  </div>

                  <p
                    className="pl-8 text-[12.5px] sm:text-[13px] leading-[1.6] mb-2 break-words"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {choice.description}
                  </p>

                  <div
                    className="pl-8 flex items-start gap-1.5 text-[11.5px] font-medium leading-snug min-w-0"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <Sparkles className="h-3.5 w-3.5 mt-0.5 shrink-0" style={{ color: meta.accent }} />
                    <span className="min-w-0 break-words">{choice.effectHint}</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};

export default EventDecisionModal;
