import { ulid } from 'ulid';
import {
  buildExcerpt,
  extractCityFromLocation,
  markdownToPlainText,
  type BackfillGeocodeResultDTO,
  type EntryDetailDTO,
  type EntryDTO,
  type EntrySource,
  type GeocodeStatus,
  type LegacyMeta,
  type MapPointDTO,
  type MediaDTO,
  type MissingGeoEntryDTO,
  type OnThisDayGroupDTO,
  type OnThisDayResponseDTO,
  type PaginatedResponse,
  type TagDTO,
} from '@sandox-memo/shared';
import type { ServerConfig } from '../config.js';
import type { DbContext } from '../db/client.js';
import { geocodeLocation } from './geocoder.js';
import { getAppSettings } from './settings.js';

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

export interface CreateEntryInput {
  entryDate: string;
  entryTime?: string | null;
  title?: string | null;
  contentMd: string;
  weather?: string | null;
  location?: string | null;
  placeName?: string | null;
  country?: string | null;
  province?: string | null;
  city?: string | null;
  district?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  autoGeocode?: boolean;
  tags?: string[];
  mediaIds?: string[];
  mediaItems?: Array<{ mediaId: string; caption?: string | null; displayWidth?: number | null }>;
  pinned?: boolean;
  source?: EntrySource;
  clientId?: string;
}

export interface UpdateEntryInput {
  entryDate?: string;
  entryTime?: string | null;
  title?: string | null;
  contentMd?: string;
  weather?: string | null;
  location?: string | null;
  placeName?: string | null;
  country?: string | null;
  province?: string | null;
  city?: string | null;
  district?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  autoGeocode?: boolean;
  tags?: string[];
  mediaIds?: string[];
  mediaItems?: Array<{ mediaId: string; caption?: string | null; displayWidth?: number | null }>;
  pinned?: boolean;
}

function normalizeTagNames(tags: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags) {
    const cleaned = raw.trim().replace(/^#(?:log\/)?/, '').trim();
    if (!cleaned || seen.has(cleaned)) continue;
    seen.add(cleaned);
    out.push(cleaned);
  }
  return out;
}

function syncEntryTags(dbCtx: DbContext, entryId: string, tagNames: string[], now: string): void {
  const cleaned = normalizeTagNames(tagNames);
  dbCtx.sqlite.prepare('DELETE FROM entry_tags WHERE entry_id = ?').run(entryId);
  const insertTag = dbCtx.sqlite.prepare(
    'INSERT OR IGNORE INTO tags (name, created_at) VALUES (?, ?)'
  );
  const selectTag = dbCtx.sqlite.prepare('SELECT id FROM tags WHERE name = ? LIMIT 1');
  const linkTag = dbCtx.sqlite.prepare(
    'INSERT OR IGNORE INTO entry_tags (entry_id, tag_id) VALUES (?, ?)'
  );

  for (const name of cleaned) {
    insertTag.run(name, now);
    const row = selectTag.get(name) as { id: number } | undefined;
    if (row) {
      linkTag.run(entryId, row.id);
    }
  }
}

function syncEntryMedia(
  dbCtx: DbContext,
  entryId: string,
  items: Array<{ mediaId: string; caption?: string | null; displayWidth?: number | null }>
): void {
  dbCtx.sqlite.prepare('DELETE FROM entry_media WHERE entry_id = ?').run(entryId);
  const existsStmt = dbCtx.sqlite.prepare('SELECT id FROM media WHERE id = ? LIMIT 1');
  const linkStmt = dbCtx.sqlite.prepare(
    `INSERT OR IGNORE INTO entry_media (entry_id, media_id, caption, display_width, sort_order)
     VALUES (?, ?, ?, ?, ?)`
  );

  const seen = new Set<string>();
  let order = 0;
  for (const item of items) {
    if (!item.mediaId || seen.has(item.mediaId)) continue;
    const exists = existsStmt.get(item.mediaId);
    if (!exists) continue;
    seen.add(item.mediaId);
    linkStmt.run(
      entryId,
      item.mediaId,
      item.caption ?? null,
      item.displayWidth ?? null,
      order++
    );
  }
}

