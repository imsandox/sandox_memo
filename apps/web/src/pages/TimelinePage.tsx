import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Calendar,
  CalendarHeart,
  ChevronDown,
  ChevronRight,
  Filter,
  Loader2,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  CalendarStatsDTO,
  EntryDTO,
  OnThisDayResponseDTO,
} from '@sandox-memo/shared';
import { api } from '../lib/api.js';
import { formatDateHeading } from '../lib/format.js';
import { EntryCard } from '../components/EntryCard.js';
import { MiniCalendar } from '../components/MiniCalendar.js';

export const TimelinePage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  const filterDate = searchParams.get('date') || undefined;
  const filterFrom = searchParams.get('from') || undefined;
  const filterTo = searchParams.get('to') || undefined;
  const filterYear = searchParams.get('year') ? Number(searchParams.get('year')) : undefined;
  const filterMonth = searchParams.get('month') ? Number(searchParams.get('month')) : undefined;
  const filterTags = useMemo(() => {
    const raw = searchParams.get('tags');
    return raw ? raw.split(',').filter(Boolean) : [];
  }, [searchParams]);
  const filterTagMode = (searchParams.get('tagMode') === 'or' ? 'or' : 'and') as 'and' | 'or';
  const filterCity = searchParams.get('city') || undefined;
  const filterQ = searchParams.get('q') || undefined;
  const filterHasMedia =
    searchParams.get('hasMedia') === 'true'
      ? true
      : searchParams.get('hasMedia') === 'false'
        ? false
        : undefined;
  const filterPinned = searchParams.get('pinned') === 'true' ? true : undefined;

  const hasFilters = Boolean(
    filterDate ||
      filterFrom ||
      filterTo ||
      filterYear ||
      filterMonth ||
      filterTags.length > 0 ||
      filterCity ||
      filterQ ||
      filterHasMedia !== undefined ||
      filterPinned !== undefined
  );

  const [entries, setEntries] = useState<EntryDTO[]>([]);
  const [total, setTotal] = useState(0);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);

  const [calendarStats, setCalendarStats] = useState<CalendarStatsDTO | null>(null);
  const [calYear, setCalYear] = useState<number>(new Date().getFullYear());
  const [calMonth, setCalMonth] = useState<number>(new Date().getMonth() + 1);
  const [expandedYear, setExpandedYear] = useState<number | null>(null);

  const [onThisDay, setOnThisDay] = useState<OnThisDayResponseDTO | null>(null);
  const [otdCollapsed, setOtdCollapsed] = useState(false);
  const [mobileRailOpen, setMobileRailOpen] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);

  const sentinelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onChanged = () => setRefreshTick((t) => t + 1);
    window.addEventListener('smemo:entries-changed', onChanged);
    return () => window.removeEventListener('smemo:entries-changed', onChanged);
  }, []);

  // Load calendar stats & today's OnThisDay once
  useEffect(() => {
    api
      .getStatsCalendar()
      .then((res) => {
        setCalendarStats(res);
        const latestYear = res.years[0];
        if (latestYear && !filterDate && !filterYear) {
          setCalYear(latestYear.year);
          setCalMonth(latestYear.months[0]?.month ?? 1);
          setExpandedYear(latestYear.year);
        }
      })
      .catch(() => {});

    api
      .getOnThisDay()
      .then((res) => setOnThisDay(res))
      .catch(() => {});
  }, []);

  // Sync calendar view when date/year/month filter changes
  useEffect(() => {
    if (filterDate) {
      setCalYear(Number(filterDate.slice(0, 4)));
      setCalMonth(Number(filterDate.slice(5, 7)));
    } else if (filterYear) {
      setCalYear(filterYear);
      setExpandedYear(filterYear);
      if (filterMonth) setCalMonth(filterMonth);
    }
  }, [filterDate, filterYear, filterMonth]);

  // Load first page whenever filters change
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .getEntries({
        date: filterDate,
        from: filterFrom,
        to: filterTo,
        year: filterYear,
        month: filterMonth,
        tags: filterTags.length > 0 ? filterTags : undefined,
        tagMode: filterTagMode,
        city: filterCity,
        q: filterQ,
        hasMedia: filterHasMedia,
        pinned: filterPinned,
        limit: 25,
      })
      .then((res) => {
        if (cancelled) return;
        setEntries(res.items);
        setTotal(res.total);
        setNextCursor(res.nextCursor);
        setHasMore(res.hasMore);
      })
      .catch(() => {
        if (cancelled) return;
        setEntries([]);
        setTotal(0);
        setHasMore(false);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    filterDate,
    filterFrom,
    filterTo,
    filterYear,
    filterMonth,
    filterTags,
    filterTagMode,
    filterCity,
    filterQ,
    filterHasMedia,
    filterPinned,
    refreshTick,
  ]);

  const loadMore = useCallback(async () => {
    if (!hasMore || !nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const res = await api.getEntries({
        date: filterDate,
        from: filterFrom,
        to: filterTo,
        year: filterYear,
        month: filterMonth,
        tags: filterTags.length > 0 ? filterTags : undefined,
        tagMode: filterTagMode,
        city: filterCity,
        q: filterQ,
        hasMedia: filterHasMedia,
        pinned: filterPinned,
        cursor: nextCursor,
        limit: 25,
      });
      setEntries((prev) => [...prev, ...res.items]);
      setNextCursor(res.nextCursor);
      setHasMore(res.hasMore);
    } finally {
      setLoadingMore(false);
    }
  }, [
    hasMore,
    nextCursor,
    loadingMore,
    filterDate,
    filterFrom,
    filterTo,
    filterYear,
    filterMonth,
    filterTags,
    filterTagMode,
    filterCity,
    filterQ,
    filterHasMedia,
    filterPinned,
    refreshTick,
  ]);

  // Infinite scroll IntersectionObserver
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !hasMore) return;
    const observer = new IntersectionObserver(
      (obsEntries) => {
        if (obsEntries[0]?.isIntersecting) {
          void loadMore();
        }
      },
      { rootMargin: '240px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasMore, loadMore]);

  // Group entries by date
  const groupedDays = useMemo(() => {
    const groups: Array<{ date: string; entries: EntryDTO[] }> = [];
    for (const entry of entries) {
      const last = groups[groups.length - 1];
      if (last && last.date === entry.entryDate) {
        last.entries.push(entry);
      } else {
        groups.push({ date: entry.entryDate, entries: [entry] });
      }
    }
    return groups;
  }, [entries]);

  const updateFilter = (mutator: (sp: URLSearchParams) => void) => {
    const next = new URLSearchParams(searchParams);
    mutator(next);
    setSearchParams(next);
  };

  const handleTagClick = (tagName: string) => {
    updateFilter((sp) => {
      const existing = sp.get('tags')?.split(',').filter(Boolean) ?? [];
      if (!existing.includes(tagName)) {
        sp.set('tags', [...existing, tagName].join(','));
      }
    });
  };

  const handleCityClick = (city: string) => {
    updateFilter((sp) => sp.set('city', city));
  };

  const handleSelectDate = (date: string) => {
    updateFilter((sp) => {
      sp.delete('year');
      sp.delete('month');
      sp.set('date', date);
    });
    setMobileRailOpen(false);
  };

  const handleSelectYearMonth = (year: number, month?: number) => {
    updateFilter((sp) => {
      sp.delete('date');
      sp.set('year', String(year));
      if (month) sp.set('month', String(month));
      else sp.delete('month');
    });
    setMobileRailOpen(false);
  };

  const handleJumpEntry = async (entryId: string) => {
    try {
      const detail = await api.getEntry(entryId);
      handleSelectDate(detail.entryDate);
    } catch {
      // ignore
    }
  };

  const handleEditEntry = (entry: EntryDTO) => {
    window.dispatchEvent(new CustomEvent('smemo:edit-entry', { detail: entry }));
  };

  const handleDeleteEntry = async (entry: EntryDTO) => {
    if (!window.confirm(`确定将 ${entry.entryDate} 的这条日记移入回收站吗？`)) return;
    try {
      await api.deleteEntry(entry.id, false);
      setEntries((prev) => prev.filter((e) => e.id !== entry.id));
      setTotal((t) => Math.max(0, t - 1));
      window.dispatchEvent(new Event('smemo:entries-changed'));
    } catch {
      // ignore
    }
  };

  const handleTogglePin = async (entry: EntryDTO) => {
    try {
      const updated = await api.updateEntry(entry.id, { pinned: !entry.pinned });
      setEntries((prev) => prev.map((e) => (e.id === entry.id ? updated : e)));
    } catch {
      // ignore
    }
  };

  const renderNavigationRail = () => (
    <div className="space-y-4">
      <MiniCalendar
        year={calYear}
        month={calMonth}
        selectedDate={filterDate ?? null}
        calendarStats={calendarStats}
        onMonthChange={(y, m) => {
          setCalYear(y);
          setCalMonth(m);
        }}
        onSelectDate={handleSelectDate}
        onSelectMonth={(y, m) => handleSelectYearMonth(y, m)}
      />

      {/* Quick Presets */}
      <div className="rounded-xl bg-white dark:bg-[#13161B] border border-[#E5E7EB] dark:border-[#232830] p-3">
        <div className="text-[11px] font-medium text-gray-400 dark:text-gray-500 uppercase tracking-wider mb-2">
          快捷专题
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => {
              const next = new URLSearchParams();
              next.set('tags', '大事记,成就,纪念');
              next.set('tagMode', 'or');
              setSearchParams(next);
              setMobileRailOpen(false);
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200/70 dark:border-amber-800/40 hover:bg-amber-100 transition"
          >
            <Sparkles className="w-3 h-3" />
            高光时刻
          </button>
          <button
            type="button"
            onClick={() => {
              updateFilter((sp) => sp.set('hasMedia', 'true'));
              setMobileRailOpen(false);
            }}
            className="px-2.5 py-1 rounded-lg text-xs bg-gray-100 dark:bg-white/[0.06] text-gray-600 dark:text-gray-300 hover:bg-indigo-50 hover:text-indigo-600 transition"
          >
            只看图文
          </button>
        </div>
      </div>

      {/* Year -> Month Jump Rail */}
      {calendarStats && calendarStats.years.length > 0 && (
        <div className="rounded-xl bg-white dark:bg-[#13161B] border border-[#E5E7EB] dark:border-[#232830] p-3">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-medium text-gray-400 dark:text-gray-500 uppercase tracking-wider">
              时光轴跳转
            </span>
            {(filterYear || filterDate) && (
              <button
                type="button"
                onClick={() => {
                  updateFilter((sp) => {
                    sp.delete('year');
                    sp.delete('month');
                    sp.delete('date');
                  });
                }}
                className="text-[11px] text-indigo-600 dark:text-indigo-400 hover:underline"
              >
                全部年份
              </button>
            )}
          </div>
          <div className="space-y-1 max-h-[380px] overflow-y-auto pr-0.5">
            {calendarStats.years.map((yObj) => {
              const isExpanded = expandedYear === yObj.year;
              const isActiveYear = filterYear === yObj.year && !filterMonth;
              return (
                <div key={yObj.year}>
                  <div className="flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => setExpandedYear(isExpanded ? null : yObj.year)}
                      className="p-1 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"
                    >
                      {isExpanded ? (
                        <ChevronDown className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSelectYearMonth(yObj.year)}
                      className={`flex-1 flex items-center justify-between px-2 py-1 rounded-md text-xs tabular-nums transition ${
                        isActiveYear
                          ? 'bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 font-semibold'
                          : 'text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-white/[0.05]'
                      }`}
                    >
                      <span>{yObj.year} 年</span>
                      <span className="text-[11px] text-gray-400">{yObj.count}</span>
                    </button>
                  </div>

                  {isExpanded && (
                    <div className="ml-5 mt-1 mb-1.5 grid grid-cols-3 gap-1">
                      {yObj.months.map((mObj) => {
                        const isActiveMonth =
                          filterYear === yObj.year && filterMonth === mObj.month;
                        return (
                          <button
                            key={mObj.yearMonth}
                            type="button"
                            onClick={() => handleSelectYearMonth(yObj.year, mObj.month)}
                            className={`px-1.5 py-1 rounded text-[11px] tabular-nums flex items-center justify-between transition ${
                              isActiveMonth
                                ? 'bg-indigo-600 text-white font-medium'
                                : 'bg-gray-50 dark:bg-white/[0.04] text-gray-600 dark:text-gray-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 hover:text-indigo-600'
                            }`}
                          >
                            <span>{mObj.month}月</span>
                            <span className="opacity-65">{mObj.count}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div className="max-w-[1160px] mx-auto px-4 sm:px-6 py-5 lg:py-7 flex gap-7 items-start">
      {/* Center Timeline Feed */}
      <div className="flex-1 min-w-0 max-w-[760px] mx-auto lg:mx-0">
        {/* Page Header + Mobile Filter Button */}
        <div className="flex items-center justify-between mb-4">
          <div>
            <h1 className="text-lg font-semibold tracking-tight">时间轴</h1>
            <p className="text-xs text-[#6B7280] dark:text-gray-400 tabular-nums mt-0.5">
              {loading ? '正在加载...' : `共 ${total.toLocaleString('zh-CN')} 条记录`}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setMobileRailOpen(true)}
            className="xl:hidden inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E5E7EB] dark:border-[#232830] bg-white dark:bg-[#13161B] text-xs font-medium text-gray-700 dark:text-gray-200"
          >
            <Calendar className="w-3.5 h-3.5 text-indigo-500" />
            日历与跳转
          </button>
        </div>

        {/* On This Day Banner (shown on default timeline view if today has memories) */}
        {!hasFilters && onThisDay && onThisDay.totalEntries > 0 && (
          <div className="mb-5 rounded-xl bg-gradient-to-r from-indigo-50/90 via-white to-amber-50/70 dark:from-indigo-950/40 dark:via-[#13161B] dark:to-amber-950/20 border border-indigo-200/70 dark:border-indigo-800/40 px-4 py-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <CalendarHeart className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                <span className="text-xs font-semibold text-indigo-900 dark:text-indigo-200">
                  那年今日（{onThisDay.monthDay}）
                </span>
                <span className="text-xs text-gray-600 dark:text-gray-400 tabular-nums truncate">
                  历年共 {onThisDay.totalEntries} 条记录 · 横跨 {onThisDay.groups.length} 个年份
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <Link
                  to="/on-this-day"
                  className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
                >
                  查看全部 →
                </Link>
                <button
                  type="button"
                  onClick={() => setOtdCollapsed((c) => !c)}
                  className="text-xs text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
                >
                  {otdCollapsed ? '展开' : '收起'}
                </button>
              </div>
            </div>
            {!otdCollapsed && onThisDay.groups[0]?.entries[0] && (
              <div className="mt-2 pt-2 border-t border-indigo-200/40 dark:border-white/10 text-xs text-gray-600 dark:text-gray-300 flex items-center justify-between gap-3">
                <p className="line-clamp-1">
                  <span className="font-medium text-indigo-700 dark:text-indigo-300 mr-1.5 tabular-nums">
                    {onThisDay.groups[0].year}年
                  </span>
                  {onThisDay.groups[0].entries[0].contentPlain || '（照片记录）'}
                </p>
              </div>
            )}
          </div>
        )}

        {/* Active Filter Chips */}
        {hasFilters && (
          <div className="mb-4 flex flex-wrap items-center gap-1.5 rounded-xl bg-white dark:bg-[#13161B] border border-[#E5E7EB] dark:border-[#232830] px-3 py-2 text-xs">
            <Filter className="w-3.5 h-3.5 text-indigo-500 mr-0.5" />
            {filterDate && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 tabular-nums">
                日期: {filterDate}
                <button type="button" onClick={() => updateFilter((sp) => sp.delete('date'))}>
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}
            {filterYear && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 tabular-nums">
                时间: {filterYear}年{filterMonth ? `${filterMonth}月` : ''}
                <button
                  type="button"
                  onClick={() =>
                    updateFilter((sp) => {
                      sp.delete('year');
                      sp.delete('month');
                    })
                  }
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}
            {filterQ && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300">
                关键词: {filterQ}
                <button type="button" onClick={() => updateFilter((sp) => sp.delete('q'))}>
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}
            {filterCity && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300">
                城市: {filterCity}
                <button type="button" onClick={() => updateFilter((sp) => sp.delete('city'))}>
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}
            {filterTags.map((t) => (
              <span
                key={t}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300"
              >
                #{t}
                <button
                  type="button"
                  onClick={() =>
                    updateFilter((sp) => {
                      const next = filterTags.filter((x) => x !== t);
                      if (next.length > 0) sp.set('tags', next.join(','));
                      else {
                        sp.delete('tags');
                        sp.delete('tagMode');
                      }
                    })
                  }
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
            {(filterFrom || filterTo) && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 tabular-nums">
                范围: {filterFrom || '...'} ~ {filterTo || '...'}
                <button
                  type="button"
                  onClick={() =>
                    updateFilter((sp) => {
                      sp.delete('from');
                      sp.delete('to');
                    })
                  }
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}
            {filterPinned && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300">
                仅标星
                <button type="button" onClick={() => updateFilter((sp) => sp.delete('pinned'))}>
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}
            {filterHasMedia !== undefined && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300">
                {filterHasMedia ? '仅图文' : '仅文字'}
                <button type="button" onClick={() => updateFilter((sp) => sp.delete('hasMedia'))}>
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}
            <button
              type="button"
              onClick={() => setSearchParams(new URLSearchParams())}
              className="ml-auto text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 underline"
            >
              清空筛选
            </button>
          </div>
        )}

        {/* Feed Content */}
        {loading ? (
          <div className="py-16 flex flex-col items-center justify-center gap-2 text-gray-400">
            <Loader2 className="w-6 h-6 animate-spin text-indigo-500" />
            <span className="text-xs">加载时光记录...</span>
          </div>
        ) : groupedDays.length === 0 ? (
          <div className="rounded-xl bg-white dark:bg-[#13161B] border border-[#E5E7EB] dark:border-[#232830] py-16 text-center px-6">
            <p className="text-sm text-gray-500 dark:text-gray-400">
              {hasFilters ? '当前筛选条件下没有找到日记记录' : '还没有日记数据，请先运行迁移脚本导入历史日记'}
            </p>
            {hasFilters && (
              <button
                type="button"
                onClick={() => setSearchParams(new URLSearchParams())}
                className="mt-3 px-3.5 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-medium hover:bg-indigo-500 transition"
              >
                返回全部时间轴
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-6">
            {groupedDays.map((group) => {
              const heading = formatDateHeading(group.date);
              return (
                <section key={group.date} className="space-y-2.5">
                  <div className="sticky top-13 lg:top-0 z-10 py-1.5 bg-[#FAFAFA]/92 dark:bg-[#0B0D10]/92 backdrop-blur-sm flex items-center justify-between">
                    <div className="flex items-baseline gap-2">
                      <h2 className="text-sm font-semibold text-[#111827] dark:text-[#F3F4F6] tabular-nums">
                        {heading.full}
                      </h2>
                      <span className="text-[11px] text-gray-400 tabular-nums">
                        {group.entries.length > 1 ? `${group.entries.length} 条` : ''}
                      </span>
                    </div>
                  </div>
                  <div className="space-y-2.5">
                    {group.entries.map((entry) => (
                      <EntryCard
                        key={entry.id}
                        entry={entry}
                        onTagClick={handleTagClick}
                        onCityClick={handleCityClick}
                        onLocationMapClick={(e) => navigate(`/map?date=${e.entryDate}`)}
                        onJumpEntry={(id) => void handleJumpEntry(id)}
                        onEdit={handleEditEntry}
                        onDelete={(e) => void handleDeleteEntry(e)}
                        onTogglePin={(e) => void handleTogglePin(e)}
                      />
                    ))}
                  </div>
                </section>
              );
            })}

            {/* Infinite scroll trigger */}
            <div ref={sentinelRef} className="py-6 flex justify-center">
              {loadingMore ? (
                <span className="inline-flex items-center gap-2 text-xs text-gray-400">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  加载更多...
                </span>
              ) : hasMore ? (
                <button
                  type="button"
                  onClick={() => void loadMore()}
                  className="px-4 py-1.5 rounded-lg border border-[#E5E7EB] dark:border-[#232830] bg-white dark:bg-[#13161B] text-xs text-gray-600 dark:text-gray-300 hover:border-indigo-400 transition"
                >
                  加载更多
                </button>
              ) : (
                <span className="text-xs text-gray-400">已到达时光尽头</span>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Desktop Right Auxiliary Rail */}
      <aside className="hidden xl:block w-[272px] shrink-0 sticky top-6">
        {renderNavigationRail()}
      </aside>

      {/* Mobile/Tablet Slide-Over Rail Drawer */}
      {mobileRailOpen && (
        <div
          className="xl:hidden fixed inset-0 z-40 bg-black/40 backdrop-blur-[1px] flex justify-end"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileRailOpen(false);
          }}
        >
          <div className="w-[300px] max-w-[85vw] h-full overflow-y-auto bg-[#FAFAFA] dark:bg-[#0B0D10] p-4 border-l border-[#E5E7EB] dark:border-[#232830]">
            <div className="flex items-center justify-between mb-3">
              <span className="text-sm font-semibold">日历与时光跳转</span>
              <button
                type="button"
                onClick={() => setMobileRailOpen(false)}
                className="p-1 text-gray-400"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {renderNavigationRail()}
          </div>
        </div>
      )}
    </div>
  );
};
