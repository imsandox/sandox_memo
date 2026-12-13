import path from 'node:path';
import type { GeocoderProvider, MapTileProvider } from '@sandox-memo/shared';

export interface ServerConfig {
  nodeEnv: string;
  port: number;
  dataDir: string;
  dbPath: string;
  assetsDir: string;
  thumbsDir: string;
  backupsDir: string;
  webDistDir: string;
  maxUploadMb: number;
  geocoderProvider: GeocoderProvider;
  amapApiKey: string | null;
  mapTileProvider: MapTileProvider;
  initialAdminUser: string | null;
  initialAdminPassword: string | null;
  cookieSecure: boolean;
}

export function loadConfig(overrides: Partial<ServerConfig> = {}): ServerConfig {
  const dataDir = path.resolve(overrides.dataDir ?? process.env.DATA_DIR ?? './local-data');
  const nodeEnv = overrides.nodeEnv ?? process.env.NODE_ENV ?? 'development';
  const rawGeocoder = (process.env.GEOCODER_PROVIDER ?? 'nominatim').toLowerCase();
  const geocoderProvider: GeocoderProvider = rawGeocoder === 'amap' ? 'amap' : 'nominatim';
  const rawTile = (process.env.MAP_TILE_PROVIDER ?? 'amap').toLowerCase();
  const mapTileProvider: MapTileProvider =
    rawTile === 'carto' || rawTile === 'osm' ? rawTile : 'amap';

  return {
    nodeEnv,
    port: overrides.port ?? Number(process.env.PORT ?? 3000),
    dataDir,
    dbPath: overrides.dbPath ?? path.join(dataDir, 'db', 'memo.sqlite'),
    assetsDir: overrides.assetsDir ?? path.join(dataDir, 'assets'),
    thumbsDir: overrides.thumbsDir ?? path.join(dataDir, 'thumbs'),
    backupsDir: overrides.backupsDir ?? path.join(dataDir, 'backups'),
    webDistDir:
      overrides.webDistDir ??
      path.resolve(process.env.WEB_DIST_DIR ?? path.join(process.cwd(), 'apps', 'web', 'dist')),
    maxUploadMb: overrides.maxUploadMb ?? Number(process.env.MAX_UPLOAD_MB ?? 20),
    geocoderProvider: overrides.geocoderProvider ?? geocoderProvider,
    amapApiKey: overrides.amapApiKey ?? (process.env.AMAP_API_KEY?.trim() || null),
    mapTileProvider: overrides.mapTileProvider ?? mapTileProvider,
    initialAdminUser: process.env.INITIAL_ADMIN_USER?.trim() || null,
    initialAdminPassword: process.env.INITIAL_ADMIN_PASSWORD || null,
    cookieSecure:
      overrides.cookieSecure ??
      (process.env.COOKIE_SECURE === 'true'
        ? true
        : process.env.COOKIE_SECURE === 'false'
          ? false
          : false),
  };
}
