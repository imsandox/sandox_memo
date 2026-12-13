import type {
  ApiTokenDTO,
  AppSettingsDTO,
  AuthStatusDTO,
  BackfillGeocodeResultDTO,
  BackupDTO,
  BackupVerifyPreviewDTO,
  CalendarStatsDTO,
  EntryDetailDTO,
  EntryDTO,
  GalleryMediaItemDTO,
  GeocodeCandidateDTO,
  HeatmapResponseDTO,
  MapPointDTO,
  MediaDTO,
  MediaStatsDTO,
  MissingGeoEntryDTO,
  OnThisDayResponseDTO,
  PaginatedResponse,
  SavedPlaceDTO,
  SessionDTO,
  StatsOverviewDTO,
  TagDTO,
  TokenScope,
} from '@sandox-memo/shared';

export class ApiError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const isFormData = typeof FormData !== 'undefined' && init?.body instanceof FormData;
  const res = await fetch(path, {
    credentials: 'include',
    ...init,
    headers: {
      ...(init?.body && !isFormData ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers ?? {}),
    },
  });

  if (!res.ok) {
    let code = 'HTTP_ERROR';
    let message = `请求失败 (${res.status})`;
    try {
      const body = await res.json();
      if (body?.error?.code) code = body.error.code;
      if (body?.error?.message) message = body.error.message;
    } catch {
      // ignore non-json
    }
    throw new ApiError(res.status, code, message);
  }

  return (await res.json()) as T;
}

export interface EntriesQuery {
  year?: number;
  month?: number;
  date?: string;
  from?: string;
  to?: string;
  tags?: string[];
  tagMode?: 'and' | 'or';
  city?: string;
  hasMedia?: boolean;
  pinned?: boolean;
  deleted?: boolean;
  q?: string;
  cursor?: string;
  limit?: number;
}

export interface MapPointsQuery {
  year?: number;
  month?: number;
  date?: string;
  from?: string;
  to?: string;
  tags?: string[];
  city?: string;
}

export interface MediaQuery {
  year?: number;
  month?: number;
  tag?: string;
  city?: string;
  cursor?: string;
  limit?: number;
}

function buildSearchParams(obj: Record<string, unknown>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null || v === '') continue;
    if (Array.isArray(v)) {
      for (const item of v) {
        if (item !== undefined && item !== null && item !== '') {
          sp.append(k, String(item));
        }
      }
    } else {
      sp.set(k, String(v));
    }
  }
  const str = sp.toString();
  return str ? `?${str}` : '';
}

