import { Hono } from 'hono';
import {
  createTagSchema,
  mergeTagsSchema,
  updateTagSchema,
  type TagDTO,
} from '@sandox-memo/shared';
import type { DbContext } from '../db/client.js';
import { jsonError, requireAuth, type AppEnv } from '../auth/middleware.js';

export function createTagRoutes(dbCtx: DbContext): Hono<AppEnv> {
  const router = new Hono<AppEnv>();

  function getTagDTO(id: number): TagDTO | null {
    const r = dbCtx.sqlite
      .prepare(
        `SELECT t.id, t.name, t.color, t.icon, t.is_pinned, t.created_at,
                COUNT(e.id) as entry_count
         FROM tags t
         LEFT JOIN entry_tags et ON et.tag_id = t.id
         LEFT JOIN entries e ON e.id = et.entry_id AND e.deleted_at IS NULL
         WHERE t.id = ?
         GROUP BY t.id`
      )
      .get(id) as
      | {
          id: number;
          name: string;
          color: string | null;
          icon: string | null;
          is_pinned: number;
          created_at: string;
          entry_count: number;
        }
      | undefined;

    if (!r) return null;
    return {
      id: r.id,
      name: r.name,
      color: r.color,
      icon: r.icon,
      isPinned: Boolean(r.is_pinned),
      entryCount: r.entry_count,
      createdAt: r.created_at,
    };
  }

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

  router.post('/tags', requireAuth(dbCtx, 'write'), async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = createTagSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(c, 400, 'VALIDATION_ERROR', parsed.error.issues[0]?.message ?? '标签参数无效');
    }

    const name = parsed.data.name.replace(/^#(?:log\/)?/, '').trim();
    if (!name) {
      return jsonError(c, 400, 'VALIDATION_ERROR', '标签名不能为空');
    }

    const exists = dbCtx.sqlite.prepare('SELECT id FROM tags WHERE name = ? LIMIT 1').get(name);
    if (exists) {
      return jsonError(c, 409, 'TAG_EXISTS', `标签「${name}」已存在`);
    }

    const now = new Date().toISOString();
    const info = dbCtx.sqlite
      .prepare('INSERT INTO tags (name, color, icon, is_pinned, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(name, parsed.data.color ?? null, parsed.data.icon ?? null, parsed.data.isPinned ? 1 : 0, now);

    const tag = getTagDTO(Number(info.lastInsertRowid));
    return c.json(tag, 201);
  });

  router.post('/tags/merge', requireAuth(dbCtx, 'write'), async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = mergeTagsSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(c, 400, 'VALIDATION_ERROR', '合并标签参数无效');
    }

    const { sourceTagId, targetTagId } = parsed.data;
    if (sourceTagId === targetTagId) {
      return jsonError(c, 400, 'VALIDATION_ERROR', '源标签和目标标签不能相同');
    }

    const src = dbCtx.sqlite.prepare('SELECT id FROM tags WHERE id = ?').get(sourceTagId);
    const dst = dbCtx.sqlite.prepare('SELECT id FROM tags WHERE id = ?').get(targetTagId);
    if (!src || !dst) {
      return jsonError(c, 404, 'NOT_FOUND', '源标签或目标标签不存在');
    }

    const tx = dbCtx.sqlite.transaction(() => {
      dbCtx.sqlite
        .prepare(
          `INSERT OR IGNORE INTO entry_tags (entry_id, tag_id)
           SELECT entry_id, ? FROM entry_tags WHERE tag_id = ?`
        )
        .run(targetTagId, sourceTagId);
      dbCtx.sqlite.prepare('DELETE FROM tags WHERE id = ?').run(sourceTagId);
    });
    tx();

    const merged = getTagDTO(targetTagId);
    return c.json({ ok: true, targetTag: merged });
  });

  router.patch('/tags/:id', requireAuth(dbCtx, 'write'), async (c) => {
    const id = Number(c.req.param('id'));
    if (!Number.isInteger(id) || id <= 0) {
      return jsonError(c, 400, 'VALIDATION_ERROR', '标签 ID 无效');
    }

    const existing = dbCtx.sqlite
      .prepare('SELECT id, name, color, icon, is_pinned FROM tags WHERE id = ? LIMIT 1')
      .get(id) as
      | { id: number; name: string; color: string | null; icon: string | null; is_pinned: number }
      | undefined;

    if (!existing) {
      return jsonError(c, 404, 'NOT_FOUND', '标签不存在');
    }

    const body = await c.req.json().catch(() => null);
    const parsed = updateTagSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(c, 400, 'VALIDATION_ERROR', parsed.error.issues[0]?.message ?? '标签更新参数无效');
    }

    const nextName =
      parsed.data.name !== undefined
        ? parsed.data.name.replace(/^#(?:log\/)?/, '').trim()
        : existing.name;
    if (!nextName) {
      return jsonError(c, 400, 'VALIDATION_ERROR', '标签名不能为空');
    }

    if (nextName !== existing.name) {
      const conflict = dbCtx.sqlite
        .prepare('SELECT id FROM tags WHERE name = ? AND id != ? LIMIT 1')
        .get(nextName, id);
      if (conflict) {
        return jsonError(c, 409, 'TAG_EXISTS', `标签「${nextName}」已存在，如需合并请使用合并功能`);
      }
    }

    const nextColor = parsed.data.color !== undefined ? parsed.data.color : existing.color;
    const nextIcon = parsed.data.icon !== undefined ? parsed.data.icon : existing.icon;
    const nextPinned =
      parsed.data.isPinned !== undefined ? (parsed.data.isPinned ? 1 : 0) : existing.is_pinned;

    dbCtx.sqlite
      .prepare('UPDATE tags SET name = ?, color = ?, icon = ?, is_pinned = ? WHERE id = ?')
      .run(nextName, nextColor, nextIcon, nextPinned, id);

    return c.json(getTagDTO(id));
  });

  router.delete('/tags/:id', requireAuth(dbCtx, 'write'), (c) => {
    const id = Number(c.req.param('id'));
    if (!Number.isInteger(id) || id <= 0) {
      return jsonError(c, 400, 'VALIDATION_ERROR', '标签 ID 无效');
    }

    const info = dbCtx.sqlite.prepare('DELETE FROM tags WHERE id = ?').run(id);
    if (info.changes === 0) {
      return jsonError(c, 404, 'NOT_FOUND', '标签不存在');
    }
    return c.json({ ok: true, id });
  });

  return router;
}
