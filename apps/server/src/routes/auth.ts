import crypto from 'node:crypto';
import { Hono } from 'hono';
import { deleteCookie, setCookie } from 'hono/cookie';
import {
  changePasswordSchema,
  createTokenSchema,
  loginSchema,
  setupSchema,
  type ApiTokenDTO,
  type AuthStatusDTO,
  type SessionDTO,
} from '@sandox-memo/shared';
import type { ServerConfig } from '../config.js';
import type { DbContext } from '../db/client.js';
import {
  generateApiToken,
  generateSessionToken,
  hashPassword,
  verifyPassword,
} from '../auth/crypto.js';
import {
  jsonError,
  LoginRateLimiter,
  requireAuth,
  resolveAuth,
  SESSION_COOKIE_NAME,
  SESSION_TTL_MS,
  type AppEnv,
} from '../auth/middleware.js';
import { getAppSettings } from '../services/settings.js';

export function createAuthRoutes(dbCtx: DbContext, config: ServerConfig): Hono<AppEnv> {
  const router = new Hono<AppEnv>();
  const rateLimiter = new LoginRateLimiter(10, 15 * 60 * 1000);

  function getClientIp(c: { req: { header: (name: string) => string | undefined } }): string {
    const xff = c.req.header('x-forwarded-for');
    if (xff) return xff.split(',')[0]?.trim() || 'unknown';
    return c.req.header('x-real-ip') || 'local';
  }

  router.get('/auth/status', (c) => {
    const userCount = dbCtx.sqlite
      .prepare('SELECT COUNT(*) as cnt FROM users')
      .get() as { cnt: number };
    const initialized = userCount.cnt > 0;
    const principal = initialized ? resolveAuth(c, dbCtx) : null;
    const settings = getAppSettings(dbCtx, config);

    const payload: AuthStatusDTO = {
      initialized,
      authenticated: Boolean(principal),
      user: principal ? { id: principal.userId, username: principal.username } : null,
      mapTileProvider: settings.mapTileProvider,
      siteName: settings.siteName,
    };
    return c.json(payload);
  });

  router.post('/auth/setup', async (c) => {
    const userCount = dbCtx.sqlite
      .prepare('SELECT COUNT(*) as cnt FROM users')
      .get() as { cnt: number };
    if (userCount.cnt > 0) {
      return jsonError(c, 409, 'ALREADY_INITIALIZED', '管理员账号已初始化');
    }

    const body = await c.req.json().catch(() => null);
    const parsed = setupSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(c, 400, 'VALIDATION_ERROR', parsed.error.issues[0]?.message ?? '参数校验失败', {
        issues: parsed.error.issues,
      });
    }

    const now = new Date().toISOString();
    const passwordHash = await hashPassword(parsed.data.password);
    const info = dbCtx.sqlite
      .prepare(
        'INSERT INTO users (username, password_hash, created_at, updated_at) VALUES (?, ?, ?, ?)'
      )
      .run(parsed.data.username, passwordHash, now, now);

    const userId = Number(info.lastInsertRowid);
    const { raw, hash } = generateSessionToken();
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
    dbCtx.sqlite
      .prepare(
        'INSERT INTO sessions (id, user_id, user_agent, expires_at, created_at) VALUES (?, ?, ?, ?, ?)'
      )
      .run(hash, userId, c.req.header('user-agent') ?? null, expiresAt, now);

    setCookie(c, SESSION_COOKIE_NAME, raw, {
      httpOnly: true,
      sameSite: 'Lax',
      secure: config.cookieSecure,
      path: '/',
      maxAge: Math.floor(SESSION_TTL_MS / 1000),
    });

    return c.json({ ok: true, user: { id: userId, username: parsed.data.username } }, 201);
  });

  router.post('/auth/login', async (c) => {
    const ip = getClientIp(c);
    const check = rateLimiter.check(ip);
    if (!check.allowed) {
      return jsonError(
        c,
        429,
        'RATE_LIMITED',
        `尝试次数过多，请 ${Math.ceil(check.retryAfterSec / 60)} 分钟后再试`,
        { retryAfterSec: check.retryAfterSec }
      );
    }

    const body = await c.req.json().catch(() => null);
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(c, 400, 'VALIDATION_ERROR', parsed.error.issues[0]?.message ?? '参数校验失败');
    }

    const user = dbCtx.sqlite
      .prepare('SELECT id, username, password_hash FROM users WHERE username = ? LIMIT 1')
      .get(parsed.data.username) as
      | { id: number; username: string; password_hash: string }
      | undefined;

    if (!user || !(await verifyPassword(parsed.data.password, user.password_hash))) {
      rateLimiter.recordFailure(ip);
      return jsonError(c, 401, 'INVALID_CREDENTIALS', '用户名或密码错误');
    }

    rateLimiter.reset(ip);

    const now = new Date().toISOString();
    const { raw, hash } = generateSessionToken();
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
    dbCtx.sqlite
      .prepare(
        'INSERT INTO sessions (id, user_id, user_agent, expires_at, created_at) VALUES (?, ?, ?, ?, ?)'
      )
      .run(hash, user.id, c.req.header('user-agent') ?? null, expiresAt, now);

    setCookie(c, SESSION_COOKIE_NAME, raw, {
      httpOnly: true,
      sameSite: 'Lax',
      secure: config.cookieSecure,
      path: '/',
      maxAge: Math.floor(SESSION_TTL_MS / 1000),
    });

    return c.json({ ok: true, user: { id: user.id, username: user.username } });
  });

  router.post('/auth/logout', requireAuth(dbCtx, 'read'), (c) => {
    const auth = c.get('auth');
    if (auth?.sessionId) {
      dbCtx.sqlite.prepare('DELETE FROM sessions WHERE id = ?').run(auth.sessionId);
    }
    deleteCookie(c, SESSION_COOKIE_NAME, { path: '/' });
    return c.json({ ok: true });
  });

  router.post('/auth/password', requireAuth(dbCtx, 'admin', true), async (c) => {
    const auth = c.get('auth')!;
    const body = await c.req.json().catch(() => null);
    const parsed = changePasswordSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(c, 400, 'VALIDATION_ERROR', parsed.error.issues[0]?.message ?? '参数校验失败');
    }

    const user = dbCtx.sqlite
      .prepare('SELECT id, password_hash FROM users WHERE id = ? LIMIT 1')
      .get(auth.userId) as { id: number; password_hash: string } | undefined;

    if (!user || !(await verifyPassword(parsed.data.currentPassword, user.password_hash))) {
      return jsonError(c, 400, 'INVALID_PASSWORD', '当前密码不正确');
    }

    const newHash = await hashPassword(parsed.data.newPassword);
    const now = new Date().toISOString();
    dbCtx.sqlite
      .prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?')
      .run(newHash, now, user.id);

    // Revoke other sessions on password change
    if (auth.sessionId) {
      dbCtx.sqlite
        .prepare('DELETE FROM sessions WHERE user_id = ? AND id != ?')
        .run(user.id, auth.sessionId);
    }

    return c.json({ ok: true });
  });

  router.get('/auth/sessions', requireAuth(dbCtx, 'admin', true), (c) => {
    const auth = c.get('auth')!;
    const now = new Date().toISOString();
    const rows = dbCtx.sqlite
      .prepare(
        `SELECT id, user_agent, expires_at, created_at
         FROM sessions
         WHERE user_id = ? AND expires_at > ?
         ORDER BY created_at DESC`
      )
      .all(auth.userId, now) as Array<{
      id: string;
      user_agent: string | null;
      expires_at: string;
      created_at: string;
    }>;

    const items: SessionDTO[] = rows.map((r) => ({
      id: r.id.slice(0, 12),
      userAgent: r.user_agent,
      isCurrent: r.id === auth.sessionId,
      expiresAt: r.expires_at,
      createdAt: r.created_at,
    }));
    return c.json({ items });
  });

  router.post('/auth/sessions/revoke-others', requireAuth(dbCtx, 'admin', true), (c) => {
    const auth = c.get('auth')!;
    const info = dbCtx.sqlite
      .prepare('DELETE FROM sessions WHERE user_id = ? AND id != ?')
      .run(auth.userId, auth.sessionId ?? '');
    return c.json({ ok: true, revokedCount: info.changes });
  });

  // API Token endpoints
  router.get('/tokens', requireAuth(dbCtx, 'admin'), (c) => {
    const rows = dbCtx.sqlite
      .prepare(
        `SELECT id, name, token_prefix, scope, last_used_at, revoked_at, created_at
         FROM api_tokens
         ORDER BY created_at DESC`
      )
      .all() as Array<{
      id: string;
      name: string;
      token_prefix: string;
      scope: ApiTokenDTO['scope'];
      last_used_at: string | null;
      revoked_at: string | null;
      created_at: string;
    }>;

    const items: ApiTokenDTO[] = rows.map((r) => ({
      id: r.id,
      name: r.name,
      tokenPrefix: r.token_prefix,
      scope: r.scope,
      lastUsedAt: r.last_used_at,
      revokedAt: r.revoked_at,
      createdAt: r.created_at,
    }));
    return c.json({ items });
  });

  router.post('/tokens', requireAuth(dbCtx, 'admin'), async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = createTokenSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(c, 400, 'VALIDATION_ERROR', parsed.error.issues[0]?.message ?? '参数校验失败');
    }

    const id = crypto.randomUUID();
    const { raw, prefix, hash } = generateApiToken();
    const now = new Date().toISOString();

    dbCtx.sqlite
      .prepare(
        `INSERT INTO api_tokens (id, name, token_prefix, token_hash, scope, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(id, parsed.data.name, prefix, hash, parsed.data.scope, now);

    const token: ApiTokenDTO = {
      id,
      name: parsed.data.name,
      tokenPrefix: prefix,
      scope: parsed.data.scope,
      lastUsedAt: null,
      revokedAt: null,
      createdAt: now,
    };

    return c.json({ token, plainToken: raw }, 201);
  });

  router.delete('/tokens/:id', requireAuth(dbCtx, 'admin'), (c) => {
    const id = c.req.param('id');
    const now = new Date().toISOString();
    const info = dbCtx.sqlite
      .prepare('UPDATE api_tokens SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL')
      .run(now, id);

    if (info.changes === 0) {
      return jsonError(c, 404, 'NOT_FOUND', 'Token 不存在或已被吊销');
    }
    return c.json({ ok: true });
  });

  return router;
}
