import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createApp,
  ensureDataDirectories,
  loadConfig,
  openDatabase,
  type DbContext,
} from '@sandox-memo/server/internal';
import { ExitCode } from './errors.js';
import { runCli, type CliIO } from './program.js';
import type { FetchLike } from './client.js';

// Minimal valid 1x1 PNG buffer
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aN1cAAAAASUVORK5CYII=',
  'base64'
);

describe('smemo CLI E2E against real Sandox Memo server', () => {
  let tmpDir: string;
  let dbCtx: DbContext;
  let appFetch: FetchLike;
  let adminToken: string;
  let writeToken: string;
  let configPath: string;
  let sampleImagePath: string;

  async function execCli(
    args: string[],
    opts: {
      stdin?: string;
      env?: NodeJS.ProcessEnv;
      fetchImpl?: FetchLike;
    } = {}
  ) {
    let stdout = '';
    let stderr = '';
    const io: CliIO = {
      stdout: (s) => {
        stdout += s;
      },
      stderr: (s) => {
        stderr += s;
      },
      readStdin: async () => opts.stdin ?? '',
      env: {
        SMEMO_CONFIG: configPath,
        ...opts.env,
      },
      fetchImpl: opts.fetchImpl ?? appFetch,
    };
    const exitCode = await runCli(['node', 'smemo', ...args], io);
    return { exitCode, stdout, stderr };
  }

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'smemo-cli-test-'));
    const dataDir = path.join(tmpDir, 'data');
    configPath = path.join(tmpDir, 'smemo-config.json');
    sampleImagePath = path.join(tmpDir, 'sample.png');
    fs.writeFileSync(sampleImagePath, TINY_PNG);

    const serverConfig = loadConfig({ dataDir, nodeEnv: 'test' });
    ensureDataDirectories(serverConfig.dataDir);
    dbCtx = openDatabase(serverConfig.dbPath);
    const app = createApp(dbCtx, serverConfig);

    appFetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      return app.request(url, init);
    }) as FetchLike;

    // Bootstrap admin user
    const setupRes = await app.request('http://memo.test/api/v1/auth/setup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'sandox', password: 'password123' }),
    });
    expect(setupRes.status).toBe(201);
    const cookie = setupRes.headers.get('set-cookie')?.split(';')[0] ?? '';

    // Create admin & write API tokens
    const adminTokRes = await app.request('http://memo.test/api/v1/tokens', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ name: 'CLI Admin', scope: 'admin' }),
    });
    expect(adminTokRes.status).toBe(201);
    adminToken = ((await adminTokRes.json()) as { plainToken: string }).plainToken;

    const writeTokRes = await app.request('http://memo.test/api/v1/tokens', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ name: 'CLI Write', scope: 'write' }),
    });
    expect(writeTokRes.status).toBe(201);
    writeToken = ((await writeTokRes.json()) as { plainToken: string }).plainToken;
  });

  afterAll(() => {
    dbCtx.sqlite.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('config set / show / test handles success, auth failure (3), and network error (4)', async () => {
    const setRes = await execCli([
      'config',
      'set',
      '--url',
      'http://memo.test',
      '--token',
      adminToken,
      '--json',
    ]);
    expect(setRes.exitCode, setRes.stderr).toBe(ExitCode.SUCCESS);
    expect(JSON.parse(setRes.stdout)).toMatchObject({
      ok: true,
      url: 'http://memo.test',
    });

    const showRes = await execCli(['config', 'show', '--json']);
    expect(showRes.exitCode).toBe(ExitCode.SUCCESS);
    const showJson = JSON.parse(showRes.stdout);
    expect(showJson.sources).toEqual({ url: 'file', token: 'file' });
    expect(showJson.tokenMasked).not.toBe(adminToken);

    const testOk = await execCli(['config', 'test', '--json']);
    expect(testOk.exitCode).toBe(ExitCode.SUCCESS);
    expect(JSON.parse(testOk.stdout)).toMatchObject({
      ok: true,
      authenticated: true,
      user: { username: 'sandox' },
    });

    // Invalid token -> exit code 3
    const testBadAuth = await execCli([
      '--token',
      'smemo_invalid_token',
      'config',
      'test',
      '--json',
    ]);
    expect(testBadAuth.exitCode).toBe(ExitCode.AUTH);
    expect(testBadAuth.stdout).toBe('');
    expect(JSON.parse(testBadAuth.stderr).error.code).toBe('UNAUTHORIZED');

    // Network unreachable -> exit code 4
    const testNetErr = await execCli(['config', 'test', '--json'], {
      fetchImpl: (async () => {
        throw new TypeError('fetch failed');
      }) as FetchLike,
    });
    expect(testNetErr.exitCode).toBe(ExitCode.NETWORK);
    expect(JSON.parse(testNetErr.stderr).error.code).toBe('NETWORK_UNREACHABLE');
  });

  it('places add/list and geocode resolve saved aliases to WGS-84 coordinates', async () => {
    const addPlace = await execCli([
      'places',
      'add',
      '--alias',
      '家',
      '--keywords',
      '家里,某小区家',
      '--location',
      '示例市某小区',
      '--city',
      '示例市',
      '--province',
      '示例省',
      '--lat',
      '30.0000',
      '--lng',
      '104.0000',
      '--json',
    ]);
    expect(addPlace.exitCode).toBe(ExitCode.SUCCESS);
    const place = JSON.parse(addPlace.stdout);
    expect(place.alias).toBe('家');
    expect(place.keywords).toEqual(['家里', '某小区家']);

    const listPlaces = await execCli(['places', 'list', '--json']);
    expect(listPlaces.exitCode).toBe(ExitCode.SUCCESS);
    expect(JSON.parse(listPlaces.stdout).items).toHaveLength(1);

    const geoRes = await execCli(['geocode', '家里', '--json']);
    expect(geoRes.exitCode).toBe(ExitCode.SUCCESS);
    const geo = JSON.parse(geoRes.stdout);
    expect(geo.status).toBe('resolved');
    expect(geo.candidates[0]).toMatchObject({
      provider: 'alias',
      city: '示例市',
      latitude: 30.0000,
      longitude: 104.0000,
    });
  });

  it('add supports sub-items, tags, alias auto-geocode, image upload, clientId idempotency, stdin & dry-run', async () => {
    // Dry-run with stdin does not write to server
    const dryRes = await execCli(
      ['add', '--stdin', '--date', '2026-12-13', '--tag', '工作', '--image', sampleImagePath, '--dry-run', '--json'],
      { stdin: '- 完成了 Milestone 4 架构设计' }
    );
    expect(dryRes.exitCode).toBe(ExitCode.SUCCESS);
    const dryJson = JSON.parse(dryRes.stdout);
    expect(dryJson.dryRun).toBe(true);
    expect(dryJson.payload.contentMd).toBe('- 完成了 Milestone 4 架构设计');
    expect(dryJson.payload.source).toBe('cli');
    expect(dryJson.images).toHaveLength(1);

    // Real add with alias location + image + clientId
    const addArgs = [
      'add',
      '带孩子在家里拼乐高',
      '--date',
      '2026-12-13',
      '--time',
      '16:30',
      '--tag',
      '家庭',
      '--tag',
      '日常',
      '--sub',
      '拼完了整个太空站',
      '--sub',
      '晚上吃了牛肉面',
      '--location',
      '家里',
      '--weather',
      '14 °C Sunny',
      '--image',
      sampleImagePath,
      '--client-id',
      'agent-msg-20261213-001',
      '--json',
    ];
    const addRes1 = await execCli(addArgs);
    expect(addRes1.exitCode).toBe(ExitCode.SUCCESS);
    const entry1 = JSON.parse(addRes1.stdout);
    expect(entry1.entryDate).toBe('2026-12-13');
    expect(entry1.entryTime).toBe('16:30');
    expect(entry1.source).toBe('cli');
    expect(entry1.city).toBe('示例市');
    expect(entry1.latitude).toBeCloseTo(30.0000, 4);
    expect(entry1.longitude).toBeCloseTo(104.0000, 4);
    expect(entry1.geocodeStatus).toBe('resolved');
    expect(entry1.tags.map((t: { name: string }) => t.name).sort()).toEqual(['家庭', '日常']);
    expect(entry1.media).toHaveLength(1);
    expect(entry1.contentMd).toContain('- 拼完了整个太空站');

    // Idempotent retry with same client-id returns the exact same entry
    const addRes2 = await execCli(addArgs);
    expect(addRes2.exitCode).toBe(ExitCode.SUCCESS);
    const entry2 = JSON.parse(addRes2.stdout);
    expect(entry2.id).toBe(entry1.id);

    // Validation error -> exit code 2
    const badDate = await execCli(['add', '测试', '--date', '2026/12/13', '--json']);
    expect(badDate.exitCode).toBe(ExitCode.VALIDATION);
    expect(badDate.stdout).toBe('');
    expect(JSON.parse(badDate.stderr).error.code).toBe('INVALID_DATE');
  });

  it('list, search, on-this-day, tags, get, update, delete, and restore work end-to-end', async () => {
    const listRes = await execCli([
      'list',
      '--from',
      '2026-01-01',
      '--to',
      '2026-12-31',
      '--tag',
      '家庭',
      '--city',
      '示例市',
      '--json',
    ]);
    expect(listRes.exitCode).toBe(ExitCode.SUCCESS);
    const listJson = JSON.parse(listRes.stdout);
    expect(listJson.total).toBe(1);
    const entryId: string = listJson.items[0].id;

    const searchRes = await execCli(['search', '太空站', '--json']);
    expect(searchRes.exitCode).toBe(ExitCode.SUCCESS);
    expect(JSON.parse(searchRes.stdout).items[0].id).toBe(entryId);

    const otdRes = await execCli(['on-this-day', '--date', '12-13', '--json']);
    expect(otdRes.exitCode).toBe(ExitCode.SUCCESS);
    expect(JSON.parse(otdRes.stdout).totalEntries).toBe(1);

    const tagsRes = await execCli(['tags', '--json']);
    expect(tagsRes.exitCode).toBe(ExitCode.SUCCESS);
    expect(JSON.parse(tagsRes.stdout).items.map((t: { name: string }) => t.name)).toContain('家庭');

    const getRes = await execCli(['get', entryId, '--json']);
    expect(getRes.exitCode).toBe(ExitCode.SUCCESS);
    expect(JSON.parse(getRes.stdout).id).toBe(entryId);

    // Update: append sub-item + add tag
    const updRes = await execCli([
      'update',
      entryId,
      '--append-sub',
      '睡前又读了半小时绘本',
      '--add-tag',
      '感悟',
      '--json',
    ]);
    expect(updRes.exitCode).toBe(ExitCode.SUCCESS);
    const updated = JSON.parse(updRes.stdout);
    expect(updated.contentMd).toContain('- 睡前又读了半小时绘本');
    expect(updated.tags.map((t: { name: string }) => t.name)).toContain('感悟');

    // Soft delete + restore
    const delRes = await execCli(['delete', entryId, '--json']);
    expect(delRes.exitCode).toBe(ExitCode.SUCCESS);
    expect(JSON.parse(delRes.stdout)).toMatchObject({ ok: true, id: entryId, permanent: false });

    const restoreRes = await execCli(['restore', entryId, '--json']);
    expect(restoreRes.exitCode).toBe(ExitCode.SUCCESS);
    expect(JSON.parse(restoreRes.stdout).id).toBe(entryId);
  });

  it('backup create/list/download works with admin token and rejects write-only token with exit code 3', async () => {
    // Write token should get 403 -> exit code 3
    const forbidden = await execCli(['--token', writeToken, 'backup', 'list', '--json']);
    expect(forbidden.exitCode).toBe(ExitCode.AUTH);

    const createRes = await execCli([
      'backup',
      'create',
      '--note',
      'CLI 集成测试备份',
      '--json',
    ]);
    expect(createRes.exitCode).toBe(ExitCode.SUCCESS);
    const backup = JSON.parse(createRes.stdout);
    expect(backup.status).toBe('ready');
    expect(backup.entryCount).toBe(1);

    const listRes = await execCli(['backup', 'list', '--json']);
    expect(listRes.exitCode).toBe(ExitCode.SUCCESS);
    expect(JSON.parse(listRes.stdout).items.some((b: { id: string }) => b.id === backup.id)).toBe(true);

    const outPath = path.join(tmpDir, 'downloaded-backup.tar.gz');
    const dlRes = await execCli(['backup', 'download', backup.id, '-o', outPath, '--json']);
    expect(dlRes.exitCode).toBe(ExitCode.SUCCESS);
    const dlJson = JSON.parse(dlRes.stdout);
    expect(dlJson.ok).toBe(true);
    expect(dlJson.sizeBytes).toBeGreaterThan(0);
    expect(fs.existsSync(outPath)).toBe(true);
    expect(fs.statSync(outPath).size).toBe(dlJson.sizeBytes);
  });
});
