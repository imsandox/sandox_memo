import { Hono } from 'hono';
import {
  createSavedPlaceSchema,
  geocodeRequestSchema,
  mapPointsQuerySchema,
  updateSavedPlaceSchema,
  type SavedPlaceDTO,
} from '@sandox-memo/shared';
import type { ServerConfig } from '../config.js';
import type { DbContext } from '../db/client.js';
import { jsonError, requireAuth, type AppEnv } from '../auth/middleware.js';
import { getMapPoints } from '../services/entries.js';
import { geocodeLocation } from '../services/geocoder.js';
import { getAppSettings } from '../services/settings.js';

export function createMapRoutes(dbCtx: DbContext, config: ServerConfig): Hono<AppEnv> {
  const router = new Hono<AppEnv>();

  router.get('/map/points', requireAuth(dbCtx, 'read'), (c) => {
    const rawQuery = c.req.queries();
    const tagValues = rawQuery['tag'] ?? [];
    const singleParams: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(rawQuery)) {
      singleParams[k] = k === 'tag' && v.length > 1 ? v : v[0];
    }

    const parsed = mapPointsQuerySchema.safeParse(singleParams);
    if (!parsed.success) {
      return jsonError(c, 400, 'VALIDATION_ERROR', '地图查询参数无效', {
        issues: parsed.error.issues,
      });
    }

    const q = parsed.data;
    const tags = tagValues
      .flatMap((t) => t.split(','))
      .map((t) => t.trim())
      .filter(Boolean);

    const items = getMapPoints(dbCtx, {
      year: q.year,
      month: q.month,
      date: q.date,
      from: q.from,
      to: q.to,
      tags,
      city: q.city,
    });

    return c.json({ items, total: items.length });
  });

  router.post('/geocode', requireAuth(dbCtx, 'read'), async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = geocodeRequestSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(c, 400, 'VALIDATION_ERROR', parsed.error.issues[0]?.message ?? '参数校验失败');
    }

    const settings = getAppSettings(dbCtx, config);
    const result = await geocodeLocation(dbCtx, config, parsed.data.query, {
      cityHint: parsed.data.cityHint,
      provider: parsed.data.provider ?? settings.geocoderProvider,
    });

    return c.json(result);
  });

  router.get('/places', requireAuth(dbCtx, 'read'), (c) => {
    const rows = dbCtx.sqlite
      .prepare('SELECT * FROM saved_places ORDER BY alias ASC')
      .all() as Array<{
      id: number;
      alias: string;
      keywords_json: string | null;
      place_name: string | null;
      location: string | null;
      country: string | null;
      province: string | null;
      city: string | null;
      district: string | null;
      latitude: number;
      longitude: number;
      created_at: string;
      updated_at: string;
    }>;

    const items: SavedPlaceDTO[] = rows.map((r) => {
      let keywords: string[] = [];
      if (r.keywords_json) {
        try {
          const parsed = JSON.parse(r.keywords_json);
          if (Array.isArray(parsed)) keywords = parsed;
        } catch {
          keywords = [];
        }
      }
      return {
        id: r.id,
        alias: r.alias,
        keywords,
        placeName: r.place_name,
        location: r.location,
        country: r.country,
        province: r.province,
        city: r.city,
        district: r.district,
        latitude: r.latitude,
        longitude: r.longitude,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      };
    });

    return c.json({ items });
  });

  function mapPlaceRow(r: {
    id: number;
    alias: string;
    keywords_json: string | null;
    place_name: string | null;
    location: string | null;
    country: string | null;
    province: string | null;
    city: string | null;
    district: string | null;
    latitude: number;
    longitude: number;
    created_at: string;
    updated_at: string;
  }): SavedPlaceDTO {
    let keywords: string[] = [];
    if (r.keywords_json) {
      try {
        const parsed = JSON.parse(r.keywords_json);
        if (Array.isArray(parsed)) keywords = parsed;
      } catch {
        keywords = [];
      }
    }
    return {
      id: r.id,
      alias: r.alias,
      keywords,
      placeName: r.place_name,
      location: r.location,
      country: r.country,
      province: r.province,
      city: r.city,
      district: r.district,
      latitude: r.latitude,
      longitude: r.longitude,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    };
  }

  router.post('/places', requireAuth(dbCtx, 'write'), async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = createSavedPlaceSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(
        c,
        400,
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? '常用地点参数无效'
      );
    }

    const d = parsed.data;
    const conflict = dbCtx.sqlite
      .prepare('SELECT id FROM saved_places WHERE alias = ? LIMIT 1')
      .get(d.alias);
    if (conflict) {
      return jsonError(c, 409, 'PLACE_EXISTS', `常用地点别名「${d.alias}」已存在`);
    }

    const now = new Date().toISOString();
    const info = dbCtx.sqlite
      .prepare(
        `INSERT INTO saved_places (
           alias, keywords_json, place_name, location, country, province, city, district,
           latitude, longitude, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        d.alias,
        JSON.stringify(d.keywords),
        d.placeName ?? d.alias,
        d.location ?? null,
        d.country ?? null,
        d.province ?? null,
        d.city ?? null,
        d.district ?? null,
        d.latitude,
        d.longitude,
        now,
        now
      );

    const row = dbCtx.sqlite
      .prepare('SELECT * FROM saved_places WHERE id = ?')
      .get(Number(info.lastInsertRowid)) as Parameters<typeof mapPlaceRow>[0];
    return c.json(mapPlaceRow(row), 201);
  });

  router.patch('/places/:id', requireAuth(dbCtx, 'write'), async (c) => {
    const id = Number(c.req.param('id'));
    if (!Number.isInteger(id) || id <= 0) {
      return jsonError(c, 400, 'VALIDATION_ERROR', '常用地点 ID 无效');
    }

    const existing = dbCtx.sqlite
      .prepare('SELECT * FROM saved_places WHERE id = ? LIMIT 1')
      .get(id) as Parameters<typeof mapPlaceRow>[0] | undefined;
    if (!existing) {
      return jsonError(c, 404, 'NOT_FOUND', '常用地点不存在');
    }

    const body = await c.req.json().catch(() => null);
    const parsed = updateSavedPlaceSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(
        c,
        400,
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? '常用地点更新参数无效'
      );
    }

    const d = parsed.data;
    const nextAlias = d.alias ?? existing.alias;
    if (nextAlias !== existing.alias) {
      const conflict = dbCtx.sqlite
        .prepare('SELECT id FROM saved_places WHERE alias = ? AND id != ? LIMIT 1')
        .get(nextAlias, id);
      if (conflict) {
        return jsonError(c, 409, 'PLACE_EXISTS', `常用地点别名「${nextAlias}」已存在`);
      }
    }

    const now = new Date().toISOString();
    dbCtx.sqlite
      .prepare(
        `UPDATE saved_places
         SET alias = ?, keywords_json = ?, place_name = ?, location = ?,
             country = ?, province = ?, city = ?, district = ?,
             latitude = ?, longitude = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(
        nextAlias,
        d.keywords !== undefined ? JSON.stringify(d.keywords) : existing.keywords_json,
        d.placeName !== undefined ? d.placeName : existing.place_name,
        d.location !== undefined ? d.location : existing.location,
        d.country !== undefined ? d.country : existing.country,
        d.province !== undefined ? d.province : existing.province,
        d.city !== undefined ? d.city : existing.city,
        d.district !== undefined ? d.district : existing.district,
        d.latitude !== undefined ? d.latitude : existing.latitude,
        d.longitude !== undefined ? d.longitude : existing.longitude,
        now,
        id
      );

    const updated = dbCtx.sqlite
      .prepare('SELECT * FROM saved_places WHERE id = ?')
      .get(id) as Parameters<typeof mapPlaceRow>[0];
    return c.json(mapPlaceRow(updated));
  });

  router.delete('/places/:id', requireAuth(dbCtx, 'write'), (c) => {
    const id = Number(c.req.param('id'));
    if (!Number.isInteger(id) || id <= 0) {
      return jsonError(c, 400, 'VALIDATION_ERROR', '常用地点 ID 无效');
    }
    const info = dbCtx.sqlite.prepare('DELETE FROM saved_places WHERE id = ?').run(id);
    if (info.changes === 0) {
      return jsonError(c, 404, 'NOT_FOUND', '常用地点不存在');
    }
    return c.json({ ok: true, id });
  });

  return router;
}
