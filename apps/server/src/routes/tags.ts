import { Hono } from 'hono';
import type { TagDTO } from '@sandox-memo/shared';
import type { DbContext } from '../db/client.js';
import { requireAuth, type AppEnv } from '../auth/middleware.js';

export function createTagRoutes(dbCtx: DbContext): Hono<AppEnv> {
  const router = new Hono<AppEnv>();

  router.get('/tags', requireAuth(dbCtx, 'read'), (c) => {
    const rows = dbCtx.sqlite
      .prepare(
        `SELECT t.id, t.name, t.color, t.icon, t.is_pinned, t.created_at,
                COUNT(e.id) as entry_count
         FROM tags t
         LEFT JOIN entry_tags et ON et.tag_id = t.id
         LEFT JOIN entries e ON e.id = et.entry_id AND e.deleted_at IS NULL
         GROUP BY t.id
         ORDER BY t.is_pinned DESC, entry_count DESC, t.name ASC`
      )
      .all() as Array<{
      id: number;
      name: string;
      color: string | null;
      icon: string | null;
      is_pinned: number;
      created_at: string;
      entry_count: number;
    }>;

    const items: TagDTO[] = rows.map((r) => ({
      id: r.id,
      name: r.name,
      color: r.color,
      icon: r.icon,
      isPinned: Boolean(r.is_pinned),
      entryCount: r.entry_count,
      createdAt: r.created_at,
    }));

    return c.json({ items });
  });

  return router;
}
