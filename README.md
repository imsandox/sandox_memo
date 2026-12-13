# Sandox Memo

自托管的个人时光日记与生活管理系统，支持 **Web（PC + 移动端响应式 + PWA）**、**足迹地图与日历双向联动**、**本地图片资产与安全备份恢复**，以及面向人类与 AI Agent / Skill 的 **`smemo` 命令行工具**。

## 核心特性

- **时间轴与时光回顾**：支持多级清单 Markdown、年月导航、日历定位、「那年今日」、影像时光墙与数据看板。
- **足迹地图（WGS-84 统一坐标）**：支持高德 / OSM 地理编码、个人常用地点别名（如“家”“老家”）、历史地点批量补全，以及地图与日历的双向联动。
- **数据完全自主可控**：单文件 SQLite（WAL + FTS5 全文检索）+ 本地图片/缩略图存储，内置定时/手动备份、SHA-256 校验安全恢复（含 `pre-restore` 自动快照）与 Markdown `.zip` 归档导出。
- **AI Agent / Skill 友好 CLI（`smemo`）**：严格 `--json` 流分离、`--dry-run` 预演、`--client-id` 幂等防重、规范退出码（`0`/`1`/`2`/`3`/`4`）。
- **单容器 Docker 部署**：后端直接托管前端构建产物，仅需挂载 `/data` 目录与暴露单个端口。

## 仓库结构

```text
sandox_memo/
├── packages/shared/          # 共享 TypeScript 类型、Zod Schema 与地理/文本工具
├── apps/server/              # Hono + SQLite/FTS5 + sharp RESTful API 与静态文件托管
├── apps/web/                 # React 19 + Vite + Tailwind + Leaflet PWA 前端
├── apps/cli/                 # smemo 命令行客户端（面向人类与 AI Agent/Skill）
├── scripts/import-obsidian/  # 独立一次性 Obsidian 历史日记迁移脚本
├── docker/                   # Dockerfile 与 docker-compose.yml
└── docs/                     # PRD、部署运维指南与 CLI/Skill 接入文档
```

## 快速开始（本地开发）

```bash
pnpm install

# 启动后端（默认 http://127.0.0.1:3000）
pnpm dev:server

# 启动前端（默认 http://127.0.0.1:5173，已代理 /api 到 3000）
pnpm dev:web

# 运行全量类型检查、测试与构建
pnpm typecheck
pnpm test
pnpm build
```

## 快速部署（Docker Compose）

```bash
cd docker
docker compose up -d --build
```

访问 `http://<server-ip>:3000` 完成首次管理员初始化即可使用。详细生产部署（HTTPS / Caddy / 历史数据迁入 / 备份恢复）请阅读 [docs/DEPLOYMENT.md](./docs/DEPLOYMENT.md)。

## 使用 `smemo` CLI

```bash
# 本地构建并全局链接（或在仓库内通过 pnpm smemo 运行）
pnpm --filter @sandox-memo/cli build
pnpm --filter @sandox-memo/cli link --global

# 配置服务器与 API Token
smemo config set --url https://memo.example.com --token smemo_xxx
smemo config test --json

# 写入日记（自动解析地点别名或地理编码）
smemo add "带孩子去公园骑车" --tag 户外 --tag 家庭 --location "示例市示例公园" --json
```

完整命令手册与 AI Agent Skill 接入规范请阅读 [docs/CLI_AND_SKILL.md](./docs/CLI_AND_SKILL.md)。