export const api = {
  getAuthStatus: () => request<AuthStatusDTO>('/api/v1/auth/status'),
  setup: (username: string, password: string) =>
    request<{ ok: boolean }>('/api/v1/auth/setup', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),
  login: (username: string, password: string) =>
    request<{ ok: boolean }>('/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),
  logout: () => request<{ ok: boolean }>('/api/v1/auth/logout', { method: 'POST' }),
  changePassword: (currentPassword: string, newPassword: string) =>
    request<{ ok: boolean }>('/api/v1/auth/password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    }),
  getSessions: () => request<{ items: SessionDTO[] }>('/api/v1/auth/sessions'),
  revokeOtherSessions: () =>
    request<{ ok: boolean; revokedCount: number }>('/api/v1/auth/sessions/revoke-others', {
      method: 'POST',
    }),

  getTokens: () => request<{ items: ApiTokenDTO[] }>('/api/v1/tokens'),
  createToken: (name: string, scope: TokenScope) =>
    request<{ token: ApiTokenDTO; plainToken: string }>('/api/v1/tokens', {
      method: 'POST',
      body: JSON.stringify({ name, scope }),
    }),
  revokeToken: (id: string) =>
    request<{ ok: boolean }>(`/api/v1/tokens/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  getEntries: (query: EntriesQuery = {}) => {
    const qs = buildSearchParams({
      year: query.year,
      month: query.month,
      date: query.date,
      from: query.from,
      to: query.to,
      tag: query.tags,
      tagMode: query.tagMode,
      city: query.city,
      hasMedia: query.hasMedia,
      pinned: query.pinned,
      deleted: query.deleted,
      q: query.q,
      cursor: query.cursor,
      limit: query.limit ?? 20,
    });
    return request<PaginatedResponse<EntryDTO>>(`/api/v1/entries${qs}`);
  },
  getEntry: (id: string) => request<EntryDetailDTO>(`/api/v1/entries/${encodeURIComponent(id)}`),
  createEntry: (payload: {
    entryDate: string;
    entryTime?: string | null;
    title?: string | null;
    contentMd: string;
    weather?: string | null;
    location?: string | null;
    placeName?: string | null;
    country?: string | null;
    province?: string | null;
    city?: string | null;
    district?: string | null;
    latitude?: number | null;
    longitude?: number | null;
    autoGeocode?: boolean;
    tags?: string[];
    mediaIds?: string[];
    pinned?: boolean;
    clientId?: string;
  }) =>
    request<EntryDTO>('/api/v1/entries', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateEntry: (
    id: string,
    payload: {
      entryDate?: string;
      entryTime?: string | null;
      title?: string | null;
      contentMd?: string;
      weather?: string | null;
      location?: string | null;
      placeName?: string | null;
      country?: string | null;
      province?: string | null;
      city?: string | null;
      district?: string | null;
      latitude?: number | null;
      longitude?: number | null;
      autoGeocode?: boolean;
      tags?: string[];
      mediaIds?: string[];
      pinned?: boolean;
    }
  ) =>
    request<EntryDTO>(`/api/v1/entries/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteEntry: (id: string, permanent = false) =>
    request<{ ok: boolean; id: string; permanent: boolean }>(
      `/api/v1/entries/${encodeURIComponent(id)}${permanent ? '?permanent=true' : ''}`,
      { method: 'DELETE' }
    ),
  restoreEntry: (id: string) =>
    request<EntryDTO>(`/api/v1/entries/${encodeURIComponent(id)}/restore`, {
      method: 'POST',
    }),
  getMissingGeoEntries: (limit = 100) =>
    request<{ items: MissingGeoEntryDTO[]; total: number }>(
      `/api/v1/entries/missing-geo?limit=${limit}`
    ),
  backfillGeocode: (limit = 30) =>
    request<BackfillGeocodeResultDTO>('/api/v1/entries/backfill-geocode', {
      method: 'POST',
      body: JSON.stringify({ limit }),
    }),
  getRandomEntries: (limit = 5) =>
    request<{ items: EntryDTO[] }>(`/api/v1/entries/random?limit=${limit}`),
  getOnThisDay: (monthDay?: string, windowDays = 0) => {
    const qs = buildSearchParams({ monthDay, windowDays });
    return request<OnThisDayResponseDTO>(`/api/v1/on-this-day${qs}`);
  },

  getMedia: (query: MediaQuery = {}) => {
    const qs = buildSearchParams({
      year: query.year,
      month: query.month,
      tag: query.tag,
      city: query.city,
      cursor: query.cursor,
      limit: query.limit ?? 48,
    });
    return request<PaginatedResponse<GalleryMediaItemDTO>>(`/api/v1/media${qs}`);
  },
  uploadMedia: (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return request<MediaDTO & { deduplicated?: boolean }>('/api/v1/media', {
      method: 'POST',
      body: fd,
    });
  },
  getMediaStats: () => request<MediaStatsDTO>('/api/v1/media/stats'),
  deleteMedia: (id: string, force = false) =>
    request<{ ok: boolean }>(
      `/api/v1/media/${encodeURIComponent(id)}${force ? '?force=true' : ''}`,
      { method: 'DELETE' }
    ),
  cleanupOrphanMedia: (minAgeHours = 24) =>
    request<{ deletedCount: number; freedBytes: number }>('/api/v1/media/cleanup-orphans', {
      method: 'POST',
      body: JSON.stringify({ minAgeHours }),
    }),
  rebuildThumbs: (force = false) =>
    request<{ rebuiltCount: number; failedCount: number }>('/api/v1/media/rebuild-thumbs', {
      method: 'POST',
      body: JSON.stringify({ force }),
    }),

  getTags: () => request<{ items: TagDTO[] }>('/api/v1/tags'),
  createTag: (payload: { name: string; color?: string | null; isPinned?: boolean }) =>
    request<TagDTO>('/api/v1/tags', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateTag: (
    id: number,
    payload: { name?: string; color?: string | null; isPinned?: boolean }
  ) =>
    request<TagDTO>(`/api/v1/tags/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  mergeTags: (sourceTagId: number, targetTagId: number) =>
    request<{ ok: boolean; targetTag: TagDTO }>('/api/v1/tags/merge', {
      method: 'POST',
      body: JSON.stringify({ sourceTagId, targetTagId }),
    }),
  deleteTag: (id: number) =>
    request<{ ok: boolean; id: number }>(`/api/v1/tags/${id}`, {
      method: 'DELETE',
    }),

  geocode: (query: string, cityHint?: string) =>
    request<{
      status: 'resolved' | 'ambiguous' | 'failed';
      candidates: GeocodeCandidateDTO[];
      cached: boolean;
    }>('/api/v1/geocode', {
      method: 'POST',
      body: JSON.stringify({ query, cityHint }),
    }),
  getPlaces: () => request<{ items: SavedPlaceDTO[] }>('/api/v1/places'),
  createPlace: (payload: {
    alias: string;
    keywords?: string[];
    placeName?: string | null;
    location?: string | null;
    country?: string | null;
    province?: string | null;
    city?: string | null;
    district?: string | null;
    latitude: number;
    longitude: number;
  }) =>
    request<SavedPlaceDTO>('/api/v1/places', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updatePlace: (
    id: number,
    payload: Partial<{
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
    }>
  ) =>
    request<SavedPlaceDTO>(`/api/v1/places/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deletePlace: (id: number) =>
    request<{ ok: boolean; id: number }>(`/api/v1/places/${id}`, {
      method: 'DELETE',
    }),

  getBackups: () => request<{ items: BackupDTO[]; totalBytes: number }>('/api/v1/backups'),
  createBackup: (note?: string) =>
    request<BackupDTO>('/api/v1/backups', {
      method: 'POST',
      body: JSON.stringify({ note }),
    }),
  deleteBackup: (id: string) =>
    request<{ ok: boolean; id: string }>(`/api/v1/backups/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  verifyBackupFile: (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return request<BackupVerifyPreviewDTO>('/api/v1/backups/verify', {
      method: 'POST',
      body: fd,
    });
  },
  verifyBackupById: (backupId: string) =>
    request<BackupVerifyPreviewDTO>('/api/v1/backups/verify', {
      method: 'POST',
      body: JSON.stringify({ backupId }),
    }),
  restoreBackup: (payload: { restoreToken?: string; backupId?: string; confirmWord: string }) =>
    request<{
      ok: boolean;
      preRestoreBackup: BackupDTO;
      restoredEntries: number;
      restoredMedia: number;
    }>('/api/v1/backups/restore', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getMapPoints: (query: MapPointsQuery = {}) => {
    const qs = buildSearchParams({
      year: query.year,
      month: query.month,
      date: query.date,
      from: query.from,
      to: query.to,
      tag: query.tags,
      city: query.city,
    });
    return request<{ items: MapPointDTO[]; total: number }>(`/api/v1/map/points${qs}`);
  },

  getStatsOverview: () => request<StatsOverviewDTO>('/api/v1/stats/overview'),
  getStatsHeatmap: (year?: number) => {
    const qs = year ? `?year=${year}` : '';
    return request<HeatmapResponseDTO>(`/api/v1/stats/heatmap${qs}`);
  },
  getStatsCalendar: () => request<CalendarStatsDTO>('/api/v1/stats/calendar'),

  getSettings: () => request<AppSettingsDTO>('/api/v1/settings'),
  updateSettings: (patch: Partial<AppSettingsDTO>) =>
    request<AppSettingsDTO>('/api/v1/settings', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
};
