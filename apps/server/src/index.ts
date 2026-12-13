import { serve } from '@hono/node-server';
import { loadConfig } from './config.js';
import { bootstrapInitialAdmin, ensureDataDirectories, openDatabase } from './db/client.js';
import { createApp } from './app.js';
import { startBackupScheduler } from './services/backups.js';

async function main() {
  const config = loadConfig();
  ensureDataDirectories(config.dataDir);
  const dbCtx = openDatabase(config.dbPath);
  await bootstrapInitialAdmin(dbCtx, config);

  const app = createApp(dbCtx, config);
  const stopScheduler = startBackupScheduler(dbCtx, config);

  const server = serve(
    {
      fetch: app.fetch,
      port: config.port,
    },
    (info) => {
      console.log(
        `[sandox-memo] Server listening on http://127.0.0.1:${info.port} (data: ${config.dataDir}, fts: ${dbCtx.ftsTokenizer})`
      );
    }
  );

  const shutdown = () => {
    stopScheduler();
    server.close(() => {
      dbCtx.sqlite.close();
      process.exit(0);
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('[sandox-memo] Failed to start server:', err);
  process.exit(1);
});
