import type { Context, MiddlewareHandler } from 'hono';
import { getCookie } from 'hono/cookie';
import type { TokenScope } from '@sandox-memo/shared';
import type { DbContext } from '../db/client.js';
import { sha256Hex } from './crypto.js';

export const SESSION_COOKIE_NAME = 'smemo_session';
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

export interface AuthPrincipal {
  type: 'session' | 'token';
  userId: number;
  username: string;
  scope: TokenScope;
  sessionId?: string;
  tokenId?: string;
}

export interface AppEnv {
  Variables: {
    auth?: AuthPrincipal;
  };
}

const SCOPE_RANK: Record<TokenScope, number> = {
  read: 1,
  write: 2,
  admin: 3,
};

export function hasScope(actual: TokenScope, required: TokenScope): boolean {
  return SCOPE_RANK[actual] >= SCOPE_RANK[required];
}

export function jsonError(
  c: Context,
  status: 400 | 401 | 403 | 404 | 409 | 413 | 429 | 500 | 503,
  code: string,
  message: string,
  details?: Record<string, unknown>
) {
  return c.json(
    {
      error: {
        code,
        message,
        ...(details ? { details } : {}),
      },
    },
    status
  );
}

export function resolveAuth(c: Context, dbCtx: DbContext): AuthPrincipal | null {
  const authHeader = c.req.header('Authorization');
  if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
    const rawToken = authHeader.slice(7).trim();
    if (!rawToken) return null;
    const tokenHash = sha256Hex(rawToken);
    const tokenRow = dbCtx.sqlite
      .prepare(
        'SELECT id, scope, revoked_at FROM api_tokens WHERE token_hash = ? LIMIT 1'
      )
      .get(tokenHash) as { id: string; scope: TokenScope; revoked_at: string | null } | undefined;

    if (!tokenRow || tokenRow.revoked_at) {
      return null;
    }

    const adminUser = dbCtx.sqlite
      .prepare('SELECT id, username FROM users ORDER BY id ASC LIMIT 1')
      .get() as { id: number; username: string } | undefined;

    if (!adminUser) return null;

    const now = new Date().toISOString();
    dbCtx.sqlite
      .prepare('UPDATE api_tokens SET last_used_at = ? WHERE id = ?')
      .run(now, tokenRow.id);

    return {
      type: 'token',
      userId: adminUser.id,
      username: adminUser.username,
      scope: tokenRow.scope,
      tokenId: tokenRow.id,
    };
  }

  const rawSession = getCookie(c, SESSION_COOKIE_NAME);
  if (!rawSession) return null;

  const sessionHash = sha256Hex(rawSession);
  const now = new Date();
  const row = dbCtx.sqlite
    .prepare(
      `SELECT s.id, s.user_id, s.expires_at, u.username
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.id = ? LIMIT 1`
    )
    .get(sessionHash) as
    | { id: string; user_id: number; expires_at: string; username: string }
    | undefined;

  if (!row) return null;

  if (new Date(row.expires_at).getTime() <= now.getTime()) {
    dbCtx.sqlite.prepare('DELETE FROM sessions WHERE id = ?').run(row.id);
    return null;
  }

  // Sliding renewal if less than 15 days left
  const remainingMs = new Date(row.expires_at).getTime() - now.getTime();
  if (remainingMs < SESSION_TTL_MS / 2) {
    const nextExpiry = new Date(now.getTime() + SESSION_TTL_MS).toISOString();
    dbCtx.sqlite
      .prepare('UPDATE sessions SET expires_at = ? WHERE id = ?')
      .run(nextExpiry, row.id);
  }

  return {
    type: 'session',
    userId: row.user_id,
    username: row.username,
    scope: 'admin',
    sessionId: row.id,
  };
}

export function requireAuth(
  dbCtx: DbContext,
  requiredScope: TokenScope = 'read',
  sessionOnly = false
): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const principal = resolveAuth(c, dbCtx);
    if (!principal) {
      return jsonError(c, 401, 'UNAUTHORIZED', 'Authentication required or session expired');
    }
    if (sessionOnly && principal.type !== 'session') {
      return jsonError(c, 403, 'FORBIDDEN', 'This endpoint requires an active browser session');
    }
    if (!hasScope(principal.scope, requiredScope)) {
      return jsonError(
        c,
        403,
        'INSUFFICIENT_SCOPE',
        `Requires '${requiredScope}' permission`
      );
    }
    c.set('auth', principal);
    await next();
  };
}

/**
 * Simple in-memory rate limiter for login attempts: max 10 tries per 15 minutes per IP.
 */
export class LoginRateLimiter {
  private readonly attempts = new Map<string, number[]>();
  private readonly windowMs: number;
  private readonly maxAttempts: number;

  constructor(maxAttempts = 10, windowMs = 15 * 60 * 1000) {
    this.maxAttempts = maxAttempts;
    this.windowMs = windowMs;
  }

  check(key: string): { allowed: boolean; retryAfterSec: number } {
    const now = Date.now();
    const list = (this.attempts.get(key) ?? []).filter((ts) => now - ts < this.windowMs);
    if (list.length >= this.maxAttempts) {
      const oldest = list[0] ?? now;
      const retryAfterSec = Math.max(1, Math.ceil((this.windowMs - (now - oldest)) / 1000));
      this.attempts.set(key, list);
      return { allowed: false, retryAfterSec };
    }
    this.attempts.set(key, list);
    return { allowed: true, retryAfterSec: 0 };
  }

  recordFailure(key: string): void {
    const now = Date.now();
    const list = (this.attempts.get(key) ?? []).filter((ts) => now - ts < this.windowMs);
    list.push(now);
    this.attempts.set(key, list);
  }

  reset(key: string): void {
    this.attempts.delete(key);
  }
}
