import { Hono } from 'hono';
import {
  entriesQuerySchema,
  onThisDayQuerySchema,
  randomEntriesQuerySchema,
} from '@sandox-memo/shared';
import type { DbContext } from '../db/client.js';
import { jsonError, requireAuth, type AppEnv } from '../auth/middleware.js';
import {
  getEntryById,
  getOnThisDay,
  getRandomEntries,
  listEntries,
} from '../services/entries.js';

export function createEntryRoutes(dbCtx: DbContext): Hono<AppEnv> {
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

  router.get('/entries/:id', requireAuth(dbCtx, 'read'), (c) => {
    const id = c.req.param('id');
    const detail = getEntryById(dbCtx, id);
    if (!detail) {
      return jsonError(c, 404, 'NOT_FOUND', '日记条目不存在');
    }
    return c.json(detail);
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
