/**
 * Shared text normalization, Markdown-to-plain conversion, city extraction,
 * and CJK-aware word counting helpers.
 */

export function markdownToPlainText(md: string): string {
  if (!md) return '';
  return (
    md
      // Remove fenced code block markers, keep code content
      .replace(/```[a-zA-Z0-9_-]*\n([\s\S]*?)```/g, '$1')
      // Replace inline images with empty
      .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
      // Replace markdown links [label](url) with label
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      // Replace obsidian wikilinks [[target|alias]] or [[target]] with alias or target
      .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
      .replace(/\[\[([^\]]+)\]\]/g, '$1')
      // Strip headings, blockquotes, list bullets, task checkboxes
      .replace(/^\s{0,3}#{1,6}\s+/gm, '')
      .replace(/^\s*>\s?/gm, '')
      .replace(/^\s*[-*+]\s+\[[ xX]\]\s+/gm, '')
      .replace(/^\s*[-*+]\s+/gm, '')
      .replace(/^\s*\d+\.\s+/gm, '')
      // Strip bold/italic/strikethrough/inline code
      .replace(/(\*\*|__)(.*?)\1/g, '$2')
      .replace(/(\*|_)(.*?)\1/g, '$2')
      .replace(/~~(.*?)~~/g, '$1')
      .replace(/`([^`]+)`/g, '$1')
      // Collapse excessive whitespace
      .replace(/\r\n/g, '\n')
      .replace(/[ \t]+/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
  );
}

/**
 * Count meaningful words/characters (each CJK character counts as 1, each alphanumeric word counts as 1).
 */
export function countWords(text: string): number {
  if (!text) return 0;
  const cjkMatches = text.match(/[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]/g);
  const cjkCount = cjkMatches ? cjkMatches.length : 0;
  const nonCjk = text.replace(/[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]/g, ' ');
  const latinMatches = nonCjk.match(/[a-zA-Z0-9]+/g);
  const latinCount = latinMatches ? latinMatches.length : 0;
  return cjkCount + latinCount;
}

/**
 * Build a concise excerpt from plain text.
 */
export function buildExcerpt(plain: string, maxLength = 120): string {
  const singleLine = plain.replace(/\s+/g, ' ').trim();
  if (singleLine.length <= maxLength) return singleLine;
  return singleLine.slice(0, maxLength).trimEnd() + '…';
}

const DIRECT_MUNICIPALITIES = ['北京市', '上海市', '天津市', '重庆市', '香港', '澳门'];

/**
 * Extract & normalize Chinese city name from raw DayOne/Obsidian location text.
 * Handles dirty OCR/export prefixes such as "国示例省示例市" -> "示例市".
 */
export function extractCityFromLocation(rawLocation: string | null | undefined): {
  city: string | null;
  province: string | null;
  country: string | null;
} {
  if (!rawLocation) {
    return { city: null, province: null, country: null };
  }

  let cleaned = rawLocation.trim();
  // Clean common DayOne export artifacts like "国示例省示例市" or "中国示例省示例市"
  cleaned = cleaned.replace(/^(?:中?国)/, '').trim();

  let country: string | null = null;
  if (/中国|北京|上海|天津|重庆|省|市|自治区|香港|澳门|台湾/.test(rawLocation)) {
    country = '中国';
  }

  let province: string | null = null;
  const provinceMatch = rawLocation.match(
    /(北京市|上海市|天津市|重庆市|香港特别行政区|澳门特别行政区|[\u4e00-\u9fff]{2,5}(?:省|自治区))/
  );
  if (provinceMatch?.[1]) {
    province = provinceMatch[1].replace(/^国/, '');
  }

  // Direct municipalities first
  for (const m of DIRECT_MUNICIPALITIES) {
    if (rawLocation.includes(m)) {
      return {
        city: m.endsWith('市') || m === '香港' || m === '澳门' ? m : `${m}市`,
        province: province ?? m,
        country: country ?? '中国',
      };
    }
  }

  // Try comma-separated segments first (e.g. "示例路 1号, 示例市, 示例省, 中国")
  const segments = rawLocation
    .split(/[,，、]/)
    .map((s) => s.trim().replace(/^(?:中?国)/, '').trim())
    .filter(Boolean);

  for (const seg of segments) {
    // Strip leading province name if concatenated, e.g. "示例省示例市"
    const afterProv = seg.replace(/^[\u4e00-\u9fff]{2,5}(?:省|自治区)/, '');
    const cityMatch = afterProv.match(/^([\u4e00-\u9fff]{2,7}市)/);
    if (cityMatch?.[1]) {
      return { city: cityMatch[1], province, country };
    }
    const zhouMatch = afterProv.match(/^([\u4e00-\u9fff]{2,8}(?:自治州|地区|盟))/);
    if (zhouMatch?.[1]) {
      return { city: zhouMatch[1], province, country };
    }
  }

  // Fallback regex over the whole string
  const cleanedFull = rawLocation
    .replace(/中?国[\u4e00-\u9fff]{2,5}(?:省|自治区)/g, '')
    .replace(/[\u4e00-\u9fff]{2,5}(?:省|自治区)/g, '');
  const fullCityMatch = cleanedFull.match(/([\u4e00-\u9fff]{2,6}市)/);
  if (fullCityMatch?.[1]) {
    return { city: fullCityMatch[1], province, country };
  }

  // Check well-known cities without "市" suffix
  const knownCities = [
    '成都', '资阳', '南充', '眉山', '乐山', '绵阳', '德阳', '雅安', '宜宾', '泸州', '内江', '自贡', '遂宁', '广安', '达州', '巴中', '广元', '攀枝花', '西昌',
    '北京', '上海', '广州', '深圳', '杭州', '南京', '苏州', '厦门', '泉州', '福州', '武汉', '长沙', '西安', '重庆', '天津', '青岛', '大连', '昆明', '丽江', '大理', '三亚', '海口', '桂林', '贵阳', '拉萨', '郑州', '合肥', '济南', '宁波', '无锡', '珠海', '佛山', '东莞',
  ];
  for (const kc of knownCities) {
    if (cleaned.includes(kc)) {
      return { city: `${kc}市`, province, country: country ?? '中国' };
    }
  }

  return { city: null, province, country };
}

/**
 * Normalize a location query for geocode cache lookup.
 */
export function normalizeLocationQuery(raw: string): string {
  return raw
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/[，、]/g, ',')
    .replace(/^国(?=[\u4e00-\u9fff]{2,5}(?:省|市|自治区))/, '中国')
    .toLowerCase();
}
