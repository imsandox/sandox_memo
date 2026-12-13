import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Download,
  FileArchive,
  HardDrive,
  Loader2,
  RefreshCw,
  RotateCcw,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  AppSettingsDTO,
  BackupDTO,
  BackupVerifyPreviewDTO,
  MediaStatsDTO,
} from '@sandox-memo/shared';
import { api, ApiError } from '../../lib/api.js';

function formatBytes(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let val = bytes;
  let i = 0;
  while (val >= 1024 && i < units.length - 1) {
    val /= 1024;
    i += 1;
  }
  return `${val.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

interface Props {
  settings: AppSettingsDTO | null;
  onSaveSettings: (patch: Partial<AppSettingsDTO>) => Promise<void>;
  onFlash: (msg: string, isError?: boolean) => void;
}

export const BackupAndMediaSection: React.FC<Props> = ({
  settings,
  onSaveSettings,
  onFlash,
}) => {
  const [mediaStats, setMediaStats] = useState<MediaStatsDTO | null>(null);
  const [backups, setBackups] = useState<BackupDTO[]>([]);
  const [backupTotalBytes, setBackupTotalBytes] = useState(0);

  const [backupNote, setBackupNote] = useState('');
  const [creatingBackup, setCreatingBackup] = useState(false);
  const [cleaningOrphans, setCleaningOrphans] = useState(false);
  const [rebuildingThumbs, setRebuildingThumbs] = useState(false);

  const [cronInput, setCronInput] = useState(settings?.backupCron ?? '0 3 * * *');
  const [retentionInput, setRetentionInput] = useState(String(settings?.backupRetentionDays ?? 14));

  // Safe restore flow state
  const [verifying, setVerifying] = useState(false);
  const [restorePreview, setRestorePreview] = useState<BackupVerifyPreviewDTO | null>(null);
  const [confirmWord, setConfirmWord] = useState('');
  const [restoring, setRestoring] = useState(false);
  const uploadInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (settings) {
      setCronInput(settings.backupCron);
      setRetentionInput(String(settings.backupRetentionDays));
    }
  }, [settings]);

  const loadAll = async () => {
    const [ms, bk] = await Promise.all([
      api.getMediaStats().catch(() => null),
      api.getBackups().catch(() => ({ items: [], totalBytes: 0 })),
    ]);
    if (ms) setMediaStats(ms);
    setBackups(bk.items);
    setBackupTotalBytes(bk.totalBytes);
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const handleCleanupOrphans = async () => {
    if (!window.confirm('确定清理所有未绑定日记且超过 24 小时的孤立图片吗？')) return;
    setCleaningOrphans(true);
    try {
      const res = await api.cleanupOrphanMedia(24);
      await loadAll();
      onFlash(`已清理 ${res.deletedCount} 张孤立图片，释放 ${formatBytes(res.freedBytes)}`);
    } catch (err) {
      onFlash(err instanceof ApiError ? err.message : '清理失败', true);
    } finally {
      setCleaningOrphans(false);
    }
  };

  const handleRebuildThumbs = async () => {
    setRebuildingThumbs(true);
    try {
      const res = await api.rebuildThumbs(false);
      await loadAll();
      onFlash(`缩略图补齐完成：重建 ${res.rebuiltCount} 张，失败 ${res.failedCount} 张`);
    } catch (err) {
      onFlash(err instanceof ApiError ? err.message : '重建失败', true);
    } finally {
      setRebuildingThumbs(false);
    }
  };

  const handleCreateBackup = async () => {
    setCreatingBackup(true);
    try {
      await api.createBackup(backupNote.trim() || undefined);
      setBackupNote('');
      await loadAll();
      onFlash('全量备份已生成（含 SQLite 一致性快照 + 原图 + SHA-256 校验清单）');
    } catch (err) {
      onFlash(err instanceof ApiError ? err.message : '备份失败', true);
    } finally {
      setCreatingBackup(false);
    }
  };

  const handleDeleteBackup = async (b: BackupDTO) => {
    if (!window.confirm(`确定删除备份文件 ${b.filename} 吗？`)) return;
    try {
      await api.deleteBackup(b.id);
      await loadAll();
      onFlash('备份已删除');
    } catch (err) {
      onFlash(err instanceof ApiError ? err.message : '删除失败', true);
    }
  };

  const handleVerifyUpload = async (file: File) => {
    setVerifying(true);
    setRestorePreview(null);
    setConfirmWord('');
    try {
      const preview = await api.verifyBackupFile(file);
      setRestorePreview(preview);
      onFlash('备份包校验通过，请核对摘要并输入 RESTORE 确认恢复');
    } catch (err) {
      onFlash(err instanceof ApiError ? err.message : '备份校验失败', true);
    } finally {
      setVerifying(false);
    }
  };

  const handleVerifyExisting = async (backupId: string) => {
    setVerifying(true);
    setRestorePreview(null);
    setConfirmWord('');
    try {
      const preview = await api.verifyBackupById(backupId);
      setRestorePreview(preview);
      onFlash('服务器备份校验通过，请核对摘要并输入 RESTORE 确认恢复');
    } catch (err) {
      onFlash(err instanceof ApiError ? err.message : '备份校验失败', true);
    } finally {
      setVerifying(false);
    }
  };

  const handleExecuteRestore = async () => {
    if (!restorePreview || confirmWord.trim() !== 'RESTORE') return;
    setRestoring(true);
    try {
      const res = await api.restoreBackup({
        restoreToken: restorePreview.restoreToken,
        confirmWord: confirmWord.trim(),
      });
      setRestorePreview(null);
      setConfirmWord('');
      await loadAll();
      window.dispatchEvent(new Event('smemo:entries-changed'));
      onFlash(
        `安全恢复成功！已自动生成恢复前快照 ${res.preRestoreBackup.filename}，当前共恢复 ${res.restoredEntries} 条日记、${res.restoredMedia} 张图片`
      );
    } catch (err) {
      onFlash(err instanceof ApiError ? err.message : '恢复失败', true);
    } finally {
      setRestoring(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Media Assets Maintenance */}
      <section className="rounded-xl bg-white dark:bg-[#13161B] border border-[#E5E7EB] dark:border-[#232830] p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold flex items-center gap-1.5">
              <HardDrive className="w-4 h-4 text-indigo-500" />
              本地图片资产维护
            </h2>
            <p className="text-xs text-gray-400 mt-0.5">
              全部原图与 WebP 缩略图均私有存储在服务器本地数据卷
            </p>
          </div>
        </div>

        {mediaStats && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs tabular-nums">
            <div className="rounded-lg bg-[#FAFAFA] dark:bg-white/[0.03] p-3 border border-gray-100 dark:border-white/5">
              <div className="text-gray-400">总图片数</div>
              <div className="text-lg font-bold mt-0.5">{mediaStats.totalMedia}</div>
            </div>
            <div className="rounded-lg bg-[#FAFAFA] dark:bg-white/[0.03] p-3 border border-gray-100 dark:border-white/5">
              <div className="text-gray-400">占用空间</div>
              <div className="text-lg font-bold mt-0.5">{formatBytes(mediaStats.totalBytes)}</div>
            </div>
            <div className="rounded-lg bg-[#FAFAFA] dark:bg-white/[0.03] p-3 border border-gray-100 dark:border-white/5">
              <div className="text-gray-400">孤立图片</div>
              <div className="text-lg font-bold mt-0.5">
                {mediaStats.orphanCount}{' '}
                <span className="text-[11px] font-normal text-gray-400">
                  ({formatBytes(mediaStats.orphanBytes)})
                </span>
              </div>
            </div>
            <div className="rounded-lg bg-[#FAFAFA] dark:bg-white/[0.03] p-3 border border-gray-100 dark:border-white/5">
              <div className="text-gray-400">缺失缩略图</div>
              <div className="text-lg font-bold mt-0.5">{mediaStats.missingThumbCount}</div>
            </div>
          </div>
        )}

        <div className="flex flex-wrap gap-2 text-xs">
          <button
            type="button"
            disabled={cleaningOrphans}
            onClick={() => void handleCleanupOrphans()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E5E7EB] dark:border-[#232830] hover:border-rose-400 hover:text-rose-600 transition"
          >
            {cleaningOrphans ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Trash2 className="w-3.5 h-3.5" />
            )}
            清理孤立媒体（&gt;24h）
          </button>
          <button
            type="button"
            disabled={rebuildingThumbs}
            onClick={() => void handleRebuildThumbs()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E5E7EB] dark:border-[#232830] hover:border-indigo-400 transition"
          >
            {rebuildingThumbs ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" />
            )}
            补齐缺失缩略图
          </button>
        </div>
      </section>

      {/* Scheduled Backup Strategy & Open Markdown Export */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <section className="rounded-xl bg-white dark:bg-[#13161B] border border-[#E5E7EB] dark:border-[#232830] p-5 space-y-3 text-xs">
          <h2 className="text-sm font-semibold">定时自动备份策略</h2>
          <div className="space-y-2.5">
            <div>
              <label className="block text-gray-400 mb-1">Cron 表达式（默认每日 03:00）</label>
              <input
                type="text"
                value={cronInput}
                onChange={(e) => setCronInput(e.target.value)}
                className="w-full px-3 py-1.5 rounded-lg border border-[#E5E7EB] dark:border-[#232830] bg-[#FAFAFA] dark:bg-[#0B0D10] font-mono"
              />
            </div>
            <div>
              <label className="block text-gray-400 mb-1">自动备份保留份数</label>
              <input
                type="number"
                min={1}
                max={365}
                value={retentionInput}
                onChange={(e) => setRetentionInput(e.target.value)}
                className="w-full px-3 py-1.5 rounded-lg border border-[#E5E7EB] dark:border-[#232830] bg-[#FAFAFA] dark:bg-[#0B0D10] tabular-nums"
              />
            </div>
            <button
              type="button"
              onClick={() =>
                void onSaveSettings({
                  backupCron: cronInput.trim(),
                  backupRetentionDays: Number(retentionInput) || 14,
                })
              }
              className="px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-medium transition"
            >
              保存定时策略
            </button>
          </div>
        </section>

        <section className="rounded-xl bg-white dark:bg-[#13161B] border border-[#E5E7EB] dark:border-[#232830] p-5 flex flex-col justify-between space-y-3 text-xs">
          <div>
            <h2 className="text-sm font-semibold flex items-center gap-1.5">
              <FileArchive className="w-4 h-4 text-indigo-500" />
              开放格式导出（反锁定保障）
            </h2>
            <p className="text-gray-400 mt-1 leading-relaxed">
              按 <code className="px-1 rounded bg-gray-100 dark:bg-white/[0.06]">YYYY/YYYYMM.md</code>{' '}
              + <code className="px-1 rounded bg-gray-100 dark:bg-white/[0.06]">assets/</code>{' '}
              导出纯文本 Markdown 与全部原图（.zip），即使未来脱离本系统也能随时完整阅读。
            </p>
          </div>
          <div>
            <a
              href="/api/v1/export/markdown"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-indigo-300 dark:border-indigo-700 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 font-medium hover:bg-indigo-100 transition"
            >
              <Download className="w-3.5 h-3.5" />
              导出可读 Markdown 归档 (.zip)
            </a>
          </div>
        </section>
      </div>

      {/* Full Backups & Safe Restore */}
      <section className="rounded-xl bg-white dark:bg-[#13161B] border border-[#E5E7EB] dark:border-[#232830] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold flex items-center gap-1.5">
              <Archive className="w-4 h-4 text-indigo-500" />
              全量备份与安全恢复（.tar.gz）
            </h2>
            <p className="text-xs text-gray-400 mt-0.5 tabular-nums">
              已保存 {backups.length} 份备份 · 共占用 {formatBytes(backupTotalBytes)}
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <input
              ref={uploadInputRef}
              type="file"
              accept=".tar.gz,.tgz,application/gzip"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) {
                  void handleVerifyUpload(f);
                  e.target.value = '';
                }
              }}
            />
            <button
              type="button"
              disabled={verifying}
              onClick={() => uploadInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E5E7EB] dark:border-[#232830] hover:border-indigo-400 transition"
            >
              {verifying ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Upload className="w-3.5 h-3.5" />
              )}
              上传备份包恢复
            </button>
          </div>
        </div>

        {/* Manual Trigger */}
        <div className="flex flex-col sm:flex-row gap-2 text-xs">
          <input
            type="text"
            value={backupNote}
            onChange={(e) => setBackupNote(e.target.value)}
            placeholder="备份备注（可选，如 升级前手动备份）"
            className="flex-1 px-3 py-2 rounded-lg border border-[#E5E7EB] dark:border-[#232830] bg-[#FAFAFA] dark:bg-[#0B0D10]"
          />
          <button
            type="button"
            disabled={creatingBackup}
            onClick={() => void handleCreateBackup()}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-medium transition"
          >
            {creatingBackup ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Archive className="w-3.5 h-3.5" />
            )}
            立即全量备份
          </button>
        </div>

        {/* Restore Preview & Confirmation Box */}
        {restorePreview && (
          <div className="rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50/70 dark:bg-amber-950/30 p-4 space-y-3 text-xs">
            <div className="flex items-start gap-2 text-amber-800 dark:text-amber-200">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold">安全恢复预览（SHA-256 全部校验通过）</div>
                <div className="mt-1 space-y-0.5 tabular-nums text-[11px]">
                  <div>备份时间：{restorePreview.manifest.createdAt.slice(0, 19).replace('T', ' ')}</div>
                  <div>
                    备份包含：{restorePreview.manifest.entryCount} 条日记 ·{' '}
                    {restorePreview.manifest.mediaCount} 张照片（共 {restorePreview.manifest.fileCount} 个校验文件）
                  </div>
                  <div>
                    当前线上：{restorePreview.currentStats.entryCount} 条日记 ·{' '}
                    {restorePreview.currentStats.mediaCount} 张照片
                  </div>
                  <div className="text-amber-700 dark:text-amber-300 pt-1">
                    执行恢复前系统会自动对当前线上数据打一份 pre-restore 快照；若发生异常将自动回滚。
                  </div>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={confirmWord}
                onChange={(e) => setConfirmWord(e.target.value)}
                placeholder="请输入 RESTORE 确认恢复"
                className="px-3 py-1.5 rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-[#0B0D10] font-mono text-xs"
              />
              <button
                type="button"
                disabled={restoring || confirmWord.trim() !== 'RESTORE'}
                onClick={() => void handleExecuteRestore()}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-40 text-white font-medium transition"
              >
                {restoring ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RotateCcw className="w-3.5 h-3.5" />
                )}
                确认执行恢复
              </button>
              <button
                type="button"
                onClick={() => setRestorePreview(null)}
                className="px-3 py-1.5 text-gray-500 hover:text-gray-700"
              >
                取消
              </button>
            </div>
          </div>
        )}

        {/* Backup List */}
        <div className="divide-y divide-[#E5E7EB] dark:divide-[#232830] text-xs">
          {backups.length === 0 ? (
            <div className="py-6 text-center text-gray-400">暂无备份记录，点击上方按钮立即创建</div>
          ) : (
            backups.map((b) => (
              <div key={b.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[11px] font-medium truncate">{b.filename}</span>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] ${
                        b.kind === 'pre_restore'
                          ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300'
                          : b.kind === 'scheduled'
                            ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                            : 'bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300'
                      }`}
                    >
                      {b.kind === 'pre_restore'
                        ? '恢复前快照'
                        : b.kind === 'scheduled'
                          ? '定时自动'
                          : '手动备份'}
                    </span>
                  </div>
                  <div className="text-[11px] text-gray-400 mt-0.5 tabular-nums">
                    {b.createdAt.slice(0, 16).replace('T', ' ')} · {formatBytes(b.sizeBytes)} ·{' '}
                    {b.entryCount ?? 0} 条日记 · {b.mediaCount ?? 0} 张图
                    {b.note ? ` · ${b.note}` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <a
                    href={`/api/v1/backups/${encodeURIComponent(b.id)}/download`}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#E5E7EB] dark:border-[#232830] hover:border-indigo-400 transition"
                  >
                    <Download className="w-3.5 h-3.5" />
                    下载
                  </a>
                  <button
                    type="button"
                    disabled={verifying}
                    onClick={() => void handleVerifyExisting(b.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#E5E7EB] dark:border-[#232830] hover:border-amber-400 hover:text-amber-600 transition"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    恢复
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteBackup(b)}
                    className="p-1.5 rounded-lg text-gray-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition"
                    title="删除备份"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
};
