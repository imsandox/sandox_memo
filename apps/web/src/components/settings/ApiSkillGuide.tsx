import React, { useMemo, useState } from 'react';
import {
  Bot,
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  Download,
  Terminal,
} from 'lucide-react';

interface ApiSkillGuideProps {
  plainToken: string | null;
}

type GuideTab = 'agent' | 'api' | 'cli';

export const ApiSkillGuide: React.FC<ApiSkillGuideProps> = ({ plainToken }) => {
  const [expanded, setExpanded] = useState(false);
  const [activeTab, setActiveTab] = useState<GuideTab>('agent');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'https://memo.example.com';
  const skillUrl = `${origin}/api/v1/skill`;
  const tokenPlaceholder = plainToken || '<你的_API_TOKEN>';

  const copyBlock = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const agentPrompt = useMemo(() => {
    return `你现在是我的个人日记与生活记录助手，请通过 Sandox Memo 的 Skill / API（或 smemo CLI）帮我记录、查询和整理日记。

【连接配置】
- 服务地址：${origin}
- API Token：${tokenPlaceholder}
- 鉴权方式：HTTP 请求头携带 \`Authorization: Bearer ${tokenPlaceholder}\`
- 环境变量（推荐）：\`SMEMO_URL=${origin}\`、\`SMEMO_TOKEN=${tokenPlaceholder}\`

【安装 Sandox Memo Skill（推荐先安装以便长期复用）】
- Skill 在线地址：${skillUrl}
- macOS / Linux 一键安装（通用 Agents / 可将 .agents 替换为 .codex 或 .claude）：
  \`mkdir -p ~/.agents/skills/sandox-memo && curl -fsSL ${skillUrl} -o ~/.agents/skills/sandox-memo/SKILL.md\`
- Windows PowerShell 一键安装：
  \`New-Item -ItemType Directory -Force "$HOME\\.agents\\skills\\sandox-memo" | Out-Null; Invoke-WebRequest "${skillUrl}" -OutFile "$HOME\\.agents\\skills\\sandox-memo\\SKILL.md"\`
- 若无法执行安装命令，直接阅读 \`${skillUrl}\` 或按下方接口规范调用即可。

【优先调用方式】
1. 若当前环境已安装 \`smemo\` CLI，优先使用命令行（始终加 \`--json\`）：
   - 初始化配置：\`smemo config set --url ${origin} --token ${tokenPlaceholder}\`
   - 写入日记：\`smemo add "<正文>" --date YYYY-MM-DD --time HH:MM --tag 标签1 --tag 标签2 --location "<地点>" --client-id "<唯一幂等ID>" --json\`
   - 查询/检索：\`smemo list --limit 20 --json\` / \`smemo search "<关键词>" --json\` / \`smemo on-this-day --json\`
   - 常用地点与标签：\`smemo places list --json\` / \`smemo tags --json\`
   - 修改日记：\`smemo update <entry_id> --append-sub "<补充内容>" --add-tag <标签> --json\`

2. 若无 CLI，请直接调用 REST API（Base URL：${origin}/api/v1）：
   - 写入日记：\`POST /api/v1/entries\`
     Body JSON 示例：
     {
       "entryDate": "2026-12-13",
       "entryTime": "20:30",
       "contentMd": "今天带娃去公园骑车，天气很舒服。",
       "tags": ["家庭", "户外"],
       "location": "某小区家",
       "weather": "16 °C 晴",
       "autoGeocode": true,
       "clientId": "agent-20261213-001"
     }
   - 查询日记：\`GET /api/v1/entries?q=关键词&tag=标签&city=示例市&limit=20\`
   - 更新日记：\`PATCH /api/v1/entries/:id\`
   - 获取常用地点：\`GET /api/v1/places\`
   - 获取标签列表：\`GET /api/v1/tags\`
   - 地理编码预检：\`POST /api/v1/geocode\`（Body: \`{"query": "地点名", "cityHint": "示例市"}\`）
   - 那年今日：\`GET /api/v1/on-this-day\`

【执行规范】
1. 从我的自然语言里自动提炼：日期（默认今天）、时间、Markdown 正文（多条细节可用无序列表 \`-\` 组织）、合适标签与具体地点。
2. 涉及私人常用地点（如“家”“公司”“老家”）时，先查询 \`GET /api/v1/places\`（或 \`smemo places list --json\`）核对别名并直接使用对应别名，服务端会自动匹配坐标。
3. 每次写入都生成确定性的 \`clientId\`（例如 \`agent-<日期>-<主题简写>\`），防止重试产生重复日记。
4. 写入成功后，向我简短回报：日期、标签、以及解析后的地点（\`placeName\` / \`city\`）；若 \`geocodeStatus\` 为 \`failed\`，提醒我稍后可在网页端地图微调。`;
  }, [origin, skillUrl, tokenPlaceholder]);

  const skillInstallCommands = useMemo(() => {
    return `# macOS / Linux（通用 Agents；Codex 可改为 ~/.codex/skills，Claude Code 可改为 ~/.claude/skills）
mkdir -p ~/.agents/skills/sandox-memo
curl -fsSL "${skillUrl}" -o ~/.agents/skills/sandox-memo/SKILL.md

# Windows PowerShell（Codex 可改为 $HOME\\.codex\\skills，Claude Code 可改为 $HOME\\.claude\\skills）
New-Item -ItemType Directory -Force "$HOME\\.agents\\skills\\sandox-memo" | Out-Null
Invoke-WebRequest "${skillUrl}" -OutFile "$HOME\\.agents\\skills\\sandox-memo\\SKILL.md"`;
  }, [skillUrl]);

  const curlCreateExample = useMemo(() => {
    return `curl -X POST "${origin}/api/v1/entries" \\
  -H "Authorization: Bearer ${tokenPlaceholder}" \\
  -H "Content-Type: application/json" \\
  -d '{
    "entryDate": "2026-12-13",
    "entryTime": "20:30",
    "contentMd": "今天和家人一起吃晚饭，状态不错。",
    "tags": ["日常", "家庭"],
    "location": "某小区家",
    "autoGeocode": true,
    "clientId": "api-20261213-001"
  }'`;
  }, [origin, tokenPlaceholder]);

  const curlQueryExample = useMemo(() => {
    return `# 查询最近日记 / 搜索关键词
curl "${origin}/api/v1/entries?q=示例市&limit=10" \\
  -H "Authorization: Bearer ${tokenPlaceholder}"

# 获取已保存的常用地点别名
curl "${origin}/api/v1/places" \\
  -H "Authorization: Bearer ${tokenPlaceholder}"`;
  }, [origin, tokenPlaceholder]);

  const cliSetupExample = useMemo(() => {
    return `# 1. 绑定服务地址与 API Token（也可通过环境变量 SMEMO_URL / SMEMO_TOKEN 传入）
smemo config set --url ${origin} --token ${tokenPlaceholder}
smemo config test --json

# 2. 写入日记（支持 --dry-run 预演、--client-id 幂等防重）
smemo add "带娃去公园骑车" \\
  --tag 户外 --tag 家庭 \\
  --sub "绕湖骑了两圈" \\
  --location "示例市示例公园" \\
  --client-id "skill-20261213-001" \\
  --json

# 3. 查询常用地点 / 搜索历史记录 / 那年今日
smemo places list --json
smemo search "示例公园" --json
smemo on-this-day --json`;
  }, [origin, tokenPlaceholder]);

  return (
    <div className="pt-3 border-t border-[#DCEAE6] dark:border-[#1F2F36]">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className="w-full flex items-center justify-between gap-2 py-1.5 text-left group"
      >
        <div className="flex items-center gap-2 min-w-0">
          {expanded ? (
            <ChevronDown className="w-4 h-4 text-gray-400 group-hover:text-teal-500 shrink-0 transition" />
          ) : (
            <ChevronRight className="w-4 h-4 text-gray-400 group-hover:text-teal-500 shrink-0 transition" />
          )}
          <span className="text-xs font-medium text-gray-700 dark:text-gray-300 group-hover:text-teal-600 dark:group-hover:text-teal-400 transition">
            API 与 AI Agent / Skill 使用指南
          </span>
          {plainToken && (
            <span className="px-1.5 py-0.5 rounded bg-teal-50 dark:bg-teal-950/50 text-teal-600 dark:text-teal-400 text-[10px] shrink-0">
              已填入新 Token
            </span>
          )}
        </div>
        <span className="text-[11px] text-gray-400 shrink-0">
          {expanded ? '收起' : '展开查看与复制 Agent 提示词'}
        </span>
      </button>

      {expanded && (
        <div className="mt-3 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <p className="text-[11px] text-gray-400">
              {plainToken
                ? '已自动将刚生成的明文 Token 填入下方示例与 Agent 提示词，可直接复制使用'
                : '创建新 Token 后将自动填入明文；也可直接复制后手动替换 <你的_API_TOKEN>'}
            </p>

            <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-gray-100 dark:bg-white/[0.05] text-[11px] self-start shrink-0">
              <button
                type="button"
                onClick={() => setActiveTab('agent')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md transition ${
                  activeTab === 'agent'
                    ? 'bg-white dark:bg-[#111B20] text-teal-600 dark:text-teal-400 font-medium shadow-sm'
                    : 'text-gray-500 hover:text-gray-800 dark:hover:text-gray-200'
                }`}
              >
                <Bot className="w-3.5 h-3.5" />
                Agent 提示词
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('api')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md transition ${
                  activeTab === 'api'
                    ? 'bg-white dark:bg-[#111B20] text-teal-600 dark:text-teal-400 font-medium shadow-sm'
                    : 'text-gray-500 hover:text-gray-800 dark:hover:text-gray-200'
                }`}
              >
                <Code2 className="w-3.5 h-3.5" />
                REST API
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('cli')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md transition ${
                  activeTab === 'cli'
                    ? 'bg-white dark:bg-[#111B20] text-teal-600 dark:text-teal-400 font-medium shadow-sm'
                    : 'text-gray-500 hover:text-gray-800 dark:hover:text-gray-200'
                }`}
              >
                <Terminal className="w-3.5 h-3.5" />
                CLI / Skill
              </button>
            </div>
          </div>

      {activeTab === 'agent' && (
        <div className="rounded-xl bg-[#F4FAF8] dark:bg-[#0B1215] border border-[#DCEAE6] dark:border-[#1F2F36] p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-gray-600 dark:text-gray-300">
              可直接粘贴给 Claude / Codex / OpenClaw / Cursor 等 AI Agent，或保存为自定义 Skill 指令：
            </span>
            <button
              type="button"
              onClick={() => void copyBlock('agent', agentPrompt)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-[11px] font-medium shrink-0 transition"
            >
              {copiedKey === 'agent' ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              {copiedKey === 'agent' ? '已复制提示词' : '复制 Agent 提示词'}
            </button>
          </div>
          <pre className="text-[11px] leading-relaxed font-mono text-gray-700 dark:text-gray-300 whitespace-pre-wrap break-all max-h-72 overflow-y-auto p-3 rounded-lg bg-white dark:bg-[#111B20] border border-[#DCEAE6] dark:border-[#1F2F36]">
            {agentPrompt}
          </pre>
        </div>
      )}

      {activeTab === 'api' && (
        <div className="space-y-3 text-xs">
          <div className="rounded-xl bg-[#F4FAF8] dark:bg-[#0B1215] border border-[#DCEAE6] dark:border-[#1F2F36] p-3.5 space-y-2">
            <div className="font-medium text-gray-700 dark:text-gray-200">
              鉴权与常用接口（Base URL：<code className="font-mono text-teal-600 dark:text-teal-400">{origin}/api/v1</code>）
            </div>
            <p className="text-[11px] text-gray-500 dark:text-gray-400">
              所有接口均通过请求头 <code className="font-mono">Authorization: Bearer &lt;TOKEN&gt;</code> 鉴权；权限等级满足 <code className="font-mono">admin &gt; write &gt; read</code>。
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px] font-mono pt-1">
              <div className="px-2 py-1 rounded bg-white dark:bg-[#111B20] border border-[#DCEAE6] dark:border-[#1F2F36]">
                <span className="text-emerald-600 dark:text-emerald-400 mr-1.5">GET</span>
                /entries · 查询/搜索日记（read）
              </div>
              <div className="px-2 py-1 rounded bg-white dark:bg-[#111B20] border border-[#DCEAE6] dark:border-[#1F2F36]">
                <span className="text-teal-600 dark:text-teal-400 mr-1.5">POST</span>
                /entries · 创建日记（write）
              </div>
              <div className="px-2 py-1 rounded bg-white dark:bg-[#111B20] border border-[#DCEAE6] dark:border-[#1F2F36]">
                <span className="text-amber-600 dark:text-amber-400 mr-1.5">PATCH</span>
                /entries/:id · 更新日记（write）
              </div>
              <div className="px-2 py-1 rounded bg-white dark:bg-[#111B20] border border-[#DCEAE6] dark:border-[#1F2F36]">
                <span className="text-emerald-600 dark:text-emerald-400 mr-1.5">GET</span>
                /places · 常用地点列表（read）
              </div>
              <div className="px-2 py-1 rounded bg-white dark:bg-[#111B20] border border-[#DCEAE6] dark:border-[#1F2F36]">
                <span className="text-emerald-600 dark:text-emerald-400 mr-1.5">GET</span>
                /tags · 标签列表（read）
              </div>
              <div className="px-2 py-1 rounded bg-white dark:bg-[#111B20] border border-[#DCEAE6] dark:border-[#1F2F36]">
                <span className="text-emerald-600 dark:text-emerald-400 mr-1.5">GET</span>
                /on-this-day · 那年今日（read）
              </div>
            </div>
          </div>

          <div className="rounded-xl bg-[#F4FAF8] dark:bg-[#0B1215] border border-[#DCEAE6] dark:border-[#1F2F36] p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-gray-600 dark:text-gray-300">
                写入日记示例（cURL）
              </span>
              <button
                type="button"
                onClick={() => void copyBlock('curl-create', curlCreateExample)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[#DCEAE6] dark:border-[#1F2F36] hover:border-teal-400 text-[11px]"
              >
                {copiedKey === 'curl-create' ? (
                  <Check className="w-3 h-3 text-emerald-500" />
                ) : (
                  <Copy className="w-3 h-3" />
                )}
                {copiedKey === 'curl-create' ? '已复制' : '复制'}
              </button>
            </div>
            <pre className="text-[11px] font-mono text-gray-700 dark:text-gray-300 whitespace-pre-wrap break-all p-2.5 rounded-lg bg-white dark:bg-[#111B20] border border-[#DCEAE6] dark:border-[#1F2F36]">
              {curlCreateExample}
            </pre>
          </div>

          <div className="rounded-xl bg-[#F4FAF8] dark:bg-[#0B1215] border border-[#DCEAE6] dark:border-[#1F2F36] p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-gray-600 dark:text-gray-300">
                查询日记与常用地点示例（cURL）
              </span>
              <button
                type="button"
                onClick={() => void copyBlock('curl-query', curlQueryExample)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[#DCEAE6] dark:border-[#1F2F36] hover:border-teal-400 text-[11px]"
              >
                {copiedKey === 'curl-query' ? (
                  <Check className="w-3 h-3 text-emerald-500" />
                ) : (
                  <Copy className="w-3 h-3" />
                )}
                {copiedKey === 'curl-query' ? '已复制' : '复制'}
              </button>
            </div>
            <pre className="text-[11px] font-mono text-gray-700 dark:text-gray-300 whitespace-pre-wrap break-all p-2.5 rounded-lg bg-white dark:bg-[#111B20] border border-[#DCEAE6] dark:border-[#1F2F36]">
              {curlQueryExample}
            </pre>
          </div>
        </div>
      )}

      {activeTab === 'cli' && (
        <div className="space-y-3 text-xs">
          <div className="rounded-xl bg-[#F4FAF8] dark:bg-[#0B1215] border border-[#DCEAE6] dark:border-[#1F2F36] p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-gray-700 dark:text-gray-200">
                安装 Sandox Memo Skill（标准 <code className="font-mono">SKILL.md</code>，当前实例直连托管）
              </span>
              <div className="flex items-center gap-1.5">
                <a
                  href={`${skillUrl}?download=1`}
                  download="SKILL.md"
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[#DCEAE6] dark:border-[#1F2F36] hover:border-teal-400 text-[11px] text-gray-700 dark:text-gray-200"
                >
                  <Download className="w-3 h-3" />
                  下载 SKILL.md
                </a>
                <button
                  type="button"
                  onClick={() => void copyBlock('skill-install', skillInstallCommands)}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-teal-600 hover:bg-teal-500 text-white text-[11px]"
                >
                  {copiedKey === 'skill-install' ? (
                    <Check className="w-3 h-3" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                  {copiedKey === 'skill-install' ? '已复制' : '复制安装命令'}
                </button>
              </div>
            </div>
            <div className="flex items-center gap-2 text-[11px]">
              <span className="text-gray-400 shrink-0">安装地址：</span>
              <code className="flex-1 px-2 py-1 rounded bg-white dark:bg-[#111B20] border border-[#DCEAE6] dark:border-[#1F2F36] font-mono text-teal-600 dark:text-teal-400 break-all">
                {skillUrl}
              </code>
              <button
                type="button"
                onClick={() => void copyBlock('skill-url', skillUrl)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[#DCEAE6] dark:border-[#1F2F36] hover:border-teal-400 shrink-0"
              >
                {copiedKey === 'skill-url' ? (
                  <Check className="w-3 h-3 text-emerald-500" />
                ) : (
                  <Copy className="w-3 h-3" />
                )}
                {copiedKey === 'skill-url' ? '已复制' : '复制地址'}
              </button>
            </div>
            <pre className="text-[11px] font-mono text-gray-700 dark:text-gray-300 whitespace-pre-wrap break-all p-2.5 rounded-lg bg-white dark:bg-[#111B20] border border-[#DCEAE6] dark:border-[#1F2F36]">
              {skillInstallCommands}
            </pre>
            <p className="text-[11px] text-gray-400">
              也可直接从仓库目录 <code className="font-mono">skills/sandox-memo/SKILL.md</code> 复制到你的 Agent Skills 目录。
            </p>
          </div>

          <div className="rounded-xl bg-[#F4FAF8] dark:bg-[#0B1215] border border-[#DCEAE6] dark:border-[#1F2F36] p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-gray-600 dark:text-gray-300">
                使用 <code className="font-mono">smemo</code> CLI 接入本地终端或 AI Skill：
              </span>
              <button
                type="button"
                onClick={() => void copyBlock('cli', cliSetupExample)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[#DCEAE6] dark:border-[#1F2F36] hover:border-teal-400 text-[11px]"
              >
                {copiedKey === 'cli' ? (
                  <Check className="w-3 h-3 text-emerald-500" />
                ) : (
                  <Copy className="w-3 h-3" />
                )}
                {copiedKey === 'cli' ? '已复制' : '复制命令'}
              </button>
            </div>
            <pre className="text-[11px] font-mono text-gray-700 dark:text-gray-300 whitespace-pre-wrap break-all p-2.5 rounded-lg bg-white dark:bg-[#111B20] border border-[#DCEAE6] dark:border-[#1F2F36]">
              {cliSetupExample}
            </pre>
            <ul className="text-[11px] text-gray-500 dark:text-gray-400 space-y-1 list-disc pl-4">
              <li>
                <strong>流分离与退出码</strong>：加上 <code className="font-mono">--json</code> 时，stdout 仅输出合法 JSON；退出码 <code className="font-mono">0</code> 成功、<code className="font-mono">2</code> 参数错误、<code className="font-mono">3</code> 鉴权失败、<code className="font-mono">4</code> 网络不可达。
              </li>
              <li>
                <strong>常用地点优先</strong>：<code className="font-mono">--location</code> 传入已保存地点别名（如「某小区家」）时会自动匹配预设坐标，避免地理编码偏差。
              </li>
              <li>
                <strong>幂等防重</strong>：在 Skill / 自动化脚本中建议始终附带 <code className="font-mono">--client-id</code>，重复执行不会产生重复记录。
              </li>
            </ul>
          </div>
        </div>
      )}
        </div>
      )}
    </div>
  );
};
