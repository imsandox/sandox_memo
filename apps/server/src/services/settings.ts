import type { AppSettingsDTO } from '@sandox-memo/shared';
import type { ServerConfig } from '../config.js';
import type { DbContext } from '../db/client.js';

export function getAppSettings(dbCtx: DbContext, config: ServerConfig): AppSettingsDTO {
  const defaults: AppSettingsDTO = {
    siteName: 'Sandox Memo',
    mapTileProvider: config.mapTileProvider,
    geocoderProvider: config.geocoderProvider,
    backupCron: process.env.BACKUP_CRON ?? '0 3 * * *',
    backupRetentionDays: Number(process.env.BACKUP_RETENTION_DAYS ?? 14),
    defaultView: 'timeline',
  };

  const rows = dbCtx.sqlite
    .prepare('SELECT key, value_json FROM app_settings')
    .all() as Array<{ key: string; value_json: string }>;

  const map = new Map<string, unknown>();
  for (const row of rows) {
    try {
      map.set(row.key, JSON.parse(row.value_json));
    } catch {
      // ignore invalid json
    }
  }

  return {
    siteName: typeof map.get('siteName') === 'string' ? (map.get('siteName') as string) : defaults.siteName,
    mapTileProvider:
      map.get('mapTileProvider') === 'amap' ||
      map.get('mapTileProvider') === 'carto' ||
      map.get('mapTileProvider') === 'osm'
        ? (map.get('mapTileProvider') as AppSettingsDTO['mapTileProvider'])
        : defaults.mapTileProvider,
    geocoderProvider:
      map.get('geocoderProvider') === 'amap' || map.get('geocoderProvider') === 'nominatim'
        ? (map.get('geocoderProvider') as AppSettingsDTO['geocoderProvider'])
        : defaults.geocoderProvider,
    backupCron:
      typeof map.get('backupCron') === 'string' ? (map.get('backupCron') as string) : defaults.backupCron,
    backupRetentionDays:
      typeof map.get('backupRetentionDays') === 'number'
        ? (map.get('backupRetentionDays') as number)
        : defaults.backupRetentionDays,
    defaultView:
      map.get('defaultView') === 'timeline' ||
      map.get('defaultView') === 'map' ||
      map.get('defaultView') === 'gallery'
        ? (map.get('defaultView') as AppSettingsDTO['defaultView'])
        : defaults.defaultView,
  };
}

export function updateAppSettings(
  dbCtx: DbContext,
  config: ServerConfig,
  patch: Partial<AppSettingsDTO>
): AppSettingsDTO {
  const now = new Date().toISOString();
  const stmt = dbCtx.sqlite.prepare(
    `INSERT INTO app_settings (key, value_json, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
  );

  const tx = dbCtx.sqlite.transaction(() => {
    for (const [key, value] of Object.entries(patch)) {
      if (value !== undefined) {
        stmt.run(key, JSON.stringify(value), now);
      }
    }
  });
  tx();

  return getAppSettings(dbCtx, config);
}
