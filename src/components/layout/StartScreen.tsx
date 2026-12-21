import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  BookOpen,
  Calendar,
  Compass,
  Database,
  Download,
  FileJson,
  History,
  Layers,
  Moon,
  Play,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Sun,
  Trash2,
  Trophy,
  Upload,
  X,
} from 'lucide-react';
import type { GameMode, HallOfFameEntry, SaveSlotSummary } from '../../engine/types';
import {
  POSITION_META,
  formatSeasonLabel,
  weekToCalendarLabel,
} from '../../engine/constants';
import { ERA_SNAPSHOTS, getEraSnapshot } from '../../data/eraSnapshots';
import { COUNTRIES_MAP } from '../../data/countries';
import { safeGet } from '../../engine/safeLookup';
import { sanitizeDisplayInt, sanitizeOptionalDisplayText } from '../../engine/careerMuseum';
import { generateReadableSeed } from '../../engine/prng';
import { validateCustomWorldPack, type WorldPackValidationResult } from '../../data/schema/worldSchema';
import { useGameStore } from '../../store/useGameStore';

const MODE_LABELS: Record<GameMode, { label: string; color: string }> = {
  modern: { label: '现代生涯', color: 'var(--accent-emerald)' },
  historical: { label: '历史时代', color: 'var(--accent-gold)' },
  tutorial: { label: '引导教学', color: 'var(--accent-sky)' },
  seed: { label: '种子挑战', color: 'var(--accent-amber)' },
};

function formatRelativeTime(ts: number): string {
  const diff = Date.now() - ts;
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return '刚刚';
  if (mins < 60) return `${mins} 分钟前`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} 小时前`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days} 天前`;
  return new Date(ts).toLocaleDateString('zh-CN');
}

function getTierAccent(tier: HallOfFameEntry['legacyTier']): string {
  if (tier === '足坛传奇') return 'var(--accent-gold)';
  if (tier === '一代宗师') return 'var(--accent-emerald)';
  if (tier === '顶级名宿') return 'var(--accent-sky)';
  if (tier === '联赛名将') return 'var(--accent-amber)';
  return 'var(--text-secondary)';
}

export interface StartScreenProps {
  initialDrawerTab?: 'saves' | 'hof' | 'packs';
}

