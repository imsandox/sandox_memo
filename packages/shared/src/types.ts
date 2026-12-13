export type EntrySource =
  | 'web'
  | 'cli'
  | 'app'
  | 'import_dayone'
  | 'import_obsidian_monthly'
  | 'import_obsidian_daily';

export type GeocodeStatus = 'none' | 'resolved' | 'manual' | 'ambiguous' | 'failed';

export type TokenScope = 'read' | 'write' | 'admin';

export type MapTileProvider = 'amap' | 'carto' | 'osm';

export type GeocoderProvider = 'amap' | 'nominatim';

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: Record<string, unknown>;
  };
}

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  hasMore: boolean;
  nextCursor: string | null;
}

export interface TagDTO {
  id: number;
  name: string;
  color: string | null;
  icon: string | null;
  isPinned: boolean;
  entryCount?: number;
  createdAt: string;
}

export interface MediaDTO {
  id: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  takenAt: string | null;
  caption?: string | null;
  displayWidth?: number | null;
  sortOrder?: number;
  url: string;
  thumbUrl: string;
  createdAt: string;
}

export interface GalleryMediaItemDTO extends MediaDTO {
  entryId: string;
  entryDate: string;
  entryTime: string | null;
  entryExcerpt: string;
  city: string | null;
  location: string | null;
  tags: string[];
}

export interface LegacyMeta {
  sourceFile?: string;
  blockId?: string;
  wikilinks?: Array<{ raw: string; target: string; alias?: string; resolvedEntryId?: string }>;
  [key: string]: unknown;
}

export interface EntryDTO {
  id: string;
  entryDate: string;
  entryMonthDay: string;
  entryTime: string | null;
  title: string | null;
  contentMd: string;
  contentPlain: string;
  weather: string | null;
  location: string | null;
  placeName: string | null;
  country: string | null;
  province: string | null;
  city: string | null;
  district: string | null;
  latitude: number | null;
  longitude: number | null;
  geocodeStatus: GeocodeStatus;
  source: EntrySource;
  legacyMeta: LegacyMeta | null;
  pinned: boolean;
  sortOrder: number;
  tags: TagDTO[];
  media: MediaDTO[];
  snippet?: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface EntryDetailDTO extends EntryDTO {
  prevDate: string | null;
  nextDate: string | null;
}

export interface MapPointDTO {
  id: string;
  entryDate: string;
  entryTime: string | null;
  title: string | null;
  excerpt: string;
  location: string | null;
  placeName: string | null;
  province: string | null;
  city: string | null;
  district: string | null;
  latitude: number;
  longitude: number;
  thumbMediaId: string | null;
  mediaCount: number;
  tags: string[];
}

export interface GeocodeCandidateDTO {
  provider: 'amap' | 'nominatim' | 'alias';
  placeName: string | null;
  formattedAddress: string | null;
  country: string | null;
  province: string | null;
  city: string | null;
  district: string | null;
  latitude: number;
  longitude: number;
  confidence?: number;
}

export interface SavedPlaceDTO {
  id: number;
  alias: string;
  keywords: string[];
  placeName: string | null;
  location: string | null;
  country: string | null;
  province: string | null;
  city: string | null;
  district: string | null;
  latitude: number;
  longitude: number;
  createdAt: string;
  updatedAt: string;
}

export interface OnThisDayGroupDTO {
  year: number;
  yearsAgo: number;
  entries: EntryDTO[];
}

export interface OnThisDayResponseDTO {
  monthDay: string;
  windowDays: number;
  totalEntries: number;
  groups: OnThisDayGroupDTO[];
}

export interface StatsOverviewDTO {
  totalDays: number;
  totalEntries: number;
  totalWords: number;
  totalMedia: number;
  yearSpan: number;
  firstDate: string | null;
  lastDate: string | null;
  yearlyStats: Array<{
    year: number;
    days: number;
    entries: number;
    media: number;
    words: number;
  }>;
  topTags: Array<{
    id: number;
    name: string;
    color: string | null;
    count: number;
    percentage: number;
  }>;
  topCities: Array<{
    city: string;
    province: string | null;
    count: number;
    days: number;
  }>;
  geocodedCount: number;
  missingGeocodeCount: number;
}

export interface HeatmapDayDTO {
  date: string;
  count: number;
  words: number;
  mediaCount: number;
}

export interface HeatmapResponseDTO {
  year: number;
  availableYears: number[];
  totalDays: number;
  totalEntries: number;
  days: HeatmapDayDTO[];
}

export interface CalendarStatsDTO {
  years: Array<{
    year: number;
    count: number;
    months: Array<{
      month: number; // 1-12
      yearMonth: string; // YYYY-MM
      count: number;
    }>;
  }>;
  days: Record<string, { count: number; hasGeo: boolean; hasMedia: boolean }>;
}

export interface AuthStatusDTO {
  initialized: boolean;
  authenticated: boolean;
  user: {
    id: number;
    username: string;
  } | null;
  mapTileProvider: MapTileProvider;
  siteName: string;
}

export interface SessionDTO {
  id: string;
  userAgent: string | null;
  isCurrent: boolean;
  expiresAt: string;
  createdAt: string;
}

export interface ApiTokenDTO {
  id: string;
  name: string;
  tokenPrefix: string;
  scope: TokenScope;
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export interface AppSettingsDTO {
  siteName: string;
  mapTileProvider: MapTileProvider;
  geocoderProvider: GeocoderProvider;
  backupCron: string;
  backupRetentionDays: number;
  defaultView: 'timeline' | 'map' | 'gallery';
}

export interface MediaStatsDTO {
  totalMedia: number;
  totalBytes: number;
  orphanCount: number;
  orphanBytes: number;
  missingThumbCount: number;
}

export interface BackfillGeocodeResultDTO {
  processed: number;
  resolved: number;
  failed: number;
  remaining: number;
  items: Array<{
    entryId: string;
    entryDate: string;
    location: string;
    status: GeocodeStatus;
    city: string | null;
    placeName: string | null;
  }>;
}

export interface MissingGeoEntryDTO {
  id: string;
  entryDate: string;
  location: string;
  city: string | null;
  geocodeStatus: GeocodeStatus;
  excerpt: string;
}

export type BackupKind = 'manual' | 'scheduled' | 'pre_restore';

export interface BackupDTO {
  id: string;
  filename: string;
  kind: BackupKind;
  sizeBytes: number | null;
  sha256: string | null;
  entryCount: number | null;
  mediaCount: number | null;
  status: 'ready' | 'failed';
  note: string | null;
  createdAt: string;
}

export interface BackupVerifyPreviewDTO {
  restoreToken: string;
  expiresAt: string;
  manifest: {
    formatVersion: number;
    appVersion: string;
    createdAt: string;
    entryCount: number;
    mediaCount: number;
    fileCount: number;
  };
  currentStats: {
    entryCount: number;
    mediaCount: number;
  };
}
