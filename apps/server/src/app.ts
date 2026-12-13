import fs from 'node:fs';
import path from 'node:path';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import type { ServerConfig } from './config.js';
import type { DbContext } from './db/client.js';
import { jsonError, type AppEnv } from './auth/middleware.js';
import { createAuthRoutes } from './routes/auth.js';
import { createEntryRoutes } from './routes/entries.js';
import { createMediaRoutes } from './routes/media.js';
import { createTagRoutes } from './routes/tags.js';
import { createMapRoutes } from './routes/map.js';
import { createStatsRoutes } from './routes/stats.js';
import { createSettingsRoutes } from './routes/settings.js';
import { createBackupRoutes } from './routes/backups.js';
import { isMaintenanceLocked } from './services/backups.js';
import { renderSkillMarkdown } from './services/skillDoc.js';

const MIME_BY_EXT: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
};

export function createApp(dbCtx: DbContext, config: ServerConfig): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  if (config.nodeEnv !== 'production') {
    app.use(
      '/api/*',
      cors({
        origin: (origin) => origin || '*',
        credentials: true,
      })
    );
  }

  // Healthcheck (public)
  app.get('/api/v1/health', (c) => {
    try {
      dbCtx.sqlite.prepare('SELECT 1').get();
      return c.json({
        status: 'ok',
        version: '0.1.0',
        timestamp: new Date().toISOString(),
      });
    } catch {
      return jsonError(c, 500, 'DB_UNAVAILABLE', 'Database health check failed');
    }
  });

  // Public Agent Skill manifest (SKILL.md) for direct installation by AI Agents
  const serveSkillDoc = (c: {
    req: {
      url: string;
      header: (name: string) => string | undefined;
      query: (name: string) => string | undefined;
    };
    body: (data: string, status?: 200, headers?: Record<string, string>) => Response;
  }) => {
    const forwardedProto = c.req.header('x-forwarded-proto')?.split(',')[0]?.trim();
    const forwardedHost = c.req.header('x-forwarded-host')?.split(',')[0]?.trim();
    const urlObj = new URL(c.req.url);
    const proto = forwardedProto || urlObj.protocol.replace(/:$/, '') || 'http';
    const host = forwardedHost || c.req.header('host') || urlObj.host;
    const baseUrl = `${proto}://${host}`;
    const markdown = renderSkillMarkdown(baseUrl);
    const isDownload = c.req.query('download') === '1' || c.req.query('download') === 'true';
    return c.body(markdown, 200, {
      'Content-Type': 'text/markdown; charset=utf-8',
      'Content-Disposition': `${isDownload ? 'attachment' : 'inline'}; filename="SKILL.md"`,
      'Cache-Control': 'no-cache',
    });
  };
  app.get('/api/v1/skill', serveSkillDoc);
  app.get('/api/v1/skill/SKILL.md', serveSkillDoc);

  // Maintenance lock middleware (reject concurrent writes during restore)
  app.use('/api/v1/*', async (c, next) => {
    if (isMaintenanceLocked() && c.req.method !== 'GET' && !c.req.path.endsWith('/backups/restore')) {
      return jsonError(c, 503, 'MAINTENANCE_LOCKED', '系统正在执行安全恢复，请稍后再试');
    }
    await next();
  });

  // Mount API v1 routes
  app.route('/api/v1', createAuthRoutes(dbCtx, config));
  app.route('/api/v1', createEntryRoutes(dbCtx, config));
  app.route('/api/v1', createMediaRoutes(dbCtx, config));
  app.route('/api/v1', createTagRoutes(dbCtx));
  app.route('/api/v1', createMapRoutes(dbCtx, config));
  app.route('/api/v1', createStatsRoutes(dbCtx));
  app.route('/api/v1', createSettingsRoutes(dbCtx, config));
  app.route('/api/v1', createBackupRoutes(dbCtx, config));

  // Unmatched API route -> JSON 404
  app.all('/api/*', (c) => {
    return jsonError(c, 404, 'NOT_FOUND', `API endpoint ${c.req.method} ${c.req.path} not found`);
  });

  // Serve built frontend static files + SPA fallback
  const distDir = path.resolve(config.webDistDir);
  app.get('*', (c) => {
    if (!fs.existsSync(distDir)) {
      return c.text('Sandox Memo API is running. Build apps/web to serve the UI.', 200);
    }

    const reqPath = c.req.path === '/' ? '/index.html' : c.req.path;
    const candidate = path.resolve(distDir, `.${reqPath}`);
    if (
      candidate.startsWith(distDir) &&
      fs.existsSync(candidate) &&
      fs.statSync(candidate).isFile()
    ) {
      const ext = path.extname(candidate).toLowerCase();
      const mime = MIME_BY_EXT[ext] ?? 'application/octet-stream';
      const content = fs.readFileSync(candidate);
      const isHashedAsset = reqPath.startsWith('/assets/');
      return c.body(content, 200, {
        'Content-Type': mime,
        'Cache-Control': isHashedAsset
          ? 'public, max-age=31536000, immutable'
          : 'no-cache',
      });
    }

    const indexPath = path.join(distDir, 'index.html');
    if (fs.existsSync(indexPath)) {
      return c.body(fs.readFileSync(indexPath), 200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-cache',
      });
    }

    return c.text('Not Found', 404);
  });

  app.onError((err, c) => {
    console.error('[server error]', err);
    return jsonError(c, 500, 'INTERNAL_ERROR', '服务器内部错误');
  });

  return app;
}
