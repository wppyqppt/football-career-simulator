import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Compass,
  Dices,
  Eye,
  FileSearch,
  Layers,
  Lock,
  RefreshCw,
  Search,
  Sparkles,
  Star,
  UserCheck,
  Wand2,
} from 'lucide-react';
import type {
  BackgroundOrigin,
  ClubData,
  CoreAttributes,
  CreationDraft,
  WeakFootLevel,
} from '../../engine/types';
import {
  POSITION_META,
  SQUAD_STATUS_META,
  TACTICAL_STYLE_LABELS,
  formatMoney,
  formatSeasonLabel,
  getAttrLabels,
} from '../../engine/constants';
import { COUNTRIES, COUNTRIES_MAP } from '../../data/countries';
import { CLUBS_MAP } from '../../data/leagues';
import { TRAITS_MAP, getRoleById, getRolesByPosition } from '../../data/rolesAndTraits';
import { generateReadableSeed } from '../../engine/prng';
import { useGameStore } from '../../store/useGameStore';
import { ClubCrest } from '../common/ClubCrest';
import { KitVisual } from '../common/KitVisual';
import { PitchSelector } from '../common/PitchSelector';
import { PlayerCard } from '../common/PlayerCard';
import { RadarChart } from '../common/RadarChart';

const ORIGIN_DISPLAY: Record<BackgroundOrigin, { label: string; desc: string }> = {
  elite_academy: { label: '豪门青训', desc: '自幼接受顶级学院战术与营养雕琢，基本功极度扎实。' },
  grassroots_trial: { label: '草根试训', desc: '从试训营泥地里硬生生拼出合同，意志力远超同龄人。' },
  football_dynasty: { label: '足球世家', desc: '承袭父辈职业阅历与更衣室资源，同时也背负着挑剔的目光。' },
  street_prodigy: { label: '街头天才', desc: '水泥球场赋予鬼魅球感与想象力，战术纪律尚需打磨。' },
  college_late_bloomer: { label: '校园晚熟', desc: '在大学联赛完成身心积淀后叩开职业大门，心理成熟度出众。' },
};

const STEPS = [
  { id: 1, title: '身份与选位', desc: '战袍 · 姓名 · 定位' },
  { id: 2, title: '建档模式', desc: '深度球探 / 快速三选一' },
  { id: 3, title: '战术角色', desc: '细分模板与成长倾向' },
  { id: 4, title: '球探拆封', desc: '机密档案与签约仪式' },
] as const;

const ATTR_KEYS: (keyof CoreAttributes)[] = [
  'pace',
  'shooting',
  'passing',
  'dribbling',
  'defending',
  'physical',
];

const CONFEDERATION_LABELS: Record<string, string> = {
  UEFA: '欧足联',
  CONMEBOL: '南美足联',
  AFC: '亚足联',
  CAF: '非洲足联',
  CONCACAF: '中北美足联',
};

const HEX_COLOR_RE = /^#[0-9a-fA-F]{3,8}$/;

function safeHexColor(raw: unknown, fallback: string): string {
  return typeof raw === 'string' && HEX_COLOR_RE.test(raw.trim()) ? raw.trim() : fallback;
}

function getSafeClub(clubId: string | undefined): ClubData | undefined {
  if (!clubId || typeof clubId !== 'string') return undefined;
  return Object.prototype.hasOwnProperty.call(CLUBS_MAP, clubId) ? CLUBS_MAP[clubId] : undefined;
}

function getSafeCountry(code: string | undefined) {
  if (code && Object.prototype.hasOwnProperty.call(COUNTRIES_MAP, code)) {
    return COUNTRIES_MAP[code];
  }
  return COUNTRIES[0];
}

function getWeakFootLabel(lvl: WeakFootLevel): string {
  if (lvl === 5) return '双足怪';
  if (lvl >= 4) return '均衡熟练';
  if (lvl === 3) return '尚可一用';
  return '单脚倾向';
}

type CreationSubMode = 'deep' | 'quick3' | 'seed';

