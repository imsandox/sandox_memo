import fs from 'node:fs';
import path from 'node:path';
import { Hono, type Context } from 'hono';
import {
  buildExcerpt,
  mediaQuerySchema,
  type GalleryMediaItemDTO,
  type PaginatedResponse,
} from '@sandox-memo/shared';
import type { ServerConfig } from '../config.js';
import type { DbContext } from '../db/client.js';
import { jsonError, requireAuth, type AppEnv } from '../auth/middleware.js';
import {
  cleanupOrphanMedia,
  deleteMediaById,
  getMediaStats,
  rebuildMissingThumbnails,
  saveUploadedMedia,
} from '../services/media.js';

export function createMediaRoutes(dbCtx: DbContext, config: ServerConfig): Hono<AppEnv> {
  const router = new Hono<AppEnv>();

  router.post('/media', requireAuth(dbCtx, 'write'), async (c) => {
    const body = await c.req.parseBody();
    const rawFile = body['file'] ?? body['image'];
    if (!(rawFile instanceof File)) {
      return jsonError(c, 400, 'VALIDATION_ERROR', '请上传有效的图片文件（字段名：file）');
    }

    try {
      const arrayBuf = await rawFile.arrayBuffer();
      const buffer = Buffer.from(arrayBuf);
      const { media, deduplicated } = await saveUploadedMedia(dbCtx, config, {
        name: rawFile.name || 'upload.jpg',
        type: rawFile.type || '',
        buffer,
      });
      return c.json({ ...media, deduplicated }, deduplicated ? 200 : 201);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'EMPTY_FILE') {
        return jsonError(c, 400, 'EMPTY_FILE', '上传的文件为空');
      }
      if (msg.startsWith('FILE_TOO_LARGE:')) {
        return jsonError(c, 413, 'FILE_TOO_LARGE', `单张图片不能超过 ${config.maxUploadMb}MB`);
      }
      if (msg === 'UNSUPPORTED_TYPE') {
        return jsonError(
          c,
          400,
          'UNSUPPORTED_TYPE',
          '仅支持 jpg/jpeg/png/webp/gif/heic/avif 格式图片'
        );
      }
      throw err;
    }
  });

  router.get('/media/stats', requireAuth(dbCtx, 'admin'), (c) => {
    return c.json(getMediaStats(dbCtx, config));
  });

  router.post('/media/cleanup-orphans', requireAuth(dbCtx, 'admin'), async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const rawHours =
      typeof body?.minAgeHours === 'number'
        ? body.minAgeHours
        : Number(c.req.query('minAgeHours') ?? 24);
    const minAgeHours = Number.isFinite(rawHours) ? Math.max(0, rawHours) : 24;
    const result = cleanupOrphanMedia(dbCtx, config, minAgeHours);
    return c.json(result);
  });

  router.post('/media/rebuild-thumbs', requireAuth(dbCtx, 'admin'), async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const force = Boolean(body?.force);
    const result = await rebuildMissingThumbnails(dbCtx, config, force);
    return c.json(result);
  });

  router.get('/media', requireAuth(dbCtx, 'read'), (c) => {
    const parsed = mediaQuerySchema.safeParse({
      year: c.req.query('year'),
      month: c.req.query('month'),
      tag: c.req.query('tag'),
      city: c.req.query('city'),
      cursor: c.req.query('cursor'),
      limit: c.req.query('limit'),
    });
    if (!parsed.success) {
      return jsonError(c, 400, 'VALIDATION_ERROR', '影像查询参数无效');
    }

    const q = parsed.data;
    const conditions: string[] = ['e.deleted_at IS NULL'];
    const params: unknown[] = [];

    if (q.year && q.month) {
      conditions.push('e.entry_date LIKE ?');
      params.push(`${q.year}-${String(q.month).padStart(2, '0')}-%`);
    } else if (q.year) {
      conditions.push('e.entry_date LIKE ?');
      params.push(`${q.year}-%`);
    }

    if (q.city) {
      conditions.push('(e.city = ? OR COALESCE(e.location, \'\') LIKE ?)');
      params.push(q.city, `%${q.city}%`);
    }

    if (q.tag) {
      conditions.push(
        'EXISTS (SELECT 1 FROM entry_tags et JOIN tags t ON t.id = et.tag_id WHERE et.entry_id = e.id AND t.name = ?)'
      );
      params.push(q.tag);
    }

    const baseWhere = `WHERE ${conditions.join(' AND ')}`;
    const totalRow = dbCtx.sqlite
      .prepare(
        `SELECT COUNT(*) as total
         FROM entry_media em
         JOIN entries e ON e.id = em.entry_id
         JOIN media m ON m.id = em.media_id
         ${baseWhere}`
      )
      .get(...params) as { total: number };

    const pageConditions = [...conditions];
    const pageParams = [...params];

    if (q.cursor) {
      try {
        const dec = JSON.parse(Buffer.from(q.cursor, 'base64url').toString('utf8')) as {
          d: string;
          e: string;
          s: number;
          m: string;
        };
        pageConditions.push(
          '(e.entry_date < ? OR (e.entry_date = ? AND e.id > ?) OR (e.entry_date = ? AND e.id = ? AND em.sort_order > ?) OR (e.entry_date = ? AND e.id = ? AND em.sort_order = ? AND m.id > ?))'
        );
        pageParams.push(dec.d, dec.d, dec.e, dec.d, dec.e, dec.s, dec.d, dec.e, dec.s, dec.m);
      } catch {
        // ignore bad cursor
      }
    }

    const rows = dbCtx.sqlite
      .prepare(
        `SELECT m.id, m.filename, m.mime_type, m.size_bytes, m.width, m.height, m.taken_at, m.created_at,
                em.caption, em.display_width, em.sort_order,
                e.id as entry_id, e.entry_date, e.entry_time, e.content_plain, e.city, e.location
         FROM entry_media em
         JOIN entries e ON e.id = em.entry_id
         JOIN media m ON m.id = em.media_id
         WHERE ${pageConditions.join(' AND ')}
         ORDER BY e.entry_date DESC, e.id ASC, em.sort_order ASC, m.id ASC
         LIMIT ?`
      )
      .all(...pageParams, q.limit + 1) as Array<{
      id: string;
      filename: string;
      mime_type: string;
      size_bytes: number;
      width: number | null;
      height: number | null;
      taken_at: string | null;
      created_at: string;
      caption: string | null;
      display_width: number | null;
      sort_order: number;
      entry_id: string;
      entry_date: string;
      entry_time: string | null;
      content_plain: string;
      city: string | null;
      location: string | null;
    }>;

    const hasMore = rows.length > q.limit;
    const pageRows = hasMore ? rows.slice(0, q.limit) : rows;
    const last = pageRows[pageRows.length - 1];
    const nextCursor =
      hasMore && last
        ? Buffer.from(
            JSON.stringify({
              d: last.entry_date,
              e: last.entry_id,
              s: last.sort_order,
              m: last.id,
            })
          ).toString('base64url')
        : null;

    // Load tags for these entries
    const entryIds = Array.from(new Set(pageRows.map((r) => r.entry_id)));
    const tagMap = new Map<string, string[]>();
    if (entryIds.length > 0) {
      const ph = entryIds.map(() => '?').join(',');
      const tagRows = dbCtx.sqlite
        .prepare(
          `SELECT et.entry_id, t.name
           FROM entry_tags et JOIN tags t ON t.id = et.tag_id
           WHERE et.entry_id IN (${ph})`
        )
        .all(...entryIds) as Array<{ entry_id: string; name: string }>;
      for (const tr of tagRows) {
        const arr = tagMap.get(tr.entry_id) ?? [];
        arr.push(tr.name);
        tagMap.set(tr.entry_id, arr);
      }
    }

    const items: GalleryMediaItemDTO[] = pageRows.map((r) => ({
      id: r.id,
      filename: r.filename,
      mimeType: r.mime_type,
      sizeBytes: r.size_bytes,
      width: r.width,
      height: r.height,
      takenAt: r.taken_at,
      caption: r.caption,
      displayWidth: r.display_width,
      sortOrder: r.sort_order,
      url: `/api/v1/media/${r.id}`,
      thumbUrl: `/api/v1/media/${r.id}/thumb`,
      createdAt: r.created_at,
      entryId: r.entry_id,
      entryDate: r.entry_date,
      entryTime: r.entry_time,
      entryExcerpt: buildExcerpt(r.content_plain, 100),
      city: r.city,
      location: r.location,
      tags: tagMap.get(r.entry_id) ?? [],
    }));

    const res: PaginatedResponse<GalleryMediaItemDTO> = {
      items,
      total: totalRow.total,
      hasMore,
      nextCursor,
    };
    return c.json(res);
  });

  function serveBinaryMedia(
    c: Context<AppEnv>,
    filePath: string,
    mimeType: string,
    etag: string,
    filename?: string
  ) {
    if (!fs.existsSync(filePath)) {
      return jsonError(c, 404, 'FILE_NOT_FOUND', '媒体文件不存在');
    }

    const ifNoneMatch = c.req.header('if-none-match');
    if (ifNoneMatch && ifNoneMatch === etag) {
      return c.body(null, 304, {
        ETag: etag,
        'Cache-Control': 'private, max-age=31536000, immutable',
      });
    }

    const data = fs.readFileSync(filePath);
    const headers: Record<string, string> = {
      'Content-Type': mimeType,
      'Content-Length': String(data.byteLength),
      ETag: etag,
      'Cache-Control': 'private, max-age=31536000, immutable',
    };
    if (filename && c.req.query('download') === '1') {
      headers['Content-Disposition'] = `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`;
    }
    return c.body(data, 200, headers);
  }

  router.get('/media/:id', requireAuth(dbCtx, 'read'), (c) => {
    const id = c.req.param('id');
    const row = dbCtx.sqlite
      .prepare('SELECT id, sha256, filename, storage_path, mime_type FROM media WHERE id = ? LIMIT 1')
      .get(id) as
      | { id: string; sha256: string; filename: string; storage_path: string; mime_type: string }
      | undefined;

    if (!row) {
      return jsonError(c, 404, 'NOT_FOUND', '媒体记录不存在');
    }

    const fullPath = path.resolve(config.assetsDir, row.storage_path);
    if (!fullPath.startsWith(path.resolve(config.assetsDir))) {
      return jsonError(c, 403, 'FORBIDDEN', '非法文件路径');
    }
    return serveBinaryMedia(c, fullPath, row.mime_type, `"orig-${row.sha256}"`, row.filename);
  });

  router.get('/media/:id/thumb', requireAuth(dbCtx, 'read'), (c) => {
    const id = c.req.param('id');
    const row = dbCtx.sqlite
      .prepare(
        'SELECT id, sha256, filename, storage_path, thumb_path, mime_type FROM media WHERE id = ? LIMIT 1'
      )
      .get(id) as
      | {
          id: string;
          sha256: string;
          filename: string;
          storage_path: string;
          thumb_path: string | null;
          mime_type: string;
        }
      | undefined;

    if (!row) {
      return jsonError(c, 404, 'NOT_FOUND', '媒体记录不存在');
    }

    if (row.thumb_path) {
      const thumbFull = path.resolve(config.thumbsDir, row.thumb_path);
      if (thumbFull.startsWith(path.resolve(config.thumbsDir)) && fs.existsSync(thumbFull)) {
        return serveBinaryMedia(c, thumbFull, 'image/webp', `"thumb-${row.sha256}"`);
      }
    }

    // Fallback to original if thumb missing
    const origFull = path.resolve(config.assetsDir, row.storage_path);
    if (!origFull.startsWith(path.resolve(config.assetsDir))) {
      return jsonError(c, 403, 'FORBIDDEN', '非法文件路径');
    }
    return serveBinaryMedia(c, origFull, row.mime_type, `"orig-${row.sha256}"`);
  });

  router.delete('/media/:id', requireAuth(dbCtx, 'write'), (c) => {
    const id = c.req.param('id');
    const force = c.req.query('force') === 'true' || c.req.query('force') === '1';
    const result = deleteMediaById(dbCtx, config, id, force);
    if (!result.ok) {
      if (result.reason === 'not_found') {
        return jsonError(c, 404, 'NOT_FOUND', '媒体记录不存在');
      }
      return jsonError(
        c,
        409,
        'MEDIA_IN_USE',
        `该图片仍被 ${result.refCount} 条日记引用，无法删除（可传 ?force=true 强制删除）`
      );
    }
    return c.json({ ok: true, id });
  });

  return router;
}