async function resolveGeoFields(
  dbCtx: DbContext,
  config: ServerConfig,
  params: {
    location: string | null;
    placeName: string | null;
    country: string | null;
    province: string | null;
    city: string | null;
    district: string | null;
    latitude: number | null;
    longitude: number | null;
    autoGeocode: boolean;
  }
): Promise<{
  location: string | null;
  placeName: string | null;
  country: string | null;
  province: string | null;
  city: string | null;
  district: string | null;
  latitude: number | null;
  longitude: number | null;
  geocodeStatus: GeocodeStatus;
}> {
  const loc = params.location?.trim() || null;

  if (params.latitude != null && params.longitude != null) {
    const fallback = extractCityFromLocation(loc);
    return {
      location: loc,
      placeName: params.placeName?.trim() || null,
      country: params.country?.trim() || fallback.country,
      province: params.province?.trim() || fallback.province,
      city: params.city?.trim() || fallback.city,
      district: params.district?.trim() || null,
      latitude: params.latitude,
      longitude: params.longitude,
      geocodeStatus: 'manual',
    };
  }

  if (!loc) {
    return {
      location: null,
      placeName: null,
      country: null,
      province: null,
      city: null,
      district: null,
      latitude: null,
      longitude: null,
      geocodeStatus: 'none',
    };
  }

  const fallback = extractCityFromLocation(loc);

  if (!params.autoGeocode) {
    return {
      location: loc,
      placeName: params.placeName?.trim() || null,
      country: params.country?.trim() || fallback.country,
      province: params.province?.trim() || fallback.province,
      city: params.city?.trim() || fallback.city,
      district: params.district?.trim() || null,
      latitude: null,
      longitude: null,
      geocodeStatus: 'none',
    };
  }

  const settings = getAppSettings(dbCtx, config);
  const geo = await geocodeLocation(dbCtx, config, loc, {
    provider: settings.geocoderProvider,
  });
  const best = geo.candidates[0];
  if (best) {
    return {
      location: loc,
      placeName: params.placeName?.trim() || best.placeName || null,
      country: params.country?.trim() || best.country || fallback.country,
      province: params.province?.trim() || best.province || fallback.province,
      city: params.city?.trim() || best.city || fallback.city,
      district: params.district?.trim() || best.district || null,
      latitude: best.latitude,
      longitude: best.longitude,
      geocodeStatus: geo.status,
    };
  }

  return {
    location: loc,
    placeName: params.placeName?.trim() || null,
    country: params.country?.trim() || fallback.country,
    province: params.province?.trim() || fallback.province,
    city: params.city?.trim() || fallback.city,
    district: params.district?.trim() || null,
    latitude: null,
    longitude: null,
    geocodeStatus: 'failed',
  };
}

