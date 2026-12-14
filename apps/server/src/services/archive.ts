import crypto from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { Readable, Transform, type Writable } from 'node:stream';
import zlib from 'node:zlib';

export interface ArchiveEntry {
  name: string; // POSIX relative path, e.g. "db/memo.sqlite"
  data: Buffer;
  mtime?: Date;
}

export type TarSourceEntry =
  | {
      name: string;
      data: Buffer;
      mtime?: Date;
    }
  | {
      name: string;
      filePath: string;
      size: number;
      mtime?: Date;
    };

export interface ExtractedFileInfo {
  fullPath: string;
  sizeBytes: number;
  sha256: string;
}

async function writeWithBackpressure(stream: Writable, chunk: Buffer): Promise<void> {
  if (chunk.length === 0) return;
  if (!stream.write(chunk)) {
    await once(stream, 'drain');
  }
}

function writeOctal(buf: Buffer, offset: number, length: number, value: number): void {
  const str = value.toString(8).padStart(length - 1, '0');
  buf.write(str.slice(-(length - 1)), offset, length - 1, 'ascii');
  buf[offset + length - 1] = 0;
}

function buildTarHeader(name: string, size: number, mtimeSec: number, typeflag = '0'): Buffer {
  const header = Buffer.alloc(512, 0);
  const nameBuf = Buffer.from(name, 'utf8');

  if (nameBuf.length <= 100) {
    nameBuf.copy(header, 0);
  } else {
    // Split into prefix (<=155) + name (<=100) for USTAR
    const slashIdx = name.lastIndexOf('/');
    const prefix = slashIdx > 0 ? name.slice(0, slashIdx) : '';
    const base = slashIdx > 0 ? name.slice(slashIdx + 1) : name;
    Buffer.from(base, 'utf8').subarray(0, 100).copy(header, 0);
    Buffer.from(prefix, 'utf8').subarray(0, 155).copy(header, 345);
  }

  writeOctal(header, 100, 8, 0o644); // mode
  writeOctal(header, 108, 8, 0); // uid
  writeOctal(header, 116, 8, 0); // gid
  writeOctal(header, 124, 12, size); // size
  writeOctal(header, 136, 12, mtimeSec); // mtime
  header.fill(0x20, 148, 156); // checksum placeholder spaces
  header[156] = typeflag.charCodeAt(0);
  header.write('ustar\0', 257, 6, 'ascii');
  header.write('00', 263, 2, 'ascii');

  let sum = 0;
  for (let i = 0; i < 512; i++) sum += header[i]!;
  const chk = sum.toString(8).padStart(6, '0');
  header.write(chk, 148, 6, 'ascii');
  header[154] = 0;
  header[155] = 0x20;

  return header;
}

export function createTarGz(entries: ArchiveEntry[]): Buffer {
  const chunks: Buffer[] = [];

  for (const entry of entries) {
    const cleanName = entry.name.replace(/\\/g, '/').replace(/^\/+/, '');
    const mtimeSec = Math.floor((entry.mtime?.getTime() ?? Date.now()) / 1000);
    const nameBuf = Buffer.from(cleanName, 'utf8');

    // Use PAX extended header if path > 100 bytes or contains non-ASCII
    if (nameBuf.length > 100 || /[^\x20-\x7e]/.test(cleanName)) {
      const paxPayload = buildPaxRecord('path', cleanName);
      chunks.push(buildTarHeader(`PaxHeaders/${cleanName.slice(-60)}`, paxPayload.length, mtimeSec, 'x'));
      chunks.push(paxPayload);
      const paxPad = (512 - (paxPayload.length % 512)) % 512;
      if (paxPad > 0) chunks.push(Buffer.alloc(paxPad, 0));
    }

    chunks.push(buildTarHeader(cleanName, entry.data.length, mtimeSec, '0'));
    chunks.push(entry.data);
    const pad = (512 - (entry.data.length % 512)) % 512;
    if (pad > 0) chunks.push(Buffer.alloc(pad, 0));
  }

  // Two 512-byte zero blocks mark EOF
  chunks.push(Buffer.alloc(1024, 0));

  const tarBuf = Buffer.concat(chunks);
  return zlib.gzipSync(tarBuf, { level: 6 });
}

function buildPaxRecord(key: string, value: string): Buffer {
  const body = ` ${key}=${value}\n`;
  let len = Buffer.byteLength(body, 'utf8') + 1;
  while (true) {
    const line = `${len}${body}`;
    const actual = Buffer.byteLength(line, 'utf8');
    if (actual === len) return Buffer.from(line, 'utf8');
    len = actual;
  }
}

