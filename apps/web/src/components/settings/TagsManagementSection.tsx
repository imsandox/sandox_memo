import React, { useEffect, useState } from 'react';
import { GitMerge, Pin, Plus, Tag, Trash2 } from 'lucide-react';
import type { TagDTO } from '@sandox-memo/shared';
import { api, ApiError } from '../../lib/api.js';

interface Props {
  onFlash: (msg: string, isError?: boolean) => void;
}

export const TagsManagementSection: React.FC<Props> = ({ onFlash }) => {
  const [tags, setTags] = useState<TagDTO[]>([]);
  const [newName, setNewName] = useState('');
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editName, setEditName] = useState('');
  const [mergeSource, setMergeSource] = useState<string>('');
  const [mergeTarget, setMergeTarget] = useState<string>('');

  const loadTags = async () => {
    const res = await api.getTags().catch(() => ({ items: [] }));
    setTags(res.items);
  };

  useEffect(() => {
    void loadTags();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    try {
      await api.createTag({ name: newName.trim() });
      setNewName('');
      await loadTags();
      window.dispatchEvent(new Event('smemo:entries-changed'));
      onFlash('标签已创建');
    } catch (err) {
      onFlash(err instanceof ApiError ? err.message : '创建失败', true);
    }
  };

  const handleRename = async (id: number) => {
    if (!editName.trim()) return;
    try {
      await api.updateTag(id, { name: editName.trim() });
      setEditingId(null);
      await loadTags();
      window.dispatchEvent(new Event('smemo:entries-changed'));
      onFlash('标签已重命名');
    } catch (err) {
      onFlash(err instanceof ApiError ? err.message : '修改失败', true);
    }
  };

  const handleTogglePin = async (tag: TagDTO) => {
    try {
      await api.updateTag(tag.id, { isPinned: !tag.isPinned });
      await loadTags();
      window.dispatchEvent(new Event('smemo:entries-changed'));
    } catch (err) {
      onFlash(err instanceof ApiError ? err.message : '更新失败', true);
    }
  };

  const handleDelete = async (tag: TagDTO) => {
    if (!window.confirm(`确定删除标签 #${tag.name} 吗？（不会删除日记本身，仅解除关联）`)) return;
    try {
      await api.deleteTag(tag.id);
      await loadTags();
      window.dispatchEvent(new Event('smemo:entries-changed'));
      onFlash(`已删除标签 #${tag.name}`);
    } catch (err) {
      onFlash(err instanceof ApiError ? err.message : '删除失败', true);
    }
  };

  const handleMerge = async (e: React.FormEvent) => {
    e.preventDefault();
    const src = Number(mergeSource);
    const dst = Number(mergeTarget);
    if (!src || !dst || src === dst) {
      onFlash('请选择两个不同的标签进行合并', true);
      return;
    }
    const srcTag = tags.find((t) => t.id === src);
    const dstTag = tags.find((t) => t.id === dst);
    if (
      !window.confirm(
        `确定将 #${srcTag?.name} 合并进 #${dstTag?.name} 吗？合并后 #${srcTag?.name} 将被删除，其关联日记全部归入 #${dstTag?.name}。`
      )
    ) {
      return;
    }
    try {
      await api.mergeTags(src, dst);
      setMergeSource('');
      setMergeTarget('');
      await loadTags();
      window.dispatchEvent(new Event('smemo:entries-changed'));
      onFlash(`已成功将 #${srcTag?.name} 合并至 #${dstTag?.name}`);
    } catch (err) {
      onFlash(err instanceof ApiError ? err.message : '合并失败', true);
    }
  };

  return (
    <div className="space-y-5">
      {/* Create & Merge */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <section className="rounded-xl bg-white dark:bg-[#13161B] border border-[#E5E7EB] dark:border-[#232830] p-5 space-y-3">
          <h2 className="text-sm font-semibold flex items-center gap-1.5">
            <Tag className="w-4 h-4 text-indigo-500" />
            新建标签
          </h2>
          <form onSubmit={handleCreate} className="flex gap-2 text-xs">
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="输入新标签名（如 摄影）"
              required
              className="flex-1 px-3 py-2 rounded-lg border border-[#E5E7EB] dark:border-[#232830] bg-[#FAFAFA] dark:bg-[#0B0D10]"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1 px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-medium transition"
            >
              <Plus className="w-3.5 h-3.5" />
              创建
            </button>
          </form>
        </section>

        <section className="rounded-xl bg-white dark:bg-[#13161B] border border-[#E5E7EB] dark:border-[#232830] p-5 space-y-3">
          <h2 className="text-sm font-semibold flex items-center gap-1.5">
            <GitMerge className="w-4 h-4 text-indigo-500" />
            合并相近标签
          </h2>
          <form onSubmit={handleMerge} className="flex flex-wrap items-center gap-2 text-xs">
            <select
              value={mergeSource}
              onChange={(e) => setMergeSource(e.target.value)}
              className="flex-1 min-w-[110px] px-2.5 py-2 rounded-lg border border-[#E5E7EB] dark:border-[#232830] bg-[#FAFAFA] dark:bg-[#0B0D10]"
            >
              <option value="">源标签（将被删）</option>
              {tags.map((t) => (
                <option key={t.id} value={t.id}>
                  #{t.name} ({t.entryCount ?? 0})
                </option>
              ))}
            </select>
            <span className="text-gray-400">→</span>
            <select
              value={mergeTarget}
              onChange={(e) => setMergeTarget(e.target.value)}
              className="flex-1 min-w-[110px] px-2.5 py-2 rounded-lg border border-[#E5E7EB] dark:border-[#232830] bg-[#FAFAFA] dark:bg-[#0B0D10]"
            >
              <option value="">目标标签（保留）</option>
              {tags.map((t) => (
                <option key={t.id} value={t.id}>
                  #{t.name} ({t.entryCount ?? 0})
                </option>
              ))}
            </select>
            <button
              type="submit"
              className="px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-medium transition"
            >
              合并
            </button>
          </form>
        </section>
      </div>

      {/* Tag List */}
      <section className="rounded-xl bg-white dark:bg-[#13161B] border border-[#E5E7EB] dark:border-[#232830] p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">全部标签（{tags.length}）</h2>
          <span className="text-[11px] text-gray-400">置顶标签将优先显示在侧边栏与编辑器</span>
        </div>
        <div className="divide-y divide-[#E5E7EB] dark:divide-[#232830] text-xs">
          {tags.map((tag) => (
            <div key={tag.id} className="py-2.5 flex items-center justify-between gap-3">
              {editingId === tag.id ? (
                <div className="flex items-center gap-2 flex-1">
                  <input
                    type="text"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void handleRename(tag.id);
                      if (e.key === 'Escape') setEditingId(null);
                    }}
                    className="px-2.5 py-1 rounded border border-indigo-400 bg-[#FAFAFA] dark:bg-[#0B0D10] text-xs"
                    autoFocus
                  />
                  <button
                    type="button"
                    onClick={() => void handleRename(tag.id)}
                    className="px-2.5 py-1 rounded bg-indigo-600 text-white"
                  >
                    保存
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingId(null)}
                    className="text-gray-400 hover:text-gray-600"
                  >
                    取消
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="font-medium text-sm">#{tag.name}</span>
                  <span className="text-[11px] text-gray-400 tabular-nums">
                    {tag.entryCount ?? 0} 条日记
                  </span>
                  {tag.isPinned && (
                    <span className="px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-300 text-[10px]">
                      已置顶
                    </span>
                  )}
                </div>
              )}

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleTogglePin(tag)}
                  className={`p-1.5 rounded-lg transition ${
                    tag.isPinned
                      ? 'text-amber-500 bg-amber-50 dark:bg-amber-950/40'
                      : 'text-gray-400 hover:text-amber-500 hover:bg-gray-100 dark:hover:bg-white/[0.06]'
                  }`}
                  title={tag.isPinned ? '取消置顶' : '置顶常用'}
                >
                  <Pin className={`w-3.5 h-3.5 ${tag.isPinned ? 'fill-current' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditingId(tag.id);
                    setEditName(tag.name);
                  }}
                  className="px-2 py-1 rounded-lg text-gray-500 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-950/30 transition"
                >
                  改名
                </button>
                <button
                  type="button"
                  onClick={() => void handleDelete(tag)}
                  className="p-1.5 rounded-lg text-gray-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition"
                  title="删除标签"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