export const CreationWizard: React.FC = () => {
  const {
    creationDraft,
    activeRun2Challenge,
    customPacks,
    updateCreationDraft,
    randomizeDraftName,
    rerollCreationScout,
    getQuickThreeCandidates,
    selectQuickCandidate,
    confirmCreateCareer,
    cancelCreation,
    pushToast,
  } = useGameStore();

  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, [step]);

  const [countryQuery, setCountryQuery] = useState('');
  const [subMode, setSubMode] = useState<CreationSubMode>(() =>
    creationDraft?.mode === 'seed' ? 'seed' : 'deep',
  );
  const [quickCandidates, setQuickCandidates] = useState<CreationDraft[]>([]);
  const [quickBatch, setQuickBatch] = useState(0);
  const [customSeedInput, setCustomSeedInput] = useState(creationDraft?.seed ?? '');
  const [dossierRevealed, setDossierRevealed] = useState(false);
  const [selectedClubId, setSelectedClubId] = useState<string>('');
  const [selectedPackId, setSelectedPackId] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const [run2BannerCollapsed, setRun2BannerCollapsed] = useState(false);

  const safeNationality = creationDraft?.nationality ?? 'ENG';
  const safePosition = creationDraft?.position ?? 'ST';
  const safeRoleId = creationDraft?.roleId ?? '';

  const currentCountry = getSafeCountry(safeNationality);
  const positionRoles = useMemo(() => getRolesByPosition(safePosition), [safePosition]);
  const activeRole = useMemo(
    () => getRoleById(safeRoleId) ?? positionRoles[0],
    [safeRoleId, positionRoles],
  );
  const attrLabels = useMemo(() => getAttrLabels(safePosition), [safePosition]);

  const filteredCountries = useMemo(() => {
    const q = countryQuery.trim().toLowerCase();
    if (!q) return COUNTRIES;
    return COUNTRIES.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.englishName.toLowerCase().includes(q) ||
        c.code.toLowerCase().includes(q) ||
        (CONFEDERATION_LABELS[c.confederation] ?? '').includes(q),
    );
  }, [countryQuery]);

  if (!creationDraft) return null;

  const profile = creationDraft.generatedProfile;
  const effectiveClubId =
    selectedClubId && profile?.academyOffers.some((o) => o.clubId === selectedClubId)
      ? selectedClubId
      : profile?.academyOffers[0]?.clubId ?? '';

  const selectedOffer = profile?.academyOffers.find((o) => o.clubId === effectiveClubId) ?? null;
  const selectedClub = selectedOffer ? getSafeClub(selectedOffer.clubId) : undefined;

  const ambientStyle =
    step === 4 && dossierRevealed && selectedClub
      ? ({
          '--club-glow-primary': safeHexColor(selectedClub.primaryColor, '#2dd48f'),
          '--club-glow-secondary': safeHexColor(selectedClub.secondaryColor, '#5593ff'),
        } as React.CSSProperties)
      : ({
          '--club-glow-primary': '#1e40af',
          '--club-glow-secondary': '#2dd48f',
        } as React.CSSProperties);

  const debutAge =
    profile?.origin === 'college_late_bloomer'
      ? 20
      : profile?.origin === 'grassroots_trial'
        ? 18
        : 17;

  const handleLoadQuickThree = (advanceBatch = false) => {
    setSubMode('quick3');
    const nextBatch = advanceBatch ? quickBatch + 1 : quickBatch;
    if (advanceBatch) {
      setQuickBatch(nextBatch);
    }
    const cands = getQuickThreeCandidates(
      creationDraft.mode,
      creationDraft.startYear,
      `${creationDraft.seed}|q3|${nextBatch}`,
    );
    setQuickCandidates(cands);
  };

  const handlePickQuickCandidate = (cand: CreationDraft) => {
    selectQuickCandidate(cand);
    setSelectedClubId(cand.generatedProfile?.academyOffers[0]?.clubId ?? '');
    setDossierRevealed(true);
    setStep(4);
  };

  const handleApplyCustomSeed = () => {
    const nextSeed = customSeedInput.trim() || generateReadableSeed();
    setCustomSeedInput(nextSeed);
    updateCreationDraft({ seed: nextSeed, mode: 'seed' });
    pushToast(`已应用确定性种子：${nextSeed}`, 'info');
  };

  const handleReroll = (dim: 'all' | 'talent' | 'origin' | 'offers') => {
    rerollCreationScout(dim);
    setDossierRevealed(true);
  };

  const handleNext = () => {
    if (step === 1) {
      if (!creationDraft.name.trim()) {
        pushToast('请输入球员姓名，或点击随机生成按钮。', 'warning');
        return;
      }
      setStep(2);
    } else if (step === 2) {
      if (subMode === 'seed') {
        const cleaned = customSeedInput.trim() || creationDraft.seed;
        updateCreationDraft({ seed: cleaned });
      }
      setStep(3);
    } else if (step === 3) {
      setStep(4);
    }
  };

  const handleBack = () => {
    if (step === 1) {
      cancelCreation();
    } else {
      setStep((s) => (s - 1) as 1 | 2 | 3 | 4);
    }
  };

  const handleConfirmCareer = async () => {
    if (!effectiveClubId || submitting) return;
    setSubmitting(true);
    try {
      const pack = customPacks.find((p) => p.id === selectedPackId);
      await confirmCreateCareer(effectiveClubId, pack);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen stadium-bg flex flex-col overflow-x-clip" style={ambientStyle}>
      {/* Top Broadcast Wizard Header */}
      <header className="sticky top-0 z-20 glass-hud border-x-0 border-t-0 rounded-none">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-2 min-w-0">
          <button
            type="button"
            onClick={handleBack}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            {step === 1 ? '返回标题页' : '上一步'}
          </button>

          <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)] min-w-0">
            <span className="font-display text-sm font-bold tracking-wide px-2.5 py-0.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] whitespace-nowrap">
              {formatSeasonLabel(creationDraft.startYear)} 赛季
            </span>
            <span className="hidden sm:inline-block px-2 py-0.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] font-mono text-[11px] text-[var(--text-muted)] truncate max-w-[180px]">
              种子：{creationDraft.seed}
            </span>
          </div>
        </div>

        {/* Step Indicator Rail */}
        <div className="max-w-5xl mx-auto px-4 sm:px-6 pb-3">
          <div className="grid grid-cols-4 gap-2">
            {STEPS.map((s) => {
              const isCurrent = s.id === step;
              const isDone = s.id < step;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    if (s.id <= step || (s.id === 4 && profile)) {
                      setStep(s.id);
                    }
                  }}
                  className="text-left group cursor-pointer min-w-0"
                >
                  <div
                    className="h-1.5 rounded-full transition-colors mb-1.5"
                    style={{
                      backgroundColor: isCurrent
                        ? 'var(--accent-lime)'
                        : isDone
                          ? 'color-mix(in srgb, var(--accent-emerald) 65%, transparent)'
                          : 'var(--bg-hover)',
                    }}
                  />
                  <div className="flex items-center gap-1 min-w-0">
                    <span
                      className="font-display text-xs font-bold shrink-0"
                      style={{
                        color: isCurrent
                          ? 'var(--accent-lime)'
                          : isDone
                            ? 'var(--accent-emerald)'
                            : 'var(--text-muted)',
                      }}
                    >
                      0{s.id}
                    </span>
                    <span
                      className="text-[11px] sm:text-xs font-semibold truncate"
                      style={{
                        color: isCurrent || isDone ? 'var(--text-primary)' : 'var(--text-muted)',
                      }}
                    >
                      {s.title}
                    </span>
                  </div>
                  <div className="hidden sm:block text-[11px] text-[var(--text-muted)] truncate">
                    {s.desc}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 py-5 sm:py-7 min-w-0">
        {/* Run 2 Challenge Guidance Banner */}
        {activeRun2Challenge && (
          <section
            aria-label="二周目挑战指引"
            className="mb-5 rounded-2xl border p-3.5 sm:p-4 min-w-0 overflow-hidden"
            style={{
              backgroundColor: 'color-mix(in srgb, var(--accent-gold) 10%, var(--bg-surface))',
              borderColor: 'color-mix(in srgb, var(--accent-gold) 45%, transparent)',
            }}
          >
            <div className="flex items-start justify-between gap-2 min-w-0">
              <div className="space-y-1 min-w-0 flex-1">
                <div
                  className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider"
                  style={{ color: 'var(--accent-gold)' }}
                >
                  <Compass className="h-3.5 w-3.5 shrink-0" />
                  <span>二周目挑战指引</span>
                </div>
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <h2 className="text-sm sm:text-base font-black break-words text-[var(--text-primary)]">
                    {activeRun2Challenge.title}
                  </h2>
                  <span
                    className="rounded-full px-2 py-0.5 text-[11px] font-semibold shrink-0"
                    style={{
                      backgroundColor: 'color-mix(in srgb, var(--accent-emerald) 14%, transparent)',
                      color: 'var(--accent-emerald)',
                    }}
                  >
                    已预填：{getSafeCountry(activeRun2Challenge.suggestedNationality).name} ·{' '}
                    {POSITION_META[activeRun2Challenge.suggestedPosition]?.name ??
                      activeRun2Challenge.suggestedPosition}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRun2BannerCollapsed((v) => !v)}
                aria-expanded={!run2BannerCollapsed}
                className="shrink-0 inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                {run2BannerCollapsed ? (
                  <>
                    展开
                    <ChevronDown className="h-3.5 w-3.5" />
                  </>
                ) : (
                  <>
                    收起
                    <ChevronUp className="h-3.5 w-3.5" />
                  </>
                )}
              </button>
            </div>
            {!run2BannerCollapsed && (
              <div className="mt-2.5 pt-2.5 border-t border-[color-mix(in_srgb,var(--accent-gold)_25%,transparent)] space-y-1 text-xs min-w-0">
                <p className="font-semibold break-words" style={{ color: 'var(--accent-gold)' }}>
                  {activeRun2Challenge.tagline}
                </p>
                <p className="leading-relaxed break-words text-[var(--text-secondary)]">
                  {activeRun2Challenge.inspirationNote}
                </p>
                <p className="text-[11px] text-[var(--text-muted)] break-words">
                  上一世退役档案已安全保留；你仍可自由微调姓名、位置、国籍或使用球探重随。
                </p>
              </div>
            )}
          </section>
        )}

        {/* ================= STEP 1: Debut Identity & Live Jersey Preview ================= */}
        {step === 1 && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start animate-stage-in">
            {/* Live Debut Kit Spotlight (Top on mobile, Top-Right on desktop) */}
            <section
              aria-label="职业首秀战袍实时预览"
              className="lg:col-span-5 lg:col-start-8 lg:row-start-1 glass-hero rounded-2xl p-4 sm:p-5 min-w-0 overflow-hidden"
            >
              <div className="flex items-center justify-between gap-2 mb-3">
                <span className="text-[11px] font-bold uppercase tracking-[0.16em] text-[var(--accent-lime)]">
                  DEBUT KIT · 首秀战袍
                </span>
                <span className="text-[11px] text-[var(--text-muted)] font-medium truncate">
                  {currentCountry.name} · {currentCountry.code}
                </span>
              </div>

              <div className="flex flex-row items-center gap-4 min-w-0">
                <div className="shrink-0 flex items-center justify-center">
                  <KitVisual
                    clubId="debut_academy"
                    playerName={creationDraft.name}
                    shirtNumber={creationDraft.shirtNumber}
                    primaryColor="#142d5e"
                    secondaryColor="#c8f948"
                    size="lg"
                    className="w-[104px] h-[112px] sm:w-[132px] sm:h-[142px] lg:w-[152px] lg:h-[164px]"
                  />
                </div>

                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex items-baseline gap-2 min-w-0">
                    <span
                      className="font-display text-5xl sm:text-6xl font-black leading-none shrink-0"
                      style={{ color: 'var(--accent-lime)' }}
                    >
                      #{creationDraft.shirtNumber}
                    </span>
                    <span
                      className="px-2 py-0.5 rounded-md text-xs font-bold shrink-0"
                      style={{
                        backgroundColor: 'color-mix(in srgb, var(--accent-sky) 18%, transparent)',
                        color: 'var(--accent-sky)',
                      }}
                    >
                      {creationDraft.position}
                    </span>
                  </div>

                  <div className="min-w-0">
                    <div className="text-base sm:text-lg font-extrabold text-[var(--text-primary)] break-words leading-snug">
                      {creationDraft.name.trim() || '等待印制姓名'}
                    </div>
                    <div className="text-xs text-[var(--text-secondary)] truncate">
                      {POSITION_META[creationDraft.position].name} · {activeRole?.name}
                    </div>
                  </div>

                  <div className="pt-1.5 border-t border-[var(--border-subtle)] flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-secondary)]">
                    <span className="font-medium">
                      {creationDraft.preferredFoot === 'right' ? '右脚' : '左脚'}
                    </span>
                    <span className="inline-flex items-center gap-0.5" aria-label={`逆足 ${creationDraft.weakFoot} 星`}>
                      {([1, 2, 3, 4, 5] as WeakFootLevel[]).map((lvl) => (
                        <Star
                          key={lvl}
                          className="w-3.5 h-3.5"
                          style={{
                            color: lvl <= creationDraft.weakFoot ? 'var(--accent-gold)' : 'var(--text-muted)',
                            fill: lvl <= creationDraft.weakFoot ? 'var(--accent-gold)' : 'transparent',
                          }}
                        />
                      ))}
                    </span>
                  </div>
                </div>
              </div>
            </section>

            {/* Identity Form (Second on mobile, Full-height Left on desktop) */}
            <div className="lg:col-span-7 lg:col-start-1 lg:row-start-1 lg:row-span-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-5 min-w-0">
              <div className="space-y-1">
                <h2 className="text-lg sm:text-xl font-extrabold text-[var(--text-primary)]">
                  第一步：塑造球员身份
                </h2>
                <p className="text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed">
                  挑选你的姓名、背号与场上位置——你的第一件职业战袍将从这里印制。
                </p>
              </div>

              {/* Name + Shirt Number */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 min-w-0">
                <div className="sm:col-span-9 space-y-1.5 min-w-0">
                  <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                    球员姓名
                  </label>
                  <div className="flex gap-2 min-w-0">
                    <input
                      type="text"
                      maxLength={28}
                      value={creationDraft.name}
                      onChange={(e) => updateCreationDraft({ name: e.target.value })}
                      placeholder="输入姓名..."
                      className="flex-1 min-w-0 h-10 px-3 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-lime)]"
                    />
                    <button
                      type="button"
                      onClick={randomizeDraftName}
                      className="h-10 px-3 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-xs font-semibold text-[var(--accent-emerald)] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer shrink-0 transition-colors"
                    >
                      <Dices className="w-4 h-4" />
                      随机姓名
                    </button>
                  </div>
                </div>
                <div className="sm:col-span-3 space-y-1.5 min-w-0">
                  <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                    球衣号码
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={99}
                    value={creationDraft.shirtNumber}
                    onChange={(e) => {
                      const v = Math.max(1, Math.min(99, Number(e.target.value) || 1));
                      updateCreationDraft({ shirtNumber: v });
                    }}
                    className="font-display w-full h-10 px-3 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-lg font-bold text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-lime)]"
                  />
                </div>
              </div>

              {/* Preferred Foot & Weak Foot */}
              <div className="pt-4 border-t border-[var(--border-subtle)] grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                    惯用脚
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {(['right', 'left'] as const).map((foot) => {
                      const active = creationDraft.preferredFoot === foot;
                      return (
                        <button
                          key={foot}
                          type="button"
                          onClick={() => updateCreationDraft({ preferredFoot: foot })}
                          className="h-10 rounded-xl border text-sm font-semibold transition-colors cursor-pointer"
                          style={{
                            borderColor: active ? 'var(--accent-emerald)' : 'var(--border-subtle)',
                            backgroundColor: active
                              ? 'color-mix(in srgb, var(--accent-emerald) 14%, transparent)'
                              : 'var(--bg-elevated)',
                            color: active ? 'var(--accent-emerald)' : 'var(--text-secondary)',
                          }}
                        >
                          {foot === 'right' ? '右脚' : '左脚'}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                    逆足能力（1~5 星）
                  </label>
                  <div className="h-10 px-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] flex items-center justify-between gap-2">
                    <div className="flex items-center gap-0.5">
                      {([1, 2, 3, 4, 5] as WeakFootLevel[]).map((lvl) => {
                        const filled = lvl <= creationDraft.weakFoot;
                        return (
                          <button
                            key={lvl}
                            type="button"
                            onClick={() => updateCreationDraft({ weakFoot: lvl })}
                            className="p-0.5 cursor-pointer"
                            aria-label={`逆足 ${lvl} 星`}
                          >
                            <Star
                              className="w-4 h-4 transition-colors"
                              style={{
                                color: filled ? 'var(--accent-gold)' : 'var(--text-muted)',
                                fill: filled ? 'var(--accent-gold)' : 'transparent',
                              }}
                            />
                          </button>
                        );
                      })}
                    </div>
                    <span className="text-xs font-semibold text-[var(--text-secondary)] whitespace-nowrap">
                      {getWeakFootLabel(creationDraft.weakFoot)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Nationality Selector */}
              <div className="pt-4 border-t border-[var(--border-subtle)] space-y-2.5 min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-[var(--text-secondary)]">
                    国籍（43 个足球国度）
                  </label>
                  <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums min-w-0">
                    <span className="font-bold text-[var(--text-primary)]">{currentCountry.name}</span>
                    <span
                      className="px-1.5 py-0.5 rounded text-[11px] font-semibold"
                      style={{
                        color: currentCountry.isEU ? 'var(--accent-emerald)' : 'var(--text-secondary)',
                        backgroundColor: currentCountry.isEU
                          ? 'color-mix(in srgb, var(--accent-emerald) 14%, transparent)'
                          : 'var(--bg-elevated)',
                      }}
                    >
                      {currentCountry.isEU ? '欧盟' : '非欧盟'}
                    </span>
                    <span className="text-[var(--text-muted)]">
                      税率 <strong className="text-[var(--text-primary)]">{Math.round(currentCountry.taxRate * 100)}%</strong>
                    </span>
                    <span className="text-[var(--text-muted)]">
                      实力 <strong className="text-[var(--accent-gold)]">{currentCountry.nationalTeamStrength}</strong>
                    </span>
                  </div>
                </div>

                <div className="relative">
                  <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={countryQuery}
                    onChange={(e) => setCountryQuery(e.target.value)}
                    placeholder="检索国家名、英文名、代码或大洲..."
                    className="w-full h-9 pl-9 pr-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-emerald)]"
                  />
                </div>

                <div className="max-h-52 overflow-y-auto grid grid-cols-2 sm:grid-cols-3 gap-1.5 pr-1">
                  {filteredCountries.map((c) => {
                    const active = c.code === creationDraft.nationality;
                    return (
                      <button
                        key={c.code}
                        type="button"
                        onClick={() => updateCreationDraft({ nationality: c.code })}
                        className="rounded-lg border px-2.5 py-2 text-left transition-colors cursor-pointer min-w-0"
                        style={{
                          borderColor: active ? 'var(--accent-emerald)' : 'var(--border-subtle)',
                          backgroundColor: active
                            ? 'color-mix(in srgb, var(--accent-emerald) 14%, transparent)'
                            : 'var(--bg-elevated)',
                        }}
                      >
                        <div className="flex items-center justify-between gap-1 min-w-0">
                          <span
                            className="text-xs font-semibold truncate"
                            style={{ color: active ? 'var(--accent-emerald)' : 'var(--text-primary)' }}
                          >
                            {c.name}
                          </span>
                          <span className="text-[11px] font-mono text-[var(--text-muted)] shrink-0">
                            {c.code}
                          </span>
                        </div>
                        <div className="mt-0.5 flex items-center justify-between gap-1 text-[11px] text-[var(--text-muted)] tabular-nums">
                          <span className="truncate">{c.isEU ? 'EU' : '非EU'} · 税{Math.round(c.taxRate * 100)}%</span>
                          <span className="shrink-0">强{c.nationalTeamStrength}</span>
                        </div>
                      </button>
                    );
                  })}
                </div>

                <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
                  国籍将影响欧盟劳工证资格、联赛边际税率及国家队舞台竞争强度（{CONFEDERATION_LABELS[currentCountry.confederation]} · {currentCountry.englishName}）。
                </p>
              </div>
            </div>

            {/* PitchSelector (Third on mobile right below form, Bottom-Right on desktop) */}
            <div className="lg:col-span-5 lg:col-start-8 lg:row-start-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:p-5 space-y-3 min-w-0">
              <div>
                <h3 className="text-base font-bold text-[var(--text-primary)]">场上主打位置</h3>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                  点击战术球场圆点切换 12 个标准位置，战袍与成长倾向将实时联动。
                </p>
              </div>
              <PitchSelector
                value={creationDraft.position}
                onChange={(pos) => {
                  const firstRole = getRolesByPosition(pos)[0];
                  updateCreationDraft({
                    position: pos,
                    roleId: firstRole?.id ?? creationDraft.roleId,
                  });
                }}
              />
            </div>
          </div>
        )}

        {/* ================= STEP 2: Creation Mode Selection ================= */}
        {step === 2 && (
          <div className="space-y-6 animate-stage-in min-w-0">
            <div className="space-y-1">
              <h2 className="text-lg sm:text-xl font-extrabold text-[var(--text-primary)]">
                第二步：选择建档方式
              </h2>
              <p className="text-xs sm:text-sm text-[var(--text-secondary)]">
                你可以亲手打磨角色并拆封球探档案，也可以直接从三位新星模板中择一启程。
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {/* Deep Scout */}
              <button
                type="button"
                onClick={() => setSubMode('deep')}
                className="text-left rounded-2xl border p-5 space-y-3 transition-all cursor-pointer min-w-0"
                style={{
                  borderColor: subMode === 'deep' ? 'var(--accent-lime)' : 'var(--border-subtle)',
                  backgroundColor:
                    subMode === 'deep'
                      ? 'color-mix(in srgb, var(--accent-emerald) 9%, var(--bg-surface))'
                      : 'var(--bg-surface)',
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div
                    className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                    style={{
                      backgroundColor: 'color-mix(in srgb, var(--accent-emerald) 16%, transparent)',
                      color: 'var(--accent-emerald)',
                    }}
                  >
                    <FileSearch className="w-5 h-5" />
                  </div>
                  <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-[var(--bg-elevated)] text-[var(--accent-emerald)] tabular-nums">
                    重随：{creationDraft.rerollsRemaining} 次
                  </span>
                </div>
                <div>
                  <h3 className="text-base font-bold text-[var(--text-primary)]">深度球探建档</h3>
                  <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                    自主敲定战术角色后拆封球探档案，支持分维度重随「天赋」「出身」「青训邀约」，体验完整沉浸仪式感。
                  </p>
                </div>
              </button>

              {/* Quick 3 */}
              <button
                type="button"
                onClick={() => handleLoadQuickThree(false)}
                className="text-left rounded-2xl border p-5 space-y-3 transition-all cursor-pointer min-w-0"
                style={{
                  borderColor: subMode === 'quick3' ? 'var(--accent-gold)' : 'var(--border-subtle)',
                  backgroundColor:
                    subMode === 'quick3'
                      ? 'color-mix(in srgb, var(--accent-gold) 9%, var(--bg-surface))'
                      : 'var(--bg-surface)',
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div
                    className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                    style={{
                      backgroundColor: 'color-mix(in srgb, var(--accent-gold) 16%, transparent)',
                      color: 'var(--accent-gold)',
                    }}
                  >
                    <Wand2 className="w-5 h-5" />
                  </div>
                  <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-[var(--bg-elevated)] text-[var(--accent-gold)]">
                    一键直达签约
                  </span>
                </div>
                <div>
                  <h3 className="text-base font-bold text-[var(--text-primary)]">快速三选一</h3>
                  <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                    立刻生成 3 位风格与出身截然不同的新星候选卡，选中即可跳过角色配置直接查看完整报告与签约邀约。
                  </p>
                </div>
              </button>

              {/* Seed Reproduce */}
              <button
                type="button"
                onClick={() => setSubMode('seed')}
                className="text-left rounded-2xl border p-5 space-y-3 transition-all cursor-pointer min-w-0"
                style={{
                  borderColor: subMode === 'seed' ? 'var(--accent-sky)' : 'var(--border-subtle)',
                  backgroundColor:
                    subMode === 'seed'
                      ? 'color-mix(in srgb, var(--accent-sky) 9%, var(--bg-surface))'
                      : 'var(--bg-surface)',
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div
                    className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                    style={{
                      backgroundColor: 'color-mix(in srgb, var(--accent-sky) 16%, transparent)',
                      color: 'var(--accent-sky)',
                    }}
                  >
                    <Sparkles className="w-5 h-5" />
                  </div>
                  <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-[var(--bg-elevated)] text-[var(--accent-sky)]">
                    确定性世界线
                  </span>
                </div>
                <div>
                  <h3 className="text-base font-bold text-[var(--text-primary)]">种子码复现</h3>
                  <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                    输入或分享种子码，在同一位置与角色设定下复现相同的隐藏潜力分布、初始特性与青训邀约。
                  </p>
                </div>
              </button>
            </div>

            {/* Quick 3 Workspace */}
            {subMode === 'quick3' && (
              <div className="space-y-4 pt-2 border-t border-[var(--border-subtle)]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-[var(--text-primary)]">三位新星候选档案</h3>
                    <p className="text-xs text-[var(--text-muted)]">
                      球探仅提供模糊潜力档位与模板参考，点击任意卡片即可直接进入签约阶段。
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleLoadQuickThree(true)}
                    className="h-8 px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer hover:bg-[var(--bg-hover)]"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    换一批候选
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {quickCandidates.map((cand, idx) => {
                    const cp = cand.generatedProfile;
                    if (!cp) return null;
                    const originInfo = ORIGIN_DISPLAY[cp.origin];
                    const candRole = getRoleById(cand.roleId);
                    const topOffer = cp.academyOffers[0];
                    const offerClub = getSafeClub(topOffer?.clubId);
                    return (
                      <div
                        key={`${cand.seed}-${idx}`}
                        className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 flex flex-col justify-between gap-3 hover:border-[var(--accent-gold)] transition-colors min-w-0"
                      >
                        <div className="space-y-3 min-w-0">
                          <div className="flex items-start justify-between gap-2 min-w-0">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <ClubCrest
                                clubId={topOffer?.clubId ?? `q3_${idx}`}
                                clubName={topOffer?.clubName ?? 'FC'}
                                primaryColor={offerClub?.primaryColor}
                                secondaryColor={offerClub?.secondaryColor}
                                size={36}
                              />
                              <div className="min-w-0">
                                <div className="font-bold text-base text-[var(--text-primary)] truncate">
                                  {cand.name}
                                </div>
                                <div className="text-xs text-[var(--text-secondary)] truncate">
                                  {cand.position} · {candRole?.name ?? POSITION_META[cand.position].name}
                                </div>
                              </div>
                            </div>
                            <div className="text-right shrink-0">
                              <div className="text-[11px] text-[var(--text-muted)]">OVR</div>
                              <div className="font-display text-3xl font-black text-[var(--accent-gold)] leading-none">
                                {cp.ovr}
                              </div>
                            </div>
                          </div>

                          <div className="flex flex-wrap gap-1.5 text-[11px]">
                            <span className="px-2 py-0.5 rounded-full bg-[var(--bg-elevated)] text-[var(--text-primary)] font-medium">
                              {getSafeCountry(cand.nationality).name}
                            </span>
                            <span className="px-2 py-0.5 rounded-full bg-[var(--bg-elevated)] text-[var(--text-secondary)] font-medium">
                              {originInfo.label}
                            </span>
                            <span
                              className="px-2 py-0.5 rounded-full font-semibold"
                              style={{
                                color: 'var(--accent-emerald)',
                                backgroundColor: 'color-mix(in srgb, var(--accent-emerald) 12%, transparent)',
                              }}
                            >
                              {cp.scoutReport.perceivedPotentialLabel}
                            </span>
                          </div>

                          <p className="text-xs text-[var(--text-secondary)] leading-relaxed break-words">
                            风格模板：<strong className="text-[var(--text-primary)]">{cp.scoutReport.comparisonPlayer}</strong>
                          </p>

                          {cp.initialTraits.length > 0 && (
                            <div className="flex flex-wrap gap-1">
                              {cp.initialTraits.slice(0, 3).map((t) => {
                                const def = TRAITS_MAP[t.id];
                                return (
                                  <span
                                    key={t.id}
                                    className="px-2 py-0.5 rounded text-[11px] bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
                                  >
                                    {def?.name ?? t.id}
                                  </span>
                                );
                              })}
                            </div>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => handlePickQuickCandidate(cand)}
                          className="w-full h-9 rounded-xl font-bold text-xs cursor-pointer transition-opacity hover:opacity-90"
                          style={{
                            backgroundColor: 'var(--accent-gold)',
                            color: '#1b1404',
                          }}
                        >
                          选择此新星并查看邀约
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Seed Input Workspace */}
            {subMode === 'seed' && (
              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-3 min-w-0">
                <h3 className="text-sm font-bold text-[var(--text-primary)]">自定义种子码</h3>
                <p className="text-xs text-[var(--text-secondary)]">
                  相同种子码配合相同位置与战术角色，将稳定复现一致的球员初始属性与球探报告。
                </p>
                <div className="flex flex-wrap items-center gap-2 max-w-lg min-w-0">
                  <input
                    type="text"
                    value={customSeedInput}
                    onChange={(e) => setCustomSeedInput(e.target.value)}
                    placeholder="输入自定义种子字符串"
                    className="flex-1 min-w-[180px] h-10 px-3 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-sm font-mono text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-sky)]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const rnd = generateReadableSeed(Date.now() + Math.floor(Math.random() * 9999));
                      setCustomSeedInput(rnd);
                      updateCreationDraft({ seed: rnd });
                    }}
                    className="h-10 px-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    随机
                  </button>
                  <button
                    type="button"
                    onClick={handleApplyCustomSeed}
                    className="h-10 px-4 rounded-xl text-xs font-bold cursor-pointer"
                    style={{
                      backgroundColor: 'var(--accent-sky)',
                      color: '#07142b',
                    }}
                  >
                    锁定种子
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ================= STEP 3: Tactical Role Selection ================= */}
        {step === 3 && (
          <div className="space-y-5 animate-stage-in min-w-0">
            <div className="flex flex-wrap items-end justify-between gap-2 min-w-0">
              <div className="min-w-0">
                <h2 className="text-lg sm:text-xl font-extrabold text-[var(--text-primary)] break-words">
                  第三步：选择「{POSITION_META[creationDraft.position].name} ({creationDraft.position})」战术角色
                </h2>
                <p className="text-xs sm:text-sm text-[var(--text-secondary)] mt-0.5">
                  不同角色拥有独立的六维成长权重，决定你与未来主帅战术体系的契合度。
                </p>
              </div>
              <span className="text-xs text-[var(--text-muted)] shrink-0">
                当前选中：<strong className="text-[var(--accent-emerald)]">{activeRole?.name}</strong>
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {positionRoles.map((role) => {
                const active = role.id === activeRole?.id;
                const maxWeight = Math.max(...ATTR_KEYS.map((k) => role.attrWeights[k]), 1);
                return (
                  <button
                    key={role.id}
                    type="button"
                    onClick={() => updateCreationDraft({ roleId: role.id })}
                    className="text-left rounded-2xl border p-5 space-y-4 transition-all cursor-pointer min-w-0"
                    style={{
                      borderColor: active ? 'var(--accent-lime)' : 'var(--border-subtle)',
                      backgroundColor: active
                        ? 'color-mix(in srgb, var(--accent-emerald) 8%, var(--bg-surface))'
                        : 'var(--bg-surface)',
                    }}
                  >
                    <div className="flex items-start justify-between gap-3 min-w-0">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-baseline gap-2">
                          <h3 className="text-base font-bold text-[var(--text-primary)]">
                            {role.name}
                          </h3>
                          <span className="text-[11px] font-medium text-[var(--text-muted)]">
                            {role.englishName}
                          </span>
                        </div>
                        <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)] break-words">
                          {role.description}
                        </p>
                      </div>
                      {active && (
                        <CheckCircle2 className="w-5 h-5 shrink-0 text-[var(--accent-emerald)]" />
                      )}
                    </div>

                    {/* 6-dim weight bars */}
                    <div className="space-y-2 pt-3 border-t border-[var(--border-subtle)]">
                      <div className="text-[11px] uppercase tracking-wider text-[var(--text-muted)] font-semibold">
                        六维成长权重倾向
                      </div>
                      <div className="grid grid-cols-2 gap-x-4 gap-y-2">
                        {ATTR_KEYS.map((k) => {
                          const w = role.attrWeights[k];
                          const pct = Math.round((w / maxWeight) * 100);
                          return (
                            <div key={k} className="space-y-1 min-w-0">
                              <div className="flex items-center justify-between text-[11px] gap-1">
                                <span className="text-[var(--text-secondary)] truncate">{attrLabels[k]}</span>
                                <span className="font-display text-sm font-bold text-[var(--text-primary)] shrink-0">
                                  {w.toFixed(1)}
                                </span>
                              </div>
                              <div className="h-1.5 rounded-full bg-[var(--bg-elevated)] overflow-hidden">
                                <div
                                  className="h-full rounded-full transition-all"
                                  style={{
                                    width: `${pct}%`,
                                    backgroundColor: active
                                      ? 'var(--accent-lime)'
                                      : 'color-mix(in srgb, var(--accent-emerald) 65%, var(--text-muted))',
                                  }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* Preferred Tactical Styles */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] text-[var(--text-muted)] mr-0.5">适配体系：</span>
                      {role.preferredStyles.map((st) => (
                        <span
                          key={st}
                          className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
                        >
                          {TACTICAL_STYLE_LABELS[st]}
                        </span>
                      ))}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* ================= STEP 4: Sealed Scout Dossier & Club Signing Ceremony ================= */}
        {step === 4 && profile && (
          <div className="space-y-6 animate-stage-in min-w-0">
            {!dossierRevealed ? (
              <div className="max-w-xl mx-auto my-6 sm:my-10 glass-hud rounded-3xl p-6 sm:p-9 text-center space-y-5 min-w-0 overflow-hidden">
                <div
                  className="w-16 h-16 mx-auto rounded-2xl flex items-center justify-center border"
                  style={{
                    backgroundColor: 'color-mix(in srgb, var(--accent-gold) 14%, var(--bg-elevated))',
                    borderColor: 'color-mix(in srgb, var(--accent-gold) 45%, transparent)',
                    color: 'var(--accent-gold)',
                  }}
                >
                  <Lock className="w-7 h-7" />
                </div>

                <div className="space-y-1.5 min-w-0">
                  <div className="text-[11px] uppercase tracking-[0.22em] text-[var(--accent-gold)] font-bold">
                    CONFIDENTIAL · 机密球探档案
                  </div>
                  <div className="flex items-center justify-center gap-2 min-w-0">
                    <span className="font-display text-3xl font-black text-[var(--accent-lime)] shrink-0">
                      #{creationDraft.shirtNumber}
                    </span>
                    <h2 className="text-2xl font-extrabold text-[var(--text-primary)] break-words min-w-0">
                      {creationDraft.name}
                    </h2>
                  </div>
                  <p className="text-xs sm:text-sm text-[var(--text-secondary)]">
                    {currentCountry.name} · {creationDraft.position} · {activeRole?.name}
                  </p>
                </div>

                <p className="text-xs sm:text-sm leading-relaxed text-[var(--text-muted)] max-w-md mx-auto">
                  球探团队已完成实地观察，并带来 3 份不同发展平台的青训合同邀约。为保持拟真，报告绝不透露隐藏潜力数值，一切交由球场验证。
                </p>

                <button
                  type="button"
                  onClick={() => setDossierRevealed(true)}
                  className="cta-stadium h-11 px-8 rounded-xl font-bold text-sm inline-flex items-center gap-2 cursor-pointer"
                >
                  <Eye className="w-4 h-4" />
                  拆封球探档案
                </button>
              </div>
            ) : (
              <>
                {/* Top Broadcast Reroll Toolbar */}
                <div className="glass-hud rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs min-w-0">
                    <Sparkles className="w-4 h-4 text-[var(--accent-gold)] shrink-0" />
                    <span className="font-bold text-[var(--text-primary)]">球探档案已拆封</span>
                    <span className="px-2.5 py-0.5 rounded-full bg-[var(--bg-elevated)] text-[var(--text-secondary)] tabular-nums">
                      剩余重随：{creationDraft.rerollsRemaining} 次
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        ['talent', '重随天赋'],
                        ['origin', '重随出身'],
                        ['offers', '重随邀约'],
                        ['all', '全部重随'],
                      ] as const
                    ).map(([dim, label]) => (
                      <button
                        key={dim}
                        type="button"
                        disabled={creationDraft.rerollsRemaining <= 0}
                        onClick={() => handleReroll(dim)}
                        className="h-8 px-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1 cursor-pointer transition-colors"
                      >
                        <RefreshCw className="w-3 h-3" />
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Dossier Grid: PlayerCard + RadarChart + Fog-of-War Scout Report */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch min-w-0">
                  <div className="lg:col-span-4 space-y-4 min-w-0">
                    <PlayerCard
                      name={creationDraft.name}
                      nationality={creationDraft.nationality}
                      nationalityLabel={currentCountry.name}
                      position={creationDraft.position}
                      shirtNumber={creationDraft.shirtNumber}
                      age={debutAge}
                      ovr={profile.ovr}
                      preferredFoot={creationDraft.preferredFoot}
                      weakFoot={creationDraft.weakFoot}
                      roleName={activeRole?.name}
                      clubId={selectedOffer?.clubId}
                      clubName={selectedOffer?.clubName}
                      clubPrimaryColor={selectedClub?.primaryColor}
                      clubSecondaryColor={selectedClub?.secondaryColor}
                      leagueName={selectedOffer?.leagueName}
                      potentialLabel={profile.scoutReport.perceivedPotentialLabel}
                      potentialTier={profile.scoutReport.perceivedPotentialTier}
                      scoutAccuracy={profile.scoutReport.accuracyLevel}
                    />
                    <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 flex items-center justify-center overflow-hidden">
                      <RadarChart
                        attributes={profile.attributes}
                        position={creationDraft.position}
                        label="初始六维"
                        size={220}
                        showLegend={false}
                      />
                    </div>
                  </div>

                  <div className="lg:col-span-8 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 flex flex-col justify-between gap-5 min-w-0">
                    <div className="space-y-4 min-w-0">
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--border-subtle)]">
                        <div className="min-w-0">
                          <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--accent-emerald)]">
                            球探机密报告 · 信息迷雾模式
                          </div>
                          <h3 className="text-lg sm:text-xl font-extrabold text-[var(--text-primary)] mt-0.5 break-words">
                            {profile.scoutReport.perceivedPotentialLabel}
                          </h3>
                        </div>
                        <span className="px-2.5 py-1 rounded-full bg-[var(--bg-elevated)] text-xs font-medium text-[var(--text-secondary)] shrink-0">
                          准确度：{profile.scoutReport.accuracyLevel}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs pb-4 border-b border-[var(--border-subtle)]">
                        <div className="space-y-1 min-w-0">
                          <div className="text-[var(--text-muted)] font-medium">出身背景</div>
                          <div className="font-bold text-sm text-[var(--text-primary)]">
                            {ORIGIN_DISPLAY[profile.origin].label}
                          </div>
                          <p className="text-[var(--text-secondary)] leading-relaxed break-words">
                            {ORIGIN_DISPLAY[profile.origin].desc}
                          </p>
                        </div>
                        <div className="space-y-1 min-w-0 sm:border-l sm:border-[var(--border-subtle)] sm:pl-4">
                          <div className="text-[var(--text-muted)] font-medium">历史模板参考</div>
                          <div className="font-bold text-sm text-[var(--accent-gold)]">
                            {profile.scoutReport.comparisonPlayer}
                          </div>
                          <p className="text-[var(--text-secondary)] leading-relaxed break-words">
                            {profile.scoutReport.growthHint}
                          </p>
                        </div>
                      </div>

                      <div className="space-y-1.5 pb-4 border-b border-[var(--border-subtle)]">
                        <div className="text-xs font-semibold text-[var(--text-secondary)]">性格评估</div>
                        <p className="text-xs sm:text-sm leading-relaxed text-[var(--text-primary)] break-words">
                          {profile.scoutReport.personalitySummary}
                        </p>
                      </div>

                      {profile.scoutReport.scoutNotes.length > 0 && (
                        <div className="space-y-1.5 pb-4 border-b border-[var(--border-subtle)]">
                          <div className="text-xs font-semibold text-[var(--text-secondary)]">球探实地评语</div>
                          <ul className="space-y-1.5">
                            {profile.scoutReport.scoutNotes.map((note, idx) => (
                              <li
                                key={idx}
                                className="text-xs text-[var(--text-secondary)] flex items-start gap-2 min-w-0"
                              >
                                <span className="text-[var(--accent-emerald)] mt-0.5 shrink-0">•</span>
                                <span className="break-words">{note}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {/* Initial Traits */}
                      <div className="space-y-2">
                        <div className="text-xs font-semibold text-[var(--text-secondary)]">
                          初始特性（随比赛与事件可进化：熟练 → 招牌 → 化境）
                        </div>
                        {profile.initialTraits.length === 0 ? (
                          <div className="text-xs text-[var(--text-muted)]">
                            暂无显著初始特性，将在职业赛场逐步觉醒。
                          </div>
                        ) : (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            {profile.initialTraits.map((pt) => {
                              const def = TRAITS_MAP[pt.id];
                              const tint =
                                def?.category === 'positive'
                                  ? 'var(--accent-emerald)'
                                  : def?.category === 'negative'
                                    ? 'var(--accent-crimson)'
                                    : 'var(--accent-amber)';
                              return (
                                <div
                                  key={pt.id}
                                  className="rounded-xl border p-2.5 space-y-1 min-w-0"
                                  style={{
                                    borderColor: `color-mix(in srgb, ${tint} 32%, transparent)`,
                                    backgroundColor: `color-mix(in srgb, ${tint} 7%, var(--bg-elevated))`,
                                  }}
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-xs font-bold truncate" style={{ color: tint }}>
                                      {def?.name ?? pt.id}
                                    </span>
                                    <span className="text-[11px] px-1.5 py-0.5 rounded bg-[var(--bg-surface)] text-[var(--text-secondary)] shrink-0">
                                      熟练
                                    </span>
                                  </div>
                                  <p className="text-[11px] text-[var(--text-secondary)] leading-snug break-words">
                                    {def?.description}
                                  </p>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Optional Custom World Pack Selector */}
                    {customPacks.length > 0 && (
                      <div className="pt-3 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                          <Layers className="w-4 h-4 text-[var(--accent-sky)]" />
                          <span>世界数据包（可选）：</span>
                        </div>
                        <select
                          value={selectedPackId}
                          onChange={(e) => setSelectedPackId(e.target.value)}
                          className="h-9 px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-xs text-[var(--text-primary)] cursor-pointer max-w-full"
                        >
                          <option value="">默认官方完整数据库</option>
                          {customPacks.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.packName} (v{p.packVersion})
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                </div>

                {/* 3 Club Academy Offer Signing Ceremony Cards */}
                <section className="space-y-3 min-w-0" aria-label="青训签约邀约">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-base sm:text-lg font-extrabold text-[var(--text-primary)] flex items-center gap-2">
                      <Building2 className="w-4 h-4 text-[var(--accent-emerald)] shrink-0" />
                      签约仪式：选择你的首家俱乐部（三选一）
                    </h3>
                    <span className="text-xs text-[var(--text-muted)]">
                      披上哪一件战袍，将定义你职业生涯的起点
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    {profile.academyOffers.map((offer) => {
                      const active = offer.clubId === effectiveClubId;
                      const club = getSafeClub(offer.clubId);
                      const pColor = safeHexColor(club?.primaryColor, '#1e3a8a');
                      const sColor = safeHexColor(club?.secondaryColor, '#f4c868');
                      return (
                        <button
                          key={offer.clubId}
                          type="button"
                          onClick={() => setSelectedClubId(offer.clubId)}
                          className={`text-left rounded-2xl border p-4 flex flex-col justify-between gap-3.5 transition-all cursor-pointer min-w-0 overflow-hidden relative ${
                            active ? 'glass-hero' : 'bg-[var(--bg-surface)] hover:border-[var(--border-strong)]'
                          }`}
                          style={{
                            borderColor: active ? 'var(--accent-lime)' : 'var(--border-subtle)',
                            ...(active
                              ? ({
                                  '--club-glow-primary': pColor,
                                  '--club-glow-secondary': sColor,
                                } as React.CSSProperties)
                              : undefined),
                          }}
                        >
                          <div className="space-y-3 min-w-0 w-full">
                            {/* Top Tag & Selected State */}
                            <div className="flex items-center justify-between gap-2">
                              <span
                                className="px-2 py-0.5 rounded-full text-[11px] font-semibold truncate"
                                style={{
                                  color: active ? 'var(--accent-lime)' : 'var(--accent-gold)',
                                  backgroundColor: active
                                    ? 'color-mix(in srgb, var(--accent-lime) 14%, transparent)'
                                    : 'color-mix(in srgb, var(--accent-gold) 14%, transparent)',
                                }}
                              >
                                {offer.tag}
                              </span>
                              {active && (
                                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[var(--accent-lime)] shrink-0">
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  已选定
                                </span>
                              )}
                            </div>

                            {/* Real Club Crest + Personalized Club Kit Visual */}
                            <div className="flex items-center justify-between gap-2 py-1 min-w-0">
                              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                <ClubCrest
                                  clubId={offer.clubId}
                                  clubName={offer.clubName}
                                  primaryColor={club?.primaryColor}
                                  secondaryColor={club?.secondaryColor}
                                  size={44}
                                />
                                <div className="min-w-0">
                                  <h4 className="text-base font-extrabold text-[var(--text-primary)] leading-tight break-words">
                                    {offer.clubName}
                                  </h4>
                                  <div className="text-xs text-[var(--text-secondary)] truncate mt-0.5">
                                    {offer.leagueName}
                                  </div>
                                </div>
                              </div>
                              <KitVisual
                                clubId={offer.clubId}
                                clubName={offer.clubName}
                                playerName={creationDraft.name}
                                shirtNumber={creationDraft.shirtNumber}
                                primaryColor={club?.primaryColor}
                                secondaryColor={club?.secondaryColor}
                                size="sm"
                                className="w-[62px] h-[68px] sm:w-[70px] sm:h-[76px]"
                              />
                            </div>

                            <p className="text-xs leading-relaxed text-[var(--text-secondary)] break-words">
                              {offer.pitch}
                            </p>

                            {/* Clean Hairline Offer Terms */}
                            <div className="pt-2.5 border-t border-[var(--border-subtle)] grid grid-cols-2 gap-x-3 gap-y-2 text-[11px]">
                              <div>
                                <div className="text-[var(--text-muted)]">俱乐部声望</div>
                                <div className="font-display text-lg font-bold text-[var(--text-primary)] leading-tight">
                                  {offer.clubReputation}
                                </div>
                              </div>
                              <div>
                                <div className="text-[var(--text-muted)]">青训设施</div>
                                <div className="font-display text-lg font-bold text-[var(--accent-emerald)] leading-tight">
                                  {offer.youthFacility}
                                </div>
                              </div>
                              <div>
                                <div className="text-[var(--text-muted)]">税后周薪</div>
                                <div className="font-display text-base font-bold text-[var(--text-primary)] leading-tight">
                                  {formatMoney(offer.initialTerms.weeklyWageNet)}/周
                                </div>
                              </div>
                              <div>
                                <div className="text-[var(--text-muted)]">合同期限</div>
                                <div className="font-semibold text-[var(--text-primary)] leading-tight mt-0.5">
                                  {offer.initialTerms.years} 年 ·{' '}
                                  {SQUAD_STATUS_META[offer.initialTerms.squadStatus].label}
                                </div>
                              </div>
                            </div>
                          </div>

                          <div className="pt-2 border-t border-[var(--border-subtle)] text-[11px] text-[var(--text-muted)] w-full break-words">
                            发展路线：<span className="text-[var(--text-primary)] font-medium">{offer.expectedPath}</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </section>
              </>
            )}
          </div>
        )}
      </main>

      {/* Bottom Sticky Navigation Footer */}
      <footer className="sticky bottom-0 z-20 glass-hud border-x-0 border-b-0 rounded-none safe-bottom">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3 min-w-0">
          <button
            type="button"
            onClick={handleBack}
            className="h-10 px-3.5 sm:px-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs sm:text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] inline-flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            {step === 1 ? '取消建档' : '上一步'}
          </button>

          {step < 4 ? (
            <button
              type="button"
              onClick={handleNext}
              className="cta-stadium h-10 px-6 rounded-xl text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              {step === 3 ? '前往球探报告' : '下一步'}
              <ArrowRight className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              disabled={!dossierRevealed || !effectiveClubId || submitting}
              onClick={() => void handleConfirmCareer()}
              className={
                dossierRevealed && effectiveClubId && !submitting
                  ? 'cta-stadium h-10 px-5 sm:px-6 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center gap-2 cursor-pointer min-w-0 max-w-[68%] sm:max-w-none'
                  : 'h-10 px-5 sm:px-6 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center gap-2 bg-[var(--bg-elevated)] text-[var(--text-muted)] border border-[var(--border-subtle)] cursor-not-allowed min-w-0 max-w-[68%] sm:max-w-none'
              }
            >
              <UserCheck className="w-4 h-4 shrink-0" />
              <span className="truncate">
                {!dossierRevealed
                  ? '请先拆封球探档案'
                  : submitting
                    ? '正在签约...'
                    : `签约启程${selectedOffer ? ` · ${selectedOffer.clubName}` : ''}`}
              </span>
            </button>
          )}
        </div>
      </footer>
    </div>
  );
};

export default CreationWizard;
