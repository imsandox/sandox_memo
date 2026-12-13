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
});
