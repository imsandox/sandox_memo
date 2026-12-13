import React, { useEffect, useState } from 'react';
import { Loader2, RotateCcw, Trash2 } from 'lucide-react';
import type { EntryDTO } from '@sandox-memo/shared';
import { api, ApiError } from '../lib/api.js';
import { MarkdownContent } from '../components/MarkdownContent.js';

export const TrashPage: React.FC = () => {
  const [entries, setEntries] = useState<EntryDTO[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const loadTrash = async () => {
    setLoading(true);
    try {
      const res = await api.getEntries({ deleted: true, limit: 100 });
      setEntries(res.items);
      setTotal(res.total);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadTrash();
  }, []);

  const handleRestore = async (id: string) => {
    setBusyId(id);
    try {
      await api.restoreEntry(id);
      setEntries((prev) => prev.filter((e) => e.id !== id));
      setTotal((t) => Math.max(0, t - 1));
      setMsg('已成功还原至时间轴');
      window.dispatchEvent(new Event('smemo:entries-changed'));
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : '还原失败');
    } finally {
      setBusyId(null);
    }
  };

  const handlePermanentDelete = async (id: string) => {
    if (!window.confirm('永久删除后将无法找回这条日记（关联图片如有残留可在设置页清理孤立媒体）。确认继续？')) {
      return;
    }
    setBusyId(id);
    try {
      await api.deleteEntry(id, true);
      setEntries((prev) => prev.filter((e) => e.id !== id));
      setTotal((t) => Math.max(0, t - 1));
      setMsg('已永久删除');
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : '删除失败');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="max-w-[780px] mx-auto px-4 sm:px-6 py-5 lg:py-7 space-y-5">
      <div>
        <h1 className="text-lg font-semibold tracking-tight flex items-center gap-2">
          <Trash2 className="w-5 h-5 text-indigo-500" />
          回收站
        </h1>
        <p className="text-xs text-[#6B7280] dark:text-gray-400 mt-0.5 tabular-nums">
          {loading ? '加载中...' : `共 ${total} 条已软删除的日记，可随时还原或永久清理`}
        </p>
      </div>

      {msg && (
        <div className="rounded-xl bg-indigo-50 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-900/50 px-4 py-2 text-xs text-indigo-700 dark:text-indigo-300">
          {msg}
        </div>
      )}

      {loading ? (
        <div className="py-16 flex flex-col items-center gap-2 text-gray-400">
          <Loader2 className="w-6 h-6 animate-spin text-indigo-500" />
          <span className="text-xs">加载回收站...</span>
        </div>
      ) : entries.length === 0 ? (
        <div className="rounded-2xl bg-white dark:bg-[#13161B] border border-[#E5E7EB] dark:border-[#232830] py-16 text-center text-sm text-gray-500 dark:text-gray-400">
          回收站空空如也
        </div>
      ) : (
        <div className="space-y-3">
          {entries.map((entry) => (
            <article
              key={entry.id}
              className="rounded-xl bg-white dark:bg-[#13161B] border border-[#E5E7EB] dark:border-[#232830] p-4 space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 text-gray-500 tabular-nums">
                  <span className="font-semibold text-[#111827] dark:text-[#F3F4F6]">
                    {entry.entryDate}
                  </span>
                  {entry.entryTime && <span>{entry.entryTime}</span>}
                  {entry.deletedAt && (
                    <span className="text-[11px] text-gray-400">
                      删除于 {entry.deletedAt.slice(0, 16).replace('T', ' ')}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busyId === entry.id}
                    onClick={() => void handleRestore(entry.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 hover:bg-indigo-100 font-medium transition"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    还原
                  </button>
                  <button
                    type="button"
                    disabled={busyId === entry.id}
                    onClick={() => void handlePermanentDelete(entry.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 hover:bg-rose-100 font-medium transition"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    永久删除
                  </button>
                </div>
              </div>

              {entry.title && <h3 className="text-sm font-semibold">{entry.title}</h3>}
              <div className="opacity-80">
                <MarkdownContent content={entry.contentMd} />
              </div>

              {entry.media.length > 0 && (
                <div className="flex gap-1.5 overflow-x-auto pt-1">
                  {entry.media.map((m) => (
                    <img
                      key={m.id}
                      src={m.thumbUrl}
                      alt=""
                      className="w-14 h-14 rounded-lg object-cover border border-black/5"
                    />
                  ))}
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
};
