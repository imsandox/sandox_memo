import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Calendar, Image as ImageIcon, MapPin, Search, Star, Tag, X } from 'lucide-react';
import type { EntryDTO, TagDTO } from '@sandox-memo/shared';
import { api } from '../lib/api.js';

interface GlobalSearchModalProps {
  open: boolean;
  onClose: () => void;
  tags: TagDTO[];
}

function highlightMatch(text: string, query: string): React.ReactNode {
  if (!query.trim()) return text;
  const terms = query
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (terms.length === 0) return text;
  const regex = new RegExp(`(${terms.join('|')})`, 'gi');
  const parts = text.split(regex);
  return parts.map((part, i) =>
    regex.test(part) ? (
      <mark
        key={i}
        className="bg-indigo-100 dark:bg-indigo-500/30 text-indigo-800 dark:text-indigo-200 rounded px-0.5"
      >
        {part}
      </mark>
    ) : (
      part
    )
  );
}

export const GlobalSearchModal: React.FC<GlobalSearchModalProps> = ({
  open,
  onClose,
  tags,
}) => {
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState('');
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [tagMode, setTagMode] = useState<'and' | 'or'>('and');
  const [hasMedia, setHasMedia] = useState<boolean | undefined>(undefined);
  const [pinnedOnly, setPinnedOnly] = useState<boolean>(false);
  const [year, setYear] = useState<string>('');
  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');
  const [city, setCity] = useState('');
  const [results, setResults] = useState<EntryDTO[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    const hasAnyFilter =
      q.trim().length > 0 ||
      selectedTags.length > 0 ||
      hasMedia !== undefined ||
      pinnedOnly ||
      year.length === 4 ||
      fromDate.length === 10 ||
      toDate.length === 10 ||
      city.trim().length > 0;

    if (!hasAnyFilter) {
      setResults([]);
      setTotal(0);
      return;
    }

    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await api.getEntries({
          q: q.trim() || undefined,
          tags: selectedTags.length > 0 ? selectedTags : undefined,
          tagMode,
          hasMedia,
          pinned: pinnedOnly ? true : undefined,
          year: !fromDate && !toDate && year.length === 4 ? Number(year) : undefined,
          from: fromDate.length === 10 ? fromDate : undefined,
          to: toDate.length === 10 ? toDate : undefined,
          city: city.trim() || undefined,
          limit: 15,
        });
        setResults(res.items);
        setTotal(res.total);
      } catch {
        setResults([]);
        setTotal(0);
      } finally {
        setLoading(false);
      }
    }, 180);

    return () => clearTimeout(timer);
  }, [open, q, selectedTags, tagMode, hasMedia, pinnedOnly, year, fromDate, toDate, city]);

  if (!open) return null;

  const toggleTag = (name: string) => {
    setSelectedTags((prev) =>
      prev.includes(name) ? prev.filter((t) => t !== name) : [...prev, name]
    );
  };

  const applyToTimeline = () => {
    const sp = new URLSearchParams();
    if (q.trim()) sp.set('q', q.trim());
    if (selectedTags.length > 0) sp.set('tags', selectedTags.join(','));
    if (selectedTags.length > 1) sp.set('tagMode', tagMode);
    if (hasMedia !== undefined) sp.set('hasMedia', String(hasMedia));
    if (pinnedOnly) sp.set('pinned', 'true');
    if (fromDate.length === 10) sp.set('from', fromDate);
    if (toDate.length === 10) sp.set('to', toDate);
    if (!fromDate && !toDate && year.length === 4) sp.set('year', year);
    if (city.trim()) sp.set('city', city.trim());
    onClose();
    navigate(`/${sp.toString() ? `?${sp.toString()}` : ''}`);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[8vh] px-4 bg-black/45 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl rounded-2xl bg-white dark:bg-[#13161B] border border-[#E5E7EB] dark:border-[#232830] shadow-2xl overflow-hidden flex flex-col max-h-[82vh]">
        {/* Search Input */}
        <div className="flex items-center gap-2.5 px-4 py-3.5 border-b border-[#E5E7EB] dark:border-[#232830]">
          <Search className="w-4 h-4 text-gray-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') applyToTimeline();
            }}
            placeholder="搜索 13 年记忆（支持中文关键词、地点、天气）..."
            className="flex-1 bg-transparent text-sm text-[#111827] dark:text-[#F3F4F6] placeholder:text-gray-400 focus:outline-none"
          />
          {q && (
            <button
              type="button"
              onClick={() => setQ('')}
              className="p-1 rounded hover:bg-gray-100 dark:hover:bg-white/[0.06] text-gray-400"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <kbd className="hidden sm:inline-block px-1.5 py-0.5 text-[11px] rounded border border-gray-200 dark:border-gray-700 text-gray-400">
            ESC
          </kbd>
        </div>

        {/* Multi-dimensional Filters */}
        <div className="px-4 py-2.5 border-b border-[#E5E7EB] dark:border-[#232830] bg-[#FAFAFA] dark:bg-[#0B0D10]/60 space-y-2">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="inline-flex items-center gap-1 rounded-lg bg-white dark:bg-[#13161B] border border-gray-200 dark:border-[#232830] px-2 py-1">
              <Calendar className="w-3.5 h-3.5 text-gray-400" />
              <input
                type="text"
                value={year}
                onChange={(e) => {
                  setYear(e.target.value.replace(/\D/g, '').slice(0, 4));
                  setFromDate('');
                  setToDate('');
                }}
                placeholder="年份(如2025)"
                className="w-20 bg-transparent focus:outline-none tabular-nums"
              />
            </div>

            <div className="inline-flex items-center gap-1 rounded-lg bg-white dark:bg-[#13161B] border border-gray-200 dark:border-[#232830] px-2 py-1 tabular-nums">
              <input
                type="date"
                value={fromDate}
                onChange={(e) => {
                  setFromDate(e.target.value);
                  if (e.target.value) setYear('');
                }}
                title="开始日期"
                className="bg-transparent focus:outline-none text-[11px]"
              />
              <span className="text-gray-400">~</span>
              <input
                type="date"
                value={toDate}
                onChange={(e) => {
                  setToDate(e.target.value);
                  if (e.target.value) setYear('');
                }}
                title="结束日期"
                className="bg-transparent focus:outline-none text-[11px]"
              />
            </div>

            <div className="inline-flex items-center gap-1 rounded-lg bg-white dark:bg-[#13161B] border border-gray-200 dark:border-[#232830] px-2 py-1">
              <MapPin className="w-3.5 h-3.5 text-gray-400" />
              <input
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="城市(如示例市)"
                className="w-24 bg-transparent focus:outline-none"
              />
            </div>

            <button
              type="button"
              onClick={() =>
                setHasMedia((prev) => (prev === undefined ? true : prev === true ? false : undefined))
              }
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border transition ${
                hasMedia === true
                  ? 'bg-indigo-50 border-indigo-300 text-indigo-700 dark:bg-indigo-950/60 dark:border-indigo-700 dark:text-indigo-300'
                  : hasMedia === false
                    ? 'bg-amber-50 border-amber-300 text-amber-700 dark:bg-amber-950/60 dark:border-amber-700 dark:text-amber-300'
                    : 'bg-white dark:bg-[#13161B] border-gray-200 dark:border-[#232830] text-gray-600 dark:text-gray-400'
              }`}
            >
              <ImageIcon className="w-3.5 h-3.5" />
              {hasMedia === true ? '仅看图文' : hasMedia === false ? '仅看纯文字' : '图文不限'}
            </button>

            <button
              type="button"
              onClick={() => setPinnedOnly((p) => !p)}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border transition ${
                pinnedOnly
                  ? 'bg-amber-50 border-amber-300 text-amber-700 dark:bg-amber-950/60 dark:border-amber-700 dark:text-amber-300'
                  : 'bg-white dark:bg-[#13161B] border-gray-200 dark:border-[#232830] text-gray-600 dark:text-gray-400'
              }`}
            >
              <Star className={`w-3.5 h-3.5 ${pinnedOnly ? 'fill-amber-400' : ''}`} />
              仅标星
            </button>

            {selectedTags.length > 1 && (
              <button
                type="button"
                onClick={() => setTagMode((m) => (m === 'and' ? 'or' : 'and'))}
                className="px-2 py-1 rounded-lg border border-gray-200 dark:border-[#232830] bg-white dark:bg-[#13161B] text-gray-600 dark:text-gray-300"
              >
                标签逻辑：{tagMode === 'and' ? '交集 (AND)' : '并集 (OR)'}
              </button>
            )}
          </div>

          {tags.length > 0 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              <Tag className="w-3.5 h-3.5 text-gray-400 shrink-0" />
              {tags.slice(0, 14).map((t) => {
                const active = selectedTags.includes(t.name);
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => toggleTag(t.name)}
                    className={`shrink-0 px-2 py-0.5 rounded-md text-xs transition ${
                      active
                        ? 'bg-indigo-600 text-white'
                        : 'bg-white dark:bg-[#13161B] border border-gray-200 dark:border-[#232830] text-gray-600 dark:text-gray-300 hover:border-indigo-400'
                    }`}
                  >
                    #{t.name}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Results */}
        <div className="flex-1 overflow-y-auto divide-y divide-[#E5E7EB] dark:divide-[#232830]">
          {loading ? (
            <div className="py-10 text-center text-xs text-gray-400">正在检索...</div>
          ) : results.length === 0 ? (
            <div className="py-10 text-center text-xs text-gray-400">
              {q || selectedTags.length > 0 || year || fromDate || toDate || city || hasMedia !== undefined || pinnedOnly
                ? '没有找到匹配的日记条目'
                : '输入关键词或选择上方条件开始筛选'}
            </div>
          ) : (
            results.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onClose();
                  navigate(`/?date=${item.entryDate}`);
                }}
                className="w-full text-left px-4 py-3 hover:bg-gray-50 dark:hover:bg-white/[0.03] transition flex items-start gap-3"
              >
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 text-xs text-gray-400 mb-1 tabular-nums">
                    <span className="font-medium text-indigo-600 dark:text-indigo-400">
                      {item.entryDate}
                    </span>
                    {item.city && <span>· {item.city}</span>}
                    {item.tags.slice(0, 3).map((t) => (
                      <span
                        key={t.id}
                        className="px-1.5 py-0.2 rounded bg-gray-100 dark:bg-white/[0.06] text-gray-500 dark:text-gray-400"
                      >
                        #{t.name}
                      </span>
                    ))}
                  </div>
                  <p className="text-sm text-[#111827] dark:text-[#F3F4F6] line-clamp-2">
                    {highlightMatch(item.snippet || item.contentPlain, q)}
                  </p>
                </div>
                {item.media[0] && (
                  <img
                    src={item.media[0].thumbUrl}
                    alt=""
                    className="w-12 h-12 rounded-md object-cover shrink-0 border border-black/5"
                  />
                )}
              </button>
            ))
          )}
        </div>

        {/* Footer */}
        {total > 0 && (
          <div className="px-4 py-2.5 border-t border-[#E5E7EB] dark:border-[#232830] flex items-center justify-between text-xs bg-[#FAFAFA] dark:bg-[#0B0D10]/60">
            <span className="text-gray-500 tabular-nums">共匹配 {total} 条记录</span>
            <button
              type="button"
              onClick={applyToTimeline}
              className="px-3 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-medium transition"
            >
              在时间轴中查看全部 →
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