export function extractTarGz(gzBuffer: Buffer): ArchiveEntry[] {
  const tarBuf = zlib.gunzipSync(gzBuffer);
  const entries: ArchiveEntry[] = [];
  let offset = 0;
  let paxPath: string | null = null;

  while (offset + 512 <= tarBuf.length) {
    const header = tarBuf.subarray(offset, offset + 512);
    // Check all-zero EOF block
    let allZero = true;
    for (let i = 0; i < 512; i++) {
      if (header[i] !== 0) {
        allZero = false;
        break;
      }
    }
    if (allZero) break;

    const rawName = header.subarray(0, 100).toString('utf8').replace(/\0.*$/, '');
    const rawPrefix = header.subarray(345, 500).toString('utf8').replace(/\0.*$/, '');
    const sizeOct = header.subarray(124, 136).toString('ascii').replace(/\0.*$/, '').trim();
    const size = parseInt(sizeOct || '0', 8) || 0;
    const typeflag = String.fromCharCode(header[156] || 48);

    offset += 512;
    const data = Buffer.from(tarBuf.subarray(offset, offset + size));
    const blocks = Math.ceil(size / 512) * 512;
    offset += blocks;

    if (typeflag === 'x') {
      // Parse PAX path record
      const text = data.toString('utf8');
      const m = text.match(/\d+ path=([^\n]+)\n/);
      if (m?.[1]) paxPath = m[1];
      continue;
    }

    const fullName = paxPath ?? (rawPrefix ? `${rawPrefix}/${rawName}` : rawName);
    paxPath = null;

    if (typeflag === '0' || typeflag === '\0') {
      entries.push({ name: fullName, data });
    }
  }

  return entries;
}

/**
 * Stream files into a .tar.gz archive on disk with bounded memory and non-blocking gzip.
 * Uses gzip level 1 by default since media assets (JPEG/PNG/WebP/MP4) are already compressed.
 */
export async function createTarGzToFile(
  sources: TarSourceEntry[],
  outputPath: string,
  options: { level?: number } = {}
): Promise<{ sizeBytes: number; sha256: string }> {
  const tmpPath = `${outputPath}.tmp-${crypto.randomBytes(4).toString('hex')}`;
  const gzip = zlib.createGzip({ level: options.level ?? 1 });
  const archiveHash = crypto.createHash('sha256');
  let sizeBytes = 0;

  const hashTap = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      sizeBytes += chunk.length;
      archiveHash.update(chunk);
      callback(null, chunk);
    },
  });

  const outStream = fs.createWriteStream(tmpPath);

  const pipelineErrorPromise = new Promise<never>((_, reject) => {
    gzip.once('error', reject);
    hashTap.once('error', reject);
    outStream.once('error', reject);
  });

  const finishPromise = new Promise<void>((resolve, reject) => {
    outStream.once('finish', resolve);
    outStream.once('error', reject);
    gzip.once('error', reject);
    hashTap.once('error', reject);
  });

  gzip.pipe(hashTap).pipe(outStream);

  try {
    const writeEntries = async () => {
      for (const src of sources) {
        const cleanName = src.name.replace(/\\/g, '/').replace(/^\/+/, '');
        const mtimeSec = Math.floor((src.mtime?.getTime() ?? Date.now()) / 1000);
        const nameBuf = Buffer.from(cleanName, 'utf8');
        const entrySize = 'data' in src ? src.data.length : src.size;

        if (nameBuf.length > 100 || /[^\x20-\x7e]/.test(cleanName)) {
          const paxPayload = buildPaxRecord('path', cleanName);
          await writeWithBackpressure(
            gzip,
            buildTarHeader(`PaxHeaders/${cleanName.slice(-60)}`, paxPayload.length, mtimeSec, 'x')
          );
          await writeWithBackpressure(gzip, paxPayload);
          const paxPad = (512 - (paxPayload.length % 512)) % 512;
          if (paxPad > 0) {
            await writeWithBackpressure(gzip, Buffer.alloc(paxPad, 0));
          }
        }

        await writeWithBackpressure(gzip, buildTarHeader(cleanName, entrySize, mtimeSec, '0'));

        if ('data' in src) {
          await writeWithBackpressure(gzip, src.data);
        } else {
          let written = 0;
          const rs = fs.createReadStream(src.filePath, { highWaterMark: 256 * 1024 });
          for await (const rawChunk of rs) {
            const chunk = Buffer.isBuffer(rawChunk) ? rawChunk : Buffer.from(rawChunk);
            const remaining = entrySize - written;
            if (remaining <= 0) break;
            const slice = chunk.length > remaining ? chunk.subarray(0, remaining) : chunk;
            await writeWithBackpressure(gzip, slice);
            written += slice.length;
          }
          if (written < entrySize) {
            // Pad missing bytes if file shrank mid-backup to keep tar framing valid
            await writeWithBackpressure(gzip, Buffer.alloc(entrySize - written, 0));
          }
        }

        const pad = (512 - (entrySize % 512)) % 512;
        if (pad > 0) {
          await writeWithBackpressure(gzip, Buffer.alloc(pad, 0));
        }
      }

      // Two 512-byte zero blocks mark EOF
      await writeWithBackpressure(gzip, Buffer.alloc(1024, 0));
      gzip.end();
    };

    await Promise.race([
      (async () => {
        await writeEntries();
        await finishPromise;
      })(),
      pipelineErrorPromise,
    ]);

    await fs.promises.rename(tmpPath, outputPath);
    return {
      sizeBytes,
      sha256: archiveHash.digest('hex'),
    };
  } catch (err) {
    gzip.destroy();
    hashTap.destroy();
    outStream.destroy();
    await fs.promises.rm(tmpPath, { force: true }).catch(() => {});
    throw err;
  }
}

