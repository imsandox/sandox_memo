import fs from 'node:fs';
import path from 'node:path';
import { ulid } from 'ulid';
import {
  ensureDataDirectories,
  geocodeLocation,
  loadConfig,
  openDatabase,
} from '@sandox-memo/server/internal';
import { normalizeLocationQuery, type GeocoderProvider } from '@sandox-memo/shared';
import { parseObsidianFile } from './parser.js';
import { downloadAndStoreMedia, runWithConcurrency } from './media.js';
import type { FileParseResult, ImportReport, ParsedEntry } from './types.js';

export interface ImportOptions {
  sourceDir: string;
  dataDir: string;
  concurrency: number;
  retries: number;
  geocode: boolean;
  geocoder: GeocoderProvider;
  amapApiKey?: string;
  dryRun: boolean;
  skipMediaDownload: boolean;
  reportPath?: string;
}

const IGNORED_DIRS = new Set(['.git', '.agents', '.obsidian', 'node_modules']);

export function collectMarkdownFiles(rootDir: string): string[] {
  const results: string[] = [];

  function walk(dir: string) {
    const items = fs.readdirSync(dir, { withFileTypes: true });
    for (const item of items) {
      if (item.isDirectory()) {
        if (IGNORED_DIRS.has(item.name)) continue;
        walk(path.join(dir, item.name));
      } else if (item.isFile() && item.name.toLowerCase().endsWith('.md')) {
        results.push(path.join(dir, item.name));
      }
    }
  }

  walk(rootDir);
  results.sort((a, b) => a.localeCompare(b));
  return results;
}

