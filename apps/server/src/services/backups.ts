import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Readable } from 'node:stream';
import type {
  BackupDTO,
  BackupKind,
  BackupVerifyPreviewDTO,
} from '@sandox-memo/shared';
import type { ServerConfig } from '../config.js';
import { openDatabase, type DbContext } from '../db/client.js';
import {
  createTarGzToFile,
  createZip,
  extractTarGzStreamToDir,
  type ArchiveEntry,
  type TarSourceEntry,
} from './archive.js';
import { rebuildMissingThumbnails } from './media.js';
import { getAppSettings } from './settings.js';

interface BackupManifest {
  formatVersion: number;
  appVersion: string;
  createdAt: string;
  entryCount: number;
  mediaCount: number;
  files: Record<string, { sha256: string; sizeBytes: number }>;
}

interface PendingRestore {
  token: string;
  tempDir: string;
  manifest: BackupManifest;
  expiresAt: number;
}

const pendingRestores = new Map<string, PendingRestore>();
let maintenanceLocked = false;
let backupInProgress = false;

export function isMaintenanceLocked(): boolean {
  return maintenanceLocked;
}

export function isBackupInProgress(): boolean {
  return backupInProgress;
}

async function sha256File(filePath: string): Promise<{ sha256: string; sizeBytes: number }> {
  const hash = crypto.createHash('sha256');
  let sizeBytes = 0;
  const rs = fs.createReadStream(filePath, { highWaterMark: 256 * 1024 });
  for await (const rawChunk of rs) {
    const chunk = Buffer.isBuffer(rawChunk) ? rawChunk : Buffer.from(rawChunk);
    hash.update(chunk);
    sizeBytes += chunk.length;
  }
  return { sha256: hash.digest('hex'), sizeBytes };
}

function backupSubdir(kind: BackupKind): string {
  if (kind === 'scheduled') return 'scheduled';
  if (kind === 'pre_restore') return 'pre-restore';
  return 'manual';
}

function formatTimestamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

function collectFilesRecursively(rootDir: string, relPrefix = ''): Array<{ relPath: string; fullPath: string }> {
  if (!fs.existsSync(rootDir)) return [];
  const results: Array<{ relPath: string; fullPath: string }> = [];
  const items = fs.readdirSync(rootDir, { withFileTypes: true });
  for (const item of items) {
    const full = path.join(rootDir, item.name);
    const rel = relPrefix ? `${relPrefix}/${item.name}` : item.name;
    if (item.isDirectory()) {
      results.push(...collectFilesRecursively(full, rel));
    } else if (item.isFile()) {
      results.push({ relPath: rel, fullPath: full });
    }
  }
  return results;
}

function rowToBackupDTO(r: {
  id: string;
  filename: string;
  kind: string;
  size_bytes: number | null;
  sha256: string | null;
  entry_count: number | null;
  media_count: number | null;
  status: string;
  note: string | null;
  created_at: string;
}): BackupDTO {
  return {
    id: r.id,
    filename: r.filename,
    kind: r.kind as BackupKind,
    sizeBytes: r.size_bytes,
    sha256: r.sha256,
    entryCount: r.entry_count,
    mediaCount: r.media_count,
    status: r.status === 'ready' ? 'ready' : 'failed',
    note: r.note,
    createdAt: r.created_at,
  };
}