/**
 * Stream-extract a .tar.gz file or Readable stream into destDir while computing
 * each file's SHA-256 and byte size on the fly, keeping memory usage bounded.
 */
export async function extractTarGzStreamToDir(
  source: string | Readable,
  destDir: string
): Promise<Map<string, ExtractedFileInfo>> {
  const resolvedDestRoot = path.resolve(destDir);
  const extracted = new Map<string, ExtractedFileInfo>();
  const input =
    typeof source === 'string'
      ? fs.createReadStream(source, { highWaterMark: 256 * 1024 })
      : source;
  const gunzip = zlib.createGunzip();

  input.on('error', (err: Error) => {
    gunzip.destroy(err);
  });
  input.pipe(gunzip);

  type ParseState = 'header' | 'data' | 'padding' | 'done';
  let state: ParseState = 'header';
  let headerChunks: Buffer[] = [];
  let headerBytes = 0;

  let paxPath: string | null = null;
  let currentTypeflag = '0';
  let currentName = '';
  let currentSize = 0;
  let remainingData = 0;
  let remainingPadding = 0;

  let paxChunks: Buffer[] = [];
  let currentWriteStream: fs.WriteStream | null = null;
  let currentHash: crypto.Hash | null = null;
  let currentFullPath = '';

  const closeCurrentFile = async (): Promise<void> => {
    if (!currentWriteStream) return;
    const ws = currentWriteStream;
    currentWriteStream = null;
    await new Promise<void>((resolve, reject) => {
      ws.once('finish', resolve);
      ws.once('error', reject);
      ws.end();
    });
    extracted.set(currentName, {
      fullPath: currentFullPath,
      sizeBytes: currentSize,
      sha256: currentHash!.digest('hex'),
    });
    currentHash = null;
  };

  try {
    for await (const rawChunk of gunzip) {
      let buf = Buffer.isBuffer(rawChunk) ? rawChunk : Buffer.from(rawChunk);
      let pos = 0;

      while (pos < buf.length && state !== 'done') {
        if (state === 'header') {
          const need = 512 - headerBytes;
          const take = Math.min(need, buf.length - pos);
          headerChunks.push(buf.subarray(pos, pos + take));
          headerBytes += take;
          pos += take;

          if (headerBytes < 512) continue;

          const header =
            headerChunks.length === 1 ? headerChunks[0]! : Buffer.concat(headerChunks, 512);
          headerChunks = [];
          headerBytes = 0;

          let allZero = true;
          for (let i = 0; i < 512; i++) {
            if (header[i] !== 0) {
              allZero = false;
              break;
            }
          }
          if (allZero) {
            state = 'done';
            break;
          }

          const rawName = header.subarray(0, 100).toString('utf8').replace(/\0.*$/, '');
          const rawPrefix = header.subarray(345, 500).toString('utf8').replace(/\0.*$/, '');
          const sizeOct = header.subarray(124, 136).toString('ascii').replace(/\0.*$/, '').trim();
          currentSize = parseInt(sizeOct || '0', 8) || 0;
          currentTypeflag = String.fromCharCode(header[156] || 48);

          const fullName = paxPath ?? (rawPrefix ? `${rawPrefix}/${rawName}` : rawName);
          if (currentTypeflag !== 'x') {
            paxPath = null;
          }

          remainingData = currentSize;
          remainingPadding = (512 - (currentSize % 512)) % 512;

          if (currentTypeflag === 'x') {
            paxChunks = [];
          } else if (currentTypeflag === '0' || currentTypeflag === '\0') {
            const norm = fullName.replace(/\\/g, '/').replace(/^\/+/, '');
            if (!norm || norm.includes('..')) {
              throw new Error('INVALID_ARCHIVE:备份包包含非法路径');
            }
            const destPath = path.resolve(resolvedDestRoot, norm);
            if (
              destPath !== resolvedDestRoot &&
              !destPath.startsWith(`${resolvedDestRoot}${path.sep}`)
            ) {
              throw new Error('INVALID_ARCHIVE:非法目标路径');
            }
            await fs.promises.mkdir(path.dirname(destPath), { recursive: true });
            currentName = norm;
            currentFullPath = destPath;
            currentHash = crypto.createHash('sha256');
            currentWriteStream = fs.createWriteStream(destPath);
          }

          if (remainingData === 0) {
            if (currentTypeflag === '0' || currentTypeflag === '\0') {
              await closeCurrentFile();
            }
            state = remainingPadding > 0 ? 'padding' : 'header';
          } else {
            state = 'data';
          }
        } else if (state === 'data') {
          const take = Math.min(remainingData, buf.length - pos);
          const slice = buf.subarray(pos, pos + take);
          pos += take;
          remainingData -= take;

          if (currentTypeflag === 'x') {
            paxChunks.push(Buffer.from(slice));
          } else if (currentWriteStream && currentHash) {
            currentHash.update(slice);
            await writeWithBackpressure(currentWriteStream, slice);
          }

          if (remainingData === 0) {
            if (currentTypeflag === 'x') {
              const text = Buffer.concat(paxChunks).toString('utf8');
              const m = text.match(/\d+ path=([^\n]+)\n/);
              if (m?.[1]) paxPath = m[1];
              paxChunks = [];
            } else if (currentTypeflag === '0' || currentTypeflag === '\0') {
              await closeCurrentFile();
            }
            state = remainingPadding > 0 ? 'padding' : 'header';
          }
        } else if (state === 'padding') {
          const take = Math.min(remainingPadding, buf.length - pos);
          pos += take;
          remainingPadding -= take;
          if (remainingPadding === 0) {
            state = 'header';
          }
        }
      }
    }

    if (currentWriteStream) {
      await closeCurrentFile();
    }
    return extracted;
  } catch (err) {
    if (currentWriteStream) {
      currentWriteStream.destroy();
      currentWriteStream = null;
    }
    input.destroy();
    gunzip.destroy();
    throw err;
  }
}

