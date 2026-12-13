import {
  buildExcerpt,
  type EntryDetailDTO,
  type EntryDTO,
  type EntrySource,
  type GeocodeStatus,
  type LegacyMeta,
  type MapPointDTO,
  type MediaDTO,
  type OnThisDayGroupDTO,
  type OnThisDayResponseDTO,
  type PaginatedResponse,
  type TagDTO,
} from '@sandox-memo/shared';
import type { DbContext } from '../db/client.js';

interface EntryRow {
  id: string;
  entry_date: string;
  entry_month_day: string;
  entry_time: string | null;
  title: string | null;
  content_md: string;
  content_plain: string;
  weather: string | null;
  location: string | null;
  place_name: string | null;
  country: string | null;
  province: string | null;
  city: string | null;
  district: string | null;
  latitude: number | null;
  longitude: number | null;
  geocode_status: string;
  source: string;
  legacy_meta_json: string | null;
  pinned: number;
  sort_order: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface ListEntriesFilter {
  year?: number;
  month?: number;
  date?: string;
  from?: string;
  to?: string;
  tags?: string[];
  tagMode?: 'and' | 'or';
  city?: string;
  hasMedia?: boolean;
  pinned?: boolean;
  deleted?: boolean;
  q?: string;
  cursor?: string;
  page?: number;
  limit: number;
}

export function hydrateEntries(
  dbCtx: DbContext,
  rows: EntryRow[],
  searchQuery?: string
): EntryDTO[] {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const placeholders = ids.map(() => '?').join(',');

  // Fetch tags
  const tagRows = dbCtx.sqlite
    .prepare(
      `SELECT et.entry_id, t.id, t.name, t.color, t.icon, t.is_pinned, t.created_at
       FROM entry_tags et
       JOIN tags t ON t.id = et.tag_id
       WHERE et.entry_id IN (${placeholders})
       ORDER BY t.is_pinned DESC, t.name ASC`
    )
    .all(...ids) as Array<{
    entry_id: string;
    id: number;
    name: string;
    color: string | null;
    icon: string | null;
    is_pinned: number;
    created_at: string;
  }>;

  const tagsByEntry = new Map<string, TagDTO[]>();
  for (const t of tagRows) {
    const list = tagsByEntry.get(t.entry_id) ?? [];
    list.push({
      id: t.id,
      name: t.name,
      color: t.color,
      icon: t.icon,
      isPinned: Boolean(t.is_pinned),
      createdAt: t.created_at,
    });
    tagsByEntry.set(t.entry_id, list);
  }

  // Fetch media
  const mediaRows = dbCtx.sqlite
    .prepare(
      `SELECT em.entry_id, em.caption, em.display_width, em.sort_order,
              m.id, m.filename, m.mime_type, m.size_bytes, m.width, m.height, m.taken_at, m.created_at
       FROM entry_media em
       JOIN media m ON m.id = em.media_id
       WHERE em.entry_id IN (${placeholders})
       ORDER BY em.sort_order ASC, m.created_at ASC`
    )
    .all(...ids) as Array<{
    entry_id: string;
    caption: string | null;
    display_width: number | null;
    sort_order: number;
    id: string;
    filename: string;
    mime_type: string;
    size_bytes: number;
    width: number | null;
    height: number | null;
    taken_at: string | null;
    created_at: string;
  }>;

  const mediaByEntry = new Map<string, MediaDTO[]>();
  for (const m of mediaRows) {
    const list = mediaByEntry.get(m.entry_id) ?? [];
    list.push({
      id: m.id,
      filename: m.filename,
      mimeType: m.mime_type,
      sizeBytes: m.size_bytes,
      width: m.width,
      height: m.height,
      takenAt: m.taken_at,
      caption: m.caption,
      displayWidth: m.display_width,
      sortOrder: m.sort_order,
      url: `/api/v1/media/${m.id}`,
      thumbUrl: `/api/v1/media/${m.id}/thumb`,
      createdAt: m.created_at,
    });
    mediaByEntry.set(m.entry_id, list);
  }

  return rows.map((row) => {
    let legacyMeta: LegacyMeta | null = null;
    if (row.legacy_meta_json) {
      try {
        legacyMeta = JSON.parse(row.legacy_meta_json) as LegacyMeta;
      } catch {
        legacyMeta = null;
      }
    }

    return {
      id: row.id,
      entryDate: row.entry_date,
      entryMonthDay: row.entry_month_day,
      entryTime: row.entry_time,
      title: row.title,
      contentMd: row.content_md,
      contentPlain: row.content_plain,
      weather: row.weather,
      location: row.location,
      placeName: row.place_name,
      country: row.country,
      province: row.province,
      city: row.city,
      district: row.district,
      latitude: row.latitude,
      longitude: row.longitude,
      geocodeStatus: (row.geocode_status as GeocodeStatus) || 'none',
      source: row.source as EntrySource,
      legacyMeta,
      pinned: Boolean(row.pinned),
      sortOrder: row.sort_order,
      tags: tagsByEntry.get(row.id) ?? [],
      media: mediaByEntry.get(row.id) ?? [],
      snippet: searchQuery ? buildSearchSnippet(row.content_plain, searchQuery) : undefined,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      deletedAt: row.deleted_at,
    };
  });
}

function buildSearchSnippet(text: string, query: string): string | null {
  const tokens = query
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (tokens.length === 0) return null;

  const lower = text.toLowerCase();
  let firstIdx = -1;
  for (const tok of tokens) {
    const idx = lower.indexOf(tok.toLowerCase());
    if (idx !== -1 && (firstIdx === -1 || idx < firstIdx)) {
      firstIdx = idx;
    }
  }
  if (firstIdx === -1) return buildExcerpt(text, 140);
  const start = Math.max(0, firstIdx - 40);
  const end = Math.min(text.length, firstIdx + 100);
  const prefix = start > 0 ? '…' : '';
  const suffix = end < text.length ? '…' : '';
  return `${prefix}${text.slice(start, end).replace(/\s+/g, ' ')}${suffix}`;
}

function encodeCursor(row: {
  entry_date: string;
  entry_time: string | null;
  sort_order: number;
  id: string;
}): string {
  return Buffer.from(
    JSON.stringify({
      d: row.entry_date,
      t: row.entry_time ?? '',
      s: row.sort_order,
      i: row.id,
    })
  ).toString('base64url');
}

function decodeCursor(
  cursor: string
): { d: string; t: string; s: number; i: string } | null {
  try {
    const parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (
      typeof parsed?.d === 'string' &&
      typeof parsed?.t === 'string' &&
      typeof parsed?.s === 'number' &&
      typeof parsed?.i === 'string'
    ) {
      return parsed;
    }
  } catch {
    return null;
  }
  return null;
}

function buildFtsClause(
  dbCtx: DbContext,
  q: string,
  conditions: string[],
  params: unknown[]
): void {
  const terms = q
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (terms.length === 0) return;

  const canUseTrigramFts =
    dbCtx.ftsTokenizer === 'trigram' && terms.every((term) => Array.from(term).length >= 3);

  if (canUseTrigramFts) {
    const ftsQuery = terms.map((t) => `"${t.replace(/"/g, '""')}"`).join(' AND ');
    conditions.push('e.id IN (SELECT entry_id FROM entries_fts WHERE entries_fts MATCH ?)');
    params.push(ftsQuery);
  } else {
    for (const term of terms) {
      const like = `%${term}%`;
      conditions.push(
        '(e.content_plain LIKE ? OR COALESCE(e.title, \'\') LIKE ? OR COALESCE(e.location, \'\') LIKE ? OR COALESCE(e.city, \'\') LIKE ? OR COALESCE(e.weather, \'\') LIKE ?)'
      );
      params.push(like, like, like, like, like);
    }
  }
}

export function listEntries(
  dbCtx: DbContext,
  filter: ListEntriesFilter
): PaginatedResponse<EntryDTO> {
  const conditions: string[] = [];
  const params: unknown[] = [];

  if (filter.deleted) {
    conditions.push('e.deleted_at IS NOT NULL');
  } else {
    conditions.push('e.deleted_at IS NULL');
  }

  if (filter.date) {
    conditions.push('e.entry_date = ?');
    params.push(filter.date);
  } else {
    if (filter.year && filter.month) {
      const ym = `${filter.year}-${String(filter.month).padStart(2, '0')}`;
      conditions.push('e.entry_date LIKE ?');
      params.push(`${ym}-%`);
    } else if (filter.year) {
      conditions.push('e.entry_date LIKE ?');
      params.push(`${filter.year}-%`);
    }
    if (filter.from) {
      conditions.push('e.entry_date >= ?');
      params.push(filter.from);
    }
    if (filter.to) {
      conditions.push('e.entry_date <= ?');
      params.push(filter.to);
    }
  }

  if (filter.city) {
    conditions.push('(e.city = ? OR COALESCE(e.location, \'\') LIKE ?)');
    params.push(filter.city, `%${filter.city}%`);
  }

  if (filter.pinned !== undefined) {
    conditions.push('e.pinned = ?');
    params.push(filter.pinned ? 1 : 0);
  }

  if (filter.hasMedia === true) {
    conditions.push('EXISTS (SELECT 1 FROM entry_media em WHERE em.entry_id = e.id)');
  } else if (filter.hasMedia === false) {
    conditions.push('NOT EXISTS (SELECT 1 FROM entry_media em WHERE em.entry_id = e.id)');
  }

  const tagList = (filter.tags ?? []).map((t) => t.trim()).filter(Boolean);
  if (tagList.length > 0) {
    if (filter.tagMode === 'or') {
      const ph = tagList.map(() => '?').join(',');
      conditions.push(
        `EXISTS (SELECT 1 FROM entry_tags et JOIN tags t ON t.id = et.tag_id WHERE et.entry_id = e.id AND t.name IN (${ph}))`
      );
      params.push(...tagList);
    } else {
      for (const tagName of tagList) {
        conditions.push(
          'EXISTS (SELECT 1 FROM entry_tags et JOIN tags t ON t.id = et.tag_id WHERE et.entry_id = e.id AND t.name = ?)'
        );
        params.push(tagName);
      }
    }
  }

  if (filter.q) {
    buildFtsClause(dbCtx, filter.q, conditions, params);
  }

  const baseWhere = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const totalRow = dbCtx.sqlite
    .prepare(`SELECT COUNT(*) as total FROM entries e ${baseWhere}`)
    .get(...params) as { total: number };

  const pageConditions = [...conditions];
  const pageParams = [...params];
  let offsetClause = '';

  if (filter.cursor) {
    const decoded = decodeCursor(filter.cursor);
    if (decoded) {
      pageConditions.push(
        `(e.entry_date < ? OR (e.entry_date = ? AND COALESCE(e.entry_time, '') < ?) OR (e.entry_date = ? AND COALESCE(e.entry_time, '') = ? AND e.sort_order > ?) OR (e.entry_date = ? AND COALESCE(e.entry_time, '') = ? AND e.sort_order = ? AND e.id > ?))`
      );
      pageParams.push(
        decoded.d,
        decoded.d,
        decoded.t,
        decoded.d,
        decoded.t,
        decoded.s,
        decoded.d,
        decoded.t,
        decoded.s,
        decoded.i
      );
    }
  } else if (filter.page && filter.page > 1) {
    offsetClause = `OFFSET ${(filter.page - 1) * filter.limit}`;
  }

  const finalWhere = pageConditions.length > 0 ? `WHERE ${pageConditions.join(' AND ')}` : '';

  const rows = dbCtx.sqlite
    .prepare(
      `SELECT e.*
       FROM entries e
       ${finalWhere}
       ORDER BY e.entry_date DESC, COALESCE(e.entry_time, '') DESC, e.sort_order ASC, e.id ASC
       LIMIT ? ${offsetClause}`
    )
    .all(...pageParams, filter.limit + 1) as EntryRow[];

  const hasMore = rows.length > filter.limit;
  const pageRows = hasMore ? rows.slice(0, filter.limit) : rows;
  const lastRow = pageRows[pageRows.length - 1];
  const nextCursor = hasMore && lastRow ? encodeCursor(lastRow) : null;

  return {
    items: hydrateEntries(dbCtx, pageRows, filter.q),
    total: totalRow.total,
    hasMore,
    nextCursor,
  };
}

export function getEntryById(dbCtx: DbContext, id: string): EntryDetailDTO | null {
  const row = dbCtx.sqlite
    .prepare('SELECT * FROM entries WHERE id = ? LIMIT 1')
    .get(id) as EntryRow | undefined;

  if (!row) return null;

  const [hydrated] = hydrateEntries(dbCtx, [row]);
  if (!hydrated) return null;

  const prev = dbCtx.sqlite
    .prepare(
      'SELECT entry_date FROM entries WHERE deleted_at IS NULL AND entry_date < ? ORDER BY entry_date DESC LIMIT 1'
    )
    .get(row.entry_date) as { entry_date: string } | undefined;

  const next = dbCtx.sqlite
    .prepare(
      'SELECT entry_date FROM entries WHERE deleted_at IS NULL AND entry_date > ? ORDER BY entry_date ASC LIMIT 1'
    )
    .get(row.entry_date) as { entry_date: string } | undefined;

  return {
    ...hydrated,
    prevDate: prev?.entry_date ?? null,
    nextDate: next?.entry_date ?? null,
  };
}

export function getRandomEntries(dbCtx: DbContext, limit: number): EntryDTO[] {
  const rows = dbCtx.sqlite
    .prepare(
      'SELECT * FROM entries WHERE deleted_at IS NULL ORDER BY RANDOM() LIMIT ?'
    )
    .all(limit) as EntryRow[];
  return hydrateEntries(dbCtx, rows);
}

function getMonthDaysWithinWindow(monthDay: string, windowDays: number): string[] {
  const [mStr, dStr] = monthDay.split('-');
  const month = Number(mStr);
  const day = Number(dStr);
  // Use leap year 2024 as reference so 02-29 works properly
  const base = new Date(Date.UTC(2024, month - 1, day));
  const set = new Set<string>();
  for (let delta = -windowDays; delta <= windowDays; delta++) {
    const dt = new Date(base.getTime() + delta * 86400_000);
    const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(dt.getUTCDate()).padStart(2, '0');
    set.add(`${mm}-${dd}`);
  }
  return Array.from(set);
}

export function getOnThisDay(
  dbCtx: DbContext,
  monthDay: string,
  windowDays: number
): OnThisDayResponseDTO {
  const targetMonthDays = getMonthDaysWithinWindow(monthDay, windowDays);
  const placeholders = targetMonthDays.map(() => '?').join(',');
  const rows = dbCtx.sqlite
    .prepare(
      `SELECT * FROM entries
       WHERE deleted_at IS NULL AND entry_month_day IN (${placeholders})
       ORDER BY entry_date DESC, COALESCE(entry_time, '') DESC, sort_order ASC`
    )
    .all(...targetMonthDays) as EntryRow[];

  const hydrated = hydrateEntries(dbCtx, rows);
  const currentYear = new Date().getFullYear();

  const grouped = new Map<number, EntryDTO[]>();
  for (const entry of hydrated) {
    const year = Number(entry.entryDate.slice(0, 4));
    const list = grouped.get(year) ?? [];
    list.push(entry);
    grouped.set(year, list);
  }

  const groups: OnThisDayGroupDTO[] = Array.from(grouped.entries())
    .sort((a, b) => b[0] - a[0])
    .map(([year, entries]) => ({
      year,
      yearsAgo: Math.max(0, currentYear - year),
      entries,
    }));

  return {
    monthDay,
    windowDays,
    totalEntries: hydrated.length,
    groups,
  };
}

export function getMapPoints(
  dbCtx: DbContext,
  filter: {
    year?: number;
    month?: number;
    date?: string;
    from?: string;
    to?: string;
    tags?: string[];
    city?: string;
  }
): MapPointDTO[] {
  const conditions: string[] = [
    'e.deleted_at IS NULL',
    'e.latitude IS NOT NULL',
    'e.longitude IS NOT NULL',
  ];
  const params: unknown[] = [];

  if (filter.date) {
    conditions.push('e.entry_date = ?');
    params.push(filter.date);
  } else {
    if (filter.year && filter.month) {
      const ym = `${filter.year}-${String(filter.month).padStart(2, '0')}`;
      conditions.push('e.entry_date LIKE ?');
      params.push(`${ym}-%`);
    } else if (filter.year) {
      conditions.push('e.entry_date LIKE ?');
      params.push(`${filter.year}-%`);
    }
    if (filter.from) {
      conditions.push('e.entry_date >= ?');
      params.push(filter.from);
    }
    if (filter.to) {
      conditions.push('e.entry_date <= ?');
      params.push(filter.to);
    }
  }

  if (filter.city) {
    conditions.push('(e.city = ? OR COALESCE(e.location, \'\') LIKE ?)');
    params.push(filter.city, `%${filter.city}%`);
  }

  const tagList = (filter.tags ?? []).map((t) => t.trim()).filter(Boolean);
  for (const tagName of tagList) {
    conditions.push(
      'EXISTS (SELECT 1 FROM entry_tags et JOIN tags t ON t.id = et.tag_id WHERE et.entry_id = e.id AND t.name = ?)'
    );
    params.push(tagName);
  }

  const rows = dbCtx.sqlite
    .prepare(
      `SELECT e.id, e.entry_date, e.entry_time, e.title, e.content_plain,
              e.location, e.place_name, e.province, e.city, e.district,
              e.latitude, e.longitude,
              (SELECT em.media_id FROM entry_media em WHERE em.entry_id = e.id ORDER BY em.sort_order ASC LIMIT 1) as thumb_media_id,
              (SELECT COUNT(*) FROM entry_media em WHERE em.entry_id = e.id) as media_count
       FROM entries e
       WHERE ${conditions.join(' AND ')}
       ORDER BY e.entry_date ASC, COALESCE(e.entry_time, '') ASC, e.sort_order ASC`
    )
    .all(...params) as Array<{
    id: string;
    entry_date: string;
    entry_time: string | null;
    title: string | null;
    content_plain: string;
    location: string | null;
    place_name: string | null;
    province: string | null;
    city: string | null;
    district: string | null;
    latitude: number;
    longitude: number;
    thumb_media_id: string | null;
    media_count: number;
  }>;

  if (rows.length === 0) return [];

  const ids = rows.map((r) => r.id);
  const placeholders = ids.map(() => '?').join(',');
  const tagRows = dbCtx.sqlite
    .prepare(
      `SELECT et.entry_id, t.name
       FROM entry_tags et
       JOIN tags t ON t.id = et.tag_id
       WHERE et.entry_id IN (${placeholders})`
    )
    .all(...ids) as Array<{ entry_id: string; name: string }>;

  const tagMap = new Map<string, string[]>();
  for (const t of tagRows) {
    const arr = tagMap.get(t.entry_id) ?? [];
    arr.push(t.name);
    tagMap.set(t.entry_id, arr);
  }

  return rows.map((r) => ({
    id: r.id,
    entryDate: r.entry_date,
    entryTime: r.entry_time,
    title: r.title,
    excerpt: buildExcerpt(r.content_plain, 90),
    location: r.location,
    placeName: r.place_name,
    province: r.province,
    city: r.city,
    district: r.district,
    latitude: r.latitude,
    longitude: r.longitude,
    thumbMediaId: r.thumb_media_id,
    mediaCount: r.media_count,
    tags: tagMap.get(r.id) ?? [],
  }));
}