export async function createBackup(
  dbCtx: DbContext,
  config: ServerConfig,
  kind: BackupKind,
  note?: string
): Promise<BackupDTO> {
  if (backupInProgress) {
    throw new Error('BACKUP_IN_PROGRESS:当前已有备份任务正在进行，请稍候');
  }

  backupInProgress = true;
  const id = crypto.randomUUID();
  const now = new Date();
  const createdAt = now.toISOString();
  const filename = `sandox-memo-backup-${formatTimestamp(now)}-${id.slice(0, 6)}.tar.gz`;
  const targetDir = path.join(config.backupsDir, backupSubdir(kind));
  await fs.promises.mkdir(targetDir, { recursive: true });
  const targetPath = path.join(targetDir, filename);

  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'smemo-bkp-'));
  const tmpSqlite = path.join(tmpDir, 'memo.sqlite');

  try {
    // Transaction-consistent online SQLite snapshot
    await dbCtx.sqlite.backup(tmpSqlite);
    const dbMeta = await sha256File(tmpSqlite);

    const entryCount = (
      dbCtx.sqlite.prepare('SELECT COUNT(*) as cnt FROM entries WHERE deleted_at IS NULL').get() as {
        cnt: number;
      }
    ).cnt;
    const mediaCount = (
      dbCtx.sqlite.prepare('SELECT COUNT(*) as cnt FROM media').get() as { cnt: number }
    ).cnt;

    const filesManifest: BackupManifest['files'] = {
      'db/memo.sqlite': {
        sha256: dbMeta.sha256,
        sizeBytes: dbMeta.sizeBytes,
      },
    };

    const tarSources: TarSourceEntry[] = [
      {
        name: 'db/memo.sqlite',
        filePath: tmpSqlite,
        size: dbMeta.sizeBytes,
        mtime: now,
      },
    ];

    const assetFiles = collectFilesRecursively(config.assetsDir);
    for (const af of assetFiles) {
      const meta = await sha256File(af.fullPath);
      const entryName = `assets/${af.relPath}`;
      filesManifest[entryName] = {
        sha256: meta.sha256,
        sizeBytes: meta.sizeBytes,
      };
      tarSources.push({
        name: entryName,
        filePath: af.fullPath,
        size: meta.sizeBytes,
        mtime: now,
      });
    }

    const manifest: BackupManifest = {
      formatVersion: 1,
      appVersion: '0.1.0',
      createdAt,
      entryCount,
      mediaCount,
      files: filesManifest,
    };

    const manifestBuf = Buffer.from(JSON.stringify(manifest, null, 2), 'utf8');
    tarSources.unshift({ name: 'manifest.json', data: manifestBuf, mtime: now });

    // Stream directly into .tar.gz on disk with gzip level 1 (fast & bounded memory)
    const { sizeBytes, sha256: archiveSha } = await createTarGzToFile(tarSources, targetPath, {
      level: 1,
    });

    dbCtx.sqlite
      .prepare(
        `INSERT INTO backups (id, filename, kind, size_bytes, sha256, entry_count, media_count, status, note, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'ready', ?, ?)`
      )
      .run(id, filename, kind, sizeBytes, archiveSha, entryCount, mediaCount, note ?? null, createdAt);

    if (kind === 'scheduled') {
      pruneScheduledBackups(dbCtx, config);
    }

    return {
      id,
      filename,
      kind,
      sizeBytes,
      sha256: archiveSha,
      entryCount,
      mediaCount,
      status: 'ready',
      note: note ?? null,
      createdAt,
    };
  } finally {
    backupInProgress = false;
    await fs.promises.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

function pruneScheduledBackups(dbCtx: DbContext, config: ServerConfig): void {
  const settings = getAppSettings(dbCtx, config);
  const keep = Math.max(1, settings.backupRetentionDays);
  const rows = dbCtx.sqlite
    .prepare(
      `SELECT id, filename FROM backups WHERE kind = 'scheduled' ORDER BY created_at DESC`
    )
    .all() as Array<{ id: string; filename: string }>;

  if (rows.length <= keep) return;

  const toDelete = rows.slice(keep);
  for (const row of toDelete) {
    const fp = path.join(config.backupsDir, 'scheduled', row.filename);
    try {
      if (fs.existsSync(fp)) fs.unlinkSync(fp);
    } catch {
      // ignore
    }
    dbCtx.sqlite.prepare('DELETE FROM backups WHERE id = ?').run(row.id);
  }
}

export function listBackups(dbCtx: DbContext): { items: BackupDTO[]; totalBytes: number } {
  const rows = dbCtx.sqlite
    .prepare('SELECT * FROM backups ORDER BY created_at DESC')
    .all() as Array<{
    id: string;
    filename: string;
    kind: string;
    size_bytes: number | null;
    sha256: string | null;
    entry_count: number | null;
    media_count: number | null;
    status: string;
    note: string | null;
    created_at: string;
  }>;

  const items = rows.map(rowToBackupDTO);
  const totalBytes = items.reduce((acc, b) => acc + (b.sizeBytes ?? 0), 0);
  return { items, totalBytes };
}

export function resolveBackupFile(
  dbCtx: DbContext,
  config: ServerConfig,
  id: string
): { backup: BackupDTO; fullPath: string } | null {
  const row = dbCtx.sqlite
    .prepare('SELECT * FROM backups WHERE id = ? LIMIT 1')
    .get(id) as Parameters<typeof rowToBackupDTO>[0] | undefined;

  if (!row) return null;
  const backup = rowToBackupDTO(row);
  const fullPath = path.resolve(config.backupsDir, backupSubdir(backup.kind), backup.filename);
  if (!fullPath.startsWith(path.resolve(config.backupsDir))) {
    return null;
  }
  return { backup, fullPath };
}

export function deleteBackup(dbCtx: DbContext, config: ServerConfig, id: string): boolean {
  const resolved = resolveBackupFile(dbCtx, config, id);
  if (!resolved) return false;
  try {
    if (fs.existsSync(resolved.fullPath)) {
      fs.unlinkSync(resolved.fullPath);
    }
  } catch {
    // ignore
  }
  dbCtx.sqlite.prepare('DELETE FROM backups WHERE id = ?').run(id);
  return true;
}

function cleanupExpiredRestores(): void {
  const now = Date.now();
  for (const [token, item] of pendingRestores.entries()) {
    if (item.expiresAt <= now) {
      fs.rmSync(item.tempDir, { recursive: true, force: true });
      pendingRestores.delete(token);
    }
  }
}

export async function verifyBackupArchive(
  dbCtx: DbContext,
  source: string | Readable
): Promise<BackupVerifyPreviewDTO> {
  cleanupExpiredRestores();

  const tempDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'smemo-restore-'));
  let extracted: Awaited<ReturnType<typeof extractTarGzStreamToDir>>;
  try {
    extracted = await extractTarGzStreamToDir(source, tempDir);
  } catch (err) {
    await fs.promises.rm(tempDir, { recursive: true, force: true }).catch(() => {});
    if (err instanceof Error && err.message.startsWith('INVALID_ARCHIVE:')) {
      throw err;
    }
    throw new Error('INVALID_ARCHIVE:无法解压备份文件，请确认是有效的 .tar.gz 包');
  }

  try {
    const manifestEntry = extracted.get('manifest.json');
    if (!manifestEntry) {
      throw new Error('INVALID_MANIFEST:备份包缺少 manifest.json');
    }

    let manifest: BackupManifest;
    try {
      const raw = await fs.promises.readFile(manifestEntry.fullPath, 'utf8');
      manifest = JSON.parse(raw) as BackupManifest;
    } catch {
      throw new Error('INVALID_MANIFEST:manifest.json 解析失败');
    }

    if (manifest.formatVersion !== 1 || !manifest.files || typeof manifest.files !== 'object') {
      throw new Error('UNSUPPORTED_VERSION:不支持的备份格式版本');
    }

    if (!manifest.files['db/memo.sqlite']) {
      throw new Error('INVALID_MANIFEST:备份包缺少数据库文件 db/memo.sqlite');
    }

    // Strictly verify every file's SHA-256 computed during streaming extraction
    for (const [relPath, expected] of Object.entries(manifest.files)) {
      const fileInfo = extracted.get(relPath);
      if (!fileInfo) {
        throw new Error(`CHECKSUM_FAILED:缺失文件 ${relPath}`);
      }
      if (fileInfo.sha256 !== expected.sha256) {
        throw new Error(`CHECKSUM_FAILED:文件 ${relPath} 的 SHA-256 校验失败`);
      }
    }

    const restoreToken = crypto.randomBytes(24).toString('hex');
    const expiresAt = Date.now() + 15 * 60 * 1000;
    pendingRestores.set(restoreToken, {
      token: restoreToken,
      tempDir,
      manifest,
      expiresAt,
    });

    const currentEntryCount = (
      dbCtx.sqlite.prepare('SELECT COUNT(*) as cnt FROM entries WHERE deleted_at IS NULL').get() as {
        cnt: number;
      }
    ).cnt;
    const currentMediaCount = (
      dbCtx.sqlite.prepare('SELECT COUNT(*) as cnt FROM media').get() as { cnt: number }
    ).cnt;

    return {
      restoreToken,
      expiresAt: new Date(expiresAt).toISOString(),
      manifest: {
        formatVersion: manifest.formatVersion,
        appVersion: manifest.appVersion,
        createdAt: manifest.createdAt,
        entryCount: manifest.entryCount,
        mediaCount: manifest.mediaCount,
        fileCount: Object.keys(manifest.files).length,
      },
      currentStats: {
        entryCount: currentEntryCount,
        mediaCount: currentMediaCount,
      },
    };
  } catch (err) {
    await fs.promises.rm(tempDir, { recursive: true, force: true }).catch(() => {});
    throw err;
  }
}

