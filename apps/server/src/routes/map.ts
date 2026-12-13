import { Hono } from 'hono';
import {
  geocodeRequestSchema,
  mapPointsQuerySchema,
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

  return router;
}