export const StartScreen: React.FC<StartScreenProps> = ({ initialDrawerTab = 'saves' }) => {
  const {
    theme,
    setTheme,
    saveSlots,
    hallOfFame,
    customPacks,
    storagePersistent,
    lastSaveError,
    startCreationDraft,
    loadSave,
    deleteSave,
    importSaveJson,
    importCustomPackJson,
    removeCustomPack,
  } = useGameStore();

  const [selectedEraYear, setSelectedEraYear] = useState<number>(2015);
  const [seedInput, setSeedInput] = useState<string>(() => generateReadableSeed());
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [drawerTab, setDrawerTab] = useState<'saves' | 'hof' | 'packs'>(initialDrawerTab);

  // Save import modal
  const [showSaveImport, setShowSaveImport] = useState(false);
  const [saveJsonText, setSaveJsonText] = useState('');
  const [saveImportAsCopy, setSaveImportAsCopy] = useState(false);
  const [saveImportFeedback, setSaveImportFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const saveFileInputRef = useRef<HTMLInputElement | null>(null);
  const importModalCloseRef = useRef<HTMLButtonElement | null>(null);
  const prevImportFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!showSaveImport) return;
    prevImportFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const raf = window.requestAnimationFrame(() => {
      importModalCloseRef.current?.focus();
    });
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setShowSaveImport(false);
        setSaveImportFeedback(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKeyDown);
      const prev = prevImportFocusRef.current;
      prevImportFocusRef.current = null;
      if (prev && prev.isConnected) {
        prev.focus();
      }
    };
  }, [showSaveImport]);

  // Custom pack import state
  const [packJsonText, setPackJsonText] = useState('');
  const [packValidation, setPackValidation] = useState<WorldPackValidationResult | null>(null);
  const [packImportStatus, setPackImportStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const packFileInputRef = useRef<HTMLInputElement | null>(null);

  const activeEra = useMemo(() => getEraSnapshot(selectedEraYear), [selectedEraYear]);
  const isLight = theme === 'light';

  const handleToggleTheme = () => {
    setTheme(isLight ? 'dark' : 'light');
  };

  const handleStartMode = (mode: GameMode) => {
    if (mode === 'historical') {
      startCreationDraft('historical', selectedEraYear);
    } else if (mode === 'seed') {
      const cleaned = seedInput.trim() || generateReadableSeed();
      startCreationDraft('seed', 2025, cleaned);
    } else if (mode === 'tutorial') {
      startCreationDraft('tutorial', 2025);
    } else {
      startCreationDraft('modern', 2025);
    }
  };

  const handleSaveFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const res = await importSaveJson(text, { asCopy: saveImportAsCopy });
      setSaveImportFeedback({ ok: res.ok, text: res.message });
      if (res.ok) {
        setShowSaveImport(false);
        setSaveJsonText('');
      }
    } catch {
      setSaveImportFeedback({ ok: false, text: '读取存档文件失败，请确认文件为有效 JSON。' });
    } finally {
      e.target.value = '';
    }
  };

  const handleSaveTextImport = async () => {
    if (!saveJsonText.trim()) {
      setSaveImportFeedback({ ok: false, text: '请先粘贴 JSON 存档内容或选择文件。' });
      return;
    }
    const res = await importSaveJson(saveJsonText.trim(), { asCopy: saveImportAsCopy });
    setSaveImportFeedback({ ok: res.ok, text: res.message });
    if (res.ok) {
      setShowSaveImport(false);
      setSaveJsonText('');
    }
  };

  const validateAndMaybeImportPack = async (rawText: string, commit: boolean) => {
    setPackImportStatus(null);
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawText);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'JSON 解析失败';
      setPackValidation({
        valid: false,
        errors: [`JSON 语法错误：${msg}`],
        warnings: [],
        pack: null,
      });
      return;
    }

    const result = validateCustomWorldPack(parsed);
    setPackValidation(result);
    if (commit && result.valid && result.pack) {
      const res = await importCustomPackJson(JSON.stringify(result.pack));
      setPackImportStatus({ ok: res.ok, text: res.message });
      if (res.ok) {
        setPackJsonText('');
      }
    }
  };

  const handlePackFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      setPackJsonText(text);
      await validateAndMaybeImportPack(text, false);
    } catch {
      setPackValidation({
        valid: false,
        errors: ['无法读取所选数据包文件。'],
        warnings: [],
        pack: null,
      });
    } finally {
      e.target.value = '';
    }
  };

  const handleExportSamplePack = () => {
    const sample = {
      packName: '示例补丁包 · 黄金时代',
      packVersion: '1.0.0',
      author: '社区玩家',
      description: '可修改俱乐部声望、名称或新增主帅与联赛。',
      clubs: [
        {
          id: 'ars',
          name: '阿森纳（示例强化）',
          reputation: 92,
          youthFacility: 94,
        },
      ],
    };
    const blob = new Blob([JSON.stringify(sample, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'pitchside_world_pack_template.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const renderSlotCard = (slot: SaveSlotSummary) => {
    const modeMeta = safeGet(MODE_LABELS, slot.mode) ?? MODE_LABELS.modern;
    const countryName =
      safeGet(COUNTRIES_MAP, slot.nationality)?.name ??
      sanitizeOptionalDisplayText(slot.nationality) ??
      '未知';
    const safePlayerName = sanitizeOptionalDisplayText(slot.playerName) ?? '无名球员';
    const safeClubName = sanitizeOptionalDisplayText(slot.clubName) ?? '自由球员';
    const safePosition = sanitizeOptionalDisplayText(slot.position) ?? 'ST';
    const safePosName = safeGet(POSITION_META, safePosition)?.name ?? safePosition;
    const safeAge = sanitizeDisplayInt(slot.age, 18, 14, 99);
    const safeOvr = sanitizeDisplayInt(slot.ovr, 60, 1, 99);
    const safeSeason = sanitizeDisplayInt(slot.season, 2025, 1950, 9999);
    const safeWeek = sanitizeDisplayInt(slot.week, 1, 1, 52);
    const safeSeed = sanitizeOptionalDisplayText(slot.seed) ?? '—';
    const isDeleting = confirmDeleteId === slot.saveId;

    return (
      <div
        key={slot.saveId}
        className="group rounded-xl border p-3.5 transition-all hover:border-[var(--border-strong)]"
        style={{
          backgroundColor: 'var(--bg-elevated)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="flex items-start justify-between gap-3">
          <button
            type="button"
            onClick={() => void loadSave(slot.saveId)}
            className="flex-1 min-w-0 text-left cursor-pointer"
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-[15px] text-[var(--text-primary)] truncate">
                {safePlayerName}
              </span>
              <span
                className="px-1.5 py-0.5 rounded text-[11px] font-semibold tabular-nums"
                style={{
                  color: 'var(--accent-emerald)',
                  backgroundColor: 'color-mix(in srgb, var(--accent-emerald) 12%, transparent)',
                }}
              >
                {safePosition} · {safePosName}
              </span>
              <span
                className="px-1.5 py-0.5 rounded text-[10px] font-medium"
                style={{
                  color: modeMeta.color,
                  backgroundColor: `color-mix(in srgb, ${modeMeta.color} 12%, transparent)`,
                }}
              >
                {modeMeta.label}
              </span>
              {slot.retired && (
                <span
                  className="px-1.5 py-0.5 rounded text-[10px] font-semibold"
                  style={{
                    color: 'var(--accent-gold)',
                    backgroundColor: 'color-mix(in srgb, var(--accent-gold) 14%, transparent)',
                  }}
                >
                  已退役
                </span>
              )}
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-secondary)] tabular-nums">
              <span>{safeClubName}</span>
              <span>·</span>
              <span>{countryName}</span>
              <span>·</span>
              <span>{safeAge} 岁</span>
              <span>·</span>
              <span>
                {formatSeasonLabel(safeSeason)} · {weekToCalendarLabel(safeSeason, safeWeek)}
              </span>
            </div>
          </button>

          <div className="flex items-center gap-2 shrink-0">
            <div className="text-right pr-1">
              <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">OVR</div>
              <div
                className="text-xl font-bold leading-none tabular-nums"
                style={{
                  color:
                    safeOvr >= 88
                      ? 'var(--accent-emerald)'
                      : safeOvr >= 80
                        ? 'var(--accent-gold)'
                        : 'var(--text-primary)',
                }}
              >
                {safeOvr}
              </div>
            </div>
            <button
              type="button"
              onClick={() => void loadSave(slot.saveId)}
              title="继续此生涯"
              className="h-9 px-3 rounded-lg text-xs font-semibold flex items-center gap-1 cursor-pointer transition-opacity hover:opacity-90"
              style={{
                backgroundColor: 'var(--accent-emerald)',
                color: '#062016',
              }}
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              读取
            </button>
          </div>
        </div>

        <div className="mt-2.5 pt-2 border-t border-[var(--border-subtle)] flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
          <div className="flex items-center gap-2 min-w-0 truncate tabular-nums">
            <span>种子：{safeSeed}</span>
            <span>·</span>
            <span>更新于 {formatRelativeTime(slot.lastUpdatedAt)}</span>
          </div>
          {isDeleting ? (
            <div className="flex items-center gap-1.5 shrink-0">
              <span className="text-[var(--accent-crimson)]">确认删除？</span>
              <button
                type="button"
                onClick={() => {
                  void deleteSave(slot.saveId);
                  setConfirmDeleteId(null);
                }}
                className="px-2 py-0.5 rounded bg-[var(--accent-crimson)] text-white font-medium cursor-pointer"
              >
                确定
              </button>
              <button
                type="button"
                onClick={() => setConfirmDeleteId(null)}
                className="px-2 py-0.5 rounded border border-[var(--border-subtle)] text-[var(--text-secondary)] cursor-pointer"
              >
                取消
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmDeleteId(slot.saveId)}
              className="inline-flex items-center gap-1 text-[var(--text-muted)] hover:text-[var(--accent-crimson)] transition-colors cursor-pointer shrink-0"
            >
              <Trash2 className="w-3 h-3" />
              删除
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-[100dvh] pitch-bg flex flex-col overflow-x-clip">
      {/* Top Minimal Header */}
      <header className="w-full border-b border-[var(--border-subtle)] backdrop-blur-sm bg-[color-mix(in_srgb,var(--bg-canvas)_80%,transparent)] sticky top-0 z-20">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border"
              style={{
                backgroundColor: 'color-mix(in srgb, var(--accent-emerald) 16%, var(--bg-elevated))',
                borderColor: 'color-mix(in srgb, var(--accent-emerald) 40%, transparent)',
                color: 'var(--accent-emerald)',
              }}
            >
              <Trophy className="w-4 h-4" />
            </div>
            <div className="truncate">
              <div className="text-sm font-bold tracking-tight text-[var(--text-primary)] leading-tight truncate">
                绿茵生涯 · PITCHSIDE
              </div>
              <div className="text-[10px] text-[var(--text-muted)] tracking-wide">
                职业足球生涯模拟器 · 硬核拟真版
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]">
              <ShieldCheck className="w-3.5 h-3.5 text-[var(--accent-emerald)]" />
              纯前端离线 · 本地存档 · 零内购
            </span>
            <button
              type="button"
              onClick={handleToggleTheme}
              aria-label="切换明暗主题"
              className="h-8 px-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] flex items-center gap-1.5 text-xs transition-colors cursor-pointer"
            >
              {isLight ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{isLight ? '深色' : '浅色'}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-10 pb-[calc(2.5rem+env(safe-area-inset-bottom,0px))] space-y-8">
        {!storagePersistent && (
          <div
            role="alert"
            className="rounded-xl border px-4 py-3 text-xs flex items-start gap-2.5"
            style={{
              backgroundColor: 'color-mix(in srgb, var(--accent-amber) 12%, var(--bg-surface))',
              borderColor: 'color-mix(in srgb, var(--accent-amber) 45%, transparent)',
              color: 'var(--accent-amber)',
            }}
          >
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="leading-relaxed">
              <strong className="font-bold">当前浏览器未启用本地数据库持久化（内存暂存模式）</strong>：
              {lastSaveError ?? '刷新或关闭页面将清空内存存档，游玩过程中请随时通过「存档 → 导出完整存档」保留 JSON 备份。'}
            </div>
          </div>
        )}
        {/* Hero Section */}
        <section className="relative overflow-hidden rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-6 sm:p-8 shadow-sm">
          {/* Subtle decorative tactical pitch arcs */}
          <svg
            aria-hidden="true"
            className="pointer-events-none absolute -right-12 -top-12 w-72 h-72 opacity-[0.08]"
            viewBox="0 0 240 240"
            fill="none"
          >
            <circle cx="120" cy="120" r="88" stroke="var(--accent-emerald)" strokeWidth="2" />
            <circle cx="120" cy="120" r="40" stroke="var(--accent-emerald)" strokeWidth="1.5" />
            <line x1="120" y1="0" x2="120" y2="240" stroke="var(--accent-emerald)" strokeWidth="1.5" />
            <line x1="0" y1="120" x2="240" y2="120" stroke="var(--accent-emerald)" strokeWidth="1.5" />
          </svg>

          <div className="relative max-w-3xl">
            <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full text-[11px] font-semibold tracking-wider uppercase border mb-4"
              style={{
                color: 'var(--accent-emerald)',
                backgroundColor: 'color-mix(in srgb, var(--accent-emerald) 10%, transparent)',
                borderColor: 'color-mix(in srgb, var(--accent-emerald) 30%, transparent)',
              }}
            >
              <Sparkles className="w-3 h-3" />
              2014–2025 十二时代快照 · 43国名册 · 硬核 ACWR 与球探迷雾
            </div>
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-[var(--text-primary)] leading-tight">
              绿茵生涯
              <span className="block sm:inline sm:ml-3 text-lg sm:text-2xl font-semibold text-[var(--text-secondary)]">
                职业足球生涯模拟器（硬核拟真版）
              </span>
            </h1>
            <p className="mt-3 text-sm sm:text-[15px] leading-relaxed text-[var(--text-secondary)] max-w-2xl">
              从 16 岁青训试训出发，在信息迷雾、负荷警戒与转会博弈间书写二十年绿茵史诗。无后台依赖、全部进度存储于本地 IndexedDB，并支持确定性种子复现与社区数据包扩展。
            </p>
            <div className="mt-5 flex flex-wrap gap-2 text-[11px] text-[var(--text-muted)]">
              <span className="px-2.5 py-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)]">
                ✓ 隐藏原始潜力与胜率 · 真实球探报告
              </span>
              <span className="px-2.5 py-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)]">
                ✓ 关键战实时文字解说与战术抉择
              </span>
              <span className="px-2.5 py-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)]">
                ✓ 一键极简表格「摸鱼模式」
              </span>
              <span className="px-2.5 py-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)]">
                ✓ 支持 JSON 存档与世界补丁导入
              </span>
            </div>
          </div>
        </section>

        {/* Four Opening Mode Cards */}
        <section className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold tracking-tight text-[var(--text-primary)] flex items-center gap-2">
              <Compass className="w-4 h-4 text-[var(--accent-emerald)]" />
              开启新生涯
            </h2>
            <span className="text-xs text-[var(--text-muted)]">选择开局剧本进入 4 步球探建档向导</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* 1. Modern Career */}
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 flex flex-col justify-between gap-4 hover:border-[var(--accent-emerald)]/50 transition-colors">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span
                    className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-semibold"
                    style={{
                      color: 'var(--accent-emerald)',
                      backgroundColor: 'color-mix(in srgb, var(--accent-emerald) 14%, transparent)',
                    }}
                  >
                    <Calendar className="w-3 h-3" />
                    推荐开局
                  </span>
                  <span className="text-xs font-medium text-[var(--text-muted)] tabular-nums">
                    2025/26 赛季 · 36队瑞士轮
                  </span>
                </div>
                <h3 className="mt-3 text-lg font-bold text-[var(--text-primary)]">标准现代生涯</h3>
                <p className="mt-1.5 text-sm text-[var(--text-secondary)] leading-relaxed">
                  立足 2025/26 现代足坛版图，以新星身份起步。体验全新 36 队欧冠瑞士轮赛制、当代豪门格局与完整职业周期。
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleStartMode('modern')}
                className="w-full h-10 rounded-xl font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer transition-opacity hover:opacity-90"
                style={{
                  backgroundColor: 'var(--accent-emerald)',
                  color: '#062016',
                }}
              >
                <Plus className="w-4 h-4" />
                以现代赛季启程
              </button>
            </div>

            {/* 2. Tutorial Career */}
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 flex flex-col justify-between gap-4 hover:border-[var(--accent-sky)]/50 transition-colors">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span
                    className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-semibold"
                    style={{
                      color: 'var(--accent-sky)',
                      backgroundColor: 'color-mix(in srgb, var(--accent-sky) 14%, transparent)',
                    }}
                  >
                    <BookOpen className="w-3 h-3" />
                    新手友好
                  </span>
                  <span className="text-xs font-medium text-[var(--text-muted)] tabular-nums">
                    2025/26 · 顶部轻引导
                  </span>
                </div>
                <h3 className="mt-3 text-lg font-bold text-[var(--text-primary)]">引导教学局</h3>
                <p className="mt-1.5 text-sm text-[var(--text-secondary)] leading-relaxed">
                  精简脚步引导你快速掌握训练负荷（ACWR 甜区）、关键战实时抉择、球探迷雾与合同谈判的核心策略。
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleStartMode('tutorial')}
                className="w-full h-10 rounded-xl font-semibold text-sm border flex items-center justify-center gap-2 cursor-pointer transition-colors hover:bg-[var(--bg-hover)]"
                style={{
                  borderColor: 'color-mix(in srgb, var(--accent-sky) 45%, transparent)',
                  color: 'var(--accent-sky)',
                  backgroundColor: 'color-mix(in srgb, var(--accent-sky) 8%, transparent)',
                }}
              >
                <BookOpen className="w-4 h-4" />
                进入教学局
              </button>
            </div>

            {/* 3. Historical Era Start */}
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 flex flex-col justify-between gap-4 md:col-span-2 hover:border-[var(--accent-gold)]/50 transition-colors">
              <div className="flex flex-col lg:flex-row lg:items-start gap-5">
                <div className="lg:w-[340px] shrink-0 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-semibold"
                      style={{
                        color: 'var(--accent-gold)',
                        backgroundColor: 'color-mix(in srgb, var(--accent-gold) 14%, transparent)',
                      }}
                    >
                      <History className="w-3 h-3" />
                      12 时代快照
                    </span>
                    <span
                      className="px-2 py-0.5 rounded text-[11px] font-semibold border"
                      style={{
                        color: activeEra.uclFormat === 'swiss_36' ? 'var(--accent-emerald)' : 'var(--accent-gold)',
                        borderColor:
                          activeEra.uclFormat === 'swiss_36'
                            ? 'color-mix(in srgb, var(--accent-emerald) 38%, transparent)'
                            : 'color-mix(in srgb, var(--accent-gold) 38%, transparent)',
                        backgroundColor: 'var(--bg-elevated)',
                      }}
                    >
                      欧冠赛制：{activeEra.uclFormat === 'swiss_36' ? '36队瑞士轮' : '32队小组赛'}
                    </span>
                  </div>
                  <h3 className="text-lg font-bold text-[var(--text-primary)]">历史年份开局</h3>
                  <select
                    aria-label="选择历史开局年份"
                    value={selectedEraYear}
                    onChange={(e) => setSelectedEraYear(Number(e.target.value))}
                    className="w-full h-10 px-3 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-sm text-[var(--text-primary)] font-medium focus:outline-none focus:border-[var(--accent-gold)] cursor-pointer"
                  >
                    {ERA_SNAPSHOTS.map((era) => (
                      <option key={era.startYear} value={era.startYear}>
                        {era.label}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => handleStartMode('historical')}
                    className="w-full h-10 rounded-xl font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer transition-opacity hover:opacity-90"
                    style={{
                      backgroundColor: 'var(--accent-gold)',
                      color: '#1b1404',
                    }}
                  >
                    <History className="w-4 h-4" />
                    重返 {formatSeasonLabel(selectedEraYear)} 赛季
                  </button>
                </div>

                {/* Live Era Preview Card */}
                <div className="flex-1 min-w-0 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4 flex flex-col justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 mb-1.5">
                      <span className="text-sm font-bold text-[var(--text-primary)]">{activeEra.label}</span>
                    </div>
                    <p className="text-xs sm:text-[13px] leading-relaxed text-[var(--text-secondary)]">
                      {activeEra.description}
                    </p>
                  </div>

                  {/* Quick Year Pills */}
                  <div className="flex flex-wrap gap-1.5">
                    {ERA_SNAPSHOTS.map((era) => {
                      const active = era.startYear === selectedEraYear;
                      return (
                        <button
                          key={era.startYear}
                          type="button"
                          onClick={() => setSelectedEraYear(era.startYear)}
                          className="px-2 py-0.5 rounded-md text-[11px] font-medium tabular-nums border cursor-pointer transition-colors"
                          style={{
                            borderColor: active ? 'var(--accent-gold)' : 'var(--border-subtle)',
                            backgroundColor: active
                              ? 'color-mix(in srgb, var(--accent-gold) 16%, transparent)'
                              : 'var(--bg-surface)',
                            color: active ? 'var(--accent-gold)' : 'var(--text-secondary)',
                          }}
                        >
                          {era.startYear}/{String((era.startYear + 1) % 100).padStart(2, '0')}
                        </button>
                      );
                    })}
                  </div>

                  {/* Iconic Stars */}
                  <div>
                    <div className="text-[11px] font-medium text-[var(--text-muted)] mb-1.5">
                      该时代标志性巨星：
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {activeEra.iconicStars.slice(0, 7).map((star) => (
                        <span
                          key={`${activeEra.startYear}-${star.name}`}
                          className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[11px] text-[var(--text-primary)] tabular-nums"
                        >
                          <span className="font-semibold text-[var(--accent-gold)]">{star.position}</span>
                          <span>{star.name}</span>
                          <span className="text-[var(--text-muted)]">{star.age}岁</span>
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* 4. Seed Challenge */}
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 md:col-span-2 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:border-[var(--accent-amber)]/50 transition-colors">
              <div className="space-y-1.5 max-w-xl">
                <div className="flex items-center gap-2">
                  <span
                    className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-semibold"
                    style={{
                      color: 'var(--accent-amber)',
                      backgroundColor: 'color-mix(in srgb, var(--accent-amber) 14%, transparent)',
                    }}
                  >
                    <Sparkles className="w-3 h-3" />
                    确定性复现
                  </span>
                  <h3 className="text-base font-bold text-[var(--text-primary)]">种子码挑战</h3>
                </div>
                <p className="text-xs sm:text-sm text-[var(--text-secondary)]">
                  输入任意种子码即可与好友复现完全一致的初始球探天赋、青训邀约与世界线走向。
                </p>
              </div>
              <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
                <div className="relative flex-1 sm:w-56">
                  <input
                    type="text"
                    value={seedInput}
                    onChange={(e) => setSeedInput(e.target.value)}
                    placeholder="例如：PITCH-2025-XXXX"
                    className="w-full h-10 pl-3 pr-9 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-sm font-mono text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-amber)]"
                  />
                  <button
                    type="button"
                    onClick={() => setSeedInput(generateReadableSeed(Date.now() + Math.floor(Math.random() * 9999)))}
                    title="随机生成种子码"
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <RefreshCw className="w-4 h-4" />
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => handleStartMode('seed')}
                  className="h-10 px-4 rounded-xl font-semibold text-sm whitespace-nowrap border cursor-pointer transition-colors hover:bg-[var(--bg-hover)]"
                  style={{
                    borderColor: 'color-mix(in srgb, var(--accent-amber) 50%, transparent)',
                    color: 'var(--accent-amber)',
                    backgroundColor: 'color-mix(in srgb, var(--accent-amber) 10%, transparent)',
                  }}
                >
                  使用此种子启程
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Bottom Management Panel: Saves / Hall of Fame / Custom Packs */}
        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden">
          <div className="border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-4 sm:px-5 pt-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1 overflow-x-auto">
              <button
                type="button"
                onClick={() => setDrawerTab('saves')}
                className={`px-3.5 py-2.5 text-sm font-semibold border-b-2 transition-colors flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                  drawerTab === 'saves'
                    ? 'border-[var(--accent-emerald)] text-[var(--text-primary)]'
                    : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
                }`}
              >
                <Database className="w-4 h-4" />
                继续生涯
                <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-[var(--bg-surface)] text-[var(--text-secondary)] tabular-nums">
                  {saveSlots.length}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setDrawerTab('hof')}
                className={`px-3.5 py-2.5 text-sm font-semibold border-b-2 transition-colors flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                  drawerTab === 'hof'
                    ? 'border-[var(--accent-gold)] text-[var(--text-primary)]'
                    : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
                }`}
              >
                <Award className="w-4 h-4" />
                传奇殿堂
                <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-[var(--bg-surface)] text-[var(--text-secondary)] tabular-nums">
                  {hallOfFame.length}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setDrawerTab('packs')}
                className={`px-3.5 py-2.5 text-sm font-semibold border-b-2 transition-colors flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                  drawerTab === 'packs'
                    ? 'border-[var(--accent-sky)] text-[var(--text-primary)]'
                    : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
                }`}
              >
                <Layers className="w-4 h-4" />
                自定义数据包
                <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-[var(--bg-surface)] text-[var(--text-secondary)] tabular-nums">
                  {customPacks.length}
                </span>
              </button>
            </div>

            {drawerTab === 'saves' && (
              <div className="pb-2 flex items-center gap-2">
                <input
                  ref={saveFileInputRef}
                  type="file"
                  accept="application/json,.json"
                  className="hidden"
                  onChange={(e) => void handleSaveFileUpload(e)}
                />
                <button
                  type="button"
                  onClick={() => setShowSaveImport(true)}
                  className="h-8 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  导入 JSON 存档
                </button>
              </div>
            )}
          </div>

          <div className="p-4 sm:p-5">
            {/* TAB: SAVES */}
            {drawerTab === 'saves' && (
              <div className="space-y-3">
                {saveSlots.length === 0 ? (
                  <div className="py-10 text-center text-sm text-[var(--text-muted)] space-y-2">
                    <Database className="w-8 h-8 mx-auto opacity-35" />
                    <p>尚无本地存档记录。点击上方任意开局模式创建第一位球员，或导入 JSON 存档。</p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                    {saveSlots.map(renderSlotCard)}
                  </div>
                )}
              </div>
            )}

            {/* TAB: HALL OF FAME */}
            {drawerTab === 'hof' && (
              <div className="space-y-3">
                {hallOfFame.length === 0 ? (
                  <div className="py-10 text-center text-sm text-[var(--text-muted)] space-y-2">
                    <Trophy className="w-8 h-8 mx-auto opacity-35" />
                    <p>传奇殿堂虚位以待。当你完成一段职业生涯并正式退役后，名宿档案将永久铭刻于此。</p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                    {hallOfFame.map((entry) => {
                      const tierColor = getTierAccent(entry.legacyTier);
                      return (
                        <div
                          key={entry.id}
                          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4 space-y-3"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-bold text-base text-[var(--text-primary)]">
                                  {sanitizeOptionalDisplayText(entry.playerName) ?? '无名球员'}
                                </span>
                                <span
                                  className="px-2 py-0.5 rounded text-[11px] font-semibold"
                                  style={{
                                    color: tierColor,
                                    backgroundColor: `color-mix(in srgb, ${tierColor} 14%, transparent)`,
                                  }}
                                >
                                  {sanitizeOptionalDisplayText(entry.legacyTier) ?? '职业旅人'}
                                </span>
                                <span className="text-xs text-[var(--text-muted)]">
                                  {sanitizeOptionalDisplayText(entry.position) ?? '—'} ·{' '}
                                  {safeGet(COUNTRIES_MAP, entry.nationality)?.name ??
                                    sanitizeOptionalDisplayText(entry.nationality) ??
                                    '未知'}
                                </span>
                              </div>
                              <div className="mt-1 text-xs text-[var(--text-secondary)] tabular-nums">
                                {formatSeasonLabel(sanitizeDisplayInt(entry.startSeason, 2025, 1950, 9999))} — {formatSeasonLabel(sanitizeDisplayInt(entry.retireSeason, 2025, 1950, 9999))} · {sanitizeDisplayInt(entry.retireAge, 18, 14, 99)}岁挂靴 · 巅峰 OVR {sanitizeDisplayInt(entry.peakOvr, 60, 1, 99)}
                              </div>
                            </div>
                            <div className="text-right shrink-0">
                              <div className="text-[10px] text-[var(--text-muted)]">传奇评分</div>
                              <div className="text-2xl font-extrabold leading-none tabular-nums" style={{ color: tierColor }}>
                                {sanitizeDisplayInt(entry.legacyScore, 0, 0, 10000)}
                              </div>
                            </div>
                          </div>

                          <div className="grid grid-cols-4 gap-2 text-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] py-2 tabular-nums">
                            <div>
                              <div className="text-[10px] text-[var(--text-muted)]">出场</div>
                              <div className="text-sm font-bold text-[var(--text-primary)]">{sanitizeDisplayInt(entry.totalAppearances, 0, 0, 9999)}</div>
                            </div>
                            <div>
                              <div className="text-[10px] text-[var(--text-muted)]">进球</div>
                              <div className="text-sm font-bold text-[var(--text-primary)]">{sanitizeDisplayInt(entry.totalGoals, 0, 0, 9999)}</div>
                            </div>
                            <div>
                              <div className="text-[10px] text-[var(--text-muted)]">助攻</div>
                              <div className="text-sm font-bold text-[var(--text-primary)]">{sanitizeDisplayInt(entry.totalAssists, 0, 0, 9999)}</div>
                            </div>
                            <div>
                              <div className="text-[10px] text-[var(--text-muted)]">奖杯/金球</div>
                              <div className="text-sm font-bold text-[var(--accent-gold)]">
                                {sanitizeDisplayInt(entry.trophiesCount, 0, 0, 999)} / {sanitizeDisplayInt(entry.ballonDors, 0, 0, 99)}
                              </div>
                            </div>
                          </div>

                          <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                            {sanitizeOptionalDisplayText(entry.biography) ?? '一段完整的职业绿茵旅程已归档。'}
                          </p>

                          {((Array.isArray(entry.imprints) && entry.imprints.length > 0) ||
                            (Array.isArray(entry.clubsPlayed) && entry.clubsPlayed.length > 0)) && (
                            <div className="flex flex-wrap gap-1.5 text-[11px]">
                              {(Array.isArray(entry.imprints) ? entry.imprints : [])
                                .map((imp) => sanitizeOptionalDisplayText(imp))
                                .filter((imp): imp is string => Boolean(imp))
                                .slice(0, 4)
                                .map((imp) => (
                                  <span
                                    key={imp}
                                    className="px-2 py-0.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]"
                                  >
                                    {imp}
                                  </span>
                                ))}
                              {(Array.isArray(entry.clubsPlayed) ? entry.clubsPlayed : [])
                                .map((club) => sanitizeOptionalDisplayText(club))
                                .filter((club): club is string => Boolean(club))
                                .slice(0, 4)
                                .map((club) => (
                                  <span
                                    key={club}
                                    className="px-2 py-0.5 rounded-md text-[var(--text-muted)] bg-[var(--bg-canvas)]"
                                  >
                                    {club}
                                  </span>
                                ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* TAB: CUSTOM WORLD PACKS */}
            {drawerTab === 'packs' && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-[var(--text-primary)] flex items-center gap-1.5">
                      <FileJson className="w-4 h-4 text-[var(--accent-sky)]" />
                      导入社区 JSON 世界补丁包
                    </h3>
                    <button
                      type="button"
                      onClick={handleExportSamplePack}
                      className="text-xs text-[var(--accent-sky)] hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      下载示例模板
                    </button>
                  </div>

                  <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                    补丁包可覆盖或新增俱乐部、主帅与联赛数据。导入前将执行严格 Schema 校验，并在新开生涯建档最后一步供你启用。
                  </p>

                  <div className="flex flex-wrap gap-2">
                    <input
                      ref={packFileInputRef}
                      type="file"
                      accept="application/json,.json"
                      className="hidden"
                      onChange={(e) => void handlePackFileUpload(e)}
                    />
                    <button
                      type="button"
                      onClick={() => packFileInputRef.current?.click()}
                      className="h-9 px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      选择 JSON 文件
                    </button>
                    <button
                      type="button"
                      onClick={() => void validateAndMaybeImportPack(packJsonText, false)}
                      disabled={!packJsonText.trim()}
                      className="h-9 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40 cursor-pointer"
                    >
                      仅校验格式
                    </button>
                    <button
                      type="button"
                      onClick={() => void validateAndMaybeImportPack(packJsonText, true)}
                      disabled={!packJsonText.trim()}
                      className="h-9 px-3 rounded-lg text-xs font-semibold disabled:opacity-40 cursor-pointer"
                      style={{
                        backgroundColor: 'var(--accent-sky)',
                        color: '#061a26',
                      }}
                    >
                      校验并导入
                    </button>
                  </div>

                  <textarea
                    value={packJsonText}
                    onChange={(e) => {
                      setPackJsonText(e.target.value);
                      setPackValidation(null);
                      setPackImportStatus(null);
                    }}
                    rows={6}
                    placeholder='在此粘贴 JSON 补丁包内容，例如：{"packName":"我的补丁","packVersion":"1.0.0","clubs":[...]}'
                    className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 text-xs font-mono text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-sky)]"
                  />

                  {packValidation && (
                    <div
                      className="rounded-xl border p-3 text-xs space-y-1.5"
                      style={{
                        borderColor: packValidation.valid
                          ? 'color-mix(in srgb, var(--accent-emerald) 40%, transparent)'
                          : 'color-mix(in srgb, var(--accent-crimson) 40%, transparent)',
                        backgroundColor: packValidation.valid
                          ? 'color-mix(in srgb, var(--accent-emerald) 8%, transparent)'
                          : 'color-mix(in srgb, var(--accent-crimson) 8%, transparent)',
                      }}
                    >
                      <div className="font-semibold flex items-center gap-1.5" style={{ color: packValidation.valid ? 'var(--accent-emerald)' : 'var(--accent-crimson)' }}>
                        {packValidation.valid ? (
                          <ShieldCheck className="w-4 h-4" />
                        ) : (
                          <ShieldAlert className="w-4 h-4" />
                        )}
                        {packValidation.valid ? '校验通过！数据结构合法' : `校验未通过（${packValidation.errors.length} 项错误）`}
                      </div>
                      {packValidation.errors.length > 0 && (
                        <ul className="list-disc pl-5 space-y-0.5 text-[var(--accent-crimson)]">
                          {packValidation.errors.map((err, i) => (
                            <li key={i}>{err}</li>
                          ))}
                        </ul>
                      )}
                      {packValidation.warnings.length > 0 && (
                        <ul className="list-disc pl-5 space-y-0.5 text-[var(--accent-amber)]">
                          {packValidation.warnings.map((w, i) => (
                            <li key={i}>{w}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}

                  {packImportStatus && (
                    <div
                      className="text-xs font-medium"
                      style={{ color: packImportStatus.ok ? 'var(--accent-emerald)' : 'var(--accent-crimson)' }}
                    >
                      {packImportStatus.text}
                    </div>
                  )}
                </div>

                <div className="space-y-3">
                  <h3 className="text-sm font-bold text-[var(--text-primary)]">
                    已安装数据包（{customPacks.length}）
                  </h3>
                  {customPacks.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-6 text-center text-xs text-[var(--text-muted)]">
                      暂无已导入补丁包。当前默认使用内置官方完整数据库（43 国 · 欧洲五大及多洲次级联赛）。
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {customPacks.map((pack) => (
                        <div
                          key={pack.id}
                          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3.5 flex items-start justify-between gap-3"
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-bold text-[var(--text-primary)] truncate">
                                {pack.packName}
                              </span>
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-[var(--bg-surface)] text-[var(--text-secondary)]">
                                v{pack.packVersion}
                              </span>
                            </div>
                            {pack.description && (
                              <p className="text-xs text-[var(--text-secondary)] line-clamp-2">
                                {pack.description}
                              </p>
                            )}
                            <div className="flex flex-wrap gap-2 text-[11px] text-[var(--text-muted)] tabular-nums">
                              {pack.author && <span>作者：{pack.author}</span>}
                              <span>俱乐部：{pack.clubs?.length ?? 0}</span>
                              <span>主帅：{pack.managers?.length ?? 0}</span>
                              <span>联赛：{pack.leagues?.length ?? 0}</span>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => void removeCustomPack(pack.id)}
                            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--accent-crimson)] hover:bg-[var(--bg-surface)] cursor-pointer shrink-0"
                            title="移除补丁包"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </section>
      </main>

      {/* Save JSON Import Modal */}
      {showSaveImport && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="导入 JSON 存档"
        >
          <div className="w-full max-w-lg rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[var(--text-primary)]">导入 JSON 生涯存档</h3>
              <button
                ref={importModalCloseRef}
                type="button"
                onClick={() => {
                  setShowSaveImport(false);
                  setSaveImportFeedback(null);
                }}
                aria-label="关闭导入弹窗"
                className="p-1 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              支持读取从游戏内导出的 `.json` 存档文件，导入后将自动写入本地 IndexedDB 并载入该生涯。
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => saveFileInputRef.current?.click()}
                className="h-9 px-3.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                从本地选择文件
              </button>
            </div>
            <textarea
              value={saveJsonText}
              onChange={(e) => {
                setSaveJsonText(e.target.value);
                setSaveImportFeedback(null);
              }}
              rows={7}
              placeholder="或者在此直接粘贴完整的 JSON 存档文本..."
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 text-xs font-mono text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-emerald)]"
            />
            <label className="inline-flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={saveImportAsCopy}
                onChange={(e) => setSaveImportAsCopy(e.target.checked)}
                className="h-3.5 w-3.5 rounded accent-emerald-500 cursor-pointer"
              />
              <span>作为新存档副本导入（不覆盖同 ID 旧档）</span>
            </label>
            {saveImportFeedback && (
              <div
                className="text-xs font-medium"
                style={{ color: saveImportFeedback.ok ? 'var(--accent-emerald)' : 'var(--accent-crimson)' }}
              >
                {saveImportFeedback.text}
              </div>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowSaveImport(false)}
                className="h-9 px-4 rounded-lg border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => void handleSaveTextImport()}
                className="h-9 px-4 rounded-lg text-xs font-semibold cursor-pointer"
                style={{
                  backgroundColor: 'var(--accent-emerald)',
                  color: '#062016',
                }}
              >
                解析并载入存档
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default StartScreen;
