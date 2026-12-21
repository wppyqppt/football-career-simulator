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
  Shield,
  Sparkles,
  Star,
  UserCheck,
  Wand2,
} from 'lucide-react';
import type {
  BackgroundOrigin,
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
import { TRAITS_MAP, getRoleById, getRolesByPosition } from '../../data/rolesAndTraits';
import { generateReadableSeed } from '../../engine/prng';
import { useGameStore } from '../../store/useGameStore';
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
  { id: 1, title: '身份与选位', desc: '姓名 · 国籍 · 球场定位' },
  { id: 2, title: '建档模式', desc: '深度球探 / 快速三选一' },
  { id: 3, title: '战术角色', desc: '细分模板与成长倾向' },
  { id: 4, title: '球探拆封', desc: '潜力报告与青训签约' },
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

  const currentCountry = COUNTRIES_MAP[safeNationality] ?? COUNTRIES[0];
  const positionRoles = useMemo(
    () => getRolesByPosition(safePosition),
    [safePosition],
  );
  const activeRole = useMemo(
    () => getRoleById(safeRoleId) ?? positionRoles[0],
    [safeRoleId, positionRoles],
  );
  const attrLabels = useMemo(
    () => getAttrLabels(safePosition),
    [safePosition],
  );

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
    <div className="min-h-screen pitch-bg flex flex-col">
      {/* Top Wizard Header */}
      <header className="sticky top-0 z-20 border-b border-[var(--border-subtle)] bg-[color-mix(in_srgb,var(--bg-canvas)_88%,transparent)] backdrop-blur-sm">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={handleBack}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            {step === 1 ? '返回标题页' : '上一步'}
          </button>

          <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)] tabular-nums">
            <span className="px-2 py-0.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] font-medium">
              {formatSeasonLabel(creationDraft.startYear)} 赛季
            </span>
            <span className="hidden sm:inline-block px-2 py-0.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] font-mono text-[var(--text-muted)]">
              种子：{creationDraft.seed}
            </span>
          </div>
        </div>

        {/* Step Indicator Bar */}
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
                  className="text-left group cursor-pointer"
                >
                  <div
                    className="h-1.5 rounded-full transition-colors mb-1.5"
                    style={{
                      backgroundColor: isCurrent
                        ? 'var(--accent-emerald)'
                        : isDone
                          ? 'color-mix(in srgb, var(--accent-emerald) 55%, transparent)'
                          : 'var(--bg-hover)',
                    }}
                  />
                  <div className="flex items-center gap-1.5">
                    <span
                      className="text-[11px] font-bold tabular-nums"
                      style={{
                        color: isCurrent
                          ? 'var(--accent-emerald)'
                          : isDone
                            ? 'var(--text-primary)'
                            : 'var(--text-muted)',
                      }}
                    >
                      0{s.id}
                    </span>
                    <span
                      className="text-xs font-semibold truncate"
                      style={{
                        color: isCurrent || isDone ? 'var(--text-primary)' : 'var(--text-muted)',
                      }}
                    >
                      {s.title}
                    </span>
                  </div>
                  <div className="hidden sm:block text-[10px] text-[var(--text-muted)] truncate">
                    {s.desc}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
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
                  className="inline-flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider"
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
                    className="rounded px-2 py-0.5 text-[10px] font-semibold shrink-0"
                    style={{
                      backgroundColor: 'color-mix(in srgb, var(--accent-emerald) 14%, transparent)',
                      color: 'var(--accent-emerald)',
                    }}
                  >
                    已预填：{COUNTRIES_MAP[activeRun2Challenge.suggestedNationality]?.name ?? activeRun2Challenge.suggestedNationality} ·{' '}
                    {POSITION_META[activeRun2Challenge.suggestedPosition]?.name ?? activeRun2Challenge.suggestedPosition}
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

        {/* ================= STEP 1: Identity & Pitch Position ================= */}
        {step === 1 && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-7 space-y-5">
              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-5">
                <div>
                  <h2 className="text-lg font-bold text-[var(--text-primary)]">第一步：塑造球员身份</h2>
                  <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                    国籍将影响欧盟劳工证资格、联赛边际税率及国家队舞台竞争强度。
                  </p>
                </div>

                {/* Name + Shirt Number */}
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                  <div className="sm:col-span-9 space-y-1.5">
                    <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                      球员姓名
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        maxLength={28}
                        value={creationDraft.name}
                        onChange={(e) => updateCreationDraft({ name: e.target.value })}
                        placeholder="输入姓名..."
                        className="flex-1 h-10 px-3 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-emerald)]"
                      />
                      <button
                        type="button"
                        onClick={randomizeDraftName}
                        className="h-10 px-3 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-xs font-semibold text-[var(--accent-emerald)] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                      >
                        <Dices className="w-4 h-4" />
                        随机姓名
                      </button>
                    </div>
                  </div>
                  <div className="sm:col-span-3 space-y-1.5">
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
                      className="w-full h-10 px-3 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-sm font-bold tabular-nums text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-emerald)]"
                    />
                  </div>
                </div>

                {/* Preferred Foot & Weak Foot */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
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
                    <div className="h-10 px-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] flex items-center justify-between">
                      <div className="flex items-center gap-1">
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
                      <span className="text-xs font-semibold text-[var(--text-secondary)] tabular-nums">
                        {creationDraft.weakFoot === 5
                          ? '双足怪'
                          : creationDraft.weakFoot >= 4
                            ? '均衡熟练'
                            : creationDraft.weakFoot === 3
                              ? '尚可一用'
                              : '单脚倾向'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Nationality Selector */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-semibold text-[var(--text-secondary)]">
                      国籍（43 个足球国度）
                    </label>
                    <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                      已选：{currentCountry.name}
                    </span>
                  </div>

                  {/* Active Country Quick Stats */}
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-sm text-[var(--text-primary)]">
                        {currentCountry.name}
                      </span>
                      <span className="text-[var(--text-muted)]">({currentCountry.englishName})</span>
                      <span
                        className="px-1.5 py-0.5 rounded text-[10px] font-semibold"
                        style={{
                          color: currentCountry.isEU ? 'var(--accent-emerald)' : 'var(--text-secondary)',
                          backgroundColor: currentCountry.isEU
                            ? 'color-mix(in srgb, var(--accent-emerald) 14%, transparent)'
                            : 'var(--bg-surface)',
                        }}
                      >
                        {currentCountry.isEU ? '欧盟身份（无名额限制）' : '非欧盟'}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 tabular-nums text-[var(--text-secondary)]">
                      <span>
                        参考税率{' '}
                        <strong className="text-[var(--text-primary)]">
                          {Math.round(currentCountry.taxRate * 100)}%
                        </strong>
                      </span>
                      <span>
                        国家队实力{' '}
                        <strong className="text-[var(--accent-gold)]">
                          {currentCountry.nationalTeamStrength}
                        </strong>
                      </span>
                      <span>{CONFEDERATION_LABELS[currentCountry.confederation]}</span>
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
                          className="rounded-lg border px-2.5 py-2 text-left transition-colors cursor-pointer"
                          style={{
                            borderColor: active ? 'var(--accent-emerald)' : 'var(--border-subtle)',
                            backgroundColor: active
                              ? 'color-mix(in srgb, var(--accent-emerald) 14%, transparent)'
                              : 'var(--bg-elevated)',
                          }}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span
                              className="text-xs font-semibold truncate"
                              style={{ color: active ? 'var(--accent-emerald)' : 'var(--text-primary)' }}
                            >
                              {c.name}
                            </span>
                            <span className="text-[10px] font-mono text-[var(--text-muted)]">
                              {c.code}
                            </span>
                          </div>
                          <div className="mt-0.5 flex items-center justify-between text-[10px] text-[var(--text-muted)] tabular-nums">
                            <span>{c.isEU ? 'EU' : '非EU'} · 税{Math.round(c.taxRate * 100)}%</span>
                            <span>强{c.nationalTeamStrength}</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>

            {/* Right: PitchSelector */}
            <div className="lg:col-span-5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-3">
              <div>
                <h3 className="text-base font-bold text-[var(--text-primary)]">场上主打位置</h3>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                  点击战术球场圆点切换 12 个标准位置，决定你的核心成长权重与候选战术角色。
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
          <div className="space-y-6">
            <div>
              <h2 className="text-lg font-bold text-[var(--text-primary)]">第二步：选择建档方式</h2>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                你可以稳扎稳打进行球探重随，也可以直接从三位差异化青训天才中择一启程。
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {/* Deep Scout */}
              <button
                type="button"
                onClick={() => setSubMode('deep')}
                className="text-left rounded-2xl border p-5 space-y-3 transition-all cursor-pointer"
                style={{
                  borderColor: subMode === 'deep' ? 'var(--accent-emerald)' : 'var(--border-subtle)',
                  backgroundColor:
                    subMode === 'deep'
                      ? 'color-mix(in srgb, var(--accent-emerald) 10%, var(--bg-surface))'
                      : 'var(--bg-surface)',
                }}
              >
                <div className="flex items-center justify-between">
                  <div
                    className="w-9 h-9 rounded-xl flex items-center justify-center"
                    style={{
                      backgroundColor: 'color-mix(in srgb, var(--accent-emerald) 16%, transparent)',
                      color: 'var(--accent-emerald)',
                    }}
                  >
                    <FileSearch className="w-5 h-5" />
                  </div>
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-[var(--bg-elevated)] text-[var(--accent-emerald)] tabular-nums">
                    重随预算：{creationDraft.rerollsRemaining} 次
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
                className="text-left rounded-2xl border p-5 space-y-3 transition-all cursor-pointer"
                style={{
                  borderColor: subMode === 'quick3' ? 'var(--accent-gold)' : 'var(--border-subtle)',
                  backgroundColor:
                    subMode === 'quick3'
                      ? 'color-mix(in srgb, var(--accent-gold) 10%, var(--bg-surface))'
                      : 'var(--bg-surface)',
                }}
              >
                <div className="flex items-center justify-between">
                  <div
                    className="w-9 h-9 rounded-xl flex items-center justify-center"
                    style={{
                      backgroundColor: 'color-mix(in srgb, var(--accent-gold) 16%, transparent)',
                      color: 'var(--accent-gold)',
                    }}
                  >
                    <Wand2 className="w-5 h-5" />
                  </div>
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-[var(--bg-elevated)] text-[var(--accent-gold)]">
                    一键直达 Step 4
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
                className="text-left rounded-2xl border p-5 space-y-3 transition-all cursor-pointer"
                style={{
                  borderColor: subMode === 'seed' ? 'var(--accent-amber)' : 'var(--border-subtle)',
                  backgroundColor:
                    subMode === 'seed'
                      ? 'color-mix(in srgb, var(--accent-amber) 10%, var(--bg-surface))'
                      : 'var(--bg-surface)',
                }}
              >
                <div className="flex items-center justify-between">
                  <div
                    className="w-9 h-9 rounded-xl flex items-center justify-center"
                    style={{
                      backgroundColor: 'color-mix(in srgb, var(--accent-amber) 16%, transparent)',
                      color: 'var(--accent-amber)',
                    }}
                  >
                    <Sparkles className="w-5 h-5" />
                  </div>
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-[var(--bg-elevated)] text-[var(--accent-amber)]">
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

            {/* Submode expanded workspace */}
            {subMode === 'quick3' && (
              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-4">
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
                    className="h-8 px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer hover:bg-[var(--bg-hover)]"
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
                    return (
                      <div
                        key={`${cand.seed}-${idx}`}
                        className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4 flex flex-col justify-between gap-3 hover:border-[var(--accent-gold)] transition-colors"
                      >
                        <div className="space-y-2.5">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="font-bold text-base text-[var(--text-primary)]">
                                {cand.name}
                              </div>
                              <div className="text-xs text-[var(--text-secondary)]">
                                {cand.position} · {candRole?.name ?? POSITION_META[cand.position].name} ·{' '}
                                {COUNTRIES_MAP[cand.nationality]?.name ?? cand.nationality}
                              </div>
                            </div>
                            <div className="text-right tabular-nums">
                              <div className="text-[10px] text-[var(--text-muted)]">初始OVR</div>
                              <div className="text-xl font-extrabold text-[var(--accent-gold)] leading-none">
                                {cp.ovr}
                              </div>
                            </div>
                          </div>

                          <div className="flex flex-wrap gap-1.5 text-[11px]">
                            <span className="px-2 py-0.5 rounded bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium">
                              {originInfo.label}
                            </span>
                            <span
                              className="px-2 py-0.5 rounded font-semibold"
                              style={{
                                color: 'var(--accent-emerald)',
                                backgroundColor: 'color-mix(in srgb, var(--accent-emerald) 12%, transparent)',
                              }}
                            >
                              {cp.scoutReport.perceivedPotentialLabel}
                            </span>
                          </div>

                          <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                            风格模板：<strong className="text-[var(--text-primary)]">{cp.scoutReport.comparisonPlayer}</strong>
                          </p>

                          <div className="flex flex-wrap gap-1">
                            {cp.initialTraits.slice(0, 3).map((t) => {
                              const def = TRAITS_MAP[t.id];
                              return (
                                <span
                                  key={t.id}
                                  className="px-1.5 py-0.5 rounded text-[10px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]"
                                >
                                  {def?.name ?? t.id}
                                </span>
                              );
                            })}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => handlePickQuickCandidate(cand)}
                          className="w-full h-9 rounded-lg font-semibold text-xs cursor-pointer transition-opacity hover:opacity-90"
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

            {subMode === 'seed' && (
              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-3">
                <h3 className="text-sm font-bold text-[var(--text-primary)]">自定义种子码</h3>
                <p className="text-xs text-[var(--text-secondary)]">
                  相同种子码配合相同位置与战术角色，将稳定复现一致的球员初始属性与球探报告。
                </p>
                <div className="flex flex-wrap items-center gap-2 max-w-lg">
                  <input
                    type="text"
                    value={customSeedInput}
                    onChange={(e) => setCustomSeedInput(e.target.value)}
                    placeholder="输入自定义种子字符串"
                    className="flex-1 min-w-[200px] h-10 px-3 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-sm font-mono text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-amber)]"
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
                    className="h-10 px-4 rounded-xl text-xs font-semibold cursor-pointer"
                    style={{
                      backgroundColor: 'var(--accent-amber)',
                      color: '#1b1203',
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
          <div className="space-y-5">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <h2 className="text-lg font-bold text-[var(--text-primary)]">
                  第三步：选择「{POSITION_META[creationDraft.position].name} ({creationDraft.position})」战术角色
                </h2>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                  不同角色拥有独立的六维成长权重，且决定你与未来主帅战术体系的契合度。
                </p>
              </div>
              <span className="text-xs text-[var(--text-muted)]">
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
                    className="text-left rounded-2xl border p-5 space-y-4 transition-all cursor-pointer"
                    style={{
                      borderColor: active ? 'var(--accent-emerald)' : 'var(--border-subtle)',
                      backgroundColor: active
                        ? 'color-mix(in srgb, var(--accent-emerald) 9%, var(--bg-surface))'
                        : 'var(--bg-surface)',
                    }}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="text-base font-bold text-[var(--text-primary)]">
                            {role.name}
                          </h3>
                          <span className="text-[11px] font-medium text-[var(--text-muted)]">
                            {role.englishName}
                          </span>
                        </div>
                        <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                          {role.description}
                        </p>
                      </div>
                      {active && (
                        <CheckCircle2 className="w-5 h-5 shrink-0 text-[var(--accent-emerald)]" />
                      )}
                    </div>

                    {/* 6-dim weight bars */}
                    <div className="space-y-2 pt-2 border-t border-[var(--border-subtle)]">
                      <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)] font-semibold">
                        六维成长权重倾向
                      </div>
                      <div className="grid grid-cols-2 gap-x-4 gap-y-2">
                        {ATTR_KEYS.map((k) => {
                          const w = role.attrWeights[k];
                          const pct = Math.round((w / maxWeight) * 100);
                          return (
                            <div key={k} className="space-y-1">
                              <div className="flex items-center justify-between text-[11px]">
                                <span className="text-[var(--text-secondary)]">{attrLabels[k]}</span>
                                <span className="tabular-nums font-semibold text-[var(--text-primary)]">
                                  {w.toFixed(1)}
                                </span>
                              </div>
                              <div className="h-1.5 rounded-full bg-[var(--bg-elevated)] overflow-hidden">
                                <div
                                  className="h-full rounded-full transition-all"
                                  style={{
                                    width: `${pct}%`,
                                    backgroundColor: active
                                      ? 'var(--accent-emerald)'
                                      : 'color-mix(in srgb, var(--accent-emerald) 60%, var(--text-muted))',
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
                      <span className="text-[10px] text-[var(--text-muted)] mr-1">适配主帅体系：</span>
                      {role.preferredStyles.map((st) => (
                        <span
                          key={st}
                          className="px-2 py-0.5 rounded-md text-[10px] font-medium border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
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

        {/* ================= STEP 4: Unseal Scout Dossier & Choose Club ================= */}
        {step === 4 && profile && (
          <div className="space-y-6">
            {!dossierRevealed ? (
              <div className="max-w-xl mx-auto my-8 rounded-2xl border border-[var(--accent-gold)]/50 bg-[var(--bg-surface)] p-8 text-center space-y-5 shadow-lg">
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
                <div className="space-y-1.5">
                  <div className="text-xs uppercase tracking-[0.2em] text-[var(--accent-gold)] font-semibold">
                    CONFIDENTIAL · 机密球探档案
                  </div>
                  <h2 className="text-2xl font-extrabold text-[var(--text-primary)]">
                    {creationDraft.name}
                  </h2>
                  <p className="text-xs text-[var(--text-secondary)]">
                    {currentCountry.name} · {creationDraft.position} · {activeRole?.name} · #{creationDraft.shirtNumber}
                  </p>
                </div>
                <p className="text-xs leading-relaxed text-[var(--text-muted)]">
                  球探团队已完成初步观察，并收集到 3 份来自不同发展平台的青训邀约。为保证拟真体验，报告中绝不展示隐藏潜力数值，一切由真实球场表现验证。
                </p>
                <button
                  type="button"
                  onClick={() => setDossierRevealed(true)}
                  className="h-11 px-7 rounded-xl font-bold text-sm inline-flex items-center gap-2 cursor-pointer transition-transform hover:scale-[1.02]"
                  style={{
                    backgroundColor: 'var(--accent-gold)',
                    color: '#1b1404',
                  }}
                >
                  <Eye className="w-4 h-4" />
                  拆封球探档案
                </button>
              </div>
            ) : (
              <>
                {/* Top Reroll Toolbar */}
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3">
                  <div className="flex items-center gap-2 text-xs">
                    <Sparkles className="w-4 h-4 text-[var(--accent-gold)]" />
                    <span className="font-semibold text-[var(--text-primary)]">球探档案已拆封</span>
                    <span className="px-2 py-0.5 rounded-full bg-[var(--bg-elevated)] text-[var(--text-secondary)] tabular-nums">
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
                        className="h-8 px-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1 cursor-pointer"
                      >
                        <RefreshCw className="w-3 h-3" />
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Dossier Grid: PlayerCard + RadarChart + Fog-of-War Scout Report */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
                  <div className="lg:col-span-4 space-y-4">
                    <PlayerCard
                      name={creationDraft.name}
                      nationality={creationDraft.nationality}
                      nationalityLabel={currentCountry.name}
                      position={creationDraft.position}
                      shirtNumber={creationDraft.shirtNumber}
                      age={selectedOffer ? profile.origin === 'college_late_bloomer' ? 20 : profile.origin === 'grassroots_trial' ? 18 : 17 : 17}
                      ovr={profile.ovr}
                      preferredFoot={creationDraft.preferredFoot}
                      weakFoot={creationDraft.weakFoot}
                      roleName={activeRole?.name}
                      clubName={selectedOffer?.clubName}
                      leagueName={selectedOffer?.leagueName}
                      potentialLabel={profile.scoutReport.perceivedPotentialLabel}
                      potentialTier={profile.scoutReport.perceivedPotentialTier}
                      scoutAccuracy={profile.scoutReport.accuracyLevel}
                    />
                    <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 flex items-center justify-center">
                      <RadarChart
                        attributes={profile.attributes}
                        position={creationDraft.position}
                        label="初始六维"
                        size={220}
                        showLegend={false}
                      />
                    </div>
                  </div>

                  <div className="lg:col-span-8 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 flex flex-col justify-between gap-5">
                    <div className="space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--border-subtle)]">
                        <div>
                          <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--accent-emerald)]">
                            球探机密报告 · 信息迷雾模式
                          </div>
                          <h3 className="text-lg font-bold text-[var(--text-primary)] mt-0.5">
                            {profile.scoutReport.perceivedPotentialLabel}
                          </h3>
                        </div>
                        <span className="px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-xs font-medium text-[var(--text-secondary)]">
                          准确度：{profile.scoutReport.accuracyLevel}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 space-y-1">
                          <div className="text-[var(--text-muted)]">出身背景</div>
                          <div className="font-bold text-sm text-[var(--text-primary)]">
                            {ORIGIN_DISPLAY[profile.origin].label}
                          </div>
                          <p className="text-[var(--text-secondary)] leading-relaxed">
                            {ORIGIN_DISPLAY[profile.origin].desc}
                          </p>
                        </div>
                        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 space-y-1">
                          <div className="text-[var(--text-muted)]">历史模板参考</div>
                          <div className="font-bold text-sm text-[var(--accent-gold)]">
                            {profile.scoutReport.comparisonPlayer}
                          </div>
                          <p className="text-[var(--text-secondary)] leading-relaxed">
                            {profile.scoutReport.growthHint}
                          </p>
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <div className="text-xs font-semibold text-[var(--text-secondary)]">性格评估</div>
                        <p className="text-xs leading-relaxed text-[var(--text-primary)] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3">
                          {profile.scoutReport.personalitySummary}
                        </p>
                      </div>

                      {profile.scoutReport.scoutNotes.length > 0 && (
                        <div className="space-y-1.5">
                          <div className="text-xs font-semibold text-[var(--text-secondary)]">球探实地评语</div>
                          <ul className="space-y-1.5">
                            {profile.scoutReport.scoutNotes.map((note, idx) => (
                              <li
                                key={idx}
                                className="text-xs text-[var(--text-secondary)] flex items-start gap-2"
                              >
                                <span className="text-[var(--accent-emerald)] mt-0.5">•</span>
                                <span>{note}</span>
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
                          <div className="text-xs text-[var(--text-muted)]">暂无显著初始特性，将在职业赛场逐步觉醒。</div>
                        ) : (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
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
                                  className="rounded-xl border p-2.5 space-y-1"
                                  style={{
                                    borderColor: `color-mix(in srgb, ${tint} 35%, transparent)`,
                                    backgroundColor: `color-mix(in srgb, ${tint} 8%, var(--bg-elevated))`,
                                  }}
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-xs font-bold" style={{ color: tint }}>
                                      {def?.name ?? pt.id}
                                    </span>
                                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--bg-surface)] text-[var(--text-secondary)]">
                                      熟练
                                    </span>
                                  </div>
                                  <p className="text-[11px] text-[var(--text-secondary)] leading-snug">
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
                          className="h-9 px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-xs text-[var(--text-primary)] cursor-pointer"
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

                {/* 3 Club Academy Offer Comparison Cards */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-base font-bold text-[var(--text-primary)] flex items-center gap-2">
                      <Building2 className="w-4 h-4 text-[var(--accent-emerald)]" />
                      选择签约青训俱乐部（三选一）
                    </h3>
                    <span className="text-xs text-[var(--text-muted)]">
                      权衡豪门平台、青训设施与一线队出场机会
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    {profile.academyOffers.map((offer) => {
                      const active = offer.clubId === effectiveClubId;
                      return (
                        <button
                          key={offer.clubId}
                          type="button"
                          onClick={() => setSelectedClubId(offer.clubId)}
                          className="text-left rounded-2xl border p-4 flex flex-col justify-between gap-3 transition-all cursor-pointer"
                          style={{
                            borderColor: active ? 'var(--accent-emerald)' : 'var(--border-subtle)',
                            backgroundColor: active
                              ? 'color-mix(in srgb, var(--accent-emerald) 10%, var(--bg-surface))'
                              : 'var(--bg-surface)',
                          }}
                        >
                          <div className="space-y-2.5">
                            <div className="flex items-center justify-between gap-2">
                              <span
                                className="px-2 py-0.5 rounded-md text-[10px] font-semibold"
                                style={{
                                  color: active ? 'var(--accent-emerald)' : 'var(--accent-gold)',
                                  backgroundColor: active
                                    ? 'color-mix(in srgb, var(--accent-emerald) 16%, transparent)'
                                    : 'color-mix(in srgb, var(--accent-gold) 14%, transparent)',
                                }}
                              >
                                {offer.tag}
                              </span>
                              {active ? (
                                <CheckCircle2 className="w-4 h-4 text-[var(--accent-emerald)] shrink-0" />
                              ) : (
                                <Shield className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                              )}
                            </div>

                            <div>
                              <h4 className="text-base font-bold text-[var(--text-primary)]">
                                {offer.clubName}
                              </h4>
                              <div className="text-xs text-[var(--text-secondary)]">
                                {offer.leagueName}
                              </div>
                            </div>

                            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                              {offer.pitch}
                            </p>

                            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5 grid grid-cols-2 gap-2 text-[11px] tabular-nums">
                              <div>
                                <div className="text-[var(--text-muted)]">俱乐部声望</div>
                                <div className="font-bold text-[var(--text-primary)]">{offer.clubReputation}</div>
                              </div>
                              <div>
                                <div className="text-[var(--text-muted)]">青训设施</div>
                                <div className="font-bold text-[var(--accent-emerald)]">{offer.youthFacility}</div>
                              </div>
                              <div>
                                <div className="text-[var(--text-muted)]">税后周薪</div>
                                <div className="font-bold text-[var(--text-primary)]">
                                  {formatMoney(offer.initialTerms.weeklyWageNet)}/周
                                </div>
                              </div>
                              <div>
                                <div className="text-[var(--text-muted)]">合同年限</div>
                                <div className="font-bold text-[var(--text-primary)]">
                                  {offer.initialTerms.years} 年 ·{' '}
                                  {SQUAD_STATUS_META[offer.initialTerms.squadStatus].label}
                                </div>
                              </div>
                            </div>
                          </div>

                          <div className="pt-2 border-t border-[var(--border-subtle)] text-[11px] text-[var(--text-muted)]">
                            发展路线：<span className="text-[var(--text-primary)] font-medium">{offer.expectedPath}</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            )}
          </div>
        )}
      </main>

      {/* Bottom Sticky Navigation Footer */}
      <footer className="sticky bottom-0 z-20 border-t border-[var(--border-subtle)] bg-[color-mix(in_srgb,var(--bg-canvas)_92%,transparent)] backdrop-blur-sm">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={handleBack}
            className="h-10 px-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            {step === 1 ? '取消建档' : '上一步'}
          </button>

          {step < 4 ? (
            <button
              type="button"
              onClick={handleNext}
              className="h-10 px-6 rounded-xl text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer transition-opacity hover:opacity-90"
              style={{
                backgroundColor: 'var(--accent-emerald)',
                color: '#062016',
              }}
            >
              {step === 3 ? '前往球探报告' : '下一步'}
              <ArrowRight className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              disabled={!dossierRevealed || !effectiveClubId || submitting}
              onClick={() => void handleConfirmCareer()}
              className="h-10 px-6 rounded-xl text-sm font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed transition-opacity hover:opacity-90"
              style={{
                backgroundColor: 'var(--accent-emerald)',
                color: '#062016',
              }}
            >
              <UserCheck className="w-4 h-4" />
              {!dossierRevealed
                ? '请先拆封球探档案'
                : submitting
                  ? '正在签约...'
                  : `签约启程${selectedOffer ? ` · ${selectedOffer.clubName}` : ''}`}
            </button>
          )}
        </div>
      </footer>
    </div>
  );
};

export default CreationWizard;
