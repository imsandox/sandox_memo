import path from 'node:path';
import {
  extractCityFromLocation,
  markdownToPlainText,
  type LegacyMeta,
} from '@sandox-memo/shared';
import type { FileParseResult, ParsedEntry, ParsedImage } from './types.js';

interface OutlineNode {
  depth: number;
  text: string;
  children: OutlineNode[];
}

const IMAGE_REGEX = /!\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)/g;
const WIKILINK_REGEX = /\[\[([^\]]+)\]\]/g;
const BLOCK_ID_SUFFIX_REGEX = /\s+\^([a-zA-Z0-9_-]+)\s*$/;
const DATE_HEADER_REGEX = /^(\d{4})\.(\d{2})\.(\d{2})(?:\s|$)/;
const DAYONE_TIME_REGEX = /^(\d{1,2}:\d{2})\s*(.*)$/;
// Match #tag or #log/tag (not inside URLs or markdown heading starts)
const TAG_REGEX = /(^|[\s，。、；：！？（(【\[])#((?:log\/|date\/|00state\/)?[\u4e00-\u9fff\w/-]+)/g;

export function stripFrontmatter(raw: string): string {
  const normalized = raw.replace(/\r\n/g, '\n').replace(/^\uFEFF/, '');
  if (!normalized.startsWith('---\n') && normalized !== '---') {
    return normalized;
  }
  const endIdx = normalized.indexOf('\n---', 3);
  if (endIdx === -1) return normalized;
  const afterEnd = endIdx + 4;
  return normalized.slice(afterEnd).replace(/^\n+/, '');
}

export function extractImages(text: string): { cleaned: string; images: ParsedImage[] } {
  const images: ParsedImage[] = [];
  const cleaned = text
    .replace(IMAGE_REGEX, (_full, rawAlt: string, url: string) => {
      let alt = rawAlt.trim();
      let displayWidth: number | null = null;
      const pipeIdx = alt.lastIndexOf('|');
      if (pipeIdx !== -1) {
        const widthCandidate = alt.slice(pipeIdx + 1).trim();
        if (/^\d+$/.test(widthCandidate)) {
          displayWidth = Number(widthCandidate);
          alt = alt.slice(0, pipeIdx).trim();
        }
      }
      images.push({ url: url.trim(), alt, displayWidth });
      return '';
    })
    .replace(/[ \t]{2,}/g, ' ')
    .trim();

  return { cleaned, images };
}

export function extractTags(text: string): { cleaned: string; tags: string[] } {
  const found: string[] = [];
  const cleaned = text
    .replace(TAG_REGEX, (full, prefix: string, rawTag: string) => {
      // Ignore hex colors like #ff00aa or pure numeric anchors
      if (/^[0-9a-fA-F]{6}$/.test(rawTag) || /^\d+$/.test(rawTag)) {
        return full;
      }
      if (rawTag.startsWith('date/')) {
        return prefix;
      }
      if (rawTag.startsWith('00state/')) {
        return prefix;
      }
      const normalized = rawTag.startsWith('log/') ? rawTag.slice(4) : rawTag;
      if (normalized && !found.includes(normalized)) {
        found.push(normalized);
      }
      return prefix;
    })
    .replace(/[ \t]+$/gm, '')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();

  return { cleaned, tags: found };
}

export function extractWikilinks(
  text: string
): Array<{ raw: string; target: string; alias?: string }> {
  const results: Array<{ raw: string; target: string; alias?: string }> = [];
  let match: RegExpExecArray | null;
  const regex = new RegExp(WIKILINK_REGEX.source, 'g');
  while ((match = regex.exec(text)) !== null) {
    const inner = match[1] ?? '';
    const pipeIdx = inner.indexOf('|');
    if (pipeIdx !== -1) {
      results.push({
        raw: match[0],
        target: inner.slice(0, pipeIdx).trim(),
        alias: inner.slice(pipeIdx + 1).trim(),
      });
    } else {
      results.push({
        raw: match[0],
        target: inner.trim(),
      });
    }
  }
  return results;
}

export function stripBlockId(text: string): { cleaned: string; blockId?: string } {
  const match = text.match(BLOCK_ID_SUFFIX_REGEX);
  if (!match) return { cleaned: text.trim() };
  return {
    cleaned: text.slice(0, match.index).trim(),
    blockId: match[1],
  };
}

function parseOutlineTree(body: string): OutlineNode[] {
  const roots: OutlineNode[] = [];
  const stack: OutlineNode[] = [];
  const lines = body.split('\n');

  for (const rawLine of lines) {
    if (!rawLine.trim()) continue;
    const match = rawLine.match(/^(\t*)\*\s?(.*)$/);
    if (!match) {
      // Continuation line of previous node if any
      const prev = stack[stack.length - 1];
      if (prev) {
        prev.text = `${prev.text}\n${rawLine.trimEnd()}`;
      }
      continue;
    }
    const depth = (match[1] ?? '').length;
    const text = (match[2] ?? '').trimEnd();
    const node: OutlineNode = { depth, text, children: [] };

    while (stack.length > 0 && (stack[stack.length - 1]?.depth ?? 0) >= depth) {
      stack.pop();
    }
    const parent = stack[stack.length - 1];
    if (parent) {
      parent.children.push(node);
    } else {
      roots.push(node);
    }
    stack.push(node);
  }

  return roots;
}

function renderSubtreeMarkdown(
  nodes: OutlineNode[],
  indentLevel: number,
  collectedTags: Set<string>,
  collectedImages: ParsedImage[],
  collectedWikilinks: Array<{ raw: string; target: string; alias?: string }>
): string[] {
  const lines: string[] = [];
  const indent = '  '.repeat(indentLevel);

  for (const node of nodes) {
    const { cleaned: noBlock } = stripBlockId(node.text);
    for (const wl of extractWikilinks(noBlock)) collectedWikilinks.push(wl);
    const { cleaned: noImg, images } = extractImages(noBlock);
    for (const img of images) collectedImages.push(img);
    const { cleaned: finalText, tags } = extractTags(noImg);
    for (const t of tags) collectedTags.add(t);

    const childLines = renderSubtreeMarkdown(
      node.children,
      finalText ? indentLevel + 1 : indentLevel,
      collectedTags,
      collectedImages,
      collectedWikilinks
    );

    if (finalText) {
      lines.push(`${indent}- ${finalText}`);
    }
    lines.push(...childLines);
  }

  return lines;
}

function parseDayOneMonthly(
  body: string,
  relativePath: string
): Omit<FileParseResult, 'filePath' | 'relativePath' | 'rule'> {
  const roots = parseOutlineTree(body);
  const entries: ParsedEntry[] = [];
  const multiEntryPhotoDates: string[] = [];
  const warnings: string[] = [];
  const daySeqMap = new Map<string, number>();

  for (const dayNode of roots) {
    const { cleaned: dayHeader, blockId: dayBlockId } = stripBlockId(dayNode.text);
    const dateMatch = dayHeader.match(DATE_HEADER_REGEX);
    if (!dateMatch) {
      warnings.push(`Skipped non-date top node in ${relativePath}: ${dayHeader.slice(0, 40)}`);
      continue;
    }

    const entryDate = `${dateMatch[1]}-${dateMatch[2]}-${dateMatch[3]}`;
    const entryMonthDay = `${dateMatch[2]}-${dateMatch[3]}`;

    const dayEntries: ParsedEntry[] = [];
    const dayPhotos: ParsedImage[] = [];
    const dayLevelTags = new Set<string>();
    for (const t of extractTags(dayHeader).tags) dayLevelTags.add(t);

    for (const section of dayNode.children) {
      const secTitle = section.text.trim();
      if (/^DayOne\s*照片$/i.test(secTitle) || secTitle === '照片') {
        const collectPhotoNodes = (nodes: OutlineNode[]) => {
          for (const n of nodes) {
            const { images } = extractImages(n.text);
            dayPhotos.push(...images);
            collectPhotoNodes(n.children);
          }
        };
        collectPhotoNodes(section.children);
        continue;
      }

      if (/^DayOne$/i.test(secTitle)) {
        for (const itemNode of section.children) {
          const { cleaned: rawItem, blockId: itemBlockId } = stripBlockId(itemNode.text);
          const timeMatch = rawItem.match(DAYONE_TIME_REGEX);
          let entryTime: string | null = null;
          let firstLine = rawItem;
          if (timeMatch) {
            const [h, m] = (timeMatch[1] ?? '').split(':');
            entryTime = `${String(Number(h)).padStart(2, '0')}:${m}`;
            firstLine = (timeMatch[2] ?? '').trim();
          }

          let weather: string | null = null;
          let location: string | null = null;
          const bodyNodes: OutlineNode[] = [];

          for (const child of itemNode.children) {
            const cText = child.text.trim();
            if (/^天气[：:]/.test(cText)) {
              weather = cText.replace(/^天气[：:]\s*/, '').trim() || null;
              continue;
            }
            if (/^地点[：:]/.test(cText)) {
              location = cText.replace(/^地点[：:]\s*/, '').trim() || null;
              continue;
            }
            bodyNodes.push(child);
          }

          const tagSet = new Set<string>(dayLevelTags);
          const itemImages: ParsedImage[] = [];
          const wikilinks = extractWikilinks(firstLine);

          const { cleaned: lineNoImg, images: headImgs } = extractImages(firstLine);
          itemImages.push(...headImgs);
          const { cleaned: headClean, tags: headTags } = extractTags(lineNoImg);
          for (const t of headTags) tagSet.add(t);

          const subLines = renderSubtreeMarkdown(
            bodyNodes,
            0,
            tagSet,
            itemImages,
            wikilinks
          );

          const mdParts: string[] = [];
          if (headClean) mdParts.push(headClean);
          if (subLines.length > 0) mdParts.push(subLines.join('\n'));
          const contentMd = mdParts.join('\n\n').trim();
          const contentPlain = markdownToPlainText(contentMd);

          const geoParts = extractCityFromLocation(location);
          const legacyMeta: LegacyMeta = {
            sourceFile: relativePath,
            ...(itemBlockId || dayBlockId ? { blockId: itemBlockId ?? dayBlockId } : {}),
            ...(wikilinks.length > 0 ? { wikilinks } : {}),
          };

          if (contentPlain || itemImages.length > 0) {
            const sortOrder = daySeqMap.get(entryDate) ?? 0;
            daySeqMap.set(entryDate, sortOrder + 1);
            dayEntries.push({
              clientId: `import:${relativePath}:${entryDate}:${sortOrder}`,
              entryDate,
              entryMonthDay,
              entryTime,
              title: null,
              contentMd,
              contentPlain,
              weather,
              location,
              country: geoParts.country,
              province: geoParts.province,
              city: geoParts.city,
              source: 'import_dayone',
              sortOrder,
              tags: Array.from(tagSet),
              images: itemImages,
              legacyMeta,
            });
          }
        }
      } else {
        // Any non-DayOne section inside a 2013-2017 file (treat as normal monthly entry)
        const tagSet = new Set<string>(dayLevelTags);
        const images: ParsedImage[] = [];
        const wikilinks = extractWikilinks(secTitle);
        const { cleaned: noImg, images: headImgs } = extractImages(secTitle);
        images.push(...headImgs);
        const { cleaned: headClean, tags: headTags } = extractTags(noImg);
        for (const t of headTags) tagSet.add(t);
        const subLines = renderSubtreeMarkdown(section.children, 0, tagSet, images, wikilinks);
        const contentMd = [headClean, subLines.join('\n')].filter(Boolean).join('\n\n').trim();
        const contentPlain = markdownToPlainText(contentMd);
        if (contentPlain || images.length > 0) {
          const seq = daySeqMap.get(entryDate) ?? 0;
          daySeqMap.set(entryDate, seq + 1);
          dayEntries.push({
            clientId: `import:${relativePath}:${entryDate}:${seq}`,
            entryDate,
            entryMonthDay,
            entryTime: null,
            title: null,
            contentMd,
            contentPlain,
            weather: null,
            location: null,
            country: null,
            province: null,
            city: null,
            source: 'import_dayone',
            sortOrder: seq,
            tags: Array.from(tagSet),
            images,
            legacyMeta: {
              sourceFile: relativePath,
              ...(dayBlockId ? { blockId: dayBlockId } : {}),
              ...(wikilinks.length > 0 ? { wikilinks } : {}),
            },
          });
        }
      }
    }

    // Attach DayOne photos to entries of that day
    if (dayPhotos.length > 0) {
      if (dayEntries.length === 1) {
        dayEntries[0]!.images.push(...dayPhotos);
      } else if (dayEntries.length > 1) {
        dayEntries[dayEntries.length - 1]!.images.push(...dayPhotos);
        multiEntryPhotoDates.push(entryDate);
      } else {
        dayEntries.push({
          clientId: `import:${relativePath}:${entryDate}:photos`,
          entryDate,
          entryMonthDay,
          entryTime: null,
          title: null,
          contentMd: '',
          contentPlain: '',
          weather: null,
          location: null,
          country: null,
          province: null,
          city: null,
          source: 'import_dayone',
          sortOrder: 0,
          tags: Array.from(dayLevelTags),
          images: dayPhotos,
          legacyMeta: {
            sourceFile: relativePath,
            ...(dayBlockId ? { blockId: dayBlockId } : {}),
          },
        });
      }
    }

    entries.push(...dayEntries);
  }

  return { entries, multiEntryPhotoDates, warnings };
}

function parseObsidianMonthly(
  body: string,
  relativePath: string
): Omit<FileParseResult, 'filePath' | 'relativePath' | 'rule'> {
  const roots = parseOutlineTree(body);
  const entries: ParsedEntry[] = [];
  const warnings: string[] = [];
  const daySeqMap = new Map<string, number>();

  for (const dayNode of roots) {
    const { cleaned: dayHeader, blockId: dayBlockId } = stripBlockId(dayNode.text);
    const dateMatch = dayHeader.match(DATE_HEADER_REGEX);
    if (!dateMatch) {
      warnings.push(`Skipped non-date top node in ${relativePath}: ${dayHeader.slice(0, 40)}`);
      continue;
    }

    const entryDate = `${dateMatch[1]}-${dateMatch[2]}-${dateMatch[3]}`;
    const entryMonthDay = `${dateMatch[2]}-${dateMatch[3]}`;
    const dayLevelTags = extractTags(dayHeader).tags;

    for (const l1 of dayNode.children) {
      const { cleaned: noBlock, blockId: itemBlockId } = stripBlockId(l1.text);
      const tagSet = new Set<string>(dayLevelTags);
      const images: ParsedImage[] = [];
      const wikilinks = extractWikilinks(noBlock);

      const { cleaned: headNoImg, images: headImgs } = extractImages(noBlock);
      images.push(...headImgs);
      const { cleaned: headClean, tags: headTags } = extractTags(headNoImg);
      for (const t of headTags) tagSet.add(t);

      const subLines = renderSubtreeMarkdown(l1.children, 0, tagSet, images, wikilinks);

      const mdParts: string[] = [];
      if (headClean) mdParts.push(headClean);
      if (subLines.length > 0) mdParts.push(subLines.join('\n'));
      const contentMd = mdParts.join('\n\n').trim();
      const contentPlain = markdownToPlainText(contentMd);

      if (!contentPlain && images.length === 0) {
        continue;
      }

      const sortOrder = daySeqMap.get(entryDate) ?? 0;
      daySeqMap.set(entryDate, sortOrder + 1);

      const legacyMeta: LegacyMeta = {
        sourceFile: relativePath,
        ...(itemBlockId || (sortOrder === 0 && dayBlockId)
          ? { blockId: itemBlockId ?? dayBlockId }
          : {}),
        ...(wikilinks.length > 0 ? { wikilinks } : {}),
      };

      entries.push({
        clientId: `import:${relativePath}:${entryDate}:${sortOrder}`,
        entryDate,
        entryMonthDay,
        entryTime: null,
        title: null,
        contentMd,
        contentPlain,
        weather: null,
        location: null,
        country: null,
        province: null,
        city: null,
        source: 'import_obsidian_monthly',
        sortOrder,
        tags: Array.from(tagSet),
        images,
        legacyMeta,
      });
    }
  }

  return { entries, multiEntryPhotoDates: [], warnings };
}

function parseCovidRecord(
  body: string,
  relativePath: string
): Omit<FileParseResult, 'filePath' | 'relativePath' | 'rule'> {
  const lines = body.split('\n');
  const entries: ParsedEntry[] = [];
  const headerPreamble: string[] = [];

  interface CovidBlock {
    entryDate: string;
    lines: string[];
  }
  const blocks: CovidBlock[] = [];
  let current: CovidBlock | null = null;

  for (const rawLine of lines) {
    // Skip H1 title
    if (/^#\s+/.test(rawLine.trim())) continue;
    const dayMatch = rawLine.match(/^\s*[-*]\s+\*\*(\d{4})(\d{2})(\d{2})\*\*\s*(.*)$/);
    if (dayMatch) {
      const entryDate = `${dayMatch[1]}-${dayMatch[2]}-${dayMatch[3]}`;
      const trailing = (dayMatch[4] ?? '').trim();
      current = { entryDate, lines: trailing ? [trailing] : [] };
      blocks.push(current);
      continue;
    }

    if (current) {
      current.lines.push(rawLine);
    } else if (rawLine.trim()) {
      headerPreamble.push(rawLine.trim());
    }
  }

  for (let idx = 0; idx < blocks.length; idx++) {
    const block = blocks[idx]!;
    const rawLines = idx === 0 && headerPreamble.length > 0
      ? [...headerPreamble, '', ...block.lines]
      : block.lines;

    const tagSet = new Set<string>(['健康']);
    const images: ParsedImage[] = [];
    const wikilinks: Array<{ raw: string; target: string; alias?: string }> = [];

    const cleanedLines: string[] = [];
    for (const line of rawLines) {
      for (const wl of extractWikilinks(line)) wikilinks.push(wl);
      const { cleaned: noImg, images: imgs } = extractImages(line);
      images.push(...imgs);
      // Normalize leading tabs to 2-space markdown indentation
      const leadingTabs = line.match(/^(\t+)/)?.[1]?.length ?? 0;
      const deindented = leadingTabs > 0 ? '  '.repeat(Math.max(0, leadingTabs - 1)) + noImg.replace(/^\t+/, '') : noImg;
      const { cleaned: noTags, tags } = extractTags(deindented);
      for (const t of tags) tagSet.add(t);
      if (noTags.trim() || cleanedLines.length > 0) {
        cleanedLines.push(noTags.replace(/^\*\s+/, '- '));
      }
    }

    const contentMd = cleanedLines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
    const contentPlain = markdownToPlainText(contentMd);
    if (!contentPlain && images.length === 0) continue;

    entries.push({
      clientId: `import:${relativePath}:${block.entryDate}:0`,
      entryDate: block.entryDate,
      entryMonthDay: block.entryDate.slice(5),
      entryTime: null,
      title: '新冠记录',
      contentMd,
      contentPlain,
      weather: null,
      location: null,
      country: null,
      province: null,
      city: null,
      source: 'import_obsidian_daily',
      sortOrder: 0,
      tags: Array.from(tagSet),
      images,
      legacyMeta: {
        sourceFile: relativePath,
        ...(wikilinks.length > 0 ? { wikilinks } : {}),
      },
    });
  }

  return { entries, multiEntryPhotoDates: [], warnings: [] };
}

function isEmptyTemplateLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) return true;
  if (/^[-*]\s*$/.test(trimmed)) return true;
  if (/^[-*]\s+\[\s*\]\s*$/.test(trimmed)) return true;
  return false;
}

function parseDailyFile(
  body: string,
  relativePath: string,
  filename: string
): Omit<FileParseResult, 'filePath' | 'relativePath' | 'rule'> {
  const fnMatch = filename.match(/^(\d{4})(\d{2})(\d{2})/);
  if (!fnMatch) {
    return { entries: [], multiEntryPhotoDates: [], warnings: [`Unrecognized daily filename: ${filename}`] };
  }
  const entryDate = `${fnMatch[1]}-${fnMatch[2]}-${fnMatch[3]}`;
  const entryMonthDay = `${fnMatch[2]}-${fnMatch[3]}`;

  const lines = body.split('\n');
  const tagSet = new Set<string>();
  const images: ParsedImage[] = [];
  const wikilinks: Array<{ raw: string; target: string; alias?: string }> = [];

  // Split into sections by ## heading while preserving fenced code blocks
  interface Section {
    heading: string | null;
    lines: string[];
  }
  const sections: Section[] = [{ heading: null, lines: [] }];
  let inCodeFence = false;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (trimmed.startsWith('```')) {
      inCodeFence = !inCodeFence;
      sections[sections.length - 1]!.lines.push(rawLine);
      continue;
    }
    if (inCodeFence) {
      sections[sections.length - 1]!.lines.push(rawLine);
      continue;
    }

    // Remove H1 title line
    if (/^#\s+/.test(trimmed)) {
      const { tags } = extractTags(trimmed);
      for (const t of tags) tagSet.add(t);
      continue;
    }

    // Remove pure date-tag metadata lines (e.g. "2026-09-14 #date/2026 #date/0914")
    if (/^\d{4}[-.]\d{2}[-.]\d{2}(?:\s+#date\/\S+)*\s*$/.test(trimmed)) {
      continue;
    }

    if (/^#{2,3}\s+/.test(trimmed)) {
      sections.push({ heading: trimmed, lines: [] });
      continue;
    }

    sections[sections.length - 1]!.lines.push(rawLine);
  }

  const keptBlocks: string[] = [];
  for (const sec of sections) {
    const processedLines: string[] = [];
    let inFence = false;
    let hasSubstantive = false;

    for (const rawLine of sec.lines) {
      const trimmed = rawLine.trim();
      if (trimmed.startsWith('```')) {
        inFence = !inFence;
        hasSubstantive = true;
        processedLines.push(rawLine);
        continue;
      }
      if (inFence) {
        hasSubstantive = true;
        processedLines.push(rawLine);
        continue;
      }

      for (const wl of extractWikilinks(rawLine)) wikilinks.push(wl);
      const { cleaned: noImg, images: lineImgs } = extractImages(rawLine);
      images.push(...lineImgs);

      // Preserve leading indentation (convert tabs to 2 spaces)
      const indentMatch = rawLine.match(/^([ \t]*)/);
      const indentStr = (indentMatch?.[1] ?? '').replace(/\t/g, '  ');
      const { cleaned: noTags, tags } = extractTags(noImg);
      for (const t of tags) tagSet.add(t);

      if (isEmptyTemplateLine(noTags)) {
        if (processedLines.length > 0 && processedLines[processedLines.length - 1] !== '') {
          processedLines.push('');
        }
        continue;
      }

      hasSubstantive = true;
      processedLines.push(`${indentStr}${noTags}`);
    }

    if (hasSubstantive) {
      const trimmedBody = processedLines.join('\n').trim();
      if (sec.heading) {
        keptBlocks.push(`${sec.heading}\n${trimmedBody}`);
      } else if (trimmedBody) {
        keptBlocks.push(trimmedBody);
      }
    }
  }

  const contentMd = keptBlocks.join('\n\n').trim();
  const contentPlain = markdownToPlainText(contentMd);

  if (!contentPlain && images.length === 0) {
    return { entries: [], multiEntryPhotoDates: [], warnings: [] };
  }

  return {
    entries: [
      {
        clientId: `import:${relativePath}:${entryDate}:0`,
        entryDate,
        entryMonthDay,
        entryTime: null,
        title: null,
        contentMd,
        contentPlain,
        weather: null,
        location: null,
        country: null,
        province: null,
        city: null,
        source: 'import_obsidian_daily',
        sortOrder: 0,
        tags: Array.from(tagSet),
        images,
        legacyMeta: {
          sourceFile: relativePath,
          ...(wikilinks.length > 0 ? { wikilinks } : {}),
        },
      },
    ],
    multiEntryPhotoDates: [],
    warnings: [],
  };
}

export function parseObsidianFile(
  filePath: string,
  relativePath: string,
  rawContent: string
): FileParseResult {
  const filename = path.basename(filePath);
  const body = stripFrontmatter(rawContent);

  // Rule C special: Covid record
  if (/新冠记录\.md$/i.test(filename)) {
    const res = parseCovidRecord(body, relativePath);
    if (res.entries.length === 0) {
      return {
        filePath,
        relativePath,
        rule: 'skipped',
        skipReason: 'empty_after_parse',
        ...res,
      };
    }
    return { filePath, relativePath, rule: 'covid', ...res };
  }

  // Monthly file: YYYYMM_日记.md
  const monthlyMatch = filename.match(/^(\d{4})(\d{2})_日记\.md$/);
  if (monthlyMatch) {
    const year = Number(monthlyMatch[1]);
    const isDayOne = year <= 2017 || /^\t\*\s+DayOne\b/m.test(body);
    const res = isDayOne
      ? parseDayOneMonthly(body, relativePath)
      : parseObsidianMonthly(body, relativePath);

    if (res.entries.length === 0) {
      return {
        filePath,
        relativePath,
        rule: 'skipped',
        skipReason: 'no_entries',
        ...res,
      };
    }
    return {
      filePath,
      relativePath,
      rule: isDayOne ? 'dayone' : 'monthly',
      ...res,
    };
  }

  // Daily file: YYYYMMDD*.md
  if (/^\d{8}.*\.md$/.test(filename)) {
    const res = parseDailyFile(body, relativePath, filename);
    if (res.entries.length === 0) {
      return {
        filePath,
        relativePath,
        rule: 'skipped',
        skipReason: 'empty_template',
        ...res,
      };
    }
    return { filePath, relativePath, rule: 'daily', ...res };
  }

  return {
    filePath,
    relativePath,
    rule: 'skipped',
    skipReason: 'unmatched_filename',
    entries: [],
    multiEntryPhotoDates: [],
    warnings: [],
  };
}
