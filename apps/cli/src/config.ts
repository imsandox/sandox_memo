import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CliError, ExitCode } from './errors.js';

export interface SmemoStoredConfig {
  url?: string;
  token?: string;
}

export interface ResolvedConfig {
  url: string;
  token: string;
  configPath: string;
  sources: {
    url: 'flag' | 'env' | 'file' | 'none';
    token: 'flag' | 'env' | 'file' | 'none';
  };
}

export function getDefaultConfigPath(env: NodeJS.ProcessEnv = process.env): string {
  if (env.SMEMO_CONFIG && env.SMEMO_CONFIG.trim()) {
    return path.resolve(env.SMEMO_CONFIG.trim());
  }
  if (process.platform === 'win32') {
    const appData = env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
    return path.join(appData, 'smemo', 'config.json');
  }
  const xdg = env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
  return path.join(xdg, 'smemo', 'config.json');
}

export function normalizeServerUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  if (!trimmed) {
    throw new CliError('服务器地址不能为空', ExitCode.VALIDATION, 'INVALID_URL');
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new CliError(`无效的服务器地址: ${rawUrl}`, ExitCode.VALIDATION, 'INVALID_URL');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new CliError('服务器地址必须以 http:// 或 https:// 开头', ExitCode.VALIDATION, 'INVALID_URL');
  }
  return trimmed;
}

export function readStoredConfig(configPath: string): SmemoStoredConfig {
  if (!fs.existsSync(configPath)) {
    return {};
  }
  try {
    const raw = fs.readFileSync(configPath, 'utf8');
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') {
      return {};
    }
    const obj = parsed as Record<string, unknown>;
    return {
      url: typeof obj.url === 'string' ? obj.url : undefined,
      token: typeof obj.token === 'string' ? obj.token : undefined,
    };
  } catch (err) {
    throw new CliError(
      `无法读取配置文件 ${configPath}: ${err instanceof Error ? err.message : String(err)}`,
      ExitCode.VALIDATION,
      'CONFIG_READ_ERROR'
    );
  }
}

export function writeStoredConfig(configPath: string, next: SmemoStoredConfig): SmemoStoredConfig {
  const dir = path.dirname(configPath);
  fs.mkdirSync(dir, { recursive: true });
  const existing = fs.existsSync(configPath) ? readStoredConfig(configPath) : {};
  const merged: SmemoStoredConfig = {
    url: next.url !== undefined ? normalizeServerUrl(next.url) : existing.url,
    token: next.token !== undefined ? next.token.trim() : existing.token,
  };
  fs.writeFileSync(configPath, `${JSON.stringify(merged, null, 2)}\n`, {
    encoding: 'utf8',
    mode: 0o600,
  });
  try {
    if (process.platform !== 'win32') {
      fs.chmodSync(configPath, 0o600);
    }
  } catch {
    // Ignore permission errors on platforms that do not support POSIX chmod
  }
  return merged;
}

export function resolveConfig(
  flags: { url?: string; token?: string; config?: string },
  env: NodeJS.ProcessEnv = process.env
): ResolvedConfig {
  const configPath = flags.config?.trim()
    ? path.resolve(flags.config.trim())
    : getDefaultConfigPath(env);
  const stored = readStoredConfig(configPath);

  let url = '';
  let urlSource: ResolvedConfig['sources']['url'] = 'none';
  if (flags.url?.trim()) {
    url = normalizeServerUrl(flags.url);
    urlSource = 'flag';
  } else if (env.SMEMO_URL?.trim()) {
    url = normalizeServerUrl(env.SMEMO_URL);
    urlSource = 'env';
  } else if (stored.url?.trim()) {
    url = normalizeServerUrl(stored.url);
    urlSource = 'file';
  }

  let token = '';
  let tokenSource: ResolvedConfig['sources']['token'] = 'none';
  if (flags.token?.trim()) {
    token = flags.token.trim();
    tokenSource = 'flag';
  } else if (env.SMEMO_TOKEN?.trim()) {
    token = env.SMEMO_TOKEN.trim();
    tokenSource = 'env';
  } else if (stored.token?.trim()) {
    token = stored.token.trim();
    tokenSource = 'file';
  }

  return {
    url,
    token,
    configPath,
    sources: {
      url: urlSource,
      token: tokenSource,
    },
  };
}

export function maskToken(token: string | undefined): string {
  if (!token) return '(未配置)';
  if (token.length <= 12) return `${token.slice(0, 4)}***`;
  return `${token.slice(0, 10)}...${token.slice(-4)}`;
}
