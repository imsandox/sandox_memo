import fs from 'node:fs';
import path from 'node:path';
import type {
  AuthStatusDTO,
  BackupDTO,
  EntryDTO,
  EntryDetailDTO,
  GeocodeCandidateDTO,
  MediaDTO,
  OnThisDayResponseDTO,
  PaginatedResponse,
  SavedPlaceDTO,
  TagDTO,
} from '@sandox-memo/shared';
import { CliError, ExitCode } from './errors.js';

export interface GeocodeResultDTO {
  status: 'resolved' | 'ambiguous' | 'failed';
  candidates: GeocodeCandidateDTO[];
  cached: boolean;
}

export type FetchLike = typeof fetch;

const MIME_BY_EXT: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.heic': 'image/heic',
  '.avif': 'image/avif',
};

export interface SmemoClientOptions {
  url: string;
  token: string;
  fetchImpl?: FetchLike;
}

interface ApiErrorBody {
  error?: {
    code?: string;
    message?: string;
    details?: Record<string, unknown>;
  };
}

export class SmemoApiClient {
  private readonly baseUrl: string;
  private readonly token: string;
  private readonly fetchImpl: FetchLike;

  constructor(opts: SmemoClientOptions) {
    if (!opts.url) {
      throw new CliError(
        '未配置服务器地址。请运行 `smemo config set --url <URL>` 或设置 SMEMO_URL 环境变量。',
        ExitCode.VALIDATION,
        'MISSING_URL'
      );
    }
    this.baseUrl = opts.url.replace(/\/+$/, '');
    this.token = opts.token;
    this.fetchImpl = opts.fetchImpl ?? fetch;
  }

  private buildHeaders(requireAuth: boolean, extra: Record<string, string> = {}): Record<string, string> {
    const headers: Record<string, string> = { ...extra };
    if (this.token) {
      headers['Authorization'] = `Bearer ${this.token}`;
    } else if (requireAuth) {
      throw new CliError(
        '未配置 API Token。请运行 `smemo config set --token <TOKEN>` 或设置 SMEMO_TOKEN 环境变量。',
        ExitCode.AUTH,
        'MISSING_TOKEN'
      );
    }
    return headers;
  }

