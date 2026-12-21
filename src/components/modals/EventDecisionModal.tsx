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
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const dialogContainerRef = useRef<HTMLDivElement | null>(null);
  const isOpen = Boolean(pendingEvent || resolution);

  useEffect(() => {
    if (pendingEvent) {
      setResolution(null);
      setHoveredId(null);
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
    const meta = CATEGORY_META[resolution.category] ?? CATEGORY_META.personal;
    const Icon = meta.icon;
    return (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6"
        style={{ backgroundColor: 'rgba(4, 10, 7, 0.78)', backdropFilter: 'blur(8px)' }}
        role="dialog"
        aria-modal="true"
        aria-label="事件结果反馈"
      >
        <div
          ref={dialogContainerRef}
          className="relative w-full max-w-lg overflow-hidden rounded-2xl border shadow-2xl"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'color-mix(in srgb, var(--accent-emerald) 38%, var(--border-strong))',
          }}
        >
          <div
            className="h-1.5 w-full"
            style={{
              background: `linear-gradient(90deg, ${meta.accent}, var(--accent-emerald))`,
            }}
          />
          <button
            type="button"
            onClick={() => setResolution(null)}
            className="absolute right-4 top-4 rounded-lg p-1.5 transition-colors hover:opacity-80"
            style={{ color: 'var(--text-muted)', backgroundColor: 'var(--bg-elevated)' }}
            aria-label="关闭"
          >
            <X className="h-4 w-4" />
          </button>

          <div className="p-6 sm:p-7">
            <div className="mb-4 flex items-center gap-2.5">
              <span
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl border"
                style={{
                  color: 'var(--accent-emerald)',
                  backgroundColor: 'color-mix(in srgb, var(--accent-emerald) 14%, transparent)',
                  borderColor: 'color-mix(in srgb, var(--accent-emerald) 32%, transparent)',
                }}
              >
                <CheckCircle2 className="h-5 w-5" />
              </span>
              <div>
                <div className="flex items-center gap-2 text-[11px] font-semibold tracking-wider uppercase" style={{ color: meta.accent }}>
                  <Icon className="h-3.5 w-3.5" />
                  <span>{meta.label} · 抉择落定</span>
                </div>
                <h3 className="text-lg font-bold leading-snug" style={{ color: 'var(--text-primary)' }}>
                  {resolution.eventTitle}
                </h3>
              </div>
            </div>

            <div
              className="mb-4 rounded-xl border px-4 py-3 text-xs"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)',
              }}
            >
              <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                你的决定：
              </span>
              {resolution.choiceLabel}
            </div>

            <p className="mb-6 text-sm leading-relaxed" style={{ color: 'var(--text-primary)' }}>
              {resolution.summary}
            </p>

            <button
              type="button"
              onClick={() => setResolution(null)}
              className="w-full rounded-xl px-5 py-3 text-sm font-bold tracking-wide transition-transform active:scale-[0.99] cursor-pointer"
              style={{
                backgroundColor: 'var(--accent-emerald)',
                color: '#06150e',
              }}
            >
              继续职业生涯
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!pendingEvent) return null;

  const meta = CATEGORY_META[pendingEvent.category] ?? CATEGORY_META.personal;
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
      style={{ backgroundColor: 'rgba(4, 10, 7, 0.80)', backdropFilter: 'blur(9px)' }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="event-decision-title"
    >
      <div
        ref={dialogContainerRef}
        className="relative my-auto w-full max-w-2xl max-h-[90dvh] overflow-y-auto rounded-2xl border shadow-2xl"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: `color-mix(in srgb, ${meta.accent} 40%, var(--border-strong))`,
        }}
      >
        {/* Top dramatic accent strip */}
        <div
          className="h-1.5 w-full"
          style={{
            background: `linear-gradient(90deg, ${meta.accent} 0%, color-mix(in srgb, ${meta.accent} 35%, var(--accent-gold)) 65%, transparent 100%)`,
          }}
        />

        {/* Header */}
        <div
          className="border-b px-5 py-4 sm:px-7 sm:py-5"
          style={{
            borderColor: 'var(--border-subtle)',
            background: `linear-gradient(180deg, color-mix(in srgb, ${meta.accent} 10%, transparent) 0%, transparent 100%)`,
          }}
        >
          <div className="mb-2.5 flex flex-wrap items-center gap-2">
            <span
              className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tracking-wider"
              style={{
                color: meta.accent,
                backgroundColor: `color-mix(in srgb, ${meta.accent} 14%, transparent)`,
                borderColor: `color-mix(in srgb, ${meta.accent} 35%, transparent)`,
              }}
            >
              <CategoryIcon className="h-3.5 w-3.5" />
              {meta.label}
            </span>
            {pendingEvent.arcId && (
              <span
                className="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold"
                style={{
                  color: 'var(--accent-gold)',
                  backgroundColor: 'color-mix(in srgb, var(--accent-gold) 12%, transparent)',
                  borderColor: 'color-mix(in srgb, var(--accent-gold) 32%, transparent)',
                }}
              >
                <Award className="h-3 w-3" />
                剧情弧 · 第 {pendingEvent.arcStage ?? 1} 幕
              </span>
            )}
          </div>

          <h2
            id="event-decision-title"
            className="text-xl sm:text-2xl font-extrabold tracking-tight leading-snug"
            style={{ color: 'var(--text-primary)' }}
          >
            {pendingEvent.title}
          </h2>
        </div>

        {/* Body & Speaker */}
        <div className="px-5 py-5 sm:px-7 sm:py-6">
          {pendingEvent.speakerName && (
            <div className="mb-4 flex items-center gap-3">
              <div
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border text-base font-extrabold"
                style={{
                  color: meta.accent,
                  backgroundColor: `color-mix(in srgb, ${meta.accent} 14%, var(--bg-elevated))`,
                  borderColor: `color-mix(in srgb, ${meta.accent} 34%, transparent)`,
                }}
              >
                {speakerInitial}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-sm font-bold" style={{ color: 'var(--text-primary)' }}>
                  <span>{pendingEvent.speakerName}</span>
                  <MessageSquare className="h-3.5 w-3.5 opacity-60" />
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
            className="relative mb-6 rounded-xl border-l-4 px-4 py-3.5 sm:px-5 sm:py-4 text-sm sm:text-[15px] leading-relaxed"
            style={{
              borderLeftColor: meta.accent,
              backgroundColor: 'var(--bg-elevated)',
              color: 'var(--text-primary)',
            }}
          >
            {pendingEvent.body}
          </div>

          {/* Choice list */}
          <div className="space-y-3">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-widest" style={{ color: 'var(--text-muted)' }}>
              <ShieldAlert className="h-3.5 w-3.5" />
              <span>作出你的抉择</span>
            </div>

            {pendingEvent.choices.map((choice, idx) => {
              const isHovered = hoveredId === choice.id;
              return (
                <button
                  key={choice.id}
                  type="button"
                  onClick={() => handleChoose(choice.id, choice.label)}
                  onMouseEnter={() => setHoveredId(choice.id)}
                  onMouseLeave={() => setHoveredId(null)}
                  className="group w-full rounded-xl border p-4 text-left transition-all cursor-pointer active:scale-[0.995]"
                  style={{
                    backgroundColor: isHovered
                      ? `color-mix(in srgb, ${meta.accent} 8%, var(--bg-hover))`
                      : 'var(--bg-elevated)',
                    borderColor: isHovered
                      ? `color-mix(in srgb, ${meta.accent} 55%, var(--border-strong))`
                      : 'var(--border-subtle)',
                  }}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2 mb-1.5">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-xs font-bold tabular-nums"
                        style={{
                          backgroundColor: isHovered ? meta.accent : 'var(--bg-surface)',
                          color: isHovered ? '#0a120d' : 'var(--text-secondary)',
                          border: `1px solid ${isHovered ? meta.accent : 'var(--border-strong)'}`,
                        }}
                      >
                        {idx + 1}
                      </span>
                      <span className="text-sm sm:text-[15px] font-bold" style={{ color: 'var(--text-primary)' }}>
                        {choice.label}
                      </span>
                    </div>
                    {choice.oddsLabel && <QualitativeBadge odds={choice.oddsLabel} size="sm" />}
                  </div>

                  <p className="pl-8 text-xs sm:text-[13px] leading-relaxed mb-2" style={{ color: 'var(--text-secondary)' }}>
                    {choice.description}
                  </p>

                  <div className="pl-8 flex items-center gap-1.5 text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                    <Sparkles className="h-3 w-3 shrink-0" style={{ color: meta.accent }} />
                    <span>{choice.effectHint}</span>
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
