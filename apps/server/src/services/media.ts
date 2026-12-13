import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import type { MediaDTO, MediaStatsDTO } from '@sandox-memo/shared';
import type { ServerConfig } from '../config.js';
import type { DbContext } from '../db/client.js';

const ALLOWED_EXT_MIME: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
  '.heic': 'image/heic',
  '.heif': 'image/heif',
};

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/avif': '.avif',
  'image/heic': '.heic',
  'image/heif': '.heif',
};

function toMediaDTO(row: {
  id: string;
  filename: string;
  mime_type: string;
  size_bytes: number;
  width: number | null;
  height: number | null;
  taken_at: string | null;
  created_at: string;
}): MediaDTO {
  return {
    id: row.id,
    filename: row.filename,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    width: row.width,
    height: row.height,
    takenAt: row.taken_at,
    url: `/api/v1/media/${row.id}`,
    thumbUrl: `/api/v1/media/${row.id}/thumb`,
    createdAt: row.created_at,
  };
}

export async function saveUploadedMedia(
  dbCtx: DbContext,
  config: ServerConfig,
  file: { name: string; type: string; buffer: Buffer }
): Promise<{ media: MediaDTO; deduplicated: boolean }> {
  const maxBytes = config.maxUploadMb * 1024 * 1024;
  if (file.buffer.byteLength === 0) {
    throw new Error('EMPTY_FILE');
  }
  if (file.buffer.byteLength > maxBytes) {
    throw new Error(`FILE_TOO_LARGE:${config.maxUploadMb}`);
  }

  const rawExt = path.extname(file.name || '').toLowerCase();
  const normalizedMime = (file.type || '').toLowerCase().split(';')[0]?.trim() || '';
  const ext =
    (rawExt && ALLOWED_EXT_MIME[rawExt] ? rawExt : null) ??
    (normalizedMime && MIME_TO_EXT[normalizedMime] ? MIME_TO_EXT[normalizedMime] : null);

  if (!ext) {
    throw new Error('UNSUPPORTED_TYPE');
  }
  const mimeType = ALLOWED_EXT_MIME[ext] ?? normalizedMime ?? 'image/jpeg';

  const sha256 = crypto.createHash('sha256').update(file.buffer).digest('hex');

  // Check SHA-256 deduplication
  const existing = dbCtx.sqlite
    .prepare(
      'SELECT id, filename, mime_type, size_bytes, width, height, taken_at, created_at FROM media WHERE sha256 = ? LIMIT 1'
    )
    .get(sha256) as
    | {
        id: string;
        filename: string;
        mime_type: string;
        size_bytes: number;
        width: number | null;
        height: number | null;
        taken_at: string | null;
        created_at: string;
      }
    | undefined;

  if (existing) {
    return { media: toMediaDTO(existing), deduplicated: true };
  }

  const id = crypto.randomUUID();
  const now = new Date();
  const yyyy = String(now.getFullYear());
  const yyyymm = `${yyyy}${String(now.getMonth() + 1).padStart(2, '0')}`;
  const relOrigPath = `${yyyy}/${yyyymm}/${id}${ext}`;
  const relThumbPath = `${yyyy}/${yyyymm}/${id}.webp`;

  const origFull = path.join(config.assetsDir, relOrigPath);
  const thumbFull = path.join(config.thumbsDir, relThumbPath);
  fs.mkdirSync(path.dirname(origFull), { recursive: true });
  fs.mkdirSync(path.dirname(thumbFull), { recursive: true });

  fs.writeFileSync(origFull, file.buffer);

  let width: number | null = null;
  let height: number | null = null;
  let thumbSaved: string | null = null;

  try {
    const rotated = sharp(file.buffer, { failOn: 'none' }).rotate();
    const meta = await rotated.metadata();
    // Sharp orientation >= 5 swaps width and height after rotate()
    const swapped = meta.orientation !== undefined && meta.orientation >= 5;
    width = (swapped ? meta.height : meta.width) ?? null;
    height = (swapped ? meta.width : meta.height) ?? null;

    await sharp(file.buffer, { failOn: 'none' })
      .rotate()
      .resize({ width: 800, withoutEnlargement: true })
      .webp({ quality: 80 })
      .toFile(thumbFull);
    thumbSaved = relThumbPath;
  } catch {
    thumbSaved = null;
  }

  const createdAt = now.toISOString();
  const safeFilename = path.basename(file.name || `${id}${ext}`).slice(0, 200);

  dbCtx.sqlite
    .prepare(
      `INSERT INTO media (
         id, sha256, filename, storage_path, thumb_path, mime_type, size_bytes,
         width, height, original_url, taken_at, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?)`
    )
    .run(
      id,
      sha256,
      safeFilename,
      relOrigPath,
      thumbSaved,
      mimeType,
      file.buffer.byteLength,
      width,
      height,
      createdAt
    );

  return {
    media: {
      id,
      filename: safeFilename,
      mimeType,
      sizeBytes: file.buffer.byteLength,
      width,
      height,
      takenAt: null,
      url: `/api/v1/media/${id}`,
      thumbUrl: `/api/v1/media/${id}/thumb`,
      createdAt,
    },
    deduplicated: false,
  };
}

