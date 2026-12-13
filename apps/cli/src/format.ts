import type {
  BackupDTO,
  EntryDTO,
  OnThisDayResponseDTO,
  SavedPlaceDTO,
  TagDTO,
} from '@sandox-memo/shared';
import type { GeocodeResultDTO } from './client.js';

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function formatEntrySummary(entry: EntryDTO): string {
  const timePart = entry.entryTime ? ` ${entry.entryTime}` : '';
  const tagsPart = entry.tags.length > 0 ? `  [${entry.tags.map((t) => `#${t.name}`).join(' ')}]` : '';
  const locPart =
    entry.city || entry.placeName || entry.location
      ? `  @${entry.city ?? entry.placeName ?? entry.location}`
      : '';
  const mediaPart = entry.media.length > 0 ? `  (${entry.media.length} 图)` : '';
  const header = `${entry.entryDate}${timePart}  ${entry.id}${tagsPart}${locPart}${mediaPart}`;
  const firstLine = (entry.title || entry.contentPlain || '(纯图片)')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100);
  return `${header}\n  ${firstLine}`;
}

export function formatEntryDetail(entry: EntryDTO): string {
  const lines: string[] = [];
  lines.push(`ID: ${entry.id}`);
  lines.push(`日期: ${entry.entryDate}${entry.entryTime ? ` ${entry.entryTime}` : ''}`);
  if (entry.title) lines.push(`标题: ${entry.title}`);
  if (entry.tags.length > 0) {
    lines.push(`标签: ${entry.tags.map((t) => `#${t.name}`).join(' ')}`);
  }
  if (entry.weather) lines.push(`天气: ${entry.weather}`);
  if (entry.location || entry.placeName || entry.city) {
    const geo =
      entry.latitude !== null && entry.longitude !== null
        ? ` (${entry.latitude.toFixed(5)}, ${entry.longitude.toFixed(5)} · ${entry.geocodeStatus})`
        : ` (${entry.geocodeStatus})`;
    lines.push(`地点: ${entry.location ?? entry.placeName ?? entry.city}${geo}`);
  }
  if (entry.media.length > 0) {
    lines.push(`图片: ${entry.media.length} 张 (${entry.media.map((m) => m.filename).join(', ')})`);
  }
  lines.push('---');
  lines.push(entry.contentMd || '(无正文)');
  return lines.join('\n');
}

export function formatGeocodeResult(query: string, res: GeocodeResultDTO): string {
  const topProvider = res.candidates[0]?.provider;
  const lines = [`查询: ${query} (${res.status}${topProvider ? ` · ${topProvider}` : ''})`];
  if (res.candidates.length === 0) {
    lines.push('  未找到匹配坐标');
    return lines.join('\n');
  }
  for (const [idx, c] of res.candidates.entries()) {
    const area = [c.province, c.city, c.district].filter(Boolean).join(' ');
    lines.push(
      `  ${idx + 1}. ${c.placeName ?? c.formattedAddress ?? query} ${area ? `[${area}] ` : ''}(${c.latitude.toFixed(5)}, ${c.longitude.toFixed(5)})`
    );
  }
  return lines.join('\n');
}

export function formatPlaces(items: SavedPlaceDTO[]): string {
  if (items.length === 0) return '暂无常用地点别名';
  return items
    .map((p) => {
      const kw = p.keywords.length > 0 ? ` 别名词:[${p.keywords.join(', ')}]` : '';
      const area = [p.city, p.district].filter(Boolean).join('');
      return `#${p.id} ${p.alias}${kw}  ${area ? `${area} ` : ''}(${p.latitude.toFixed(5)}, ${p.longitude.toFixed(5)})`;
    })
    .join('\n');
}

export function formatTags(items: TagDTO[]): string {
  if (items.length === 0) return '暂无标签';
  return items.map((t) => `#${t.name} (${t.entryCount})`).join('\n');
}

export function formatOnThisDay(data: OnThisDayResponseDTO): string {
  if (data.groups.length === 0) {
    return `那年今日 (${data.monthDay}) 暂无历史记录`;
  }
  const lines = [`那年今日 (${data.monthDay}) — 共 ${data.totalEntries} 条记录`];
  for (const g of data.groups) {
    lines.push(`\n=== ${g.year} 年 (${g.entries.length} 条) ===`);
    for (const e of g.entries) {
      lines.push(formatEntrySummary(e));
    }
  }
  return lines.join('\n');
}

export function formatBackups(items: BackupDTO[]): string {
  if (items.length === 0) return '暂无备份记录';
  return items
    .map(
      (b) =>
        `${b.id}  [${b.kind}]  ${b.filename}  ${formatBytes(b.sizeBytes ?? 0)}  (${b.entryCount ?? 0} 条 / ${b.mediaCount ?? 0} 图)${b.note ? `  — ${b.note}` : ''}`
    )
    .join('\n');
}
