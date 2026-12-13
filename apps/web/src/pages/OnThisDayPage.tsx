import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CalendarHeart,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Shuffle,
  Sparkles,
} from 'lucide-react';
import type { EntryDTO, OnThisDayResponseDTO } from '@sandox-memo/shared';
import { api } from '../lib/api.js';
import { getTodayMonthDay } from '../lib/format.js';
import { EntryCard } from '../components/EntryCard.js';

function shiftMonthDay(monthDay: string, delta: number): string {
  const [m, d] = monthDay.split('-').map(Number);
  const dt = new Date(Date.UTC(2024, (m ?? 1) - 1, d ?? 1));
  dt.setUTCDate(dt.getUTCDate() + delta);
  return `${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

export const OnThisDayPage: React.FC = () => {
  const navigate = useNavigate();
  const [monthDay, setMonthDay] = useState<string>(getTodayMonthDay);
  const [windowDays, setWindowDays] = useState<number>(0);
  const [data, setData] = useState<OnThisDayResponseDTO | null>(null);
  const [loading, setLoading] = useState(true);

  const [randomEntries, setRandomEntries] = useState<EntryDTO[] | null>(null);
  const [loadingRandom, setLoadingRandom] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setRandomEntries(null);
    api
      .getOnThisDay(monthDay, windowDays)
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch(() => {
        if (!cancelled) setData(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [monthDay, windowDays]);

  const handleRandomWalk = async () => {
    setLoadingRandom(true);
    try {
      const res = await api.getRandomEntries(5);
      setRandomEntries(res.items);
    } finally {
      setLoadingRandom(false);
    }
  };

  const [monthNum, dayNum] = monthDay.split('-').map(Number);

  return (
    <div className="max-w-[780px] mx-auto px-4 sm:px-6 py-5 lg:py-7">
      {/* Header & Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6">
        <div>
          <h1 className="text-lg font-semibold tracking-tight flex items-center gap-2">
            <CalendarHeart className="w-5 h-5 text-indigo-500" />
            那年今日
          </h1>
          <p className="text-xs text-[#6B7280] dark:text-gray-400 mt-0.5">
            穿越历年同一天，翻看曾经的日常与瞬间
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Date Switcher */}
          <div className="inline-flex items-center rounded-lg border border-[#E5E7EB] dark:border-[#232830] bg-white dark:bg-[#13161B] overflow-hidden text-xs tabular-nums">
            <button
              type="button"
              onClick={() => setMonthDay((md) => shiftMonthDay(md, -1))}
              className="px-2 py-1.5 hover:bg-gray-100 dark:hover:bg-white/[0.06]"
              title="前一天"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <input
              type="date"
              value={`2024-${monthDay}`}
              onChange={(e) => {
                const v = e.target.value;
                if (v.length === 10) setMonthDay(v.slice(5));
              }}
              className="px-1.5 py-1 bg-transparent text-xs font-medium focus:outline-none cursor-pointer"
            />
            <button
              type="button"
              onClick={() => setMonthDay((md) => shiftMonthDay(md, 1))}
              className="px-2 py-1.5 hover:bg-gray-100 dark:hover:bg-white/[0.06]"
              title="后一天"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              setMonthDay(getTodayMonthDay());
              setWindowDays(0);
            }}
            className="px-2.5 py-1.5 rounded-lg border border-[#E5E7EB] dark:border-[#232830] bg-white dark:bg-[#13161B] text-xs hover:border-indigo-400 transition"
          >
            回到今天
          </button>

          <button
            type="button"
            onClick={() => setWindowDays((w) => (w === 0 ? 3 : 0))}
            className={`px-2.5 py-1.5 rounded-lg border text-xs transition ${
              windowDays > 0
                ? 'bg-indigo-50 border-indigo-300 text-indigo-700 dark:bg-indigo-950/60 dark:border-indigo-700 dark:text-indigo-300'
                : 'border-[#E5E7EB] dark:border-[#232830] bg-white dark:bg-[#13161B] text-gray-600 dark:text-gray-300 hover:border-indigo-400'
            }`}
          >
            前后 3 天
          </button>

          <button
            type="button"
            onClick={() => void handleRandomWalk()}
            disabled={loadingRandom}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium transition"
          >
            <Shuffle className="w-3.5 h-3.5" />
            随机漫步
          </button>
        </div>
      </div>

      {/* Random Walk Section */}
      {randomEntries && (
        <section className="mb-8 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold flex items-center gap-1.5 text-amber-600 dark:text-amber-400">
              <Sparkles className="w-4 h-4" />
              随机时光漫步（{randomEntries.length} 条）
            </h2>
            <button
              type="button"
              onClick={() => setRandomEntries(null)}
              className="text-xs text-gray-400 hover:text-gray-600"
            >
              返回那年今日
            </button>
          </div>
          {randomEntries.map((entry) => (
            <EntryCard
              key={entry.id}
              entry={entry}
              showDateBadge
              onDateClick={(d) => navigate(`/?date=${d}`)}
              onTagClick={(t) => navigate(`/?tags=${encodeURIComponent(t)}`)}
              onCityClick={(c) => navigate(`/?city=${encodeURIComponent(c)}`)}
              onLocationMapClick={(e) => navigate(`/map?date=${e.entryDate}`)}
            />
          ))}
        </section>
      )}

      {/* On This Day Groups */}
      {!randomEntries && (
        <>
          {loading ? (
            <div className="py-16 flex flex-col items-center gap-2 text-gray-400">
              <Loader2 className="w-6 h-6 animate-spin text-indigo-500" />
              <span className="text-xs">正在翻阅历年 {monthNum} 月 {dayNum} 日...</span>
            </div>
          ) : !data || data.groups.length === 0 ? (
            <div className="rounded-2xl bg-white dark:bg-[#13161B] border border-[#E5E7EB] dark:border-[#232830] py-14 px-6 text-center space-y-3">
              <p className="text-sm text-gray-600 dark:text-gray-300">
                历年 {monthNum} 月 {dayNum} 日
                {windowDays > 0 ? `（前后 ${windowDays} 天内）` : ''}还没有记录
              </p>
              <div className="flex items-center justify-center gap-2.5 pt-1">
                {windowDays === 0 && (
                  <button
                    type="button"
                    onClick={() => setWindowDays(3)}
                    className="px-3.5 py-1.5 rounded-lg border border-indigo-300 dark:border-indigo-700 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 text-xs font-medium hover:bg-indigo-100 transition"
                  >
                    查看前后 3 天
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleRandomWalk()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium transition"
                >
                  <Shuffle className="w-3.5 h-3.5" />
                  随机漫步看看
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-7">
              {data.groups.map((group) => (
                <section key={group.year} className="space-y-2.5">
                  <div className="flex items-baseline gap-2.5">
                    <h2 className="text-base font-semibold tabular-nums text-[#111827] dark:text-[#F3F4F6]">
                      {group.year} 年
                    </h2>
                    <span className="text-xs text-indigo-600 dark:text-indigo-400 font-medium tabular-nums">
                      {group.yearsAgo === 0 ? '今年' : `${group.yearsAgo} 年前`}
                    </span>
                    <span className="text-xs text-gray-400 tabular-nums">
                      · {group.entries.length} 条记录
                    </span>
                  </div>
                  <div className="space-y-2.5">
                    {group.entries.map((entry) => (
                      <EntryCard
                        key={entry.id}
                        entry={entry}
                        showDateBadge={windowDays > 0}
                        onDateClick={(d) => navigate(`/?date=${d}`)}
                        onTagClick={(t) => navigate(`/?tags=${encodeURIComponent(t)}`)}
                        onCityClick={(c) => navigate(`/?city=${encodeURIComponent(c)}`)}
                        onLocationMapClick={(e) => navigate(`/map?date=${e.entryDate}`)}
                      />
                    ))}
                  </div>
                </section>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
};