export function getMediaStats(dbCtx: DbContext, config: ServerConfig): MediaStatsDTO {
  const totalRow = dbCtx.sqlite
    .prepare('SELECT COUNT(*) as cnt, COALESCE(SUM(size_bytes), 0) as bytes FROM media')
    .get() as { cnt: number; bytes: number };

  const orphanRow = dbCtx.sqlite
    .prepare(
      `SELECT COUNT(*) as cnt, COALESCE(SUM(m.size_bytes), 0) as bytes
       FROM media m
       WHERE NOT EXISTS (SELECT 1 FROM entry_media em WHERE em.media_id = m.id)`
    )
    .get() as { cnt: number; bytes: number };

  const thumbRows = dbCtx.sqlite
    .prepare('SELECT thumb_path FROM media')
    .all() as Array<{ thumb_path: string | null }>;

  let missingThumbCount = 0;
  for (const r of thumbRows) {
    if (!r.thumb_path || !fs.existsSync(path.join(config.thumbsDir, r.thumb_path))) {
      missingThumbCount += 1;
    }
  }

  return {
    totalMedia: totalRow.cnt,
    totalBytes: totalRow.bytes,
    orphanCount: orphanRow.cnt,
    orphanBytes: orphanRow.bytes,
    missingThumbCount,
  };
}

export function deleteMediaById(
  dbCtx: DbContext,
  config: ServerConfig,
  id: string,
  force = false
): { ok: true } | { ok: false; reason: 'not_found' | 'in_use'; refCount?: number } {
  const row = dbCtx.sqlite
    .prepare('SELECT id, storage_path, thumb_path FROM media WHERE id = ? LIMIT 1')
    .get(id) as { id: string; storage_path: string; thumb_path: string | null } | undefined;

  if (!row) return { ok: false, reason: 'not_found' };

  const refRow = dbCtx.sqlite
    .prepare('SELECT COUNT(*) as cnt FROM entry_media WHERE media_id = ?')
    .get(id) as { cnt: number };

  if (refRow.cnt > 0 && !force) {
    return { ok: false, reason: 'in_use', refCount: refRow.cnt };
  }

  dbCtx.sqlite.prepare('DELETE FROM media WHERE id = ?').run(id);

  try {
    const origFull = path.resolve(config.assetsDir, row.storage_path);
    if (origFull.startsWith(path.resolve(config.assetsDir)) && fs.existsSync(origFull)) {
      fs.unlinkSync(origFull);
    }
    if (row.thumb_path) {
      const thumbFull = path.resolve(config.thumbsDir, row.thumb_path);
      if (thumbFull.startsWith(path.resolve(config.thumbsDir)) && fs.existsSync(thumbFull)) {
        fs.unlinkSync(thumbFull);
      }
    }
  } catch {
    // ignore fs cleanup error
  }

  return { ok: true };
}

export function cleanupOrphanMedia(
  dbCtx: DbContext,
  config: ServerConfig,
  minAgeHours = 24
): { deletedCount: number; freedBytes: number } {
  const cutoffIso = new Date(Date.now() - Math.max(0, minAgeHours) * 3600 * 1000).toISOString();
  const rows = dbCtx.sqlite
    .prepare(
      `SELECT m.id, m.storage_path, m.thumb_path, m.size_bytes
       FROM media m
       WHERE NOT EXISTS (SELECT 1 FROM entry_media em WHERE em.media_id = m.id)
         AND m.created_at <= ?`
    )
    .all(cutoffIso) as Array<{
    id: string;
    storage_path: string;
    thumb_path: string | null;
    size_bytes: number;
  }>;

  const delStmt = dbCtx.sqlite.prepare('DELETE FROM media WHERE id = ?');
  let deletedCount = 0;
  let freedBytes = 0;

  for (const row of rows) {
    delStmt.run(row.id);
    deletedCount += 1;
    freedBytes += row.size_bytes;

    try {
      const origFull = path.resolve(config.assetsDir, row.storage_path);
      if (origFull.startsWith(path.resolve(config.assetsDir)) && fs.existsSync(origFull)) {
        fs.unlinkSync(origFull);
      }
      if (row.thumb_path) {
        const thumbFull = path.resolve(config.thumbsDir, row.thumb_path);
        if (thumbFull.startsWith(path.resolve(config.thumbsDir)) && fs.existsSync(thumbFull)) {
          fs.unlinkSync(thumbFull);
        }
      }
    } catch {
      // ignore
    }
  }

  return { deletedCount, freedBytes };
}

export async function rebuildMissingThumbnails(
  dbCtx: DbContext,
  config: ServerConfig,
  force = false
): Promise<{ rebuiltCount: number; failedCount: number }> {
  const rows = dbCtx.sqlite
    .prepare('SELECT id, storage_path, thumb_path FROM media')
    .all() as Array<{ id: string; storage_path: string; thumb_path: string | null }>;

  const updateStmt = dbCtx.sqlite.prepare('UPDATE media SET thumb_path = ? WHERE id = ?');
  let rebuiltCount = 0;
  let failedCount = 0;

  for (const row of rows) {
    const relThumb =
      row.thumb_path ||
      row.storage_path.replace(/\.[^.]+$/, '.webp');
    const thumbFull = path.resolve(config.thumbsDir, relThumb);
    if (!force && row.thumb_path && fs.existsSync(thumbFull)) {
      continue;
    }

    const origFull = path.resolve(config.assetsDir, row.storage_path);
    if (!fs.existsSync(origFull)) {
      failedCount += 1;
      continue;
    }

    try {
      fs.mkdirSync(path.dirname(thumbFull), { recursive: true });
      await sharp(origFull, { failOn: 'none' })
        .rotate()
        .resize({ width: 800, withoutEnlargement: true })
        .webp({ quality: 80 })
        .toFile(thumbFull);
      if (row.thumb_path !== relThumb) {
        updateStmt.run(relThumb, row.id);
      }
      rebuiltCount += 1;
    } catch {
      failedCount += 1;
    }
  }

  return { rebuiltCount, failedCount };
}