export async function runImport(options: ImportOptions): Promise<ImportReport> {
  const startedAt = new Date().toISOString();
  const sourceDir = path.resolve(options.sourceDir);
  const dataDir = path.resolve(options.dataDir);

  if (!fs.existsSync(sourceDir)) {
    throw new Error(`Source directory does not exist: ${sourceDir}`);
  }

  const mdFiles = collectMarkdownFiles(sourceDir);
  const parsedFiles: FileParseResult[] = [];

  for (const filePath of mdFiles) {
    const relativePath = path.relative(sourceDir, filePath).replace(/\\/g, '/');
    const rawContent = fs.readFileSync(filePath, 'utf8');
    parsedFiles.push(parseObsidianFile(filePath, relativePath, rawContent));
  }

  const filesByRule: ImportReport['filesByRule'] = {
    dayone: 0,
    monthly: 0,
    daily: 0,
    covid: 0,
    skipped: 0,
  };
  const skippedFiles: ImportReport['skippedFiles'] = [];
  const allEntries: ParsedEntry[] = [];
  const multiEntryPhotoDates: string[] = [];
  const warnings: string[] = [];
  const tagDistribution: Record<string, number> = {};
  const uniqueDays = new Set<string>();

  for (const pf of parsedFiles) {
    filesByRule[pf.rule]++;
    if (pf.rule === 'skipped') {
      skippedFiles.push({ file: pf.relativePath, reason: pf.skipReason ?? 'skipped' });
    }
    multiEntryPhotoDates.push(...pf.multiEntryPhotoDates);
    warnings.push(...pf.warnings);
    for (const entry of pf.entries) {
      allEntries.push(entry);
      uniqueDays.add(entry.entryDate);
      for (const tag of entry.tags) {
        tagDistribution[tag] = (tagDistribution[tag] ?? 0) + 1;
      }
    }
  }

  // Count media references & unique URLs
  const uniqueUrlMap = new Map<string, string>(); // url -> earliest entryDate
  let totalImageRefs = 0;
  for (const entry of allEntries) {
    for (const img of entry.images) {
      totalImageRefs++;
      if (!uniqueUrlMap.has(img.url)) {
        uniqueUrlMap.set(img.url, entry.entryDate);
      }
    }
  }

  // Count unique locations
  const uniqueLocations = new Map<string, string>(); // normalized -> raw
  let totalWithLocation = 0;
  for (const entry of allEntries) {
    if (entry.location && entry.location.trim()) {
      totalWithLocation++;
      const norm = normalizeLocationQuery(entry.location);
      if (!uniqueLocations.has(norm)) {
        uniqueLocations.set(norm, entry.location);
      }
    }
  }

  const report: ImportReport = {
    startedAt,
    finishedAt: startedAt,
    sourceDir,
    dataDir,
    dryRun: options.dryRun,
    filesScanned: mdFiles.length,
    filesByRule,
    skippedFiles,
    totalDays: uniqueDays.size,
    totalEntries: allEntries.length,
    entriesInserted: 0,
    entriesUpdated: 0,
    tagDistribution,
    multiEntryPhotoDates,
    media: {
      totalReferences: totalImageRefs,
      uniqueUrls: uniqueUrlMap.size,
      downloaded: 0,
      reused: 0,
      skipped: options.dryRun || options.skipMediaDownload ? uniqueUrlMap.size : 0,
      failed: [],
    },
    geocoding: {
      enabled: options.geocode,
      totalWithLocation,
      uniqueLocations: uniqueLocations.size,
      resolved: 0,
      cached: 0,
      failed: [],
    },
    blockReferencesResolved: 0,
    warnings,
  };

  if (options.dryRun) {
    report.finishedAt = new Date().toISOString();
    if (options.reportPath) {
      fs.mkdirSync(path.dirname(options.reportPath), { recursive: true });
      fs.writeFileSync(options.reportPath, JSON.stringify(report, null, 2), 'utf8');
    }
    return report;
  }

  // Real write mode
  ensureDataDirectories(dataDir);
  const config = loadConfig({
    dataDir,
    geocoderProvider: options.geocoder,
    amapApiKey: options.amapApiKey ?? process.env.AMAP_API_KEY ?? null,
  });
  const dbCtx = openDatabase(config.dbPath);

  try {
    const now = new Date().toISOString();

    // 1. Download/localize media (unless skipped)
    const urlToMediaId = new Map<string, string>();
    if (!options.skipMediaDownload && uniqueUrlMap.size > 0) {
      const urlList = Array.from(uniqueUrlMap.entries());
      await runWithConcurrency(urlList, options.concurrency, async ([url, entryDate]) => {
        try {
          const res = await downloadAndStoreMedia({
            dbCtx,
            assetsDir: config.assetsDir,
            thumbsDir: config.thumbsDir,
            url,
            entryDate,
            retries: options.retries,
          });
          urlToMediaId.set(url, res.mediaId);
          if (res.reused) {
            report.media.reused++;
          } else {
            report.media.downloaded++;
          }
        } catch (err) {
          report.media.failed.push({
            url,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      });
    }

    // 2. Batch geocode unique locations if enabled
    const geocodeMap = new Map<
      string,
      {
        placeName: string | null;
        country: string | null;
        province: string | null;
        city: string | null;
        district: string | null;
        latitude: number;
        longitude: number;
      }
    >();

    if (options.geocode && uniqueLocations.size > 0) {
      const locEntries = Array.from(uniqueLocations.entries());
      // Keep below AMap free-tier 3 QPS (~2.5 QPS) and Nominatim 1 QPS
      const geoConcurrency = 1;
      await runWithConcurrency(locEntries, geoConcurrency, async ([norm, raw]) => {
        const res = await geocodeLocation(dbCtx, config, raw, {
          provider: options.geocoder,
        });
        if (res.cached) report.geocoding.cached++;
        const top = res.candidates[0];
        if (res.status === 'resolved' && top) {
          report.geocoding.resolved++;
          geocodeMap.set(norm, {
            placeName: top.placeName,
            country: top.country,
            province: top.province,
            city: top.city,
            district: top.district,
            latitude: top.latitude,
            longitude: top.longitude,
          });
        } else {
          report.geocoding.failed.push({ location: raw });
        }
        if (!res.cached) {
          const delayMs = options.geocoder === 'amap' ? 400 : 1100;
          await new Promise((r) => setTimeout(r, delayMs));
        }
      });
    }

    // 3. Upsert entries, tags, and entry_media in transaction
    const selectEntryByClientId = dbCtx.sqlite.prepare(
      'SELECT id FROM entries WHERE client_id = ? LIMIT 1'
    );
    const insertEntry = dbCtx.sqlite.prepare(
      `INSERT INTO entries (
        id, entry_date, entry_month_day, entry_time, title, content_md, content_plain,
        weather, location, place_name, country, province, city, district,
        latitude, longitude, geocode_status, source, client_id, legacy_meta_json,
        pinned, sort_order, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`
    );
    const updateEntry = dbCtx.sqlite.prepare(
      `UPDATE entries SET
        entry_date = ?, entry_month_day = ?, entry_time = ?, title = ?,
        content_md = ?, content_plain = ?, weather = ?, location = ?,
        place_name = COALESCE(?, place_name),
        country = COALESCE(?, country),
        province = COALESCE(?, province),
        city = COALESCE(?, city),
        district = COALESCE(?, district),
        latitude = COALESCE(?, latitude),
        longitude = COALESCE(?, longitude),
        geocode_status = CASE WHEN ? IS NOT NULL THEN 'resolved' ELSE geocode_status END,
        legacy_meta_json = ?, sort_order = ?, updated_at = ?
       WHERE id = ?`
    );

    const ensureTag = dbCtx.sqlite.prepare(
      'INSERT OR IGNORE INTO tags (name, created_at) VALUES (?, ?)'
    );
    const selectTag = dbCtx.sqlite.prepare('SELECT id FROM tags WHERE name = ? LIMIT 1');
    const clearEntryTags = dbCtx.sqlite.prepare('DELETE FROM entry_tags WHERE entry_id = ?');
    const insertEntryTag = dbCtx.sqlite.prepare(
      'INSERT OR IGNORE INTO entry_tags (entry_id, tag_id) VALUES (?, ?)'
    );
    const clearEntryMedia = dbCtx.sqlite.prepare('DELETE FROM entry_media WHERE entry_id = ?');
    const insertEntryMedia = dbCtx.sqlite.prepare(
      `INSERT OR IGNORE INTO entry_media (entry_id, media_id, caption, display_width, sort_order)
       VALUES (?, ?, ?, ?, ?)`
    );

    const blockIdToEntryId = new Map<string, string>();
    const entryIdByClientId = new Map<string, string>();

    const tx = dbCtx.sqlite.transaction(() => {
      for (const entry of allEntries) {
        const geo = entry.location
          ? geocodeMap.get(normalizeLocationQuery(entry.location))
          : undefined;
        const geocodeStatus = geo ? 'resolved' : entry.location ? 'none' : 'none';

        const existing = selectEntryByClientId.get(entry.clientId) as { id: string } | undefined;
        let entryId: string;

        if (existing) {
          entryId = existing.id;
          updateEntry.run(
            entry.entryDate,
            entry.entryMonthDay,
            entry.entryTime,
            entry.title,
            entry.contentMd,
            entry.contentPlain,
            entry.weather,
            entry.location,
            geo?.placeName ?? null,
            geo?.country ?? entry.country,
            geo?.province ?? entry.province,
            geo?.city ?? entry.city,
            geo?.district ?? null,
            geo?.latitude ?? null,
            geo?.longitude ?? null,
            geo?.latitude ?? null,
            JSON.stringify(entry.legacyMeta),
            entry.sortOrder,
            now,
            entryId
          );
          report.entriesUpdated++;
        } else {
          entryId = ulid();
          insertEntry.run(
            entryId,
            entry.entryDate,
            entry.entryMonthDay,
            entry.entryTime,
            entry.title,
            entry.contentMd,
            entry.contentPlain,
            entry.weather,
            entry.location,
            geo?.placeName ?? null,
            geo?.country ?? entry.country,
            geo?.province ?? entry.province,
            geo?.city ?? entry.city,
            geo?.district ?? null,
            geo?.latitude ?? null,
            geo?.longitude ?? null,
            geocodeStatus,
            entry.source,
            entry.clientId,
            JSON.stringify(entry.legacyMeta),
            entry.sortOrder,
            now,
            now
          );
          report.entriesInserted++;
        }

        entryIdByClientId.set(entry.clientId, entryId);
        if (entry.legacyMeta.blockId) {
          blockIdToEntryId.set(entry.legacyMeta.blockId, entryId);
        }

        // Tags
        clearEntryTags.run(entryId);
        for (const tagName of entry.tags) {
          ensureTag.run(tagName, now);
          const tagRow = selectTag.get(tagName) as { id: number } | undefined;
          if (tagRow) {
            insertEntryTag.run(entryId, tagRow.id);
          }
        }

        // Media associations
        if (!options.skipMediaDownload && entry.images.length > 0) {
          clearEntryMedia.run(entryId);
          entry.images.forEach((img, idx) => {
            const mediaId = urlToMediaId.get(img.url);
            if (mediaId) {
              insertEntryMedia.run(entryId, mediaId, img.alt || null, img.displayWidth, idx);
            }
          });
        }
      }

      // 4. Resolve internal block references (^dab1e1, ^767ef8, ^03a310, etc.)
      const updateMetaStmt = dbCtx.sqlite.prepare(
        'UPDATE entries SET legacy_meta_json = ? WHERE id = ?'
      );
      for (const entry of allEntries) {
        const wikilinks = entry.legacyMeta.wikilinks;
        if (!wikilinks || wikilinks.length === 0) continue;
        let changed = false;
        for (const wl of wikilinks) {
          const blockMatch = wl.target.match(/\^([a-zA-Z0-9_-]+)$/);
          if (blockMatch?.[1]) {
            const targetId = blockIdToEntryId.get(blockMatch[1]);
            if (targetId) {
              wl.resolvedEntryId = targetId;
              changed = true;
              report.blockReferencesResolved++;
            }
          }
        }
        if (changed) {
          const entryId = entryIdByClientId.get(entry.clientId);
          if (entryId) {
            updateMetaStmt.run(JSON.stringify(entry.legacyMeta), entryId);
          }
        }
      }
    });

    tx();

    report.finishedAt = new Date().toISOString();
    const reportOut = options.reportPath ?? path.join(dataDir, 'import-report.json');
    fs.mkdirSync(path.dirname(reportOut), { recursive: true });
    fs.writeFileSync(reportOut, JSON.stringify(report, null, 2), 'utf8');
    return report;
  } finally {
    dbCtx.sqlite.close();
  }
}
