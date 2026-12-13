import fs from 'node:fs';
import { Hono } from 'hono';
import { createBackupSchema, restoreBackupSchema } from '@sandox-memo/shared';
import type { ServerConfig } from '../config.js';
import type { DbContext } from '../db/client.js';
import { jsonError, requireAuth, type AppEnv } from '../auth/middleware.js';
import {
  buildMarkdownExportZip,
  createBackup,
  deleteBackup,
  executeRestore,
  listBackups,
  resolveBackupFile,
  verifyBackupArchive,
} from '../services/backups.js';

export function createBackupRoutes(dbCtx: DbContext, config: ServerConfig): Hono<AppEnv> {
  const router = new Hono<AppEnv>();

  router.get('/backups', requireAuth(dbCtx, 'admin'), (c) => {
    return c.json(listBackups(dbCtx));
  });

  router.post('/backups', requireAuth(dbCtx, 'admin'), async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const parsed = createBackupSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(c, 400, 'VALIDATION_ERROR', '备份参数无效');
    }

    const backup = await createBackup(dbCtx, config, 'manual', parsed.data.note);
    return c.json(backup, 201);
  });

  router.get('/backups/:id/download', requireAuth(dbCtx, 'admin'), (c) => {
    const id = c.req.param('id');
    const resolved = resolveBackupFile(dbCtx, config, id);
    if (!resolved || !fs.existsSync(resolved.fullPath)) {
      return jsonError(c, 404, 'NOT_FOUND', '备份文件不存在');
    }

    const data = fs.readFileSync(resolved.fullPath);
    return c.body(data, 200, {
      'Content-Type': 'application/gzip',
      'Content-Length': String(data.byteLength),
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(resolved.backup.filename)}`,
    });
  });

  router.delete('/backups/:id', requireAuth(dbCtx, 'admin'), (c) => {
    const id = c.req.param('id');
    const ok = deleteBackup(dbCtx, config, id);
    if (!ok) {
      return jsonError(c, 404, 'NOT_FOUND', '备份记录不存在');
    }
    return c.json({ ok: true, id });
  });

  router.post('/backups/verify', requireAuth(dbCtx, 'admin'), async (c) => {
    const contentType = c.req.header('content-type') ?? '';
    let archiveBuffer: Buffer | null = null;

    if (contentType.includes('multipart/form-data')) {
      const body = await c.req.parseBody();
      const file = body['file'];
      if (!(file instanceof File)) {
        return jsonError(c, 400, 'VALIDATION_ERROR', '请上传 .tar.gz 备份文件（字段名：file）');
      }
      archiveBuffer = Buffer.from(await file.arrayBuffer());
    } else {
      const body = await c.req.json().catch(() => null);
      if (body?.backupId && typeof body.backupId === 'string') {
        const resolved = resolveBackupFile(dbCtx, config, body.backupId);
        if (!resolved || !fs.existsSync(resolved.fullPath)) {
          return jsonError(c, 404, 'NOT_FOUND', '备份文件不存在');
        }
        archiveBuffer = fs.readFileSync(resolved.fullPath);
      }
    }

    if (!archiveBuffer || archiveBuffer.byteLength === 0) {
      return jsonError(c, 400, 'VALIDATION_ERROR', '请上传备份文件或指定 backupId');
    }

    try {
      const preview = verifyBackupArchive(dbCtx, archiveBuffer);
      return c.json(preview);
    } catch (err) {
      const raw = err instanceof Error ? err.message : 'BACKUP_VERIFY_FAILED:校验失败';
      const [code, message] = raw.includes(':') ? raw.split(/:(.*)/s) : ['VERIFY_FAILED', raw];
      return jsonError(c, 400, code || 'VERIFY_FAILED', message || '备份校验失败');
    }
  });

  router.post('/backups/restore', requireAuth(dbCtx, 'admin'), async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = restoreBackupSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(c, 400, 'VALIDATION_ERROR', '恢复参数无效，需要 confirmWord 及 restoreToken/backupId');
    }

    try {
      const result = await executeRestore(dbCtx, config, parsed.data);
      return c.json(result);
    } catch (err) {
      const raw = err instanceof Error ? err.message : 'RESTORE_FAILED:恢复失败';
      const [code, message] = raw.includes(':') ? raw.split(/:(.*)/s) : ['RESTORE_FAILED', raw];
      const status = code === 'MAINTENANCE_LOCKED' ? 503 : 400;
      return jsonError(c, status, code || 'RESTORE_FAILED', message || '恢复失败');
    }
  });

  router.get('/export/markdown', requireAuth(dbCtx, 'admin'), (c) => {
    const zipBuf = buildMarkdownExportZip(dbCtx, config);
    const dateTag = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const filename = `sandox-memo-markdown-${dateTag}.zip`;
    return c.body(new Uint8Array(zipBuf), 200, {
      'Content-Type': 'application/zip',
      'Content-Length': String(zipBuf.byteLength),
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
    });
  });

  return router;
}
