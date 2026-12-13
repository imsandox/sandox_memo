import type { EntrySource, LegacyMeta } from '@sandox-memo/shared';

export interface ParsedImage {
  url: string;
  alt: string;
  displayWidth: number | null;
}

export interface ParsedEntry {
  clientId: string;
  entryDate: string; // YYYY-MM-DD
  entryMonthDay: string; // MM-DD
  entryTime: string | null; // HH:MM
  title: string | null;
  contentMd: string;
  contentPlain: string;
  weather: string | null;
  location: string | null;
  country: string | null;
  province: string | null;
  city: string | null;
  source: EntrySource;
  sortOrder: number;
  tags: string[];
  images: ParsedImage[];
  legacyMeta: LegacyMeta;
}

export interface FileParseResult {
  filePath: string;
  relativePath: string;
  rule: 'dayone' | 'monthly' | 'daily' | 'covid' | 'skipped';
  skipReason?: string;
  entries: ParsedEntry[];
  multiEntryPhotoDates: string[];
  warnings: string[];
}

export interface ImportReport {
  startedAt: string;
  finishedAt: string;
  sourceDir: string;
  dataDir: string;
  dryRun: boolean;
  filesScanned: number;
  filesByRule: Record<'dayone' | 'monthly' | 'daily' | 'covid' | 'skipped', number>;
  skippedFiles: Array<{ file: string; reason: string }>;
  totalDays: number;
  totalEntries: number;
  entriesInserted: number;
  entriesUpdated: number;
  tagDistribution: Record<string, number>;
  multiEntryPhotoDates: string[];
  media: {
    totalReferences: number;
    uniqueUrls: number;
    downloaded: number;
    reused: number;
    skipped: number;
    failed: Array<{ url: string; error: string }>;
  };
  geocoding: {
    enabled: boolean;
    totalWithLocation: number;
    uniqueLocations: number;
    resolved: number;
    cached: number;
    failed: Array<{ location: string }>;
  };
  blockReferencesResolved: number;
  warnings: string[];
}
