import {
  countWords,
  type CalendarStatsDTO,
  type HeatmapResponseDTO,
  type StatsOverviewDTO,
} from '@sandox-memo/shared';
import type { DbContext } from '../db/client.js';

export function getStatsOverview(dbCtx: DbContext): StatsOverviewDTO {
  const entryRows = dbCtx.sqlite
    .prepare(
      `SELECT e.id, e.entry_date, e.content_plain, e.city, e.province, e.location, e.latitude, e.longitude,
              (SELECT COUNT(*) FROM entry_media em WHERE em.entry_id = e.id) as media_count
       FROM entries e
       WHERE e.deleted_at IS NULL`
    )
    .all() as Array<{
    id: string;
    entry_date: string;
    content_plain: string;
    city: string | null;
    province: string | null;
    location: string | null;
    latitude: number | null;
    longitude: number | null;
    media_count: number;
  }>;

  const uniqueDays = new Set<string>();
  let totalWords = 0;
  let firstDate: string | null = null;
  let lastDate: string | null = null;
  let geocodedCount = 0;
  let missingGeocodeCount = 0;

  const yearlyMap = new Map<
    number,
    { days: Set<string>; entries: number; media: number; words: number }
  >();
  const cityMap = new Map<string, { province: string | null; count: number; days: Set<string> }>();

  for (const row of entryRows) {
    uniqueDays.add(row.entry_date);
    const words = countWords(row.content_plain);
    totalWords += words;

    if (!firstDate || row.entry_date < firstDate) firstDate = row.entry_date;
    if (!lastDate || row.entry_date > lastDate) lastDate = row.entry_date;

    if (row.latitude !== null && row.longitude !== null) {
      geocodedCount++;
    } else if (row.location && row.location.trim().length > 0) {
      missingGeocodeCount++;
    }

    const year = Number(row.entry_date.slice(0, 4));
    const yBucket = yearlyMap.get(year) ?? {
      days: new Set<string>(),
      entries: 0,
      media: 0,
      words: 0,
    };
    yBucket.days.add(row.entry_date);
    yBucket.entries += 1;
    yBucket.media += row.media_count;
    yBucket.words += words;
    yearlyMap.set(year, yBucket);

    if (row.city && row.city.trim()) {
      const cName = row.city.trim();
      const cBucket = cityMap.get(cName) ?? {
        province: row.province,
        count: 0,
        days: new Set<string>(),
      };
      if (!cBucket.province && row.province) cBucket.province = row.province;
      cBucket.count += 1;
      cBucket.days.add(row.entry_date);
      cityMap.set(cName, cBucket);
    }
  }

  const totalMediaRow = dbCtx.sqlite
    .prepare(
      `SELECT COUNT(DISTINCT em.media_id) as cnt
       FROM entry_media em
       JOIN entries e ON e.id = em.entry_id
       WHERE e.deleted_at IS NULL`
    )
    .get() as { cnt: number };

  const totalEntries = entryRows.length;
  const tagRows = dbCtx.sqlite
    .prepare(
      `SELECT t.id, t.name, t.color, COUNT(et.entry_id) as cnt
       FROM tags t
       JOIN entry_tags et ON et.tag_id = t.id
       JOIN entries e ON e.id = et.entry_id AND e.deleted_at IS NULL
       GROUP BY t.id
       ORDER BY cnt DESC, t.name ASC`
    )
    .all() as Array<{ id: number; name: string; color: string | null; cnt: number }>;

  const topTags = tagRows.map((t) => ({
    id: t.id,
    name: t.name,
    color: t.color,
    count: t.cnt,
    percentage: totalEntries > 0 ? Number(((t.cnt / totalEntries) * 100).toFixed(1)) : 0,
  }));

  const topCities = Array.from(cityMap.entries())
    .map(([city, info]) => ({
      city,
      province: info.province,
      count: info.count,
      days: info.days.size,
    }))
    .sort((a, b) => b.count - a.count);

  const yearlyStats = Array.from(yearlyMap.entries())
    .map(([year, info]) => ({
      year,
      days: info.days.size,
      entries: info.entries,
      media: info.media,
      words: info.words,
    }))
    .sort((a, b) => a.year - b.year);

  const yearSpan =
    firstDate && lastDate
      ? Math.max(1, Number(lastDate.slice(0, 4)) - Number(firstDate.slice(0, 4)) + 1)
      : 0;

  return {
    totalDays: uniqueDays.size,
    totalEntries,
    totalWords,
    totalMedia: totalMediaRow.cnt,
    yearSpan,
    firstDate,
    lastDate,
    yearlyStats,
    topTags,
    topCities,
    geocodedCount,
    missingGeocodeCount,
  };
}

