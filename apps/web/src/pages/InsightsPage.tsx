import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BarChart3,
  BookOpen,
  CalendarDays,
  FileText,
  Image as ImageIcon,
  Loader2,
  MapPin,
  Sparkles,
  Tag,
} from 'lucide-react';
import type { HeatmapResponseDTO, StatsOverviewDTO } from '@sandox-memo/shared';
import { api } from '../lib/api.js';
import { formatNumber } from '../lib/format.js';

function buildYearGrid(year: number, days: HeatmapResponseDTO['days']) {
  const byDate = new Map(days.map((d) => [d.date, d]));
  const start = new Date(Date.UTC(year, 0, 1));
  const end = new Date(Date.UTC(year, 11, 31));
  const startDow = (start.getUTCDay() + 6) % 7; // Mon=0..Sun=6

  const cells: Array<{
    date: string | null;
    count: number;
    words: number;
    mediaCount: number;
  }> = [];

  for (let i = 0; i < startDow; i++) {
    cells.push({ date: null, count: 0, words: 0, mediaCount: 0 });
  }

  for (let dt = new Date(start); dt <= end; dt.setUTCDate(dt.getUTCDate() + 1)) {
    const iso = dt.toISOString().slice(0, 10);
    const info = byDate.get(iso);
    cells.push({
      date: iso,
      count: info?.count ?? 0,
      words: info?.words ?? 0,
      mediaCount: info?.mediaCount ?? 0,
    });
  }

  const weeks: typeof cells[] = [];
  for (let i = 0; i < cells.length; i += 7) {
    weeks.push(cells.slice(i, i + 7));
  }
  return weeks;
}

function heatCellColor(count: number): string {
  if (count <= 0) return 'bg-gray-100 dark:bg-white/[0.05]';
  if (count === 1) return 'bg-indigo-200 dark:bg-indigo-900/70';
  if (count === 2) return 'bg-indigo-400 dark:bg-indigo-700';
  if (count === 3) return 'bg-indigo-500 dark:bg-indigo-500';
  return 'bg-indigo-700 dark:bg-indigo-400';
}

