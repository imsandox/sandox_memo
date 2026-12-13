import { Hono } from 'hono';
import {
  backfillGeocodeSchema,
  createEntrySchema,
  entriesQuerySchema,
  onThisDayQuerySchema,
  randomEntriesQuerySchema,
  updateEntrySchema,
} from '@sandox-memo/shared';
import type { ServerConfig } from '../config.js';
import type { DbContext } from '../db/client.js';
import { jsonError, requireAuth, type AppEnv } from '../auth/middleware.js';
import {
  backfillGeocodeEntries,
  createEntry,
  deleteEntry,
  getEntryById,
  getMissingGeoEntries,
  getOnThisDay,
  getRandomEntries,
  listEntries,
  restoreEntry,
  updateEntry,
} from '../services/entries.js';

export function createEntryRoutes(dbCtx: DbContext, config: ServerConfig): Hono<AppEnv> {
  const router = new Hono<AppEnv>();

  router.get('/entries', requireAuth(dbCtx, 'read'), (c) => {
    const rawQuery = c.req.queries();
    const tagValues = rawQuery['tag'] ?? [];
    const singleParams: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(rawQuery)) {
      if (k === 'tag') {
        singleParams[k] = v.length === 1 ? v[0] : v;
      } else {
        singleParams[k] = v[0];
      }
    }

    const parsed = entriesQuerySchema.safeParse(singleParams);
    if (!parsed.success) {
      return jsonError(c, 400, 'VALIDATION_ERROR', '查询参数无效', {
        issues: parsed.error.issues,
      });
    }

    const q = parsed.data;
    const tags = tagValues
      .flatMap((t) => t.split(','))
      .map((t) => t.trim())
      .filter(Boolean);

    const result = listEntries(dbCtx, {
      year: q.year,
      month: q.month,
      date: q.date,
      from: q.from,
      to: q.to,
      tags,
      tagMode: q.tagMode,
      city: q.city,
      hasMedia: q.hasMedia,
      pinned: q.pinned,
      deleted: q.deleted,
      q: q.q,
      cursor: q.cursor,
      page: q.page,
      limit: q.limit,
    });

    return c.json(result);
  });

  router.post('/entries', requireAuth(dbCtx, 'write'), async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = createEntrySchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(
        c,
        400,
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? '日记参数无效',
        { issues: parsed.error.issues }
      );
    }

    const data = parsed.data;
    const hasMedia =
      (data.mediaItems && data.mediaItems.length > 0) ||
      (data.mediaIds && data.mediaIds.length > 0);
    if (!data.contentMd.trim() && !hasMedia) {
      return jsonError(c, 400, 'VALIDATION_ERROR', '日记正文和图片不能同时为空');
    }

    const { entry, created } = await createEntry(dbCtx, config, data);
    return c.json(entry, created ? 201 : 200);
  });

  router.get('/entries/random', requireAuth(dbCtx, 'read'), (c) => {
    const parsed = randomEntriesQuerySchema.safeParse({
      limit: c.req.query('limit'),
    });
    if (!parsed.success) {
      return jsonError(c, 400, 'VALIDATION_ERROR', 'limit 参数无效');
    }
    const items = getRandomEntries(dbCtx, parsed.data.limit);
    return c.json({ items });
  });

  router.get('/entries/missing-geo', requireAuth(dbCtx, 'read'), (c) => {
    const limit = Math.min(200, Math.max(1, Number(c.req.query('limit') ?? 100) || 100));
    const items = getMissingGeoEntries(dbCtx, limit);
    return c.json({ items, total: items.length });
  });

  router.post('/entries/backfill-geocode', requireAuth(dbCtx, 'admin'), async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const parsed = backfillGeocodeSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(c, 400, 'VALIDATION_ERROR', '地理补全参数无效');
    }
    const result = await backfillGeocodeEntries(
      dbCtx,
      config,
      parsed.data.limit,
      parsed.data.provider
    );
    return c.json(result);
  });

  router.get('/entries/:id', requireAuth(dbCtx, 'read'), (c) => {
    const id = c.req.param('id');
    const detail = getEntryById(dbCtx, id);
    if (!detail) {
      return jsonError(c, 404, 'NOT_FOUND', '日记条目不存在');
    }
    return c.json(detail);
  });

  router.patch('/entries/:id', requireAuth(dbCtx, 'write'), async (c) => {
    const id = c.req.param('id');
    const body = await c.req.json().catch(() => null);
    const parsed = updateEntrySchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(
        c,
        400,
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? '更新参数无效',
        { issues: parsed.error.issues }
      );
    }

    const updated = await updateEntry(dbCtx, config, id, parsed.data);
    if (!updated) {
      return jsonError(c, 404, 'NOT_FOUND', '日记条目不存在或已在回收站');
    }
    return c.json(updated);
  });

  router.delete('/entries/:id', requireAuth(dbCtx, 'write'), (c) => {
    const id = c.req.param('id');
    const permanent = c.req.query('permanent') === 'true' || c.req.query('permanent') === '1';
    const ok = deleteEntry(dbCtx, id, permanent);
    if (!ok) {
      return jsonError(c, 404, 'NOT_FOUND', '日记条目不存在');
    }
    return c.json({ ok: true, id, permanent });
  });

  router.post('/entries/:id/restore', requireAuth(dbCtx, 'write'), (c) => {
    const id = c.req.param('id');
    const restored = restoreEntry(dbCtx, id);
    if (!restored) {
      return jsonError(c, 404, 'NOT_FOUND', '回收站中未找到该日记');
    }
    return c.json(restored);
  });

  router.get('/on-this-day', requireAuth(dbCtx, 'read'), (c) => {
    const parsed = onThisDayQuerySchema.safeParse({
      monthDay: c.req.query('monthDay'),
      windowDays: c.req.query('windowDays'),
    });
    if (!parsed.success) {
      return jsonError(c, 400, 'VALIDATION_ERROR', '那年今日查询参数无效');
    }

    const now = new Date();
    const defaultMd = `${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const monthDay = parsed.data.monthDay ?? defaultMd;

    const result = getOnThisDay(dbCtx, monthDay, parsed.data.windowDays);
    return c.json(result);
  });

  return router;
}
