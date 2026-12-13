import { Hono } from 'hono';
import { updateSettingsSchema } from '@sandox-memo/shared';
import type { ServerConfig } from '../config.js';
import type { DbContext } from '../db/client.js';
import { jsonError, requireAuth, type AppEnv } from '../auth/middleware.js';
import { getAppSettings, updateAppSettings } from '../services/settings.js';

export function createSettingsRoutes(dbCtx: DbContext, config: ServerConfig): Hono<AppEnv> {
  const router = new Hono<AppEnv>();

  router.get('/settings', requireAuth(dbCtx, 'read'), (c) => {
    return c.json(getAppSettings(dbCtx, config));
  });

  router.patch('/settings', requireAuth(dbCtx, 'admin'), async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = updateSettingsSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(c, 400, 'VALIDATION_ERROR', parsed.error.issues[0]?.message ?? '设置参数无效');
    }
    const updated = updateAppSettings(dbCtx, config, parsed.data);
    return c.json(updated);
  });

  return router;
}
