import {
  extractCityFromLocation,
  gcj02ToWgs84,
  normalizeLocationQuery,
  type GeocodeCandidateDTO,
  type GeocoderProvider,
} from '@sandox-memo/shared';
import type { ServerConfig } from '../config.js';
import type { DbContext } from '../db/client.js';

export interface GeocodeResult {
  status: 'resolved' | 'ambiguous' | 'failed';
  candidates: GeocodeCandidateDTO[];
  cached: boolean;
}

export interface GeocodeOptions {
  cityHint?: string;
  provider?: GeocoderProvider;
  skipExternal?: boolean;
  fetchImpl?: typeof fetch;
}

interface SavedPlaceRow {
  id: number;
  alias: string;
  keywords_json: string | null;
  place_name: string | null;
  location: string | null;
  country: string | null;
  province: string | null;
  city: string | null;
  district: string | null;
  latitude: number;
  longitude: number;
}

interface CacheRow {
  query_normalized: string;
  provider: string;
  latitude: number | null;
  longitude: number | null;
  place_name: string | null;
  country: string | null;
  province: string | null;
  city: string | null;
  district: string | null;
  raw_json: string | null;
}

function normalizeAmapField(val: unknown): string | null {
  if (typeof val === 'string' && val.trim().length > 0) return val.trim();
  if (Array.isArray(val) && val.length > 0 && typeof val[0] === 'string' && val[0].trim()) {
    return val[0].trim();
  }
  return null;
}