export async function createEntry(
  dbCtx: DbContext,
  config: ServerConfig,
  input: CreateEntryInput
): Promise<{ entry: EntryDTO; created: boolean }> {
  // Idempotent clientId check
  if (input.clientId) {
    const existing = dbCtx.sqlite
      .prepare('SELECT * FROM entries WHERE client_id = ? LIMIT 1')
      .get(input.clientId) as EntryRow | undefined;
    if (existing) {
      const [hydrated] = hydrateEntries(dbCtx, [existing]);
      if (hydrated) return { entry: hydrated, created: false };
    }
  }

  const mediaItems =
    input.mediaItems ??
    (input.mediaIds ? input.mediaIds.map((mediaId) => ({ mediaId })) : []);

  const contentMd = input.contentMd ?? '';
  const contentPlain = markdownToPlainText(contentMd);
  const entryMonthDay = input.entryDate.slice(5, 10);

  const geo = await resolveGeoFields(dbCtx, config, {
    location: input.location ?? null,
    placeName: input.placeName ?? null,
    country: input.country ?? null,
    province: input.province ?? null,
    city: input.city ?? null,
    district: input.district ?? null,
    latitude: input.latitude ?? null,
    longitude: input.longitude ?? null,
    autoGeocode: input.autoGeocode !== false,
  });

  const now = new Date().toISOString();
  const id = ulid();

  const tx = dbCtx.sqlite.transaction(() => {
    const maxSortRow = dbCtx.sqlite
      .prepare('SELECT COALESCE(MAX(sort_order), -1) as max_sort FROM entries WHERE entry_date = ?')
      .get(input.entryDate) as { max_sort: number };

    dbCtx.sqlite
      .prepare(
        `INSERT INTO entries (
           id, entry_date, entry_month_day, entry_time, title, content_md, content_plain,
           weather, location, place_name, country, province, city, district,
           latitude, longitude, geocode_status, source, client_id, legacy_meta_json,
           pinned, sort_order, created_at, updated_at, deleted_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, NULL)`
      )
      .run(
        id,
        input.entryDate,
        entryMonthDay,
        input.entryTime ?? null,
        input.title?.trim() || null,
        contentMd,
        contentPlain,
        input.weather?.trim() || null,
        geo.location,
        geo.placeName,
        geo.country,
        geo.province,
        geo.city,
        geo.district,
        geo.latitude,
        geo.longitude,
        geo.geocodeStatus,
        input.source ?? 'web',
        input.clientId ?? null,
        input.pinned ? 1 : 0,
        maxSortRow.max_sort + 1,
        now,
        now
      );

    if (input.tags && input.tags.length > 0) {
      syncEntryTags(dbCtx, id, input.tags, now);
    }
    if (mediaItems.length > 0) {
      syncEntryMedia(dbCtx, id, mediaItems);
    }
  });

  tx();

  const row = dbCtx.sqlite.prepare('SELECT * FROM entries WHERE id = ?').get(id) as EntryRow;
  const [hydrated] = hydrateEntries(dbCtx, [row]);
  return { entry: hydrated!, created: true };
}

