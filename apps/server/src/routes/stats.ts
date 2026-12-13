import { Hono } from 'hono';
import type { DbContext } from '../db/client.js';
import { jsonError, requireAuth, type AppEnv } from '../auth/middleware.js';
import { getStatsCalendar, getStatsHeatmap, getStatsOverview } from '../services/stats.js';

export function createStatsRoutes(dbCtx: DbContext): Hono<AppEnv> {
  const router = new Hono<AppEnv>();

  router.get('/stats/overview', requireAuth(dbCtx, 'read'), (c) => {
    return c.json(getStatsOverview(dbCtx));
  });

  router.get('/stats/heatmap', requireAuth(dbCtx, 'read'), (c) => {
    const yearParam = c.req.query('year');
    let year: number | undefined;
    if (yearParam !== undefined && yearParam !== '') {
      year = Number(yearParam);
      if (!Number.isInteger(year) || year < 1970 || year > 2100) {
        return jsonError(c, 400, 'VALIDATION_ERROR', '年份参数无效');
      }
    }
    return c.json(getStatsHeatmap(dbCtx, year));
  });

  router.get('/stats/calendar', requireAuth(dbCtx, 'read'), (c) => {
    return c.json(getStatsCalendar(dbCtx));
  });

  return router;
}