export function getStatsHeatmap(dbCtx: DbContext, requestedYear?: number): HeatmapResponseDTO {
  const yearRows = dbCtx.sqlite
    .prepare(
      `SELECT DISTINCT CAST(substr(entry_date, 1, 4) AS INTEGER) as year
       FROM entries
       WHERE deleted_at IS NULL
       ORDER BY year DESC`
    )
    .all() as Array<{ year: number }>;

  const availableYears = yearRows.map((r) => r.year);
  const year = requestedYear ?? availableYears[0] ?? new Date().getFullYear();

  const rows = dbCtx.sqlite
    .prepare(
      `SELECT e.entry_date, e.content_plain,
              (SELECT COUNT(*) FROM entry_media em WHERE em.entry_id = e.id) as media_count
       FROM entries e
       WHERE e.deleted_at IS NULL AND e.entry_date LIKE ?
       ORDER BY e.entry_date ASC`
    )
    .all(`${year}-%`) as Array<{
    entry_date: string;
    content_plain: string;
    media_count: number;
  }>;

  const dayMap = new Map<string, { count: number; words: number; mediaCount: number }>();
  for (const r of rows) {
    const bucket = dayMap.get(r.entry_date) ?? { count: 0, words: 0, mediaCount: 0 };
    bucket.count += 1;
    bucket.words += countWords(r.content_plain);
    bucket.mediaCount += r.media_count;
    dayMap.set(r.entry_date, bucket);
  }

  const days = Array.from(dayMap.entries()).map(([date, info]) => ({
    date,
    ...info,
  }));

  return {
    year,
    availableYears,
    totalDays: days.length,
    totalEntries: rows.length,
    days,
  };
}

export function getStatsCalendar(dbCtx: DbContext): CalendarStatsDTO {
  const rows = dbCtx.sqlite
    .prepare(
      `SELECT e.entry_date,
              COUNT(*) as cnt,
              MAX(CASE WHEN e.latitude IS NOT NULL AND e.longitude IS NOT NULL THEN 1 ELSE 0 END) as has_geo,
              MAX(CASE WHEN EXISTS (SELECT 1 FROM entry_media em WHERE em.entry_id = e.id) THEN 1 ELSE 0 END) as has_media
       FROM entries e
       WHERE e.deleted_at IS NULL
       GROUP BY e.entry_date
       ORDER BY e.entry_date DESC`
    )
    .all() as Array<{
    entry_date: string;
    cnt: number;
    has_geo: number;
    has_media: number;
  }>;

  const days: CalendarStatsDTO['days'] = {};
  const yearBuckets = new Map<
    number,
    { count: number; months: Map<number, number> }
  >();

  for (const r of rows) {
    days[r.entry_date] = {
      count: r.cnt,
      hasGeo: Boolean(r.has_geo),
      hasMedia: Boolean(r.has_media),
    };

    const year = Number(r.entry_date.slice(0, 4));
    const month = Number(r.entry_date.slice(5, 7));

    const yObj = yearBuckets.get(year) ?? { count: 0, months: new Map<number, number>() };
    yObj.count += r.cnt;
    yObj.months.set(month, (yObj.months.get(month) ?? 0) + r.cnt);
    yearBuckets.set(year, yObj);
  }

  const years = Array.from(yearBuckets.entries())
    .sort((a, b) => b[0] - a[0])
    .map(([year, info]) => ({
      year,
      count: info.count,
      months: Array.from(info.months.entries())
        .sort((a, b) => b[0] - a[0])
        .map(([month, count]) => ({
          month,
          yearMonth: `${year}-${String(month).padStart(2, '0')}`,
          count,
        })),
    }));

  return { years, days };
}