export const InsightsPage: React.FC = () => {
  const navigate = useNavigate();
  const [overview, setOverview] = useState<StatsOverviewDTO | null>(null);
  const [heatmap, setHeatmap] = useState<HeatmapResponseDTO | null>(null);
  const [selectedYear, setSelectedYear] = useState<number | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [hoveredDay, setHoveredDay] = useState<{
    date: string;
    count: number;
    words: number;
    mediaCount: number;
  } | null>(null);

  useEffect(() => {
    setLoading(true);
    Promise.all([api.getStatsOverview(), api.getStatsHeatmap()])
      .then(([ov, hm]) => {
        setOverview(ov);
        setHeatmap(hm);
        setSelectedYear(hm.year);
      })
      .finally(() => setLoading(false));
  }, []);

  const handleYearSwitch = async (yr: number) => {
    setSelectedYear(yr);
    const hm = await api.getStatsHeatmap(yr).catch(() => null);
    if (hm) setHeatmap(hm);
  };

  const weeks = useMemo(() => {
    if (!heatmap) return [];
    return buildYearGrid(heatmap.year, heatmap.days);
  }, [heatmap]);

  const maxYearlyDays = useMemo(
    () => Math.max(1, ...(overview?.yearlyStats.map((y) => y.days) ?? [1])),
    [overview]
  );
  const maxYearlyMedia = useMemo(
    () => Math.max(1, ...(overview?.yearlyStats.map((y) => y.media) ?? [1])),
    [overview]
  );

  if (loading) {
    return (
      <div className="py-24 flex flex-col items-center gap-2 text-gray-400">
        <Loader2 className="w-6 h-6 animate-spin text-indigo-500" />
        <span className="text-xs">正在汇总统计数据...</span>
      </div>
    );
  }

  if (!overview) {
    return (
      <div className="max-w-[1040px] mx-auto px-4 py-12 text-center text-sm text-gray-500">
        无法加载统计数据
      </div>
    );
  }

  const kpis = [
    {
      label: '总记录天数',
      value: formatNumber(overview.totalDays),
      unit: '天',
      icon: CalendarDays,
    },
    {
      label: '总日记条目',
      value: formatNumber(overview.totalEntries),
      unit: '条',
      icon: BookOpen,
    },
    {
      label: '累计字数',
      value: formatNumber(overview.totalWords),
      unit: '字',
      icon: FileText,
    },
    {
      label: '珍藏照片',
      value: formatNumber(overview.totalMedia),
      unit: '张',
      icon: ImageIcon,
    },
    {
      label: '跨越年数',
      value: formatNumber(overview.yearSpan),
      unit: '年',
      icon: BarChart3,
    },
  ];

  return (
    <div className="max-w-[1120px] mx-auto px-4 sm:px-6 py-5 lg:py-7 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-semibold tracking-tight flex items-center gap-2">
            <BarChart3 className="w-5 h-5 text-indigo-500" />
            数据洞察看板
          </h1>
          <p className="text-xs text-[#6B7280] dark:text-gray-400 tabular-nums mt-0.5">
            {overview.firstDate && overview.lastDate
              ? `记录周期：${overview.firstDate} 至 ${overview.lastDate}`
              : '尚无日记记录'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => navigate('/?tags=大事记,成就,纪念&tagMode=or')}
          className="self-start sm:self-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800/40 text-xs font-medium hover:bg-amber-100 transition"
        >
          <Sparkles className="w-3.5 h-3.5" />
          高光时刻专题
        </button>
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div
              key={kpi.label}
              className="rounded-xl bg-white dark:bg-[#13161B] border border-[#E5E7EB] dark:border-[#232830] p-4"
            >
              <div className="flex items-center justify-between text-xs text-[#6B7280] dark:text-gray-400 mb-2">
                <span>{kpi.label}</span>
                <Icon className="w-4 h-4 text-indigo-500/80" />
              </div>
              <div className="flex items-baseline gap-1 tabular-nums">
                <span className="text-2xl font-bold tracking-tight">{kpi.value}</span>
                <span className="text-xs text-gray-400">{kpi.unit}</span>
              </div>
            </div>
          );
        })}
      </div>

      {/* 365-Day Activity Heatmap */}
      {heatmap && (
        <section className="rounded-xl bg-white dark:bg-[#13161B] border border-[#E5E7EB] dark:border-[#232830] p-4 sm:p-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="text-sm font-semibold">年度活跃热力图</h2>
              <p className="text-xs text-gray-400 tabular-nums mt-0.5">
                {hoveredDay
                  ? `${hoveredDay.date} · ${hoveredDay.count} 条记录 · ${hoveredDay.words} 字${hoveredDay.mediaCount ? ` · ${hoveredDay.mediaCount} 张照片` : ''}`
                  : `${heatmap.year} 年共记录 ${heatmap.totalDays} 天，${heatmap.totalEntries} 条日记（点击色块跳转当日）`}
              </p>
            </div>
            <div className="flex items-center gap-1 flex-wrap">
              {heatmap.availableYears.map((yr) => (
                <button
                  key={yr}
                  type="button"
                  onClick={() => void handleYearSwitch(yr)}
                  className={`px-2 py-1 rounded-md text-xs tabular-nums transition ${
                    selectedYear === yr
                      ? 'bg-indigo-600 text-white font-medium'
                      : 'bg-gray-100 dark:bg-white/[0.06] text-gray-600 dark:text-gray-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/40'
                  }`}
                >
                  {yr}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto pb-1">
            <div className="inline-flex gap-[3px]">
              {weeks.map((week, wi) => (
                <div key={wi} className="flex flex-col gap-[3px]">
                  {week.map((cell, di) =>
                    cell.date ? (
                      <button
                        key={cell.date}
                        type="button"
                        onMouseEnter={() => setHoveredDay(cell as { date: string; count: number; words: number; mediaCount: number })}
                        onMouseLeave={() => setHoveredDay(null)}
                        onClick={() => {
                          if (cell.count > 0) navigate(`/?date=${cell.date}`);
                        }}
                        className={`w-[12px] h-[12px] rounded-[2.5px] transition-transform hover:scale-125 ${heatCellColor(cell.count)} ${
                          cell.count > 0 ? 'cursor-pointer' : 'cursor-default'
                        }`}
                        title={`${cell.date}: ${cell.count} 条`}
                      />
                    ) : (
                      <div key={`pad-${wi}-${di}`} className="w-[12px] h-[12px]" />
                    )
                  )}
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Yearly Comparison Bar Chart */}
      {overview.yearlyStats.length > 0 && (
        <section className="rounded-xl bg-white dark:bg-[#13161B] border border-[#E5E7EB] dark:border-[#232830] p-4 sm:p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold">年度记录天数与照片数趋势</h2>
            <div className="flex items-center gap-4 text-[11px] text-gray-500">
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-indigo-500 inline-block" />
                记录天数
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500 inline-block" />
                照片数
              </span>
            </div>
          </div>

          <div className="overflow-x-auto">
            <div className="flex items-end gap-3 min-w-[460px] h-44 pt-4">
              {overview.yearlyStats.map((ys) => {
                const dayH = Math.max(4, Math.round((ys.days / maxYearlyDays) * 120));
                const mediaH =
                  ys.media > 0 ? Math.max(4, Math.round((ys.media / maxYearlyMedia) * 120)) : 2;
                return (
                  <button
                    key={ys.year}
                    type="button"
                    onClick={() => navigate(`/?year=${ys.year}`)}
                    className="flex-1 flex flex-col items-center gap-1.5 group cursor-pointer"
                    title={`${ys.year}年：${ys.days} 天 / ${ys.entries} 条 / ${ys.media} 张照片`}
                  >
                    <div className="flex items-end gap-1 h-[126px]">
                      <div
                        style={{ height: `${dayH}px` }}
                        className="w-3 sm:w-4 rounded-t bg-indigo-500/85 group-hover:bg-indigo-600 transition-all"
                      />
                      <div
                        style={{ height: `${mediaH}px` }}
                        className="w-3 sm:w-4 rounded-t bg-emerald-500/80 group-hover:bg-emerald-600 transition-all"
                      />
                    </div>
                    <span className="text-[11px] text-gray-500 dark:text-gray-400 tabular-nums group-hover:text-indigo-600 font-medium">
                      {ys.year}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* Tag Distribution & City Footprints */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Tags */}
        <section className="rounded-xl bg-white dark:bg-[#13161B] border border-[#E5E7EB] dark:border-[#232830] p-4 sm:p-5">
          <h2 className="text-sm font-semibold flex items-center gap-1.5 mb-4">
            <Tag className="w-4 h-4 text-indigo-500" />
            标签维度分布（{overview.topTags.length} 个标签）
          </h2>
          {overview.topTags.length === 0 ? (
            <p className="text-xs text-gray-400 py-6 text-center">暂无标签数据</p>
          ) : (
            <div className="space-y-2.5 max-h-[380px] overflow-y-auto pr-1">
              {overview.topTags.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => navigate(`/?tags=${encodeURIComponent(t.name)}`)}
                  className="w-full text-left group"
                >
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="font-medium text-gray-700 dark:text-gray-200 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition">
                      #{t.name}
                    </span>
                    <span className="text-gray-400 tabular-nums">
                      {t.count} 条 ({t.percentage}%)
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-gray-100 dark:bg-white/[0.06] overflow-hidden">
                    <div
                      style={{ width: `${Math.min(100, Math.max(3, t.percentage))}%` }}
                      className="h-full rounded-full bg-indigo-500 group-hover:bg-indigo-600 transition-all"
                    />
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Cities */}
        <section className="rounded-xl bg-white dark:bg-[#13161B] border border-[#E5E7EB] dark:border-[#232830] p-4 sm:p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold flex items-center gap-1.5">
              <MapPin className="w-4 h-4 text-indigo-500" />
              足迹城市统计（{overview.topCities.length} 座城市）
            </h2>
            <span className="text-[11px] text-gray-400 tabular-nums">
              已定位 {overview.geocodedCount} 条
            </span>
          </div>
          {overview.topCities.length === 0 ? (
            <p className="text-xs text-gray-400 py-6 text-center">暂无城市记录</p>
          ) : (
            <div className="space-y-2 max-h-[380px] overflow-y-auto pr-1">
              {overview.topCities.map((c, idx) => (
                <div
                  key={c.city}
                  className="flex items-center justify-between px-3 py-2 rounded-lg bg-[#FAFAFA] dark:bg-white/[0.03] hover:bg-indigo-50/70 dark:hover:bg-indigo-950/30 transition"
                >
                  <button
                    type="button"
                    onClick={() => navigate(`/?city=${encodeURIComponent(c.city)}`)}
                    className="flex items-center gap-2.5 text-left min-w-0 flex-1"
                  >
                    <span className="w-5 text-xs text-gray-400 tabular-nums font-medium">
                      {idx + 1}.
                    </span>
                    <span className="text-xs font-medium text-[#111827] dark:text-[#F3F4F6] truncate">
                      {c.city}
                    </span>
                    {c.province && c.province !== c.city && (
                      <span className="text-[11px] text-gray-400 truncate">{c.province}</span>
                    )}
                  </button>
                  <div className="text-xs text-gray-500 tabular-nums shrink-0">
                    {c.count} 条 · {c.days} 天
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
