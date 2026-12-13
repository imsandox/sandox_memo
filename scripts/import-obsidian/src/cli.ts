import path from 'node:path';
import { Command } from 'commander';
import type { GeocoderProvider } from '@sandox-memo/shared';
import { runImport } from './importer.js';

const program = new Command();

program
  .name('import-obsidian')
  .description('One-time read-only importer from Obsidian 07_日记 into Sandox Memo SQLite & local assets')
  .requiredOption('--source <dir>', 'Path to Obsidian 07_日记 directory')
  .option('--data-dir <dir>', 'Target Sandox Memo data directory', './local-data')
  .option('--concurrency <n>', 'Concurrent media download workers', '8')
  .option('--retries <n>', 'Retries per failed media download', '3')
  .option('--geocode', 'Enable batch geocoding for historical locations', false)
  .option('--geocoder <provider>', 'Geocoder provider: amap | nominatim', 'nominatim')
  .option('--amap-key <key>', 'AMap Web Service API Key (or env AMAP_API_KEY)')
  .option('--dry-run', 'Parse and validate only without writing DB or downloading media', false)
  .option('--skip-media-download', 'Import text/metadata without downloading remote images', false)
  .option('--report <file>', 'Path to output import-report.json');

program.parse();
const opts = program.opts<{
  source: string;
  dataDir: string;
  concurrency: string;
  retries: string;
  geocode: boolean;
  geocoder: string;
  amapKey?: string;
  dryRun: boolean;
  skipMediaDownload: boolean;
  report?: string;
}>();

const geocoder: GeocoderProvider = opts.geocoder === 'amap' ? 'amap' : 'nominatim';

runImport({
  sourceDir: opts.source,
  dataDir: opts.dataDir,
  concurrency: Math.max(1, Number(opts.concurrency) || 8),
  retries: Math.max(1, Number(opts.retries) || 3),
  geocode: Boolean(opts.geocode),
  geocoder,
  amapApiKey: opts.amapKey,
  dryRun: Boolean(opts.dryRun),
  skipMediaDownload: Boolean(opts.skipMediaDownload),
  reportPath: opts.report ? path.resolve(opts.report) : undefined,
})
  .then((report) => {
    console.log('\n=== Sandox Memo Obsidian Import Summary ===');
    console.log(`Mode:          ${report.dryRun ? 'DRY RUN (no writes)' : 'LIVE IMPORT'}`);
    console.log(`Source:        ${report.sourceDir}`);
    console.log(`Files scanned: ${report.filesScanned}`);
    console.log(
      `  DayOne: ${report.filesByRule.dayone} | Monthly: ${report.filesByRule.monthly} | Daily: ${report.filesByRule.daily} | Covid: ${report.filesByRule.covid} | Skipped: ${report.filesByRule.skipped}`
    );
    console.log(`Total Days:    ${report.totalDays}`);
    console.log(`Total Entries: ${report.totalEntries} (inserted: ${report.entriesInserted}, updated: ${report.entriesUpdated})`);
    console.log(`Unique Tags:   ${Object.keys(report.tagDistribution).length}`);
    console.log(
      `Media Refs:    ${report.media.totalReferences} (${report.media.uniqueUrls} unique URLs | downloaded: ${report.media.downloaded}, reused: ${report.media.reused}, failed: ${report.media.failed.length})`
    );
    console.log(
      `Locations:     ${report.geocoding.totalWithLocation} (${report.geocoding.uniqueLocations} unique | resolved: ${report.geocoding.resolved}, failed: ${report.geocoding.failed.length})`
    );
    if (report.skippedFiles.length > 0) {
      console.log('Skipped files:');
      for (const s of report.skippedFiles) {
        console.log(`  - ${s.file} (${s.reason})`);
      }
    }
    if (report.multiEntryPhotoDates.length > 0) {
      console.log(`Multi-entry DayOne photo dates (${report.multiEntryPhotoDates.length}): ${report.multiEntryPhotoDates.slice(0, 10).join(', ')}${report.multiEntryPhotoDates.length > 10 ? ' ...' : ''}`);
    }
    if (report.warnings.length > 0) {
      console.log(`Warnings (${report.warnings.length}):`);
      for (const w of report.warnings.slice(0, 10)) {
        console.log(`  ! ${w}`);
      }
    }
  })
  .catch((err) => {
    console.error('[import-obsidian] Error:', err);
    process.exit(1);
  });