export async function geocodeLocation(
  dbCtx: DbContext,
  config: ServerConfig,
  rawQuery: string,
  options: GeocodeOptions = {}
): Promise<GeocodeResult> {
  const query = rawQuery.trim();
  if (!query) {
    return { status: 'failed', candidates: [], cached: false };
  }

  const normalized = normalizeLocationQuery(query);

  // 1. Check saved_places aliases & keywords first
  const savedRows = dbCtx.sqlite
    .prepare('SELECT * FROM saved_places')
    .all() as SavedPlaceRow[];

  for (const place of savedRows) {
    const aliasNorm = normalizeLocationQuery(place.alias);
    let keywords: string[] = [];
    if (place.keywords_json) {
      try {
        const parsed = JSON.parse(place.keywords_json);
        if (Array.isArray(parsed)) {
          keywords = parsed.filter((k): k is string => typeof k === 'string');
        }
      } catch {
        // ignore invalid json
      }
    }

    const matched =
      aliasNorm === normalized ||
      keywords.some((kw) => normalizeLocationQuery(kw) === normalized);

    if (matched) {
      return {
        status: 'resolved',
        cached: true,
        candidates: [
          {
            provider: 'alias',
            placeName: place.place_name ?? place.alias,
            formattedAddress: place.location ?? place.alias,
            country: place.country,
            province: place.province,
            city: place.city,
            district: place.district,
            latitude: place.latitude,
            longitude: place.longitude,
            confidence: 1,
          },
        ],
      };
    }
  }

  // 2. Check geocode_cache
  const cached = dbCtx.sqlite
    .prepare('SELECT * FROM geocode_cache WHERE query_normalized = ? LIMIT 1')
    .get(normalized) as CacheRow | undefined;

  if (cached) {
    if (cached.latitude !== null && cached.longitude !== null) {
      return {
        status: 'resolved',
        cached: true,
        candidates: [
          {
            provider: (cached.provider as GeocodeCandidateDTO['provider']) || 'nominatim',
            placeName: cached.place_name,
            formattedAddress: query,
            country: cached.country,
            province: cached.province,
            city: cached.city,
            district: cached.district,
            latitude: cached.latitude,
            longitude: cached.longitude,
          },
        ],
      };
    }
    return { status: 'failed', candidates: [], cached: true };
  }

  if (options.skipExternal) {
    return { status: 'failed', candidates: [], cached: false };
  }

  const provider = options.provider ?? config.geocoderProvider;
  const fetchFn = options.fetchImpl ?? fetch;

  let candidates: GeocodeCandidateDTO[] = [];
  let rawPayload: unknown = null;

  try {
    if (provider === 'amap' && config.amapApiKey) {
      const amapRes = await queryAmap(query, config.amapApiKey, options.cityHint, fetchFn);
      candidates = amapRes.candidates;
      rawPayload = amapRes.raw;
      // If AMap missed an English/Latin address (common in DayOne exports), fall back to Nominatim
      if (candidates.length === 0 && /[a-zA-Z]{3,}/.test(query)) {
        const nomRes = await queryNominatim(query, fetchFn).catch(() => null);
        if (nomRes && nomRes.candidates.length > 0) {
          candidates = nomRes.candidates;
          rawPayload = nomRes.raw;
        }
      }
    } else {
      const nomRes = await queryNominatim(query, fetchFn);
      candidates = nomRes.candidates;
      rawPayload = nomRes.raw;
    }
  } catch {
    // Do NOT cache transient errors (network timeouts, QPS rate limits, 5xx)
    return { status: 'failed', candidates: [], cached: false };
  }

  const now = new Date().toISOString();
  const top = candidates[0];

  if (top) {
    dbCtx.sqlite
      .prepare(
        `INSERT OR REPLACE INTO geocode_cache
         (query_normalized, provider, latitude, longitude, place_name, country, province, city, district, raw_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        normalized,
        top.provider,
        top.latitude,
        top.longitude,
        top.placeName,
        top.country,
        top.province,
        top.city,
        top.district,
        rawPayload ? JSON.stringify(rawPayload).slice(0, 4000) : null,
        now
      );

    return {
      status: candidates.length > 1 ? 'resolved' : 'resolved',
      candidates,
      cached: false,
    };
  }

  // Cache negative result so repeated runs don't hammer provider
  dbCtx.sqlite
    .prepare(
      `INSERT OR REPLACE INTO geocode_cache
       (query_normalized, provider, latitude, longitude, place_name, country, province, city, district, raw_json, created_at)
       VALUES (?, ?, NULL, NULL, NULL, NULL, NULL, NULL, NULL, ?, ?)`
    )
    .run(normalized, provider, rawPayload ? JSON.stringify(rawPayload).slice(0, 2000) : null, now);

  return { status: 'failed', candidates: [], cached: false };
}

async function queryAmap(
  query: string,
  apiKey: string,
  cityHint: string | undefined,
  fetchFn: typeof fetch
): Promise<{ candidates: GeocodeCandidateDTO[]; raw: unknown }> {
  // Clean DayOne reverse-comma Chinese addresses for AMap (e.g. "示例路 1号, 示例市, 示例省, 中国" -> "示例省示例市示例路 1号")
  const cleanedAddress = reorderCommaAddress(query);
  const url = new URL('https://restapi.amap.com/v3/geocode/geo');
  url.searchParams.set('address', cleanedAddress);
  url.searchParams.set('key', apiKey);
  if (cityHint) {
    url.searchParams.set('city', cityHint);
  }

  const res = await fetchFn(url.toString(), { signal: AbortSignal.timeout(8000) });
  if (!res.ok) {
    throw new Error(`AMap HTTP ${res.status}`);
  }
  const data = (await res.json()) as {
    status?: string;
    info?: string;
    infocode?: string;
    geocodes?: Array<{
      formatted_address?: string;
      country?: string;
      province?: unknown;
      city?: unknown;
      district?: unknown;
      location?: string;
    }>;
  };

  if (data.status === '0' && (data.infocode === '10021' || data.info?.includes('QPS'))) {
    throw new Error(`AMap rate limited: ${data.info ?? data.infocode}`);
  }

  const candidates: GeocodeCandidateDTO[] = [];
  if (data.status === '1' && Array.isArray(data.geocodes)) {
    for (const g of data.geocodes.slice(0, 5)) {
      if (!g.location) continue;
      const [lngStr, latStr] = g.location.split(',');
      const gcjLat = Number(latStr);
      const gcjLng = Number(lngStr);
      if (!Number.isFinite(gcjLat) || !Number.isFinite(gcjLng)) continue;

      // AMap returns GCJ-02; strictly convert to WGS-84 before storing
      const wgs = gcj02ToWgs84(gcjLat, gcjLng);
      const province = normalizeAmapField(g.province);
      const city = normalizeAmapField(g.city) ?? province;
      const district = normalizeAmapField(g.district);

      candidates.push({
        provider: 'amap',
        placeName: g.formatted_address ?? query,
        formattedAddress: g.formatted_address ?? query,
        country: normalizeAmapField(g.country) ?? '中国',
        province,
        city,
        district,
        latitude: Number(wgs.lat.toFixed(6)),
        longitude: Number(wgs.lng.toFixed(6)),
      });
    }
  }

  return { candidates, raw: data };
}

async function queryNominatim(
  query: string,
  fetchFn: typeof fetch
): Promise<{ candidates: GeocodeCandidateDTO[]; raw: unknown }> {
  const cleaned = reorderCommaAddress(query);
  const url = new URL('https://nominatim.openstreetmap.org/search');
  url.searchParams.set('q', cleaned);
  url.searchParams.set('format', 'jsonv2');
  url.searchParams.set('addressdetails', '1');
  url.searchParams.set('accept-language', 'zh-CN,zh,en');
  url.searchParams.set('limit', '5');

  const res = await fetchFn(url.toString(), {
    headers: {
      'User-Agent': 'SandoxMemo/1.0 (self-hosted personal diary)',
    },
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) {
    throw new Error(`Nominatim HTTP ${res.status}`);
  }
  const data = (await res.json()) as Array<{
    lat?: string;
    lon?: string;
    name?: string;
    display_name?: string;
    address?: {
      country?: string;
      state?: string;
      province?: string;
      city?: string;
      county?: string;
      town?: string;
      suburb?: string;
      city_district?: string;
    };
  }>;

  const candidates: GeocodeCandidateDTO[] = [];
  if (Array.isArray(data)) {
    for (const item of data) {
      const lat = Number(item.lat);
      const lng = Number(item.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;

      const addr = item.address ?? {};
      const extracted = extractCityFromLocation(item.display_name ?? query);
      const province = addr.state ?? addr.province ?? extracted.province;
      const city = addr.city ?? extracted.city ?? addr.county ?? province;
      const district = addr.city_district ?? addr.suburb ?? addr.county ?? addr.town ?? null;

      candidates.push({
        provider: 'nominatim',
        placeName: item.name || item.display_name || query,
        formattedAddress: item.display_name || query,
        country: addr.country ?? extracted.country,
        province,
        city,
        district,
        latitude: Number(lat.toFixed(6)),
        longitude: Number(lng.toFixed(6)),
      });
    }
  }

  return { candidates, raw: data };
}

export function reorderCommaAddress(raw: string): string {
  const trimmed = raw.trim().replace(/^国(?=[\u4e00-\u9fff]{2,5}(?:省|市|自治区))/, '中国');
  const parts = trimmed
    .split(/[,，]/)
    .map((p) => p.trim())
    .filter(Boolean);
  // If DayOne format like "示例路 1号, 示例市, 示例省, 中国" (last part is China/province), reverse to Chinese order
  if (parts.length >= 2 && /中国|省|市/.test(parts[parts.length - 1] ?? '')) {
    return [...parts].reverse().join('');
  }
  return trimmed;
}