export async function executeRestore(
  dbCtx: DbContext,
  config: ServerConfig,
  params: { restoreToken?: string; backupId?: string; confirmWord: string }
): Promise<{ ok: true; preRestoreBackup: BackupDTO; restoredEntries: number; restoredMedia: number }> {
  if (params.confirmWord.trim() !== 'RESTORE') {
    throw new Error('CONFIRM_REQUIRED:请输入确认词 RESTORE 以执行恢复');
  }
  if (maintenanceLocked) {
    throw new Error('MAINTENANCE_LOCKED:系统正在执行恢复操作，请稍候');
  }

  cleanupExpiredRestores();

  let staged: PendingRestore | undefined;
  if (params.restoreToken) {
    staged = pendingRestores.get(params.restoreToken);
    if (!staged) {
      throw new Error('INVALID_TOKEN:恢复令牌无效或已过期，请重新上传校验');
    }
  } else if (params.backupId) {
    const resolved = resolveBackupFile(dbCtx, config, params.backupId);
    if (!resolved || !fs.existsSync(resolved.fullPath)) {
      throw new Error('BACKUP_NOT_FOUND:指定的历史备份文件不存在');
    }
    const preview = await verifyBackupArchive(dbCtx, resolved.fullPath);
    staged = pendingRestores.get(preview.restoreToken);
  } else {
    throw new Error('MISSING_SOURCE:请提供 restoreToken 或 backupId');
  }

  if (!staged) {
    throw new Error('INVALID_TOKEN:无法准备恢复数据');
  }

  maintenanceLocked = true;
  const rollbackDir = fs.mkdtempSync(path.join(os.tmpdir(), 'smemo-rollback-'));
  const oldDbCopy = path.join(rollbackDir, 'memo.sqlite');
  const oldAssetsCopy = path.join(rollbackDir, 'assets');

  try {
    // 1. Always take an automatic pre-restore snapshot first
    const preRestoreBackup = await createBackup(
      dbCtx,
      config,
      'pre_restore',
      `恢复前自动快照 (${staged.manifest.createdAt.slice(0, 19)})`
    );

    // 2. Preserve current files for atomic rollback if I/O fails
    if (fs.existsSync(config.dbPath)) {
      fs.copyFileSync(config.dbPath, oldDbCopy);
    }
    if (fs.existsSync(config.assetsDir)) {
      fs.cpSync(config.assetsDir, oldAssetsCopy, { recursive: true });
    }

    // 3. Close live SQLite connection
    dbCtx.sqlite.close();

    try {
      // Remove WAL/SHM sidecar files before replacing DB
      for (const suffix of ['-wal', '-shm']) {
        const sidecar = `${config.dbPath}${suffix}`;
        if (fs.existsSync(sidecar)) fs.unlinkSync(sidecar);
      }

      fs.mkdirSync(path.dirname(config.dbPath), { recursive: true });
      fs.copyFileSync(path.join(staged.tempDir, 'db', 'memo.sqlite'), config.dbPath);

      // Replace assets directory
      fs.rmSync(config.assetsDir, { recursive: true, force: true });
      fs.mkdirSync(config.assetsDir, { recursive: true });
      const stagedAssets = path.join(staged.tempDir, 'assets');
      if (fs.existsSync(stagedAssets)) {
        fs.cpSync(stagedAssets, config.assetsDir, { recursive: true });
      }

      // Re-open DB and update DbContext in place
      const reopened = openDatabase(config.dbPath);
      dbCtx.sqlite = reopened.sqlite;
      dbCtx.db = reopened.db;
      dbCtx.ftsTokenizer = reopened.ftsTokenizer;

      // Record the pre_restore backup in the restored DB so the user can see it in UI
      dbCtx.sqlite
        .prepare(
          `INSERT OR IGNORE INTO backups (id, filename, kind, size_bytes, sha256, entry_count, media_count, status, note, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          preRestoreBackup.id,
          preRestoreBackup.filename,
          preRestoreBackup.kind,
          preRestoreBackup.sizeBytes,
          preRestoreBackup.sha256,
          preRestoreBackup.entryCount,
          preRestoreBackup.mediaCount,
          preRestoreBackup.status,
          preRestoreBackup.note,
          preRestoreBackup.createdAt
        );
    } catch (ioErr) {
      // Rollback to pre-restore state
      try {
        if (fs.existsSync(oldDbCopy)) {
          fs.copyFileSync(oldDbCopy, config.dbPath);
        }
        if (fs.existsSync(oldAssetsCopy)) {
          fs.rmSync(config.assetsDir, { recursive: true, force: true });
          fs.cpSync(oldAssetsCopy, config.assetsDir, { recursive: true });
        }
        const reopened = openDatabase(config.dbPath);
        dbCtx.sqlite = reopened.sqlite;
        dbCtx.db = reopened.db;
        dbCtx.ftsTokenizer = reopened.ftsTokenizer;
      } catch {
        // best effort rollback
      }
      throw ioErr;
    }

    // 4. Rebuild any missing thumbnails asynchronously (non-blocking)
    void rebuildMissingThumbnails(dbCtx, config, false).catch(() => {});

    return {
      ok: true,
      preRestoreBackup,
      restoredEntries: staged.manifest.entryCount,
      restoredMedia: staged.manifest.mediaCount,
    };
  } finally {
    pendingRestores.delete(staged.token);
    fs.rmSync(staged.tempDir, { recursive: true, force: true });
    fs.rmSync(rollbackDir, { recursive: true, force: true });
    maintenanceLocked = false;
  }
}

export function buildMarkdownExportZip(dbCtx: DbContext, config: ServerConfig): Buffer {
  const entries = dbCtx.sqlite
    .prepare(
      `SELECT id, entry_date, entry_time, title, content_md, weather, location, city, pinned
       FROM entries
       WHERE deleted_at IS NULL
       ORDER BY entry_date ASC, COALESCE(entry_time, '') ASC, sort_order ASC, id ASC`
    )
    .all() as Array<{
    id: string;
    entry_date: string;
    entry_time: string | null;
    title: string | null;
    content_md: string;
    weather: string | null;
    location: string | null;
    city: string | null;
    pinned: number;
  }>;

  const tagRows = dbCtx.sqlite
    .prepare(
      `SELECT et.entry_id, t.name FROM entry_tags et JOIN tags t ON t.id = et.tag_id ORDER BY t.name ASC`
    )
    .all() as Array<{ entry_id: string; name: string }>;
  const tagsByEntry = new Map<string, string[]>();
  for (const tr of tagRows) {
    const arr = tagsByEntry.get(tr.entry_id) ?? [];
    arr.push(tr.name);
    tagsByEntry.set(tr.entry_id, arr);
  }

  const mediaRows = dbCtx.sqlite
    .prepare(
      `SELECT em.entry_id, em.caption, m.storage_path, m.filename
       FROM entry_media em
       JOIN media m ON m.id = em.media_id
       ORDER BY em.sort_order ASC`
    )
    .all() as Array<{
    entry_id: string;
    caption: string | null;
    storage_path: string;
    filename: string;
  }>;
  const mediaByEntry = new Map<
    string,
    Array<{ storagePath: string; filename: string; caption: string | null }>
  >();
  for (const mr of mediaRows) {
    const arr = mediaByEntry.get(mr.entry_id) ?? [];
    arr.push({ storagePath: mr.storage_path, filename: mr.filename, caption: mr.caption });
    mediaByEntry.set(mr.entry_id, arr);
  }

  // Group entries by YYYY/YYYYMM.md
  const byMonth = new Map<string, typeof entries>();
  for (const e of entries) {
    const year = e.entry_date.slice(0, 4);
    const ym = e.entry_date.slice(0, 7).replace('-', '');
    const key = `${year}/${ym}.md`;
    const list = byMonth.get(key) ?? [];
    list.push(e);
    byMonth.set(key, list);
  }

  const zipEntries: ArchiveEntry[] = [];
  const addedAssets = new Set<string>();
  const now = new Date();

  for (const [mdPath, list] of byMonth.entries()) {
    const ymTitle = mdPath.replace('.md', '').replace('/', '-');
    const lines: string[] = [`# Sandox Memo · ${ymTitle}`, ''];
    let lastDate = '';

    for (const e of list) {
      if (e.entry_date !== lastDate) {
        lines.push(`## ${e.entry_date}`, '');
        lastDate = e.entry_date;
      }

      const metaParts: string[] = [];
      if (e.entry_time) metaParts.push(e.entry_time);
      if (e.location) metaParts.push(e.location);
      else if (e.city) metaParts.push(e.city);
      if (e.weather) metaParts.push(e.weather);
      if (e.pinned) metaParts.push('★');

      const tags = tagsByEntry.get(e.id) ?? [];
      if (tags.length > 0) {
        metaParts.push(tags.map((t) => `#${t}`).join(' '));
      }

      if (e.title) {
        lines.push(`### ${e.title}`);
      }
      if (metaParts.length > 0) {
        lines.push(`> ${metaParts.join(' · ')}`, '');
      }
      if (e.content_md.trim()) {
        lines.push(e.content_md.trim(), '');
      }

      const mList = mediaByEntry.get(e.id) ?? [];
      for (const m of mList) {
        const relAsset = `assets/${m.storagePath}`;
        lines.push(`![${m.caption || m.filename}](../${relAsset})`);
        if (!addedAssets.has(relAsset)) {
          const full = path.resolve(config.assetsDir, m.storagePath);
          if (fs.existsSync(full)) {
            zipEntries.push({ name: relAsset, data: fs.readFileSync(full), mtime: now });
            addedAssets.add(relAsset);
          }
        }
      }
      if (mList.length > 0) lines.push('');
      lines.push('---', '');
    }

    zipEntries.push({
      name: mdPath,
      data: Buffer.from(lines.join('\n'), 'utf8'),
      mtime: now,
    });
  }

  return createZip(zipEntries);
}

function matchesCronField(field: string, value: number): boolean {
  if (field === '*') return true;
  for (const part of field.split(',')) {
    if (part.startsWith('*/')) {
      const step = Number(part.slice(2));
      if (Number.isFinite(step) && step > 0 && value % step === 0) return true;
    } else if (part.includes('-')) {
      const [a, b] = part.split('-').map(Number);
      if (a !== undefined && b !== undefined && value >= a && value <= b) return true;
    } else if (Number(part) === value) {
      return true;
    }
  }
  return false;
}

export function matchesCronExpression(cron: string, date: Date): boolean {
  const parts = cron.trim().split(/\s+/);
  if (parts.length !== 5) return false;
  const [minF, hourF, domF, monF, dowF] = parts as [string, string, string, string, string];
  return (
    matchesCronField(minF, date.getMinutes()) &&
    matchesCronField(hourF, date.getHours()) &&
    matchesCronField(domF, date.getDate()) &&
    matchesCronField(monF, date.getMonth() + 1) &&
    matchesCronField(dowF, date.getDay())
  );
}

export function startBackupScheduler(dbCtx: DbContext, config: ServerConfig): () => void {
  let lastRunKey = '';
  const timer = setInterval(() => {
    if (maintenanceLocked || backupInProgress) return;
    const now = new Date();
    const key = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}-${now.getHours()}-${now.getMinutes()}`;
    if (key === lastRunKey) return;

    try {
      const settings = getAppSettings(dbCtx, config);
      if (matchesCronExpression(settings.backupCron, now)) {
        lastRunKey = key;
        void createBackup(dbCtx, config, 'scheduled', '定时自动备份').catch((err) => {
          console.error('[backup scheduler error]', err);
        });
      }
    } catch {
      // ignore scheduler error
    }
  }, 30_000);

  timer.unref();
  return () => clearInterval(timer);
}
