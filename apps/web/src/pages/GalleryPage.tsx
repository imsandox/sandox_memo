import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Grid2x2, Image as ImageIcon, LayoutGrid, Loader2, X } from 'lucide-react';
import type {
  GalleryMediaItemDTO,
  StatsOverviewDTO,
  TagDTO,
} from '@sandox-memo/shared';
import { api } from '../lib/api.js';
import { useLightbox } from '../context/LightboxContext.js';

export const GalleryPage: React.FC = () => {
  const { openLightbox } = useLightbox();
  const [items, setItems] = useState<GalleryMediaItemDTO[]>([]);
  const [total, setTotal] = useState(0);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);

  const [viewMode, setViewMode] = useState<'grid' | 'masonry'>('grid');
  const [year, setYear] = useState<number | undefined>(undefined);
  const [tag, setTag] = useState<string>('');
  const [city, setCity] = useState<string>('');

  const [tags, setTags] = useState<TagDTO[]>([]);
  const [overview, setOverview] = useState<StatsOverviewDTO | null>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api.getTags().then((r) => setTags(r.items)).catch(() => {});
    api.getStatsOverview().then(setOverview).catch(() => {});
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .getMedia({
        year,
        tag: tag || undefined,
        city: city || undefined,
        limit: 48,
      })
      .then((res) => {
        if (cancelled) return;
        setItems(res.items);
        setTotal(res.total);
        setNextCursor(res.nextCursor);
        setHasMore(res.hasMore);
      })
      .catch(() => {
        if (!cancelled) {
          setItems([]);
          setTotal(0);
          setHasMore(false);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [year, tag, city]);

  const loadMore = useCallback(async () => {
    if (!hasMore || !nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const res = await api.getMedia({
        year,
        tag: tag || undefined,
        city: city || undefined,
        cursor: nextCursor,
        limit: 48,
      });
      setItems((prev) => [...prev, ...res.items]);
      setNextCursor(res.nextCursor);
      setHasMore(res.hasMore);
    } finally {
      setLoadingMore(false);
    }
  }, [hasMore, nextCursor, loadingMore, year, tag, city]);

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !hasMore) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) void loadMore();
      },
      { rootMargin: '300px' }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [hasMore, loadMore]);

  // Group by YYYY-MM
  const grouped = useMemo(() => {
    const map = new Map<string, GalleryMediaItemDTO[]>();
    for (const item of items) {
      const ym = item.entryDate.slice(0, 7);
      const list = map.get(ym) ?? [];
      list.push(item);
      map.set(ym, list);
    }
    return Array.from(map.entries()).map(([ym, list]) => ({
      ym,
      label: `${ym.slice(0, 4)} 年 ${Number(ym.slice(5, 7))} 月`,
      list,
    }));
  }, [items]);

  const handleOpenAt = (mediaId: string, entryId: string) => {
    const idx = items.findIndex((i) => i.id === mediaId && i.entryId === entryId);
    openLightbox(
      items.map((m) => ({
        id: m.id,
        url: m.url,
        thumbUrl: m.thumbUrl,
        filename: m.filename,
        entryDate: m.entryDate,
        entryExcerpt: m.entryExcerpt,
        location: m.city || m.location,
        caption: m.caption,
      })),
      Math.max(0, idx)
    );
  };

  const availableYears = useMemo(
    () => (overview?.yearlyStats ?? []).map((y) => y.year).reverse(),
    [overview]
  );

  const hasFilters = Boolean(year || tag || city);

  return (
    <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-5 lg:py-7">
      {/* Header & Filters */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 mb-6">
        <div>
          <h1 className="text-lg font-semibold tracking-tight flex items-center gap-2">
            <ImageIcon className="w-5 h-5 text-indigo-500" />
            影像时光墙
          </h1>
          <p className="text-xs text-[#6B7280] dark:text-gray-400 tabular-nums mt-0.5">
            {loading ? '加载中...' : `共 ${total.toLocaleString('zh-CN')} 张照片`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {/* Year */}
          <select
            value={year ?? ''}
            onChange={(e) => setYear(e.target.value ? Number(e.target.value) : undefined)}
            className="px-2.5 py-1.5 rounded-lg border border-[#E5E7EB] dark:border-[#232830] bg-white dark:bg-[#13161B] text-xs focus:outline-none focus:border-indigo-500"
          >
            <option value="">全部年份</option>
            {availableYears.map((y) => (
              <option key={y} value={y}>
                {y} 年
              </option>
            ))}
          </select>

          {/* Tag */}
          <select
            value={tag}
            onChange={(e) => setTag(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg border border-[#E5E7EB] dark:border-[#232830] bg-white dark:bg-[#13161B] text-xs focus:outline-none focus:border-indigo-500"
          >
            <option value="">全部标签</option>
            {tags.map((t) => (
              <option key={t.id} value={t.name}>
                #{t.name} ({t.entryCount ?? 0})
              </option>
            ))}
          </select>

          {/* City */}
          <select
            value={city}
            onChange={(e) => setCity(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg border border-[#E5E7EB] dark:border-[#232830] bg-white dark:bg-[#13161B] text-xs focus:outline-none focus:border-indigo-500"
          >
            <option value="">全部城市</option>
            {(overview?.topCities ?? []).map((c) => (
              <option key={c.city} value={c.city}>
                {c.city} ({c.count})
              </option>
            ))}
          </select>

          {hasFilters && (
            <button
              type="button"
              onClick={() => {
                setYear(undefined);
                setTag('');
                setCity('');
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-gray-500 hover:text-gray-800 dark:hover:text-gray-200 border border-[#E5E7EB] dark:border-[#232830]"
            >
              <X className="w-3.5 h-3.5" />
              重置
            </button>
          )}

          {/* View Mode Toggle */}
          <div className="inline-flex rounded-lg border border-[#E5E7EB] dark:border-[#232830] bg-white dark:bg-[#13161B] p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              className={`p-1.5 rounded-md transition ${
                viewMode === 'grid'
                  ? 'bg-indigo-600 text-white'
                  : 'text-gray-500 hover:text-gray-800 dark:hover:text-gray-200'
              }`}
              title="等比网格"
            >
              <Grid2x2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('masonry')}
              className={`p-1.5 rounded-md transition ${
                viewMode === 'masonry'
                  ? 'bg-indigo-600 text-white'
                  : 'text-gray-500 hover:text-gray-800 dark:hover:text-gray-200'
              }`}
              title="瀑布流"
            >
              <LayoutGrid className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Gallery Body */}
      {loading ? (
        <div className="py-16 flex flex-col items-center gap-2 text-gray-400">
          <Loader2 className="w-6 h-6 animate-spin text-indigo-500" />
          <span className="text-xs">加载照片墙...</span>
        </div>
      ) : grouped.length === 0 ? (
        <div className="rounded-xl bg-white dark:bg-[#13161B] border border-[#E5E7EB] dark:border-[#232830] py-16 text-center text-sm text-gray-500">
          没有符合条件的照片记录
        </div>
      ) : (
        <div className="space-y-8">
          {grouped.map((group) => (
            <section key={group.ym} className="space-y-3">
              <div className="flex items-baseline justify-between">
                <h2 className="text-sm font-semibold tabular-nums">{group.label}</h2>
                <span className="text-xs text-gray-400 tabular-nums">{group.list.length} 张</span>
              </div>

              {viewMode === 'grid' ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2.5">
                  {group.list.map((photo) => (
                    <button
                      key={`${photo.entryId}-${photo.id}`}
                      type="button"
                      onClick={() => handleOpenAt(photo.id, photo.entryId)}
                      className="group relative aspect-square overflow-hidden rounded-xl bg-gray-100 dark:bg-white/[0.04] border border-black/5 dark:border-white/5 cursor-zoom-in text-left"
                    >
                      <img
                        src={photo.thumbUrl}
                        alt={photo.caption || photo.filename}
                        loading="lazy"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 via-black/25 to-transparent p-2 opacity-0 group-hover:opacity-100 transition-opacity">
                        <div className="text-[11px] font-medium text-white tabular-nums">
                          {photo.entryDate}
                        </div>
                        {photo.city && (
                          <div className="text-[10px] text-white/80 truncate">{photo.city}</div>
                        )}
                      </div>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="columns-2 sm:columns-3 md:columns-4 lg:columns-5 gap-3 space-y-3">
                  {group.list.map((photo) => (
                    <button
                      key={`${photo.entryId}-${photo.id}`}
                      type="button"
                      onClick={() => handleOpenAt(photo.id, photo.entryId)}
                      className="group relative block w-full break-inside-avoid overflow-hidden rounded-xl bg-gray-100 dark:bg-white/[0.04] border border-black/5 dark:border-white/5 cursor-zoom-in text-left"
                    >
                      <img
                        src={photo.thumbUrl}
                        alt={photo.caption || photo.filename}
                        loading="lazy"
                        className="w-full h-auto block group-hover:scale-[1.02] transition-transform duration-300"
                      />
                      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 via-black/20 to-transparent p-2.5 opacity-0 group-hover:opacity-100 transition-opacity">
                        <div className="text-[11px] font-medium text-white tabular-nums">
                          {photo.entryDate}
                          {photo.city ? ` · ${photo.city}` : ''}
                        </div>
                        {photo.entryExcerpt && (
                          <p className="text-[10px] text-white/80 line-clamp-1 mt-0.5">
                            {photo.entryExcerpt}
                          </p>
                        )}
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </section>
          ))}

          <div ref={sentinelRef} className="py-6 flex justify-center">
            {loadingMore ? (
              <span className="inline-flex items-center gap-2 text-xs text-gray-400">
                <Loader2 className="w-4 h-4 animate-spin" />
                加载更多照片...
              </span>
            ) : hasMore ? (
              <button
                type="button"
                onClick={() => void loadMore()}
                className="px-4 py-1.5 rounded-lg border border-[#E5E7EB] dark:border-[#232830] bg-white dark:bg-[#13161B] text-xs"
              >
                加载更多
              </button>
            ) : (
              <span className="text-xs text-gray-400">已加载全部照片</span>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
