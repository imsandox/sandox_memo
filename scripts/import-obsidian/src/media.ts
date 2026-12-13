import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { sha256Hex, type DbContext } from '@sandox-memo/server/internal';

export interface MediaDownloadResult {
  mediaId: string;
  reused: boolean;
}

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif',
  'image/heic': 'heic',
};

function guessExtAndMime(url: string, contentType: string | null): { ext: string; mime: string } {
  const cleanCt = contentType?.split(';')[0]?.trim().toLowerCase() ?? '';
  if (cleanCt && MIME_TO_EXT[cleanCt]) {
    return { ext: MIME_TO_EXT[cleanCt]!, mime: cleanCt };
  }
  const pathname = (() => {
    try {
      return new URL(url).pathname.toLowerCase();
    } catch {
      return url.toLowerCase();
    }
  })();
  if (pathname.endsWith('.png')) return { ext: 'png', mime: 'image/png' };
  if (pathname.endsWith('.webp')) return { ext: 'webp', mime: 'image/webp' };
  if (pathname.endsWith('.gif')) return { ext: 'gif', mime: 'image/gif' };
  if (pathname.endsWith('.avif')) return { ext: 'avif', mime: 'image/avif' };
  return { ext: 'jpg', mime: 'image/jpeg' };
}

function guessFilename(url: string, fallbackExt: string): string {
  try {
    const base = path.basename(new URL(url).pathname);
    if (base && base.includes('.')) return decodeURIComponent(base);
  } catch {
    // ignore
  }
  return `photo.${fallbackExt}`;
}

async function fetchWithRetries(url: string, retries: number): Promise<{ buffer: Buffer; contentType: string | null }> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= Math.max(1, retries); attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} ${res.statusText}`);
      }
      const arr = await res.arrayBuffer();
      return {
        buffer: Buffer.from(arr),
        contentType: res.headers.get('content-type'),
      };
    } catch (err) {
      lastError = err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, attempt * 600));
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

export async function downloadAndStoreMedia(params: {
  dbCtx: DbContext;
  assetsDir: string;
  thumbsDir: string;
  url: string;
  entryDate: string;
  retries: number;
}): Promise<MediaDownloadResult> {
  const { dbCtx, assetsDir, thumbsDir, url, entryDate, retries } = params;

  // 1. Check idempotency by original_url
  const existingByUrl = dbCtx.sqlite
    .prepare('SELECT id FROM media WHERE original_url = ? LIMIT 1')
    .get(url) as { id: string } | undefined;
  if (existingByUrl) {
    return { mediaId: existingByUrl.id, reused: true };
  }

  // 2. Download
  const { buffer, contentType } = await fetchWithRetries(url, retries);
  const sha256 = sha256Hex(buffer);

  // 3. Check content deduplication by sha256
  const existingByHash = dbCtx.sqlite
    .prepare('SELECT id FROM media WHERE sha256 = ? LIMIT 1')
    .get(sha256) as { id: string } | undefined;
  if (existingByHash) {
    return { mediaId: existingByHash.id, reused: true };
  }

  const { ext, mime } = guessExtAndMime(url, contentType);
  const filename = guessFilename(url, ext);
  const id = crypto.randomUUID();
  const year = entryDate.slice(0, 4);
  const yearMonth = `${year}${entryDate.slice(5, 7)}`;

  const relAssetPath = `${year}/${yearMonth}/${id}.${ext}`;
  const fullAssetPath = path.join(assetsDir, relAssetPath);
  fs.mkdirSync(path.dirname(fullAssetPath), { recursive: true });
  fs.writeFileSync(fullAssetPath, buffer);

  let width: number | null = null;
  let height: number | null = null;
  let relThumbPath: string | null = null;

  try {
    const img = sharp(buffer).rotate();
    const meta = await img.metadata();
    // After .rotate(), orientation swap is applied when rendering; compute effective dims
    const swapped = meta.orientation && meta.orientation >= 5 && meta.orientation <= 8;
    width = (swapped ? meta.height : meta.width) ?? null;
    height = (swapped ? meta.width : meta.height) ?? null;

    relThumbPath = `${year}/${yearMonth}/${id}.webp`;
    const fullThumbPath = path.join(thumbsDir, relThumbPath);
    fs.mkdirSync(path.dirname(fullThumbPath), { recursive: true });

    await sharp(buffer)
      .rotate()
      .resize({ width: 800, withoutEnlargement: true })
      .webp({ quality: 80 })
      .toFile(fullThumbPath);
  } catch {
    relThumbPath = null;
  }

  const now = new Date().toISOString();
  dbCtx.sqlite
    .prepare(
      `INSERT INTO media
       (id, sha256, filename, storage_path, thumb_path, mime_type, size_bytes, width, height, original_url, taken_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      id,
      sha256,
      filename,
      relAssetPath,
      relThumbPath,
      mime,
      buffer.byteLength,
      width,
      height,
      url,
      entryDate,
      now
    );

  return { mediaId: id, reused: false };
}

export async function runWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIdx = 0;
  const workerCount = Math.max(1, Math.min(concurrency, items.length));

  const runners = Array.from({ length: workerCount }, async () => {
    while (true) {
      const idx = nextIdx++;
      if (idx >= items.length) break;
      results[idx] = await worker(items[idx]!, idx);
    }
  });

  await Promise.all(runners);
  return results;
}
