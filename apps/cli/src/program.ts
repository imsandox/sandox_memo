import fs from 'node:fs';
import path from 'node:path';
import { Command, CommanderError } from 'commander';
import {
  maskToken,
  normalizeServerUrl,
  resolveConfig,
  writeStoredConfig,
} from './config.js';
import { SmemoApiClient, type FetchLike } from './client.js';
import { CliError, ExitCode, type ExitCodeValue } from './errors.js';
import {
  formatBackups,
  formatBytes,
  formatEntryDetail,
  formatEntrySummary,
  formatGeocodeResult,
  formatOnThisDay,
  formatPlaces,
  formatTags,
} from './format.js';

export interface CliIO {
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  readStdin: () => Promise<string>;
  env: NodeJS.ProcessEnv;
  fetchImpl?: FetchLike;
}

function defaultReadStdin(): Promise<string> {
  return new Promise((resolve, reject) => {
    if (process.stdin.isTTY) {
      resolve('');
      return;
    }
    const chunks: Buffer[] = [];
    process.stdin.on('data', (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
    process.stdin.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    process.stdin.on('error', reject);
  });
}

function defaultIO(): CliIO {
  return {
    stdout: (text) => process.stdout.write(text),
    stderr: (text) => process.stderr.write(text),
    readStdin: defaultReadStdin,
    env: process.env,
  };
}

function collect(value: string, previous: string[]): string[] {
  return [...previous, value];
}

function normalizeTags(rawTags: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of rawTags) {
    for (const part of raw.split(',')) {
      const cleaned = part.trim().replace(/^#(?:log\/)?/, '').trim();
      if (cleaned && !seen.has(cleaned)) {
        seen.add(cleaned);
        result.push(cleaned);
      }
    }
  }
  return result;
}

function getTodayLocal(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseNumberOption(raw: string, name: string, min?: number, max?: number): number {
  const num = Number(raw);
  if (!Number.isFinite(num)) {
    throw new CliError(`参数 ${name} 必须是有效数字: ${raw}`, ExitCode.VALIDATION, 'INVALID_NUMBER');
  }
  if (min !== undefined && num < min) {
    throw new CliError(`参数 ${name} 不能小于 ${min}`, ExitCode.VALIDATION, 'OUT_OF_RANGE');
  }
  if (max !== undefined && num > max) {
    throw new CliError(`参数 ${name} 不能大于 ${max}`, ExitCode.VALIDATION, 'OUT_OF_RANGE');
  }
  return num;
}

function validateDate(date: string, fieldName = '--date'): void {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new CliError(`参数 ${fieldName} 格式必须为 YYYY-MM-DD: ${date}`, ExitCode.VALIDATION, 'INVALID_DATE');
  }
}

function validateTime(time: string): void {
  if (!/^\d{2}:\d{2}$/.test(time)) {
    throw new CliError(`参数 --time 格式必须为 HH:MM: ${time}`, ExitCode.VALIDATION, 'INVALID_TIME');
  }
}

function buildContentWithSubs(baseContent: string, subs: string[]): string {
  const trimmedBase = baseContent.trim();
  const cleanedSubs = subs.map((s) => s.trim()).filter(Boolean);
  if (cleanedSubs.length === 0) {
    return trimmedBase;
  }
  const subLines = cleanedSubs.map((s) => (s.startsWith('- ') || s.startsWith('* ') ? s : `- ${s}`)).join('\n');
  if (!trimmedBase) {
    return subLines;
  }
  return `${trimmedBase}\n${subLines}`;
}

export function createProgram(io: CliIO = defaultIO(), suppressParseStderr = false): Command {
  const program = new Command();

  program
    .name('smemo')
    .description('Sandox Memo 命令行客户端（支持人类日常记录与 AI Agent / Skill 调用）')
    .version('0.1.0')
    .option('--url <server_url>', 'Sandox Memo 服务器地址（覆盖 SMEMO_URL 与配置文件）')
    .option('--token <api_token>', 'API Token（覆盖 SMEMO_TOKEN 与配置文件）')
    .option('--config <path>', '自定义配置文件路径')
    .option('--json', '以严格 JSON 格式输出到 stdout');

  program.configureOutput({
    writeOut: (str) => io.stdout(str),
    writeErr: (str) => {
      if (!suppressParseStderr) {
        io.stderr(str);
      }
    },
  });
  program.exitOverride();

  function getGlobalFlags(cmd: Command): {
    url?: string;
    token?: string;
    config?: string;
    json: boolean;
  } {
    const rootOpts = program.opts<{ url?: string; token?: string; config?: string; json?: boolean }>();
    const localOpts = cmd.opts<{ url?: string; token?: string; config?: string; json?: boolean }>();
    return {
      url: localOpts.url ?? rootOpts.url,
      token: localOpts.token ?? rootOpts.token,
      config: localOpts.config ?? rootOpts.config,
      json: Boolean(localOpts.json || rootOpts.json),
    };
  }

  function createClient(cmd: Command): SmemoApiClient {
    const flags = getGlobalFlags(cmd);
    const resolved = resolveConfig(flags, io.env);
    return new SmemoApiClient({
      url: resolved.url,
      token: resolved.token,
      fetchImpl: io.fetchImpl,
    });
  }

  function printOutput(isJson: boolean, data: unknown, humanText: string): void {
    if (isJson) {
      io.stdout(`${JSON.stringify(data, null, 2)}\n`);
    } else {
      io.stdout(`${humanText}\n`);
    }
  }

  function withJson(cmd: Command): Command {
    return cmd.option('--json', '以严格 JSON 格式输出到 stdout');
  }

  // ==================== config ====================
  const configCmd = program.command('config').description('管理服务器地址与 API Token 配置');

  withJson(
    configCmd
      .command('set')
      .description('保存服务器地址与 API Token 到本地配置文件')
      .option('--url <server_url>', '服务器地址，如 https://memo.example.com')
      .option('--token <api_token>', 'API Token')
  ).action((opts, cmd: Command) => {
    const flags = getGlobalFlags(cmd);
    const resolved = resolveConfig({ config: flags.config }, io.env);
    const urlToSet = opts.url ?? flags.url ?? undefined;
    const tokenToSet = opts.token ?? flags.token ?? undefined;
    if (urlToSet === undefined && tokenToSet === undefined) {
      throw new CliError('请至少提供 --url 或 --token', ExitCode.VALIDATION, 'MISSING_ARGS');
    }
    const saved = writeStoredConfig(resolved.configPath, {
      url: urlToSet ? normalizeServerUrl(urlToSet) : undefined,
      token: tokenToSet,
    });
    const payload = {
      ok: true,
      configPath: resolved.configPath,
      url: saved.url ?? null,
      tokenMasked: maskToken(saved.token),
    };
    printOutput(
      flags.json,
      payload,
      `配置已保存至 ${resolved.configPath}\n  URL:   ${saved.url ?? '(未配置)'}\n  Token: ${maskToken(saved.token)}`
    );
  });

  withJson(configCmd.command('show').description('查看当前生效的配置（Token 已脱敏）')).action(
    (_opts, cmd: Command) => {
      const flags = getGlobalFlags(cmd);
      const resolved = resolveConfig(flags, io.env);
      const payload = {
        configPath: resolved.configPath,
        url: resolved.url || null,
        tokenMasked: maskToken(resolved.token || undefined),
        sources: resolved.sources,
      };
      printOutput(
        flags.json,
        payload,
        `配置文件: ${resolved.configPath}\n  URL:   ${resolved.url || '(未配置)'} (${resolved.sources.url})\n  Token: ${maskToken(resolved.token || undefined)} (${resolved.sources.token})`
      );
    }
  );

  withJson(configCmd.command('test').description('测试服务器连通性与 API Token 鉴权状态')).action(
    async (_opts, cmd: Command) => {
      const flags = getGlobalFlags(cmd);
      const resolved = resolveConfig(flags, io.env);
      const client = new SmemoApiClient({
        url: resolved.url,
        token: resolved.token,
        fetchImpl: io.fetchImpl,
      });

      const health = await client.health();
      const status = await client.authStatus();
      if (!status.authenticated) {
        throw new CliError(
          resolved.token
            ? 'API Token 无效或已被吊销'
            : '未提供 API Token，无法通过鉴权',
          ExitCode.AUTH,
          'UNAUTHORIZED'
        );
      }

      const payload = {
        ok: true,
        url: resolved.url,
        serverVersion: health.version,
        initialized: status.initialized,
        authenticated: status.authenticated,
        user: status.user,
        siteName: status.siteName,
      };
      printOutput(
        flags.json,
        payload,
        `连接成功: ${resolved.url} (v${health.version})\n  用户: ${status.user?.username ?? 'unknown'}\n  站点: ${status.siteName}`
      );
    }
  );

  // ==================== add ====================
  withJson(
    program
      .command('add [content]')
      .description('创建一条新日记（支持多级子项、标签、地理位置自动解析、图片上传、幂等键与预演）')
      .option('-d, --date <YYYY-MM-DD>', '日记日期（默认今天）')
      .option('-t, --time <HH:MM>', '记录时间，如 16:30')
      .option('--title <title>', '可选短标题')
      .option('--tag <tag>', '添加标签（可重复传入或逗号分隔）', collect, [])
      .option('--sub <item>', '添加二级清单子项（可重复传入）', collect, [])
      .option('-l, --location <text>', '地点文本（默认自动匹配常用地点或地理编码）')
      .option('--lat <latitude>', '显式指定纬度（WGS-84）')
      .option('--lng <longitude>', '显式指定经度（WGS-84）')
      .option('--no-geocode', '仅保存地点文本，不自动地理编码')
      .option('-w, --weather <text>', '天气描述')
      .option('-i, --image <path>', '附加本地图片路径（可重复传入）', collect, [])
      .option('--pin', '置顶/标星')
      .option('--client-id <key>', '幂等键（防止重复写入）')
      .option('--stdin', '从标准输入读取完整 Markdown 正文')
      .option('--dry-run', '仅本地校验并输出即将提交的 Payload，不真正写入')
  ).action(async (contentArg: string | undefined, opts, cmd: Command) => {
    const flags = getGlobalFlags(cmd);
    const entryDate = opts.date ? String(opts.date) : getTodayLocal();
    validateDate(entryDate, '--date');
    if (opts.time) {
      validateTime(String(opts.time));
    }

    let rawContent = contentArg ?? '';
    if (opts.stdin) {
      const stdinText = await io.readStdin();
      rawContent = rawContent ? `${rawContent}\n${stdinText}` : stdinText;
    }

    const contentMd = buildContentWithSubs(rawContent, opts.sub ?? []);
    const tags = normalizeTags(opts.tag ?? []);
    const imagePaths: string[] = opts.image ?? [];

    if (!contentMd && imagePaths.length === 0) {
      throw new CliError('日记正文和图片不能同时为空', ExitCode.VALIDATION, 'EMPTY_CONTENT');
    }

    const hasLat = opts.lat !== undefined;
    const hasLng = opts.lng !== undefined;
    if (hasLat !== hasLng) {
      throw new CliError('--lat 和 --lng 必须同时提供', ExitCode.VALIDATION, 'INVALID_COORDS');
    }
    const latitude = hasLat ? parseNumberOption(String(opts.lat), '--lat', -90, 90) : undefined;
    const longitude = hasLng ? parseNumberOption(String(opts.lng), '--lng', -180, 180) : undefined;

    // Validate image paths exist locally before uploading or dry-run
    const validatedImages: Array<{ path: string; filename: string; sizeBytes: number }> = [];
    for (const imgPath of imagePaths) {
      const resolved = path.resolve(imgPath);
      if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
        throw new CliError(`图片文件不存在: ${imgPath}`, ExitCode.VALIDATION, 'FILE_NOT_FOUND');
      }
      const stat = fs.statSync(resolved);
      validatedImages.push({
        path: resolved,
        filename: path.basename(resolved),
        sizeBytes: stat.size,
      });
    }

    const payload: Record<string, unknown> = {
      entryDate,
      contentMd,
      tags,
      source: 'cli',
      autoGeocode: opts.geocode !== false,
      pinned: Boolean(opts.pin),
    };
    if (opts.time) payload.entryTime = String(opts.time);
    if (opts.title) payload.title = String(opts.title);
    if (opts.location) payload.location = String(opts.location);
    if (opts.weather) payload.weather = String(opts.weather);
    if (latitude !== undefined && longitude !== undefined) {
      payload.latitude = latitude;
      payload.longitude = longitude;
    }
    if (opts.clientId) payload.clientId = String(opts.clientId);

    if (opts.dryRun) {
      const dryResult = {
        dryRun: true,
        payload,
        images: validatedImages,
      };
      printOutput(
        flags.json,
        dryResult,
        `[Dry-Run] 校验通过，未写入服务器：\n${JSON.stringify(dryResult, null, 2)}`
      );
      return;
    }

    const client = createClient(cmd);
    if (validatedImages.length > 0) {
      const mediaIds: string[] = [];
      for (const img of validatedImages) {
        if (!flags.json) {
          io.stderr(`正在上传图片: ${img.filename} (${formatBytes(img.sizeBytes)})...\n`);
        }
        const uploaded = await client.uploadImage(img.path);
        mediaIds.push(uploaded.id);
      }
      payload.mediaIds = mediaIds;
    }

    const entry = await client.createEntry(payload);
    printOutput(flags.json, entry, `已保存日记:\n${formatEntryDetail(entry)}`);
  });

  // ==================== geocode ====================
  withJson(
    program
      .command('geocode <query>')
      .description('预检地点地理编码（优先匹配常用地点别名与缓存）')
      .option('--city <cityHint>', '城市提示，提升匹配准确率')
      .option('--provider <provider>', '指定地理编码服务（amap | nominatim）')
  ).action(async (query: string, opts, cmd: Command) => {
    const flags = getGlobalFlags(cmd);
    if (opts.provider && opts.provider !== 'amap' && opts.provider !== 'nominatim') {
      throw new CliError('--provider 仅支持 amap 或 nominatim', ExitCode.VALIDATION, 'INVALID_PROVIDER');
    }
    const client = createClient(cmd);
    const result = await client.geocode(query, {
      cityHint: opts.city,
      provider: opts.provider,
    });
    printOutput(flags.json, result, formatGeocodeResult(query, result));
  });

  // ==================== places ====================
  const placesCmd = program.command('places').description('管理个人常用地点别名');

  withJson(placesCmd.command('list').description('列出所有常用地点别名')).action(
    async (_opts, cmd: Command) => {
      const flags = getGlobalFlags(cmd);
      const client = createClient(cmd);
      const result = await client.listPlaces();
      printOutput(flags.json, result, formatPlaces(result.items));
    }
  );

  withJson(
    placesCmd
      .command('add')
      .description('新增常用地点别名')
      .requiredOption('--alias <alias>', '别名（如 家、公司、老家）')
      .requiredOption('--lat <latitude>', '纬度（WGS-84）')
      .requiredOption('--lng <longitude>', '经度（WGS-84）')
      .option('--keywords <keywords>', '同义词，逗号分隔（如 家里,某小区家）')
      .option('--place-name <name>', '标准化地名')
      .option('--location <text>', '详细地址描述')
      .option('--country <country>', '国家')
      .option('--province <province>', '省/直辖市')
      .option('--city <city>', '城市')
      .option('--district <district>', '区/县')
  ).action(async (opts, cmd: Command) => {
    const flags = getGlobalFlags(cmd);
    const latitude = parseNumberOption(String(opts.lat), '--lat', -90, 90);
    const longitude = parseNumberOption(String(opts.lng), '--lng', -180, 180);
    const keywords = opts.keywords
      ? String(opts.keywords)
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : [];

    const client = createClient(cmd);
    const place = await client.createPlace({
      alias: String(opts.alias).trim(),
      keywords,
      placeName: opts.placeName,
      location: opts.location,
      country: opts.country,
      province: opts.province,
      city: opts.city,
      district: opts.district,
      latitude,
      longitude,
    });
    printOutput(flags.json, place, `已添加常用地点:\n${formatPlaces([place])}`);
  });

  withJson(placesCmd.command('delete <id>').description('删除指定常用地点别名')).action(
    async (idRaw: string, _opts, cmd: Command) => {
      const flags = getGlobalFlags(cmd);
      const id = parseNumberOption(idRaw, 'id', 1);
      if (!Number.isInteger(id)) {
        throw new CliError('地点 ID 必须为正整数', ExitCode.VALIDATION, 'INVALID_ID');
      }
      const client = createClient(cmd);
      const result = await client.deletePlace(id);
      printOutput(flags.json, result, `已删除常用地点 #${id}`);
    }
  );

  // ==================== list ====================
  withJson(
    program
      .command('list')
      .description('按条件列出日记条目')
      .option('--year <YYYY>', '按年份筛选')
      .option('--month <1-12>', '按月份筛选')
      .option('--date <YYYY-MM-DD>', '按精确日期筛选')
      .option('--from <YYYY-MM-DD>', '起始日期')
      .option('--to <YYYY-MM-DD>', '结束日期')
      .option('--tag <tag>', '按标签筛选（可重复传入）', collect, [])
      .option('--tag-mode <mode>', '多标签逻辑（and | or）', 'and')
      .option('--city <city>', '按城市筛选')
      .option('--has-media', '仅含图片的日记')
      .option('--pinned', '仅置顶/标星的日记')
      .option('--deleted', '查看回收站条目')
      .option('--limit <n>', '每页条数（1-100）', '20')
      .option('--page <n>', '页码')
      .option('--cursor <cursor>', '分页游标')
  ).action(async (opts, cmd: Command) => {
    const flags = getGlobalFlags(cmd);
    if (opts.date) validateDate(String(opts.date), '--date');
    if (opts.from) validateDate(String(opts.from), '--from');
    if (opts.to) validateDate(String(opts.to), '--to');
    if (opts.tagMode !== 'and' && opts.tagMode !== 'or') {
      throw new CliError('--tag-mode 仅支持 and 或 or', ExitCode.VALIDATION, 'INVALID_TAG_MODE');
    }

    const client = createClient(cmd);
    const result = await client.listEntries({
      year: opts.year ? parseNumberOption(String(opts.year), '--year', 1970, 2100) : undefined,
      month: opts.month ? parseNumberOption(String(opts.month), '--month', 1, 12) : undefined,
      date: opts.date,
      from: opts.from,
      to: opts.to,
      tag: normalizeTags(opts.tag ?? []),
      tagMode: opts.tagMode,
      city: opts.city,
      hasMedia: opts.hasMedia ? true : undefined,
      pinned: opts.pinned ? true : undefined,
      deleted: opts.deleted ? true : undefined,
      limit: parseNumberOption(String(opts.limit), '--limit', 1, 100),
      page: opts.page ? parseNumberOption(String(opts.page), '--page', 1) : undefined,
      cursor: opts.cursor,
    });

    const text =
      result.items.length === 0
        ? '未找到符合条件的日记'
        : `共 ${result.total} 条（当前展示 ${result.items.length} 条）:\n\n${result.items.map(formatEntrySummary).join('\n\n')}`;
    printOutput(flags.json, result, text);
  });

  // ==================== search ====================
  withJson(
    program
      .command('search <query>')
      .description('全文检索历史日记')
      .option('--from <YYYY-MM-DD>', '起始日期')
      .option('--to <YYYY-MM-DD>', '结束日期')
      .option('--tag <tag>', '按标签筛选（可重复传入）', collect, [])
      .option('--city <city>', '按城市筛选')
      .option('--limit <n>', '返回条数（1-100）', '20')
  ).action(async (query: string, opts, cmd: Command) => {
    const flags = getGlobalFlags(cmd);
    if (opts.from) validateDate(String(opts.from), '--from');
    if (opts.to) validateDate(String(opts.to), '--to');

    const client = createClient(cmd);
    const result = await client.listEntries({
      q: query,
      from: opts.from,
      to: opts.to,
      tag: normalizeTags(opts.tag ?? []),
      city: opts.city,
      limit: parseNumberOption(String(opts.limit), '--limit', 1, 100),
    });

    const text =
      result.items.length === 0
        ? `未找到包含「${query}」的日记`
        : `搜索「${query}」共命中 ${result.total} 条:\n\n${result.items.map(formatEntrySummary).join('\n\n')}`;
    printOutput(flags.json, result, text);
  });

  // ==================== on-this-day ====================
  withJson(
    program
      .command('on-this-day')
      .description('查看「那年今日」跨年同日记录')
      .option('--date <MM-DD>', '指定月日，如 01-31（默认今天）')
      .option('--window <days>', '前后扩展天数（0-7）', '0')
  ).action(async (opts, cmd: Command) => {
    const flags = getGlobalFlags(cmd);
    if (opts.date && !/^\d{2}-\d{2}$/.test(String(opts.date))) {
      throw new CliError('--date 格式必须为 MM-DD（如 01-31）', ExitCode.VALIDATION, 'INVALID_MONTH_DAY');
    }
    const windowDays = parseNumberOption(String(opts.window), '--window', 0, 7);
    const client = createClient(cmd);
    const result = await client.onThisDay(opts.date, windowDays);
    printOutput(flags.json, result, formatOnThisDay(result));
  });

  // ==================== tags ====================
  withJson(program.command('tags').description('列出所有标签及关联日记数')).action(
    async (_opts, cmd: Command) => {
      const flags = getGlobalFlags(cmd);
      const client = createClient(cmd);
      const result = await client.listTags();
      printOutput(flags.json, result, formatTags(result.items));
    }
  );

  // ==================== get ====================
  withJson(program.command('get <entry_id>').description('获取单条日记详情')).action(
    async (entryId: string, _opts, cmd: Command) => {
      const flags = getGlobalFlags(cmd);
      const client = createClient(cmd);
      const result = await client.getEntry(entryId);
      printOutput(flags.json, result, formatEntryDetail(result));
    }
  );

  // ==================== update ====================
  withJson(
    program
      .command('update <entry_id>')
      .description('更新或追加指定日记内容、标签、地点与图片')
      .option('--content <md>', '替换完整正文 Markdown')
      .option('--append <text>', '在正文末尾追加一段文本')
      .option('--append-sub <item>', '在正文末尾追加二级清单项（可重复传入）', collect, [])
      .option('-d, --date <YYYY-MM-DD>', '修改日记日期')
      .option('-t, --time <HH:MM>', '修改时间')
      .option('--title <title>', '修改标题')
      .option('--tag <tag>', '替换全部标签（可重复传入）', collect, [])
      .option('--add-tag <tag>', '新增标签（可重复传入）', collect, [])
      .option('--remove-tag <tag>', '移除标签（可重复传入）', collect, [])
      .option('-l, --location <text>', '修改地点')
      .option('--lat <latitude>', '显式指定纬度（WGS-84）')
      .option('--lng <longitude>', '显式指定经度（WGS-84）')
      .option('--no-geocode', '更新地点时不自动地理编码')
      .option('-w, --weather <text>', '修改天气')
      .option('-i, --image <path>', '追加上传本地图片（可重复传入）', collect, [])
      .option('--pin', '置顶')
      .option('--unpin', '取消置顶')
  ).action(async (entryId: string, opts, cmd: Command) => {
    const flags = getGlobalFlags(cmd);
    if (opts.date) validateDate(String(opts.date), '--date');
    if (opts.time) validateTime(String(opts.time));

    const hasLat = opts.lat !== undefined;
    const hasLng = opts.lng !== undefined;
    if (hasLat !== hasLng) {
      throw new CliError('--lat 和 --lng 必须同时提供', ExitCode.VALIDATION, 'INVALID_COORDS');
    }

    const appendSubs: string[] = opts.appendSub ?? [];
    const addTags = normalizeTags(opts.addTag ?? []);
    const removeTags = normalizeTags(opts.removeTag ?? []);
    const replaceTags = normalizeTags(opts.tag ?? []);
    const imagePaths: string[] = opts.image ?? [];

    const needsExisting =
      Boolean(opts.append) ||
      appendSubs.length > 0 ||
      addTags.length > 0 ||
      removeTags.length > 0 ||
      imagePaths.length > 0;

    const client = createClient(cmd);
    const existing = needsExisting ? await client.getEntry(entryId) : null;

    const payload: Record<string, unknown> = {};
    if (opts.date) payload.entryDate = String(opts.date);
    if (opts.time) payload.entryTime = String(opts.time);
    if (opts.title !== undefined) payload.title = String(opts.title);
    if (opts.weather !== undefined) payload.weather = String(opts.weather);
    if (opts.location !== undefined) {
      payload.location = String(opts.location);
      payload.autoGeocode = opts.geocode !== false;
    }
    if (hasLat && hasLng) {
      payload.latitude = parseNumberOption(String(opts.lat), '--lat', -90, 90);
      payload.longitude = parseNumberOption(String(opts.lng), '--lng', -180, 180);
    }
    if (opts.pin) payload.pinned = true;
    if (opts.unpin) payload.pinned = false;

    if (opts.content !== undefined) {
      payload.contentMd = buildContentWithSubs(String(opts.content), appendSubs);
    } else if (opts.append || appendSubs.length > 0) {
      let nextContent = existing?.contentMd ?? '';
      if (opts.append) {
        nextContent = nextContent ? `${nextContent}\n${String(opts.append).trim()}` : String(opts.append).trim();
      }
      if (appendSubs.length > 0) {
        nextContent = buildContentWithSubs(nextContent, appendSubs);
      }
      payload.contentMd = nextContent;
    }

    if (replaceTags.length > 0) {
      payload.tags = replaceTags;
    } else if (addTags.length > 0 || removeTags.length > 0) {
      const current = new Set((existing?.tags ?? []).map((t) => t.name));
      for (const t of addTags) current.add(t);
      for (const t of removeTags) current.delete(t);
      payload.tags = Array.from(current);
    }

    if (imagePaths.length > 0) {
      const uploadedIds: string[] = [];
      for (const imgPath of imagePaths) {
        const uploaded = await client.uploadImage(imgPath);
        uploadedIds.push(uploaded.id);
      }
      const existingIds = (existing?.media ?? []).map((m) => m.id);
      payload.mediaIds = [...existingIds, ...uploadedIds];
    }

    if (Object.keys(payload).length === 0) {
      throw new CliError('未指定任何要更新的字段', ExitCode.VALIDATION, 'EMPTY_UPDATE');
    }

    const updated = await client.updateEntry(entryId, payload);
    printOutput(flags.json, updated, `已更新日记:\n${formatEntryDetail(updated)}`);
  });

  // ==================== delete / restore ====================
  withJson(
    program
      .command('delete <entry_id>')
      .description('删除指定日记（默认移入回收站，--permanent 永久删除）')
      .option('--permanent', '永久删除（不可恢复）')
  ).action(async (entryId: string, opts, cmd: Command) => {
    const flags = getGlobalFlags(cmd);
    const client = createClient(cmd);
    const result = await client.deleteEntry(entryId, Boolean(opts.permanent));
    printOutput(
      flags.json,
      result,
      opts.permanent ? `已永久删除日记 ${entryId}` : `已将日记 ${entryId} 移入回收站`
    );
  });

  withJson(program.command('restore <entry_id>').description('从回收站还原指定日记')).action(
    async (entryId: string, _opts, cmd: Command) => {
      const flags = getGlobalFlags(cmd);
      const client = createClient(cmd);
      const result = await client.restoreEntry(entryId);
      printOutput(flags.json, result, `已从回收站还原日记 ${result.id}`);
    }
  );

  // ==================== backup ====================
  const backupCmd = program.command('backup').description('备份管理（需要 admin 权限 Token）');

  withJson(
    backupCmd
      .command('create')
      .description('立即创建一份全量备份')
      .option('--note <note>', '备份备注')
  ).action(async (opts, cmd: Command) => {
    const flags = getGlobalFlags(cmd);
    const client = createClient(cmd);
    const backup = await client.createBackup(opts.note);
    printOutput(flags.json, backup, `备份已创建:\n${formatBackups([backup])}`);
  });

  withJson(backupCmd.command('list').description('列出所有备份记录与存储统计')).action(
    async (_opts, cmd: Command) => {
      const flags = getGlobalFlags(cmd);
      const client = createClient(cmd);
      const result = await client.listBackups();
      printOutput(
        flags.json,
        result,
        `${formatBackups(result.items)}\n\n备份总占用: ${formatBytes(result.totalSizeBytes)}`
      );
    }
  );

  withJson(
    backupCmd
      .command('download <backup_id>')
      .description('下载指定备份包到本地')
      .requiredOption('-o, --output <path>', '本地输出路径（如 ./backup.tar.gz）')
  ).action(async (backupId: string, opts, cmd: Command) => {
    const flags = getGlobalFlags(cmd);
    const client = createClient(cmd);
    const result = await client.downloadBackup(backupId, String(opts.output));
    printOutput(
      flags.json,
      { ok: true, backupId, ...result },
      `备份已下载至 ${result.outputPath} (${formatBytes(result.sizeBytes)})`
    );
  });

  return program;
}

export async function runCli(argv: string[], io: CliIO = defaultIO()): Promise<ExitCodeValue> {
  const wantJson = argv.includes('--json');
  const program = createProgram(io, wantJson);
  try {
    await program.parseAsync(argv, { from: 'node' });
    return ExitCode.SUCCESS;
  } catch (err) {
    if (err instanceof CommanderError) {
      if (err.code === 'commander.helpDisplayed' || err.code === 'commander.version') {
        return ExitCode.SUCCESS;
      }
      if (wantJson) {
        io.stderr(
          `${JSON.stringify({
            error: {
              code: 'INVALID_ARGUMENTS',
              message: err.message,
            },
          })}\n`
        );
      }
      return ExitCode.VALIDATION;
    }

    if (err instanceof CliError) {
      if (wantJson) {
        io.stderr(
          `${JSON.stringify({
            error: {
              code: err.code,
              message: err.message,
              ...(err.details ? { details: err.details } : {}),
            },
          })}\n`
        );
      } else {
        io.stderr(`错误 [${err.code}]: ${err.message}\n`);
      }
      return err.exitCode;
    }

    const message = err instanceof Error ? err.message : String(err);
    if (wantJson) {
      io.stderr(
        `${JSON.stringify({
          error: {
            code: 'INTERNAL_ERROR',
            message,
          },
        })}\n`
      );
    } else {
      io.stderr(`未知错误: ${message}\n`);
    }
    return ExitCode.ERROR;
  }
}