// Standard CRC-32 table for ZIP
const CRC32_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC32_TABLE[i] = c >>> 0;
}

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC32_TABLE[(c ^ buf[i]!) & 0xff]! ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function toDosTimeDate(date: Date): { dosTime: number; dosDate: number } {
  const year = Math.max(1980, date.getFullYear());
  const dosDate = ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  const dosTime = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
  return { dosTime, dosDate };
}

export function createZip(entries: ArchiveEntry[]): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const cleanName = entry.name.replace(/\\/g, '/').replace(/^\/+/, '');
    const nameBuf = Buffer.from(cleanName, 'utf8');
    const crc = crc32(entry.data);
    const compressed = zlib.deflateRawSync(entry.data, { level: 6 });
    const useDeflate = compressed.length < entry.data.length;
    const body = useDeflate ? compressed : entry.data;
    const method = useDeflate ? 8 : 0;
    const { dosTime, dosDate } = toDosTimeDate(entry.mtime ?? new Date());

    // Local file header (30 bytes + name)
    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4); // version needed
    lfh.writeUInt16LE(0x0800, 6); // UTF-8 flag
    lfh.writeUInt16LE(method, 8);
    lfh.writeUInt16LE(dosTime, 10);
    lfh.writeUInt16LE(dosDate, 12);
    lfh.writeUInt32LE(crc, 14);
    lfh.writeUInt32LE(body.length, 18);
    lfh.writeUInt32LE(entry.data.length, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);
    lfh.writeUInt16LE(0, 28);

    localParts.push(lfh, nameBuf, body);

    // Central directory header (46 bytes + name)
    const cdh = Buffer.alloc(46);
    cdh.writeUInt32LE(0x02014b50, 0);
    cdh.writeUInt16LE(20, 4); // version made by
    cdh.writeUInt16LE(20, 6); // version needed
    cdh.writeUInt16LE(0x0800, 8); // UTF-8 flag
    cdh.writeUInt16LE(method, 10);
    cdh.writeUInt16LE(dosTime, 12);
    cdh.writeUInt16LE(dosDate, 14);
    cdh.writeUInt32LE(crc, 16);
    cdh.writeUInt32LE(body.length, 20);
    cdh.writeUInt32LE(entry.data.length, 24);
    cdh.writeUInt16LE(nameBuf.length, 28);
    cdh.writeUInt16LE(0, 30);
    cdh.writeUInt16LE(0, 32);
    cdh.writeUInt16LE(0, 34);
    cdh.writeUInt16LE(0, 36);
    cdh.writeUInt32LE(0, 38);
    cdh.writeUInt32LE(offset, 42);

    centralParts.push(cdh, nameBuf);
    offset += lfh.length + nameBuf.length + body.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralBuf, eocd]);
}
