import React, { useMemo } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { CalendarStatsDTO } from '@sandox-memo/shared';

interface MiniCalendarProps {
  year: number;
  month: number; // 1-12
  selectedDate?: string | null;
  calendarStats: CalendarStatsDTO | null;
  highlightGeoOnly?: boolean;
  onMonthChange: (year: number, month: number) => void;
  onSelectDate: (date: string) => void;
  onSelectMonth?: (year: number, month: number) => void;
}

const WEEK_LABELS = ['一', '二', '三', '四', '五', '六', '日'];

export const MiniCalendar: React.FC<MiniCalendarProps> = ({
  year,
  month,
  selectedDate,
  calendarStats,
  highlightGeoOnly = false,
  onMonthChange,
  onSelectDate,
  onSelectMonth,
}) => {
  const cells = useMemo(() => {
    const firstDay = new Date(year, month - 1, 1);
    const daysInMonth = new Date(year, month, 0).getDate();
    // Monday = 0, Sunday = 6
    const startOffset = (firstDay.getDay() + 6) % 7;

    const result: Array<{ day: number | null; dateStr: string | null }> = [];
    for (let i = 0; i < startOffset; i++) {
      result.push({ day: null, dateStr: null });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      result.push({ day: d, dateStr });
    }
    return result;
  }, [year, month]);

  const handlePrev = () => {
    if (month === 1) onMonthChange(year - 1, 12);
    else onMonthChange(year, month - 1);
  };

  const handleNext = () => {
    if (month === 12) onMonthChange(year + 1, 1);
    else onMonthChange(year, month + 1);
  };

  const availableYears = useMemo(() => {
    const set = new Set<number>([year]);
    for (const y of calendarStats?.years ?? []) {
      set.add(y.year);
    }
    return Array.from(set).sort((a, b) => b - a);
  }, [calendarStats, year]);

  return (
    <div className="rounded-xl bg-white dark:bg-[#13161B] border border-[#E5E7EB] dark:border-[#232830] p-3">
      {/* Header */}
      <div className="flex items-center justify-between mb-2.5">
        <button
          type="button"
          onClick={handlePrev}
          className="p-1 rounded-md hover:bg-gray-100 dark:hover:bg-white/[0.06] text-gray-500 transition"
          aria-label="上个月"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>

        <div className="flex items-center gap-1 text-xs font-semibold tabular-nums">
          <select
            value={year}
            onChange={(e) => onMonthChange(Number(e.target.value), month)}
            className="bg-transparent text-[#111827] dark:text-[#F3F4F6] focus:outline-none cursor-pointer"
          >
            {availableYears.map((y) => (
              <option key={y} value={y} className="dark:bg-[#13161B]">
                {y}年
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => onSelectMonth?.(year, month)}
            className="px-1.5 py-0.5 rounded hover:bg-indigo-50 dark:hover:bg-indigo-950/50 hover:text-indigo-600 dark:hover:text-indigo-300 transition"
            title="点击筛选整月"
          >
            {month}月
          </button>
        </div>

        <button
          type="button"
          onClick={handleNext}
          className="p-1 rounded-md hover:bg-gray-100 dark:hover:bg-white/[0.06] text-gray-500 transition"
          aria-label="下个月"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>

      {/* Weekdays */}
      <div className="grid grid-cols-7 gap-0.5 text-center text-[11px] text-gray-400 dark:text-gray-500 mb-1">
        {WEEK_LABELS.map((w) => (
          <div key={w} className="py-0.5">
            {w}
          </div>
        ))}
      </div>

      {/* Days */}
      <div className="grid grid-cols-7 gap-0.5 text-center tabular-nums">
        {cells.map((cell, idx) => {
          if (!cell.day || !cell.dateStr) {
            return <div key={`empty-${idx}`} className="h-7" />;
          }
          const info = calendarStats?.days[cell.dateStr];
          const hasMark = highlightGeoOnly ? Boolean(info?.hasGeo) : Boolean(info && info.count > 0);
          const isSelected = selectedDate === cell.dateStr;

          return (
            <button
              key={cell.dateStr}
              type="button"
              onClick={() => onSelectDate(cell.dateStr!)}
              disabled={!hasMark && !isSelected}
              className={`relative h-7 rounded-md text-xs flex flex-col items-center justify-center transition ${
                isSelected
                  ? 'bg-indigo-600 text-white font-semibold shadow-xs'
                  : hasMark
                    ? 'text-[#111827] dark:text-[#F3F4F6] font-medium hover:bg-indigo-50 dark:hover:bg-indigo-950/50 cursor-pointer'
                    : 'text-gray-300 dark:text-gray-600 cursor-default'
              }`}
              title={
                info
                  ? `${cell.dateStr} · ${info.count} 条记录${info.hasGeo ? ' · 有坐标' : ''}`
                  : cell.dateStr
              }
            >
              <span>{cell.day}</span>
              {hasMark && !isSelected && (
                <span
                  className={`absolute bottom-0.5 w-1 h-1 rounded-full ${
                    info?.hasGeo && highlightGeoOnly
                      ? 'bg-emerald-500'
                      : 'bg-indigo-500 dark:bg-indigo-400'
                  }`}
                />
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
};