export async function updateEntry(
  dbCtx: DbContext,
  config: ServerConfig,
  id: string,
  input: UpdateEntryInput
): Promise<EntryDTO | null> {
  const existing = dbCtx.sqlite
    .prepare('SELECT * FROM entries WHERE id = ? AND deleted_at IS NULL LIMIT 1')
    .get(id) as EntryRow | undefined;

  if (!existing) return null;

  const entryDate = input.entryDate ?? existing.entry_date;
  const entryMonthDay = entryDate.slice(5, 10);
  const entryTime = input.entryTime !== undefined ? input.entryTime : existing.entry_time;
  const title = input.title !== undefined ? input.title?.trim() || null : existing.title;
  const contentMd = input.contentMd !== undefined ? input.contentMd : existing.content_md;
  const contentPlain =
    input.contentMd !== undefined ? markdownToPlainText(contentMd) : existing.content_plain;
  const weather = input.weather !== undefined ? input.weather?.trim() || null : existing.weather;
  const pinned = input.pinned !== undefined ? (input.pinned ? 1 : 0) : existing.pinned;

  const locationChanged = input.location !== undefined && (input.location?.trim() || null) !== existing.location;
  const coordsProvided = input.latitude !== undefined || input.longitude !== undefined;

  let geo = {
    location: existing.location,
    placeName: existing.place_name,
    country: existing.country,
    province: existing.province,
    city: existing.city,
    district: existing.district,
    latitude: existing.latitude,
    longitude: existing.longitude,
    geocodeStatus: existing.geocode_status as GeocodeStatus,
  };

  if (coordsProvided || locationChanged) {
    const nextLat =
      input.latitude !== undefined
        ? input.latitude
        : locationChanged
          ? null
          : existing.latitude;
    const nextLng =
      input.longitude !== undefined
        ? input.longitude
        : locationChanged
          ? null
          : existing.longitude;
    const nextLocation = input.location !== undefined ? input.location : existing.location;

    geo = await resolveGeoFields(dbCtx, config, {
      location: nextLocation,
      placeName: input.placeName !== undefined ? input.placeName : locationChanged ? null : existing.place_name,
      country: input.country !== undefined ? input.country : locationChanged ? null : existing.country,
      province: input.province !== undefined ? input.province : locationChanged ? null : existing.province,
      city: input.city !== undefined ? input.city : locationChanged ? null : existing.city,
      district: input.district !== undefined ? input.district : locationChanged ? null : existing.district,
      latitude: nextLat,
      longitude: nextLng,
      autoGeocode: input.autoGeocode !== false,
    });
  } else {
    if (input.placeName !== undefined) geo.placeName = input.placeName?.trim() || null;
    if (input.country !== undefined) geo.country = input.country?.trim() || null;
    if (input.province !== undefined) geo.province = input.province?.trim() || null;
    if (input.city !== undefined) geo.city = input.city?.trim() || null;
    if (input.district !== undefined) geo.district = input.district?.trim() || null;
  }

  const now = new Date().toISOString();

  const tx = dbCtx.sqlite.transaction(() => {
    dbCtx.sqlite
      .prepare(
        `UPDATE entries
         SET entry_date = ?, entry_month_day = ?, entry_time = ?, title = ?,
             content_md = ?, content_plain = ?, weather = ?,
             location = ?, place_name = ?, country = ?, province = ?, city = ?, district = ?,
             latitude = ?, longitude = ?, geocode_status = ?,
             pinned = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(
        entryDate,
        entryMonthDay,
        entryTime,
        title,
        contentMd,
        contentPlain,
        weather,
        geo.location,
        geo.placeName,
        geo.country,
        geo.province,
        geo.city,
        geo.district,
        geo.latitude,
        geo.longitude,
        geo.geocodeStatus,
        pinned,
        now,
        id
      );

    if (input.tags !== undefined) {
      syncEntryTags(dbCtx, id, input.tags, now);
    }

    if (input.mediaItems !== undefined) {
      syncEntryMedia(dbCtx, id, input.mediaItems);
    } else if (input.mediaIds !== undefined) {
      syncEntryMedia(
        dbCtx,
        id,
        input.mediaIds.map((mediaId) => ({ mediaId }))
      );
    }
  });

  tx();

  const updated = dbCtx.sqlite.prepare('SELECT * FROM entries WHERE id = ?').get(id) as EntryRow;
  const [hydrated] = hydrateEntries(dbCtx, [updated]);
  return hydrated ?? null;
}

export function deleteEntry(dbCtx: DbContext, id: string, permanent: boolean): boolean {
  const existing = dbCtx.sqlite
    .prepare('SELECT id, deleted_at FROM entries WHERE id = ? LIMIT 1')
    .get(id) as { id: string; deleted_at: string | null } | undefined;

  if (!existing) return false;

  if (permanent) {
    dbCtx.sqlite.prepare('DELETE FROM entries WHERE id = ?').run(id);
  } else {
    const now = new Date().toISOString();
    dbCtx.sqlite
      .prepare('UPDATE entries SET deleted_at = ?, updated_at = ? WHERE id = ?')
      .run(now, now, id);
  }
  return true;
}

export function restoreEntry(dbCtx: DbContext, id: string): EntryDTO | null {
  const existing = dbCtx.sqlite
    .prepare('SELECT * FROM entries WHERE id = ? AND deleted_at IS NOT NULL LIMIT 1')
    .get(id) as EntryRow | undefined;

  if (!existing) return null;

  const now = new Date().toISOString();
  dbCtx.sqlite
    .prepare('UPDATE entries SET deleted_at = NULL, updated_at = ? WHERE id = ?')
    .run(now, id);

  const restored = dbCtx.sqlite.prepare('SELECT * FROM entries WHERE id = ?').get(id) as EntryRow;
  const [hydrated] = hydrateEntries(dbCtx, [restored]);
  return hydrated ?? null;
}

export function getMissingGeoEntries(dbCtx: DbContext, limit = 100): MissingGeoEntryDTO[] {
  const rows = dbCtx.sqlite
    .prepare(
      `SELECT id, entry_date, location, city, geocode_status, content_plain
       FROM entries
       WHERE deleted_at IS NULL
         AND location IS NOT NULL AND TRIM(location) != ''
         AND (latitude IS NULL OR longitude IS NULL)
       ORDER BY entry_date DESC
       LIMIT ?`
    )
    .all(limit) as Array<{
    id: string;
    entry_date: string;
    location: string;
    city: string | null;
    geocode_status: string;
    content_plain: string;
  }>;

  return rows.map((r) => ({
    id: r.id,
    entryDate: r.entry_date,
    location: r.location,
    city: r.city,
    geocodeStatus: r.geocode_status as GeocodeStatus,
    excerpt: buildExcerpt(r.content_plain, 90),
  }));
}

export async function backfillGeocodeEntries(
  dbCtx: DbContext,
  config: ServerConfig,
  limit = 30,
  provider?: 'amap' | 'nominatim'
): Promise<BackfillGeocodeResultDTO> {
  const rows = dbCtx.sqlite
    .prepare(
      `SELECT id, entry_date, location, city
       FROM entries
       WHERE deleted_at IS NULL
         AND location IS NOT NULL AND TRIM(location) != ''
         AND (latitude IS NULL OR longitude IS NULL)
       ORDER BY entry_date DESC
       LIMIT ?`
    )
    .all(limit) as Array<{
    id: string;
    entry_date: string;
    location: string;
    city: string | null;
  }>;

  const settings = getAppSettings(dbCtx, config);
  const chosenProvider = provider ?? settings.geocoderProvider;
  const updateStmt = dbCtx.sqlite.prepare(
    `UPDATE entries
     SET place_name = COALESCE(?, place_name),
         country = COALESCE(?, country),
         province = COALESCE(?, province),
         city = COALESCE(?, city),
         district = COALESCE(?, district),
         latitude = ?, longitude = ?, geocode_status = ?, updated_at = ?
     WHERE id = ?`
  );

  let resolved = 0;
  let failed = 0;
  const items: BackfillGeocodeResultDTO['items'] = [];

  for (const row of rows) {
    const res = await geocodeLocation(dbCtx, config, row.location, {
      provider: chosenProvider,
    });
    const best = res.candidates[0];
    const now = new Date().toISOString();
    if (best) {
      updateStmt.run(
        best.placeName,
        best.country,
        best.province,
        best.city,
        best.district,
        best.latitude,
        best.longitude,
        res.status,
        now,
        row.id
      );
      resolved += 1;
      items.push({
        entryId: row.id,
        entryDate: row.entry_date,
        location: row.location,
        status: res.status,
        city: best.city ?? row.city,
        placeName: best.placeName,
      });
    } else {
      updateStmt.run(null, null, null, null, null, null, null, 'failed', now, row.id);
      failed += 1;
      items.push({
        entryId: row.id,
        entryDate: row.entry_date,
        location: row.location,
        status: 'failed',
        city: row.city,
        placeName: null,
      });
    }
  }

  const remainingRow = dbCtx.sqlite
    .prepare(
      `SELECT COUNT(*) as cnt
       FROM entries
       WHERE deleted_at IS NULL
         AND location IS NOT NULL AND TRIM(location) != ''
         AND (latitude IS NULL OR longitude IS NULL)`
    )
    .get() as { cnt: number };

  return {
    processed: rows.length,
    resolved,
    failed,
    remaining: remainingRow.cnt,
    items,
  };
}