  private async requestRaw(
    method: string,
    apiPath: string,
    options: {
      requireAuth?: boolean;
      body?: RequestInit['body'];
      headers?: Record<string, string>;
      query?: Record<string, string | number | boolean | string[] | undefined>;
    } = {}
  ): Promise<Response> {
    const requireAuth = options.requireAuth ?? true;
    const url = new URL(`${this.baseUrl}${apiPath}`);
    if (options.query) {
      for (const [k, v] of Object.entries(options.query)) {
        if (v === undefined) continue;
        if (Array.isArray(v)) {
          for (const item of v) {
            url.searchParams.append(k, item);
          }
        } else {
          url.searchParams.set(k, String(v));
        }
      }
    }

    let res: Response;
    try {
      res = await this.fetchImpl(url.toString(), {
        method,
        headers: this.buildHeaders(requireAuth, options.headers),
        body: options.body ?? undefined,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new CliError(
        `无法连接到服务器 ${this.baseUrl}: ${msg}`,
        ExitCode.NETWORK,
        'NETWORK_UNREACHABLE'
      );
    }

    if (!res.ok) {
      let body: ApiErrorBody | null = null;
      try {
        body = (await res.json()) as ApiErrorBody;
      } catch {
        // non-JSON response
      }
      const code = body?.error?.code ?? `HTTP_${res.status}`;
      const message = body?.error?.message ?? `请求失败 (HTTP ${res.status})`;
      const details = body?.error?.details;

      if (res.status === 401 || res.status === 403) {
        throw new CliError(message, ExitCode.AUTH, code, details);
      }
      if (res.status === 400 || res.status === 422) {
        throw new CliError(message, ExitCode.VALIDATION, code, details);
      }
      throw new CliError(message, ExitCode.ERROR, code, details);
    }

    return res;
  }

  private async requestJson<T>(
    method: string,
    apiPath: string,
    options: {
      requireAuth?: boolean;
      json?: unknown;
      query?: Record<string, string | number | boolean | string[] | undefined>;
    } = {}
  ): Promise<T> {
    const headers: Record<string, string> = {};
    let body: string | undefined;
    if (options.json !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(options.json);
    }
    const res = await this.requestRaw(method, apiPath, {
      requireAuth: options.requireAuth,
      headers,
      body,
      query: options.query,
    });
    return (await res.json()) as T;
  }

  async health(): Promise<{ status: string; version: string; timestamp: string }> {
    return this.requestJson('GET', '/api/v1/health', { requireAuth: false });
  }

  async authStatus(): Promise<AuthStatusDTO> {
    return this.requestJson('GET', '/api/v1/auth/status', { requireAuth: false });
  }

  async uploadImage(filePath: string): Promise<MediaDTO & { deduplicated?: boolean }> {
    const resolved = path.resolve(filePath);
    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
      throw new CliError(`图片文件不存在: ${filePath}`, ExitCode.VALIDATION, 'FILE_NOT_FOUND');
    }
    const ext = path.extname(resolved).toLowerCase();
    const mime = MIME_BY_EXT[ext] ?? 'application/octet-stream';
    const data = fs.readFileSync(resolved);
    const filename = path.basename(resolved);

    const form = new FormData();
    form.append('file', new Blob([data], { type: mime }), filename);

    const res = await this.requestRaw('POST', '/api/v1/media', {
      requireAuth: true,
      body: form,
    });
    return (await res.json()) as MediaDTO & { deduplicated?: boolean };
  }

  async createEntry(payload: Record<string, unknown>): Promise<EntryDTO> {
    return this.requestJson<EntryDTO>('POST', '/api/v1/entries', {
      json: payload,
    });
  }

  async listEntries(query: {
    year?: number;
    month?: number;
    date?: string;
    from?: string;
    to?: string;
    tag?: string[];
    tagMode?: 'and' | 'or';
    city?: string;
    hasMedia?: boolean;
    pinned?: boolean;
    deleted?: boolean;
    q?: string;
    cursor?: string;
    page?: number;
    limit?: number;
  }): Promise<PaginatedResponse<EntryDTO>> {
    return this.requestJson<PaginatedResponse<EntryDTO>>('GET', '/api/v1/entries', {
      query: {
        year: query.year,
        month: query.month,
        date: query.date,
        from: query.from,
        to: query.to,
        tag: query.tag && query.tag.length > 0 ? query.tag : undefined,
        tagMode: query.tagMode,
        city: query.city,
        hasMedia: query.hasMedia !== undefined ? (query.hasMedia ? 'true' : 'false') : undefined,
        pinned: query.pinned !== undefined ? (query.pinned ? 'true' : 'false') : undefined,
        deleted: query.deleted !== undefined ? (query.deleted ? 'true' : 'false') : undefined,
        q: query.q,
        cursor: query.cursor,
        page: query.page,
        limit: query.limit,
      },
    });
  }

  async getEntry(id: string): Promise<EntryDetailDTO> {
    return this.requestJson<EntryDetailDTO>('GET', `/api/v1/entries/${encodeURIComponent(id)}`);
  }

  async updateEntry(id: string, payload: Record<string, unknown>): Promise<EntryDTO> {
    return this.requestJson<EntryDTO>('PATCH', `/api/v1/entries/${encodeURIComponent(id)}`, {
      json: payload,
    });
  }

  async deleteEntry(id: string, permanent = false): Promise<{ ok: boolean; id: string; permanent: boolean }> {
    return this.requestJson('DELETE', `/api/v1/entries/${encodeURIComponent(id)}`, {
      query: permanent ? { permanent: 'true' } : undefined,
    });
  }

  async restoreEntry(id: string): Promise<EntryDTO> {
    return this.requestJson<EntryDTO>('POST', `/api/v1/entries/${encodeURIComponent(id)}/restore`);
  }

  async onThisDay(monthDay?: string, windowDays = 0): Promise<OnThisDayResponseDTO> {
    return this.requestJson<OnThisDayResponseDTO>('GET', '/api/v1/on-this-day', {
      query: {
        monthDay,
        windowDays,
      },
    });
  }

  async listTags(): Promise<{ items: TagDTO[] }> {
    return this.requestJson<{ items: TagDTO[] }>('GET', '/api/v1/tags');
  }

  async geocode(
    query: string,
    opts?: { cityHint?: string; provider?: 'amap' | 'nominatim' }
  ): Promise<GeocodeResultDTO> {
    return this.requestJson<GeocodeResultDTO>('POST', '/api/v1/geocode', {
      json: {
        query,
        cityHint: opts?.cityHint,
        provider: opts?.provider,
      },
    });
  }

  async listPlaces(): Promise<{ items: SavedPlaceDTO[] }> {
    return this.requestJson<{ items: SavedPlaceDTO[] }>('GET', '/api/v1/places');
  }

  async createPlace(payload: {
    alias: string;
    keywords: string[];
    placeName?: string;
    location?: string;
    country?: string;
    province?: string;
    city?: string;
    district?: string;
    latitude: number;
    longitude: number;
  }): Promise<SavedPlaceDTO> {
    return this.requestJson<SavedPlaceDTO>('POST', '/api/v1/places', {
      json: payload,
    });
  }

  async deletePlace(id: number): Promise<{ ok: boolean; id: number }> {
    return this.requestJson('DELETE', `/api/v1/places/${id}`);
  }

  async listBackups(): Promise<{
    items: BackupDTO[];
    totalSizeBytes: number;
    storageStats: {
      dbSizeBytes: number;
      assetsSizeBytes: number;
      thumbsSizeBytes: number;
      backupsSizeBytes: number;
    };
  }> {
    return this.requestJson('GET', '/api/v1/backups');
  }

  async createBackup(note?: string): Promise<BackupDTO> {
    return this.requestJson<BackupDTO>('POST', '/api/v1/backups', {
      json: note ? { note } : {},
    });
  }

  async downloadBackup(id: string, outputPath: string): Promise<{ outputPath: string; sizeBytes: number }> {
    const res = await this.requestRaw('GET', `/api/v1/backups/${encodeURIComponent(id)}/download`);
    const buf = Buffer.from(await res.arrayBuffer());
    const resolved = path.resolve(outputPath);
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
    fs.writeFileSync(resolved, buf);
    return { outputPath: resolved, sizeBytes: buf.byteLength };
  }
}
