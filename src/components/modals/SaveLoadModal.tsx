import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Database,
  Download,
  FileJson,
  FolderOpen,
  Globe,
  HardDrive,
  Save,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { formatSeasonLabel } from '../../engine/constants';
import { safeGet } from '../../engine/safeLookup';
import { useGameStore } from '../../store/useGameStore';

export interface SaveLoadModalProps {
  open: boolean;
  onClose: () => void;
}

type ModalTab = 'slots' | 'json' | 'packs';

const SAMPLE_PACK_JSON = `{
  "packName": "示例自定义数据包",
  "packVersion": "1.0.0",
  "author": "Player",
  "description": "修改俱乐部声望或新增传奇主帅示例",
  "clubs": [
    { "id": "eng_arsenal", "reputation": 93, "stadiumName": "新酋长球场" }
  ]
}`;

const MODE_LABELS: Record<string, string> = {
  modern: '现代',
  historical: '历史',
  tutorial: '新手',
  seed: '种子',
};

export const SaveLoadModal: React.FC<SaveLoadModalProps> = ({ open, onClose }) => {
  const game = useGameStore((s) => s.game);
  const saveSlots = useGameStore((s) => s.saveSlots);
  const customPacks = useGameStore((s) => s.customPacks);
  const lastSuccessfulSaveAt = useGameStore((s) => s.lastSuccessfulSaveAt);
  const lastSaveError = useGameStore((s) => s.lastSaveError);
  const storagePersistent = useGameStore((s) => s.storagePersistent);
  const pendingSaveRevision = useGameStore((s) => s.pendingSaveRevision);
  const persistedSaveRevision = useGameStore((s) => s.persistedSaveRevision);
  const saveNow = useGameStore((s) => s.saveNow);
  const loadSave = useGameStore((s) => s.loadSave);
  const deleteSave = useGameStore((s) => s.deleteSave);
  const exportCurrentSaveJson = useGameStore((s) => s.exportCurrentSaveJson);
  const exportCareerShareReportJson = useGameStore((s) => s.exportCareerShareReportJson);
  const importSaveJson = useGameStore((s) => s.importSaveJson);
  const importCustomPackJson = useGameStore((s) => s.importCustomPackJson);
  const removeCustomPack = useGameStore((s) => s.removeCustomPack);
  const pushToast = useGameStore((s) => s.pushToast);

  const [tab, setTab] = useState<ModalTab>('slots');
  const [saving, setSaving] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmPackDeleteId, setConfirmPackDeleteId] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [includeSeedInShare, setIncludeSeedInShare] = useState(false);

  const [importText, setImportText] = useState('');
  const [importAsCopy, setImportAsCopy] = useState(true);
  const [importStatus, setImportStatus] = useState<{ ok: boolean; msg: string } | null>(null);
  const saveFileRef = useRef<HTMLInputElement | null>(null);

  const [packText, setPackText] = useState('');
  const [packStatus, setPackStatus] = useState<{ ok: boolean; msg: string } | null>(null);
  const [showSample, setShowSample] = useState(false);
  const packFileRef = useRef<HTMLInputElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const raf = window.requestAnimationFrame(() => {
      closeButtonRef.current?.focus();
    });
    return () => {
      window.cancelAnimationFrame(raf);
      const prev = previousFocusRef.current;
      previousFocusRef.current = null;
      if (prev && prev.isConnected) {
        prev.focus();
      }
    };
  }, [open]);

  if (!open) return null;

  const copyText = async (text: string, key: string, successMsg: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      pushToast(successMsg, 'success');
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
    } catch {
      pushToast('剪贴板写入受限，请手动复制文本。', 'warning');
    }
  };

  const handleSaveNow = async () => {
    if (!game || saving) return;
    setSaving(true);
    try {
      await saveNow();
    } finally {
      setSaving(false);
    }
  };

  const handleLoad = async (saveId: string) => {
    const ok = await loadSave(saveId);
    if (ok) onClose();
  };

  const handleDownloadJson = () => {
    const json = exportCurrentSaveJson();
    if (!json || !game) {
      pushToast('当前无进行中存档可导出。', 'warning');
      return;
    }
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pitchside_backup_${game.player.name}_${game.season}_W${game.week}.json`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast('已生成完整备份存档下载文件。', 'success');
  };

  const handleDownloadShareReport = () => {
    const json = exportCareerShareReportJson(includeSeedInShare);
    if (!json || !game) {
      pushToast('当前无进行中生涯可生成分享报告。', 'warning');
      return;
    }
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pitchside_share_${game.player.name}_${game.season}_W${game.week}.json`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast(
      includeSeedInShare
        ? '已导出无剧透生涯分享报告（已附带复现种子码）。'
        : '已导出无剧透生涯分享报告（不含隐藏 PA、概率与种子码）。',
      'success',
    );
  };

  const handleCopyJson = () => {
    const json = exportCurrentSaveJson();
    if (!json) {
      pushToast('当前无进行中存档可复制。', 'warning');
      return;
    }
    void copyText(json, 'json', '已复制完整存档 JSON 至剪贴板。');
  };

  const handleCopyShareReport = () => {
    const json = exportCareerShareReportJson(includeSeedInShare);
    if (!json) {
      pushToast('当前无进行中生涯可复制分享报告。', 'warning');
      return;
    }
    void copyText(
      json,
      'share',
      includeSeedInShare
        ? '已复制无剧透生涯分享报告 JSON（含种子码）。'
        : '已复制无剧透生涯分享报告 JSON（不含种子码）。',
    );
  };

  const handleImportSave = async () => {
    if (!importText.trim()) {
      setImportStatus({ ok: false, msg: '请先粘贴存档 JSON 或选择文件。' });
      return;
    }
    const res = await importSaveJson(importText, { asCopy: importAsCopy });
    setImportStatus({ ok: res.ok, msg: res.message });
    if (res.ok) {
      setImportText('');
      onClose();
    }
  };

  const handleSaveFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setImportText(reader.result);
        setImportStatus({ ok: true, msg: `已读取文件「${file.name}」，点击导入即可载入。` });
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleImportPack = async () => {
    if (!packText.trim()) {
      setPackStatus({ ok: false, msg: '请先粘贴自定义世界数据包 JSON。' });
      return;
    }
    const res = await importCustomPackJson(packText);
    setPackStatus({ ok: res.ok, msg: res.message });
    if (res.ok) {
      setPackText('');
    }
  };

  const handlePackFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setPackText(reader.result);
        setPackStatus({ ok: true, msg: `已读取补丁文件「${file.name}」，点击校验导入。` });
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 overflow-y-auto"
      style={{
        backgroundColor: 'rgba(5, 8, 16, 0.80)',
        backdropFilter: 'blur(10px)',
        WebkitBackdropFilter: 'blur(10px)',
      }}
      role="dialog"
      aria-modal="true"
      aria-label="存档与世界数据包管理"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="glass-hero animate-hero-reveal relative my-auto flex w-full max-w-2xl max-h-[88vh] flex-col overflow-hidden rounded-2xl">
        {/* Header */}
        <div
          className="flex items-center justify-between gap-3 border-b px-5 py-4"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border"
              style={{
                color: 'var(--accent-emerald)',
                backgroundColor: 'color-mix(in srgb, var(--accent-emerald) 14%, transparent)',
                borderColor: 'color-mix(in srgb, var(--accent-emerald) 34%, transparent)',
              }}
            >
              <Database className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-extrabold leading-tight tracking-tight" style={{ color: 'var(--text-primary)' }}>
                存档与数据中心
              </h2>
              <p className="text-[11px] truncate" style={{ color: storagePersistent ? 'var(--text-muted)' : 'var(--accent-amber)' }}>
                {storagePersistent
                  ? '本地 IndexedDB 已持久保存 · JSON 跨设备迁移 · 世界数据包扩展'
                  : '当前为非持久化内存暂存模式 · 请定期导出 JSON 备份防丢档'}
              </p>
            </div>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            className="rounded-lg border p-1.5 transition-colors cursor-pointer shrink-0"
            style={{
              color: 'var(--text-muted)',
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
            }}
            aria-label="关闭弹窗"
            title="关闭弹窗 (Esc)"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tab Bar */}
        <div
          className="flex border-b px-3 sm:px-5 gap-1 overflow-x-auto"
          style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'color-mix(in srgb, var(--bg-surface) 78%, transparent)' }}
        >
          {[
            { id: 'slots' as const, label: '本地存档槽', icon: HardDrive, count: saveSlots.length },
            { id: 'json' as const, label: 'JSON 导出/导入与种子码', icon: FileJson },
            { id: 'packs' as const, label: '自定义世界数据包', icon: Globe, count: customPacks.length },
          ].map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className="inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-3 text-xs font-semibold transition-colors cursor-pointer"
                style={{
                  borderColor: active ? 'var(--accent-emerald)' : 'transparent',
                  color: active ? 'var(--accent-emerald)' : 'var(--text-secondary)',
                }}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{item.label}</span>
                {typeof item.count === 'number' && (
                  <span
                    className="rounded-full px-1.5 py-0.5 font-display text-[11px] font-bold tabular-nums leading-none"
                    style={{
                      backgroundColor: active
                        ? 'color-mix(in srgb, var(--accent-emerald) 18%, transparent)'
                        : 'var(--bg-elevated)',
                      color: active ? 'var(--accent-emerald)' : 'var(--text-muted)',
                    }}
                  >
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {!storagePersistent && (
            <div
              className="rounded-xl border p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs"
              style={{
                backgroundColor: 'color-mix(in srgb, var(--accent-amber) 14%, var(--bg-surface))',
                borderColor: 'color-mix(in srgb, var(--accent-amber) 50%, transparent)',
                color: 'var(--accent-amber)',
              }}
              role="alert"
            >
              <div className="flex items-start gap-2 min-w-0 flex-1">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <div className="leading-snug">
                  <div className="font-bold">当前处于非持久化内存暂存模式</div>
                  <div className="opacity-90 break-words">
                    浏览器未授予本地数据库持久存储（如无痕窗口或权限受限），刷新或关闭页面将丢失进度，请务必立即导出 JSON 备份！
                  </div>
                </div>
              </div>
              {game && (
                <button
                  type="button"
                  onClick={handleDownloadJson}
                  className="inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 text-[11.5px] font-bold shrink-0 cursor-pointer"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'color-mix(in srgb, var(--accent-amber) 55%, transparent)',
                    color: 'var(--accent-amber)',
                  }}
                >
                  <Download className="h-3.5 w-3.5" />
                  一键导出 JSON 备份
                </button>
              )}
            </div>
          )}

          {lastSaveError && (
            <div
              className="rounded-xl border p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs"
              style={{
                backgroundColor: 'color-mix(in srgb, var(--accent-crimson) 12%, var(--bg-surface))',
                borderColor: 'color-mix(in srgb, var(--accent-crimson) 45%, transparent)',
                color: 'var(--accent-crimson)',
              }}
            >
              <div className="flex items-start gap-2 min-w-0 flex-1">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <div className="leading-snug">
                  <div className="font-bold">本地存档写入异常</div>
                  <div className="opacity-90 break-words">{lastSaveError}</div>
                </div>
              </div>
              {game && (
                <button
                  type="button"
                  onClick={handleDownloadJson}
                  className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-bold shrink-0 cursor-pointer"
                  style={{
                    backgroundColor: 'color-mix(in srgb, var(--accent-crimson) 72%, #000000)',
                    color: '#ffffff',
                  }}
                >
                  <Download className="h-3.5 w-3.5" />
                  立即导出 JSON 备份
                </button>
              )}
            </div>
          )}

          {tab === 'slots' && (
            <>
              <div
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3.5"
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
              >
                <div className="text-xs space-y-1 min-w-0" style={{ color: 'var(--text-secondary)' }}>
                  {game ? (
                    <div>
                      当前进行中：
                      <strong className="ml-1" style={{ color: 'var(--text-primary)' }}>
                        {game.player.name}
                      </strong>{' '}
                      · <span className="tabular-nums">{formatSeasonLabel(game.season)} W{game.week}</span>
                    </div>
                  ) : (
                    <div>当前位于标题页，可从下方读取历史生涯存档。</div>
                  )}
                  <div className="text-[11px] tabular-nums flex flex-wrap items-center gap-2" style={{ color: 'var(--text-muted)' }}>
                    <span
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-semibold"
                      style={{
                        color: storagePersistent ? 'var(--accent-emerald)' : 'var(--accent-amber)',
                        backgroundColor: storagePersistent
                          ? 'color-mix(in srgb, var(--accent-emerald) 14%, transparent)'
                          : 'color-mix(in srgb, var(--accent-amber) 14%, transparent)',
                      }}
                    >
                      {storagePersistent ? '本地数据库已持久保存' : '内存暂存模式（非持久化）'}
                    </span>
                    <span>
                      上次成功保存：
                      {lastSuccessfulSaveAt
                        ? new Date(lastSuccessfulSaveAt).toLocaleString('zh-CN', {
                            month: '2-digit',
                            day: '2-digit',
                            hour: '2-digit',
                            minute: '2-digit',
                            second: '2-digit',
                          })
                        : '本次会话尚未写入'}
                    </span>
                    {pendingSaveRevision > persistedSaveRevision && (
                      <span style={{ color: 'var(--accent-amber)' }}>· 有待落盘变更</span>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={!game || saving}
                  onClick={() => void handleSaveNow()}
                  className="cta-stadium inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed shrink-0"
                >
                  <Save className="h-3.5 w-3.5" />
                  <span>{saving ? '保存中...' : '立即保存当前进度'}</span>
                </button>
              </div>

              {saveSlots.length === 0 ? (
                <div
                  className="rounded-xl border border-dashed py-12 text-center text-xs"
                  style={{
                    borderColor: 'var(--border-strong)',
                    backgroundColor: 'var(--bg-surface)',
                    color: 'var(--text-muted)',
                  }}
                >
                  暂无本地存档槽位。开启新职业生涯后会自动在此持久化记录。
                </div>
              ) : (
                <div className="space-y-2.5">
                  {saveSlots.map((slot) => {
                    const isCurrent = game?.saveId === slot.saveId;
                    const confirmingDel = confirmDeleteId === slot.saveId;
                    const modeLabel = safeGet(MODE_LABELS, slot.mode) ?? slot.mode;
                    const updatedStr = new Date(slot.lastUpdatedAt).toLocaleString('zh-CN', {
                      month: '2-digit',
                      day: '2-digit',
                      hour: '2-digit',
                      minute: '2-digit',
                    });
                    return (
                      <div
                        key={slot.saveId}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3.5 transition-colors"
                        style={{
                          backgroundColor: isCurrent
                            ? 'color-mix(in srgb, var(--accent-emerald) 9%, var(--bg-surface))'
                            : 'var(--bg-surface)',
                          borderColor: isCurrent
                            ? 'color-mix(in srgb, var(--accent-emerald) 42%, transparent)'
                            : 'var(--border-subtle)',
                          boxShadow: isCurrent ? 'inset 3px 0 0 var(--accent-emerald)' : undefined,
                        }}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2 mb-1">
                            <span className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>
                              {slot.playerName}
                            </span>
                            <span
                              className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-bold"
                              style={{
                                backgroundColor: 'color-mix(in srgb, var(--accent-gold) 12%, var(--bg-elevated))',
                                color: 'var(--accent-gold)',
                                border: '1px solid color-mix(in srgb, var(--accent-gold) 32%, transparent)',
                              }}
                            >
                              <span>{slot.position}</span>
                              <span className="opacity-50">·</span>
                              <span className="font-display tabular-nums text-xs leading-none">
                                {slot.ovr}
                              </span>
                            </span>
                            <span
                              className="rounded px-1.5 py-0.5 text-[11px] font-semibold"
                              style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-secondary)' }}
                            >
                              {modeLabel}
                            </span>
                            {slot.retired && (
                              <span
                                className="rounded px-1.5 py-0.5 text-[11px] font-bold"
                                style={{
                                  backgroundColor: 'color-mix(in srgb, var(--accent-gold) 18%, transparent)',
                                  color: 'var(--accent-gold)',
                                }}
                              >
                                已退役
                              </span>
                            )}
                            {isCurrent && (
                              <span
                                className="rounded px-1.5 py-0.5 text-[11px] font-bold"
                                style={{
                                  backgroundColor: 'color-mix(in srgb, var(--accent-emerald) 18%, transparent)',
                                  color: 'var(--accent-emerald)',
                                }}
                              >
                                当前载入
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                            <span>{slot.clubName}</span>
                            <span>{slot.age} 岁</span>
                            <span>{formatSeasonLabel(slot.season)} W{slot.week}</span>
                            <span>Seed: {slot.seed}</span>
                            <span>更新 {updatedStr}</span>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => void handleLoad(slot.saveId)}
                            className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer"
                            style={{
                              borderColor: 'color-mix(in srgb, var(--accent-emerald) 42%, transparent)',
                              color: 'var(--accent-emerald)',
                              backgroundColor: 'color-mix(in srgb, var(--accent-emerald) 10%, transparent)',
                            }}
                          >
                            <FolderOpen className="h-3.5 w-3.5" />
                            读取
                          </button>

                          {confirmingDel ? (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  void deleteSave(slot.saveId);
                                  setConfirmDeleteId(null);
                                }}
                                className="rounded-lg px-2 py-1.5 text-[11px] font-bold cursor-pointer"
                                style={{
                                  backgroundColor: 'color-mix(in srgb, var(--accent-crimson) 72%, #000000)',
                                  color: '#ffffff',
                                }}
                              >
                                确认删除
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="rounded-lg border px-2 py-1.5 text-[11px] cursor-pointer"
                                style={{
                                  backgroundColor: 'var(--bg-elevated)',
                                  borderColor: 'var(--border-subtle)',
                                  color: 'var(--text-muted)',
                                }}
                              >
                                取消
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(slot.saveId)}
                              className="rounded-lg border p-1.5 transition-colors cursor-pointer"
                              style={{
                                borderColor: 'var(--border-subtle)',
                                color: 'var(--text-muted)',
                                backgroundColor: 'var(--bg-elevated)',
                              }}
                              aria-label={`删除 ${slot.playerName} 的存档`}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {tab === 'json' && (
            <div className="space-y-4">
              {/* Seed & Export */}
              <div
                className="rounded-xl border p-4 space-y-3"
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
              >
                <div className="text-xs font-bold" style={{ color: 'var(--text-primary)' }}>
                  本局种子码与存档导出
                </div>
                {game ? (
                  <>
                    <div
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2"
                      style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
                    >
                      <div className="text-xs">
                        <span style={{ color: 'var(--text-muted)' }}>World Seed：</span>
                        <code className="ml-1 font-mono font-bold" style={{ color: 'var(--accent-gold)' }}>
                          {game.seed}
                        </code>
                      </div>
                      <button
                        type="button"
                        onClick={() => void copyText(game.seed, 'seed', '已复制本局种子码！')}
                        className="inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-semibold cursor-pointer"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border-subtle)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        {copiedKey === 'seed' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                        {copiedKey === 'seed' ? '已复制' : '复制种子'}
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div
                        className="rounded-lg border p-3 space-y-2"
                        style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
                      >
                        <div>
                          <div className="text-xs font-bold" style={{ color: 'var(--text-primary)' }}>
                            完整备份存档
                          </div>
                          <p className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                            含完整世界进度，仅用于本地/跨设备恢复。
                          </p>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            onClick={handleDownloadJson}
                            className="inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-[11.5px] font-bold cursor-pointer"
                            style={{ backgroundColor: 'var(--accent-lime)', color: 'var(--accent-lime-ink)' }}
                          >
                            <Download className="h-3.5 w-3.5" />
                            导出完整存档（用于恢复）
                          </button>
                          <button
                            type="button"
                            onClick={handleCopyJson}
                            className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold cursor-pointer"
                            style={{
                              borderColor: 'var(--border-strong)',
                              backgroundColor: 'var(--bg-surface)',
                              color: 'var(--text-secondary)',
                            }}
                          >
                            {copiedKey === 'json' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                            {copiedKey === 'json' ? '已复制' : '复制'}
                          </button>
                        </div>
                      </div>

                      <div
                        className="rounded-lg border p-3 space-y-2"
                        style={{
                          backgroundColor: 'var(--bg-elevated)',
                          borderColor: 'color-mix(in srgb, var(--accent-gold) 36%, var(--border-subtle))',
                        }}
                      >
                        <div>
                          <div className="text-xs font-bold" style={{ color: 'var(--accent-gold)' }}>
                            无剧透生涯分享报告
                          </div>
                          <p className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                            已剥离隐藏 PA、内部概率与随机状态，安心晒图交流。
                          </p>
                        </div>
                        <label
                          className="inline-flex items-center gap-2 text-[11px] cursor-pointer select-none"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          <input
                            type="checkbox"
                            checked={includeSeedInShare}
                            onChange={(e) => setIncludeSeedInShare(e.target.checked)}
                            className="h-3.5 w-3.5 rounded accent-amber-500 cursor-pointer"
                          />
                          <span>附带复现种子码（可选）</span>
                        </label>
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            onClick={handleDownloadShareReport}
                            className="inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 text-[11.5px] font-bold cursor-pointer"
                            style={{
                              backgroundColor: 'color-mix(in srgb, var(--accent-gold) 18%, var(--bg-surface))',
                              borderColor: 'color-mix(in srgb, var(--accent-gold) 48%, transparent)',
                              color: 'var(--accent-gold)',
                            }}
                          >
                            <Download className="h-3.5 w-3.5" />
                            导出无剧透分享报告
                          </button>
                          <button
                            type="button"
                            onClick={handleCopyShareReport}
                            className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold cursor-pointer"
                            style={{
                              borderColor: 'var(--border-strong)',
                              backgroundColor: 'var(--bg-surface)',
                              color: 'var(--text-secondary)',
                            }}
                          >
                            {copiedKey === 'share' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                            {copiedKey === 'share' ? '已复制' : '复制'}
                          </button>
                        </div>
                      </div>
                    </div>
                  </>
                ) : (
                  <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                    当前无进行中存档，载入存档后可导出 JSON 或复制种子码。
                  </p>
                )}
              </div>

              {/* Import */}
              <div
                className="rounded-xl border p-4 space-y-3"
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold" style={{ color: 'var(--text-primary)' }}>
                    导入 JSON 存档
                  </span>
                  <button
                    type="button"
                    onClick={() => saveFileRef.current?.click()}
                    className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold cursor-pointer"
                    style={{
                      borderColor: 'var(--border-strong)',
                      backgroundColor: 'var(--bg-elevated)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    <Upload className="h-3 w-3" />
                    上传 .json 文件
                  </button>
                  <input
                    ref={saveFileRef}
                    type="file"
                    accept=".json,application/json"
                    onChange={handleSaveFileUpload}
                    className="hidden"
                  />
                </div>
                <textarea
                  rows={5}
                  value={importText}
                  onChange={(e) => setImportText(e.target.value)}
                  placeholder="在此粘贴导出的 pitchside-save JSON 内容..."
                  className="w-full rounded-lg border p-3 font-mono text-xs outline-none focus:ring-1"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                />
                <label className="inline-flex items-center gap-2 text-xs cursor-pointer select-none" style={{ color: 'var(--text-secondary)' }}>
                  <input
                    type="checkbox"
                    checked={importAsCopy}
                    onChange={(e) => setImportAsCopy(e.target.checked)}
                    className="h-3.5 w-3.5 rounded accent-emerald-500 cursor-pointer"
                  />
                  <span>作为新存档副本导入（不覆盖同 ID 旧档）</span>
                </label>
                {importStatus && (
                  <p
                    className="text-xs font-medium"
                    style={{ color: importStatus.ok ? 'var(--accent-emerald)' : 'var(--accent-crimson)' }}
                  >
                    {importStatus.msg}
                  </p>
                )}
                <div>
                  <button
                    type="button"
                    onClick={() => void handleImportSave()}
                    className="cta-stadium inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold cursor-pointer"
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                    校验并导入存档
                  </button>
                </div>
              </div>
            </div>
          )}

          {tab === 'packs' && (
            <div className="space-y-4">
              <div
                className="rounded-xl border p-4 space-y-3"
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold" style={{ color: 'var(--text-primary)' }}>
                      导入自定义世界数据包
                    </div>
                    <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      支持覆盖俱乐部/联赛/主帅补丁，需包含 packName 与 packVersion。
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setShowSample((v) => !v)}
                      className="rounded-lg border px-2.5 py-1 text-[11px] font-semibold cursor-pointer"
                      style={{
                        borderColor: 'var(--border-subtle)',
                        backgroundColor: 'var(--bg-elevated)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      {showSample ? '隐藏格式示例' : '查看示例'}
                    </button>
                    <button
                      type="button"
                      onClick={() => packFileRef.current?.click()}
                      className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold cursor-pointer"
                      style={{
                        borderColor: 'var(--border-strong)',
                        backgroundColor: 'var(--bg-elevated)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      <Upload className="h-3 w-3" />
                      上传文件
                    </button>
                    <input
                      ref={packFileRef}
                      type="file"
                      accept=".json,application/json"
                      onChange={handlePackFileUpload}
                      className="hidden"
                    />
                  </div>
                </div>

                {showSample && (
                  <pre
                    className="overflow-x-auto rounded-lg border p-3 text-[11px] font-mono leading-relaxed"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {SAMPLE_PACK_JSON}
                  </pre>
                )}

                <textarea
                  rows={5}
                  value={packText}
                  onChange={(e) => setPackText(e.target.value)}
                  placeholder='粘贴自定义数据包 JSON（包含 "packName"、"packVersion" 及 clubs/managers/leagues 补丁）...'
                  className="w-full rounded-lg border p-3 font-mono text-xs outline-none"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                />
                {packStatus && (
                  <p
                    className="text-xs font-medium"
                    style={{ color: packStatus.ok ? 'var(--accent-emerald)' : 'var(--accent-crimson)' }}
                  >
                    {packStatus.msg}
                  </p>
                )}
                <div>
                  <button
                    type="button"
                    onClick={() => void handleImportPack()}
                    className="cta-stadium inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold cursor-pointer"
                  >
                    <Globe className="h-3.5 w-3.5" />
                    校验并安装数据包
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <div className="text-xs font-bold" style={{ color: 'var(--text-secondary)' }}>
                  已安装数据包 ({customPacks.length})
                </div>
                {customPacks.length === 0 ? (
                  <div
                    className="rounded-xl border border-dashed py-8 text-center text-xs"
                    style={{
                      borderColor: 'var(--border-strong)',
                      backgroundColor: 'var(--bg-surface)',
                      color: 'var(--text-muted)',
                    }}
                  >
                    尚未安装任何自定义数据包。
                  </div>
                ) : (
                  customPacks.map((pack) => {
                    const confirming = confirmPackDeleteId === pack.id;
                    return (
                      <div
                        key={pack.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3.5"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border-subtle)',
                        }}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2 mb-1">
                            <span className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>
                              {pack.packName}
                            </span>
                            <span
                              className="rounded px-1.5 py-0.5 text-[11px] font-mono font-bold"
                              style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--accent-sky)' }}
                            >
                              v{pack.packVersion}
                            </span>
                            {pack.author && (
                              <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                                by {pack.author}
                              </span>
                            )}
                          </div>
                          {pack.description && (
                            <p className="text-xs mb-1" style={{ color: 'var(--text-secondary)' }}>
                              {pack.description}
                            </p>
                          )}
                          <div className="flex flex-wrap gap-3 text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                            <span>俱乐部补丁：{pack.clubs?.length ?? 0}</span>
                            <span>主帅补丁：{pack.managers?.length ?? 0}</span>
                            <span>联赛补丁：{pack.leagues?.length ?? 0}</span>
                          </div>
                        </div>

                        {confirming ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                void removeCustomPack(pack.id);
                                setConfirmPackDeleteId(null);
                              }}
                              className="rounded-lg px-2 py-1.5 text-[11px] font-bold cursor-pointer"
                              style={{
                                backgroundColor: 'color-mix(in srgb, var(--accent-crimson) 72%, #000000)',
                                color: '#ffffff',
                              }}
                            >
                              确认移除
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmPackDeleteId(null)}
                              className="rounded-lg border px-2 py-1.5 text-[11px] cursor-pointer"
                              style={{
                                backgroundColor: 'var(--bg-elevated)',
                                borderColor: 'var(--border-subtle)',
                                color: 'var(--text-muted)',
                              }}
                            >
                              取消
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmPackDeleteId(pack.id)}
                            className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs cursor-pointer"
                            style={{
                              borderColor: 'var(--border-subtle)',
                              color: 'var(--text-muted)',
                              backgroundColor: 'var(--bg-elevated)',
                            }}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            删除
                          </button>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default SaveLoadModal;
