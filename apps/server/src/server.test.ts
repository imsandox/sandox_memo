import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadConfig } from './config.js';
import { ensureDataDirectories, openDatabase, type DbContext } from './db/client.js';
import { createApp } from './app.js';
import { geocodeLocation } from './services/geocoder.js';

describe('Sandox Memo Server Phase 1 API', () => {
  let tmpDir: string;
  let dbCtx: DbContext;
  let app: ReturnType<typeof createApp>;
  let config: ReturnType<typeof loadConfig>;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sandox-memo-test-'));
    config = loadConfig({ dataDir: tmpDir, nodeEnv: 'test' });
    ensureDataDirectories(tmpDir);
    dbCtx = openDatabase(config.dbPath);
    app = createApp(dbCtx, config);
  });

  afterEach(() => {
    dbCtx.sqlite.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  function extractCookie(res: Response): string {
    const raw = res.headers.get('set-cookie') ?? '';
    return raw.split(';')[0] ?? '';
  }

  it('handles health, setup, login, and token lifecycle', async () => {
    const healthRes = await app.request('/api/v1/health');
    expect(healthRes.status).toBe(200);

    const statusBefore = (await (await app.request('/api/v1/auth/status')).json()) as {
      initialized: boolean;
      authenticated: boolean;
    };
    expect(statusBefore.initialized).toBe(false);
    expect(statusBefore.authenticated).toBe(false);

    // Setup admin
    const setupRes = await app.request('/api/v1/auth/setup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'sandox', password: 'password123' }),
    });
    expect(setupRes.status).toBe(201);
    const cookie = extractCookie(setupRes);
    expect(cookie).toContain('smemo_session=');

    // Second setup must fail with 409
    const setupAgain = await app.request('/api/v1/auth/setup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'other', password: 'password123' }),
    });
    expect(setupAgain.status).toBe(409);

    // Unauthenticated entries request returns 401
    const unauth = await app.request('/api/v1/entries');
    expect(unauth.status).toBe(401);

    // Authenticated via cookie works
    const authed = await app.request('/api/v1/entries', {
      headers: { Cookie: cookie },
    });
    expect(authed.status).toBe(200);

    // Create read-only API token
    const tokenRes = await app.request('/api/v1/tokens', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ name: 'CLI Test', scope: 'read' }),
    });
    expect(tokenRes.status).toBe(201);
    const tokenData = (await tokenRes.json()) as {
      token: { id: string };
      plainToken: string;
    };
    expect(tokenData.plainToken).toMatch(/^smemo_/);

    // Use Bearer token for read endpoint
    const bearerRead = await app.request('/api/v1/entries', {
      headers: { Authorization: `Bearer ${tokenData.plainToken}` },
    });
    expect(bearerRead.status).toBe(200);

    // Read token cannot access admin endpoint
    const bearerAdmin = await app.request('/api/v1/tokens', {
      headers: { Authorization: `Bearer ${tokenData.plainToken}` },
    });
    expect(bearerAdmin.status).toBe(403);

    // Revoke token
    const revokeRes = await app.request(`/api/v1/tokens/${tokenData.token.id}`, {
      method: 'DELETE',
      headers: { Cookie: cookie },
    });
    expect(revokeRes.status).toBe(200);

    // Revoked token fails
    const revokedRead = await app.request('/api/v1/entries', {
      headers: { Authorization: `Bearer ${tokenData.plainToken}` },
    });
    expect(revokedRead.status).toBe(401);
  });

  it('serves entries, FTS Chinese search, on-this-day, map points, media, and stats', async () => {
    const setupRes = await app.request('/api/v1/auth/setup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'sandox', password: 'password123' }),
    });
    const cookie = extractCookie(setupRes);

    const now = new Date().toISOString();
    // Seed entries, tags, media
    dbCtx.sqlite
      .prepare(
        `INSERT INTO entries (id, entry_date, entry_month_day, entry_time, title, content_md, content_plain, weather, location, place_name, province, city, latitude, longitude, geocode_status, source, pinned, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        'e1',
        '2025-01-15',
        '01-15',
        '15:30',
        null,
        '带娃去泉州洛伽寺看海，风很大但非常出片',
        '带娃去泉州洛伽寺看海，风很大但非常出片',
        '18 °C Sunny',
        '泉州洛伽寺',
        '洛伽寺',
        '福建省',
        '泉州市',
        24.7231,
        118.7495,
        'resolved',
        'import_obsidian_monthly',
        1,
        0,
        now,
        now
      );

    dbCtx.sqlite
      .prepare(
        `INSERT INTO entries (id, entry_date, entry_month_day, entry_time, title, content_md, content_plain, weather, location, place_name, province, city, latitude, longitude, geocode_status, source, pinned, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        'e2',
        '2024-01-15',
        '01-15',
        '09:00',
        null,
        '在示例市示例公园骑行两圈，吃牛肉面',
        '在示例市示例公园骑行两圈，吃牛肉面',
        '10 °C Cloudy',
        '示例市示例公园',
        '示例公园',
        '示例省',
        '示例市',
        30.0000,
        104.0000,
        'resolved',
        'import_dayone',
        0,
        0,
        now,
        now
      );

    dbCtx.sqlite
      .prepare('INSERT INTO tags (id, name, created_at) VALUES (1, ?, ?), (2, ?, ?)')
      .run('旅行', now, '户外', now);
    dbCtx.sqlite
      .prepare('INSERT INTO entry_tags (entry_id, tag_id) VALUES (?, 1), (?, 2)')
      .run('e1', 'e2');

    // Write a fake image asset and media record
    const relPath = '2025/202501/test.png';
    const fullAsset = path.join(config.assetsDir, relPath);
    fs.mkdirSync(path.dirname(fullAsset), { recursive: true });
    fs.writeFileSync(fullAsset, Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));

    dbCtx.sqlite
      .prepare(
        `INSERT INTO media (id, sha256, filename, storage_path, thumb_path, mime_type, size_bytes, width, height, created_at)
         VALUES ('m1', 'abc123', 'sea.png', ?, NULL, 'image/png', 8, 800, 600, ?)`
      )
      .run(relPath, now);
    dbCtx.sqlite
      .prepare('INSERT INTO entry_media (entry_id, media_id, sort_order) VALUES (?, ?, 0)')
      .run('e1', 'm1');

    // Test 2-char Chinese search (LIKE fallback)
    const search2 = (await (
      await app.request('/api/v1/entries?q=' + encodeURIComponent('泉州'), {
        headers: { Cookie: cookie },
      })
    ).json()) as { total: number; items: Array<{ id: string }> };
    expect(search2.total).toBe(1);
    expect(search2.items[0]?.id).toBe('e1');

    // Test 3+-char Chinese search (FTS5 trigram)
    const search3 = (await (
      await app.request('/api/v1/entries?q=' + encodeURIComponent('示例公园'), {
        headers: { Cookie: cookie },
      })
    ).json()) as { total: number; items: Array<{ id: string }> };
    expect(search3.total).toBe(1);
    expect(search3.items[0]?.id).toBe('e2');

    // Test On This Day
    const otd = (await (
      await app.request('/api/v1/on-this-day?monthDay=01-15', {
        headers: { Cookie: cookie },
      })
    ).json()) as { totalEntries: number; groups: Array<{ year: number }> };
    expect(otd.totalEntries).toBe(2);
    expect(otd.groups).toHaveLength(2);
    expect(otd.groups[0]?.year).toBe(2025);

    // Test Map Points
    const mapRes = (await (
      await app.request('/api/v1/map/points', { headers: { Cookie: cookie } })
    ).json()) as { total: number; items: Array<{ thumbMediaId: string | null }> };
    expect(mapRes.total).toBe(2);
    expect(mapRes.items[1]?.thumbMediaId).toBe('m1');

    // Test Stats Overview, Heatmap, Calendar
    const overview = (await (
      await app.request('/api/v1/stats/overview', { headers: { Cookie: cookie } })
    ).json()) as {
      totalEntries: number;
      totalDays: number;
      totalMedia: number;
      geocodedCount: number;
    };
    expect(overview.totalEntries).toBe(2);
    expect(overview.totalDays).toBe(2);
    expect(overview.totalMedia).toBe(1);
    expect(overview.geocodedCount).toBe(2);

    const heatmap = (await (
      await app.request('/api/v1/stats/heatmap?year=2025', { headers: { Cookie: cookie } })
    ).json()) as { totalDays: number };
    expect(heatmap.totalDays).toBe(1);

    const calendar = (await (
      await app.request('/api/v1/stats/calendar', { headers: { Cookie: cookie } })
    ).json()) as { days: Record<string, { hasMedia: boolean; hasGeo: boolean }> };
    expect(calendar.days['2025-01-15']?.hasMedia).toBe(true);
    expect(calendar.days['2025-01-15']?.hasGeo).toBe(true);

    // Test Media binary stream & ETag 304
    const mediaRes = await app.request('/api/v1/media/m1', { headers: { Cookie: cookie } });
    expect(mediaRes.status).toBe(200);
    const etag = mediaRes.headers.get('etag')!;
    expect(etag).toBe('"orig-abc123"');

    const notMod = await app.request('/api/v1/media/m1', {
      headers: { Cookie: cookie, 'If-None-Match': etag },
    });
    expect(notMod.status).toBe(304);
  });

  it('resolves saved_places alias before cache and external geocoder', async () => {
    const now = new Date().toISOString();
    dbCtx.sqlite
      .prepare(
        `INSERT INTO saved_places (alias, keywords_json, place_name, location, country, province, city, district, latitude, longitude, created_at, updated_at)
         VALUES ('家', '["家里","某小区家"]', '某小区', '示例市某小区', '中国', '示例省', '示例市', '某区', 30.0000, 104.0000, ?, ?)`
      )
      .run(now, now);

    const res = await geocodeLocation(dbCtx, config, '家里', { skipExternal: true });
    expect(res.status).toBe('resolved');
    expect(res.candidates[0]?.provider).toBe('alias');
    expect(res.candidates[0]?.city).toBe('示例市');
  });

  it('supports Phase 2 CRUD: entries, saved places, tags merge, media upload, backup & safe restore, markdown export', async () => {
    // 1. Setup admin & login
    await app.request('/api/v1/auth/setup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'password123' }),
    });
    const loginRes = await app.request('/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'password123' }),
    });
    const cookie = loginRes.headers.get('set-cookie')!.split(';')[0]!;

    // 2. Create saved place alias "家"
    const placeRes = await app.request('/api/v1/places', {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        alias: '家',
        keywords: ['家里', '某小区家'],
        placeName: '某小区',
        location: '示例市某区某小区',
        city: '示例市',
        latitude: 30.0000,
        longitude: 104.0000,
      }),
    });
    expect(placeRes.status).toBe(201);

    // 3. Upload a valid 1x1 PNG image & verify deduplication
    const sharp = (await import('sharp')).default;
    const pngBuf = await sharp({
      create: { width: 16, height: 16, channels: 3, background: { r: 79, g: 70, b: 229 } },
    })
      .png()
      .toBuffer();

    const fd1 = new FormData();
    fd1.append('file', new File([new Uint8Array(pngBuf)], 'sample.png', { type: 'image/png' }));
    const upload1 = await app.request('/api/v1/media', {
      method: 'POST',
      headers: { Cookie: cookie },
      body: fd1,
    });
    expect(upload1.status).toBe(201);
    const media1 = (await upload1.json()) as { id: string; width: number; height: number };
    expect(media1.width).toBe(16);
    expect(media1.height).toBe(16);

    const fd2 = new FormData();
    fd2.append('file', new File([new Uint8Array(pngBuf)], 'dup.png', { type: 'image/png' }));
    const upload2 = await app.request('/api/v1/media', {
      method: 'POST',
      headers: { Cookie: cookie },
      body: fd2,
    });
    expect(upload2.status).toBe(200);
    const media2 = (await upload2.json()) as { id: string; deduplicated: boolean };
    expect(media2.id).toBe(media1.id);
    expect(media2.deduplicated).toBe(true);

    // 4. Create entry with saved place alias + media + clientId idempotency
    const createRes1 = await app.request('/api/v1/entries', {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        entryDate: '2026-12-13',
        entryTime: '18:30',
        contentMd: '- 在家里完成了 Phase 2 测试',
        location: '家里',
        tags: ['工作', '开发'],
        mediaIds: [media1.id],
        clientId: 'idem-001',
      }),
    });
    expect(createRes1.status).toBe(201);
    const created = (await createRes1.json()) as {
      id: string;
      city: string;
      latitude: number;
      geocodeStatus: string;
      media: Array<{ id: string }>;
      tags: Array<{ id: number; name: string }>;
    };
    expect(created.city).toBe('示例市');
    expect(created.latitude).toBeCloseTo(30.0000, 4);
    expect(created.geocodeStatus).toBe('resolved');
    expect(created.media).toHaveLength(1);
    expect(created.tags).toHaveLength(2);

    // Repeat with same clientId -> idempotent 200
    const createRes2 = await app.request('/api/v1/entries', {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        entryDate: '2026-12-13',
        contentMd: 'duplicate',
        clientId: 'idem-001',
      }),
    });
    expect(createRes2.status).toBe(200);
    expect(((await createRes2.json()) as { id: string }).id).toBe(created.id);

    // 5. Merge tag "开发" into "工作"
    const tagWork = created.tags.find((t) => t.name === '工作')!;
    const tagDev = created.tags.find((t) => t.name === '开发')!;
    const mergeRes = await app.request('/api/v1/tags/merge', {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ sourceTagId: tagDev.id, targetTagId: tagWork.id }),
    });
    expect(mergeRes.status).toBe(200);

    // 6. Create full .tar.gz backup
    const bkpRes = await app.request('/api/v1/backups', {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ note: '测试全量备份' }),
    });
    expect(bkpRes.status).toBe(201);
    const backup = (await bkpRes.json()) as { id: string; entryCount: number; mediaCount: number };
    expect(backup.entryCount).toBe(1);
    expect(backup.mediaCount).toBe(1);

    // 7. Export readable Markdown .zip
    const exportRes = await app.request('/api/v1/export/markdown', {
      headers: { Cookie: cookie },
    });
    expect(exportRes.status).toBe(200);
    const zipBytes = new Uint8Array(await exportRes.arrayBuffer());
    // ZIP magic bytes PK\x03\x04
    expect(zipBytes[0]).toBe(0x50);
    expect(zipBytes[1]).toBe(0x4b);

    // 8. Soft-delete & permanently delete entry, then restore from backup!
    const softDel = await app.request(`/api/v1/entries/${created.id}`, {
      method: 'DELETE',
      headers: { Cookie: cookie },
    });
    expect(softDel.status).toBe(200);

    const restoreEntryRes = await app.request(`/api/v1/entries/${created.id}/restore`, {
      method: 'POST',
      headers: { Cookie: cookie },
    });
    expect(restoreEntryRes.status).toBe(200);

    const permDel = await app.request(`/api/v1/entries/${created.id}?permanent=true`, {
      method: 'DELETE',
      headers: { Cookie: cookie },
    });
    expect(permDel.status).toBe(200);

    // Verify backup before restore
    const verifyRes = await app.request('/api/v1/backups/verify', {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ backupId: backup.id }),
    });
    expect(verifyRes.status).toBe(200);
    const preview = (await verifyRes.json()) as {
      restoreToken: string;
      manifest: { entryCount: number };
      currentStats: { entryCount: number };
    };
    expect(preview.manifest.entryCount).toBe(1);
    expect(preview.currentStats.entryCount).toBe(0);

    // Execute safe restore
    const restoreRes = await app.request('/api/v1/backups/restore', {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        restoreToken: preview.restoreToken,
        confirmWord: 'RESTORE',
      }),
    });
    expect(restoreRes.status).toBe(200);
    const restoredInfo = (await restoreRes.json()) as {
      ok: boolean;
      preRestoreBackup: { kind: string };
      restoredEntries: number;
    };
    expect(restoredInfo.ok).toBe(true);
    expect(restoredInfo.preRestoreBackup.kind).toBe('pre_restore');
    expect(restoredInfo.restoredEntries).toBe(1);

    // Entry is back after restore!
    const afterList = (await (
      await app.request('/api/v1/entries', { headers: { Cookie: cookie } })
    ).json()) as { total: number; items: Array<{ id: string }> };
    expect(afterList.total).toBe(1);
    expect(afterList.items[0]?.id).toBe(created.id);
  });
});
