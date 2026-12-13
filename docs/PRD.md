# Sandox Memo — 个人时光日记与生活管理系统需求文档（PRD）

> **文档状态**：v1.1（已定稿，含地理位置与地图日历联动规格，可供新会话直接开展研发）  
> **目标仓库**：`d:\Documents\Project\sandox_memo`  
> **历史数据来源**：`D:\Sync\06_资源库\Obsidian\Sandox\07_日记`（仅供一次性迁移导入，未来不再与 Obsidian 双向同步）

---

## 1. 项目背景与产品定位

### 1.1 背景
用户拥有横跨 **2013 年至 2026 年（13 年）** 的个人日记数据，早期从 DayOne 导出，后期在 Obsidian 中以月度 Markdown 大纲形式维护，累计约 **835 天、26.8 万字、1,240 张照片**。未来用户希望彻底告别 Obsidian 日记工作流，转向一个**独立自托管的现代化 Web 日记系统**来进行日常记录、图文管理与时光回顾。

### 1.2 核心目标
1. **跨端随时使用**：通过 Docker Compose 部署在自有服务器，电脑与手机均通过浏览器访问（移动端支持响应式与 PWA），后端采用标准 RESTful API，预留后期开发原生手机 App 的能力。
2. **极简高效的展示与回顾**：现代极简视觉风格（参考 Linear / flomo / Memos），重点强化「时间轴」「那年今日」「影像时光墙」「足迹地图（与日历联动）」「数据看板」「全局搜索」等回顾体验。
3. **Agent / Skill 友好的 CLI 与地理自动识别**：提供独立命令行工具，未来可通过自定义 Agent Skill 让 AI 根据对话内容自动提取事件、标签与**地理位置**，调用 CLI 写入并由服务端自动解析经纬度与行政区划，同时也支持查询与备份。
4. **资产完全自主可控**：日记存储于本地 SQLite，图片（含历史图床迁移与新增上传）全部保存在服务器本地，内置完善的**数据备份与安全恢复**能力，且支持导出通用 Markdown 归档以杜绝数据锁定。
5. **平滑迁入历史数据**：提供一个**独立于主系统之外的一次性迁移脚本**，将 Obsidian `07_日记` 目录下 13 年的历史文本、元数据、标签与 1,240 张腾讯云 COS 照片完整导入新系统。

### 1.3 架构核心原则
- **API-First**：Web、CLI、未来手机 App 共用同一套 `/api/v1/*` JSON 接口。
- **Single-User & Privacy-First**：单用户私密架构，强制登录鉴权；媒体文件全部走受鉴权接口访问，防止外链泄露。
- **Lightweight Self-Hosting**：SQLite（WAL + FTS5）+ 本地文件系统媒体目录，**单容器 Docker 部署**，无外部数据库依赖，备份即打包目录。
- **Phased Delivery**：前期重心优先做透「数据导入 + 展示回顾与检索（Phase 1）」，随后完善「网页写入管理 + 本地图片管理 + 备份恢复 + CLI（Phase 2）」。

---

## 2. 技术栈与工程结构建议

### 2.1 推荐技术栈
| 模块 | 推荐选型 | 说明 |
| :--- | :--- | :--- |
| 工程管理 | TypeScript + `pnpm` Workspaces | 前后端、CLI、迁移脚本共享类型定义与校验 Schema（Zod） |
| 后端服务 | Node.js 22 LTS + **Hono** + **Drizzle ORM** + `better-sqlite3` | 轻量高性能、TypeScript 原生、SQLite 同步读取极快、支持 FTS5 |
| 图片处理 | `sharp` | 自动修正 EXIF 旋转、生成 WebP 缩略图、读取宽高 |
| 前端应用 | React 19 + Vite + TypeScript + Tailwind CSS + Lucide Icons | 现代极简风、支持深浅色模式、PWA（`vite-plugin-pwa`） |
| 地图与地理 | **Leaflet**（或 MapLibre GL JS）+ 聚合插件 + 可插拔 Geocoder | 交互式足迹地图、点位聚合、日历联动；服务端内置高德/Nominatim 地理编码与 WGS-84 统一坐标转换 |
| 命令行工具 | Node.js + TypeScript + `commander` | 单包可全局安装，支持 `--json` / `--dry-run` / stdin |
| 打包与部署 | Docker（多阶段构建单镜像）+ Docker Compose | 后端直接托管前端构建产物，仅需暴露单个 HTTP 端口 |

### 2.2 仓库目录结构规划
```text
sandox_memo/
├── docs/
│   └── PRD.md                      # 本需求文档
├── packages/
│   └── shared/                     # 共享 TypeScript 类型、Zod Schema、常量与工具函数
├── apps/
│   ├── server/                     # RESTful API 服务、SQLite 数据层、媒体处理、备份调度、托管前端静态文件
│   ├── web/                        # React 现代极简 Web 前端（PC + 移动端响应式 + PWA）
│   └── cli/                        # 面向人类与 AI Agent/Skill 的命令行工具（命令名：smemo）
├── scripts/
│   └── import-obsidian/            # 独立一次性迁移脚本（不打包进主应用，不暴露在 Web UI）
├── docker/
│   ├── Dockerfile
│   └── docker-compose.yml
├── package.json
└── pnpm-workspace.yaml
```

### 2.3 服务器运行时数据卷结构（`/data`）
```text
/data/
├── db/
│   └── memo.sqlite                 # SQLite 主数据库（WAL 模式）
├── assets/
│   └── YYYY/YYYYMM/<uuid>.<ext>    # 原图本地存储（按年月分目录，避免单目录文件过多）
├── thumbs/
│   └── YYYY/YYYYMM/<uuid>.webp     # 自动生成的 WebP 缩略图（可随时从原图重建，备份时可不含以减小体积）
└── backups/
    ├── manual/                     # 手动触发的备份包（.tar.gz）
    ├── scheduled/                  # 定时自动备份包（按保留策略自动轮转）
    └── pre-restore/                # 每次执行恢复前自动生成的安全快照
```

---

## 3. 核心数据模型设计（SQLite）

数据库采用 SQLite（开启 `PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;`）。设计以**「事件/日记条目（Entry）」**为核心粒度（同一天允许存在多条独立条目，精准匹配 DayOne 多时间段记录与 Obsidian 单日多事件结构）。

### 3.1 `users`（单用户管理员表）
| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `id` | INTEGER PK | 固定单用户（预留扩展） |
| `username` | TEXT UNIQUE NOT NULL | 用户名 |
| `password_hash` | TEXT NOT NULL | Argon2id 或 bcrypt 哈希 |
| `created_at` | TEXT NOT NULL | ISO-8601 UTC 时间 |
| `updated_at` | TEXT NOT NULL | ISO-8601 UTC 时间 |

### 3.2 `sessions`（浏览器会话表）
| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `id` | TEXT PK | 随机高熵 Session ID（存储哈希） |
| `user_id` | INTEGER FK | 关联 `users.id` |
| `user_agent` | TEXT | 登录设备标识（方便在设置页查看/踢下线） |
| `expires_at` | TEXT NOT NULL | 过期时间（如 30 天滑动续期） |
| `created_at` | TEXT NOT NULL | 创建时间 |

### 3.3 `api_tokens`（CLI / Agent Skill / 未来 App 鉴权表）
| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `id` | TEXT PK | UUID |
| `name` | TEXT NOT NULL | 备注名称（如 `MacBook CLI`、`OpenClaw Skill`） |
| `token_prefix` | TEXT NOT NULL | 明文前缀（如 `smemo_a1b2...`），用于 UI 辨识 |
| `token_hash` | TEXT UNIQUE NOT NULL | SHA-256 哈希（创建后明文仅展示一次） |
| `scope` | TEXT NOT NULL | 权限：`read` \| `write` \| `admin`（备份/恢复需 `admin`） |
| `last_used_at` | TEXT | 最近调用时间 |
| `revoked_at` | TEXT | 吊销时间（非空即失效） |
| `created_at` | TEXT NOT NULL | 创建时间 |

### 3.4 `entries`（核心日记条目表）
| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `id` | TEXT PK | ULID 或 UUID |
| `entry_date` | TEXT NOT NULL | 日记归属日期 `YYYY-MM-DD`（建立索引） |
| `entry_month_day` | TEXT NOT NULL | 冗余列 `MM-DD`（建立索引，供「那年今日」毫秒级查询） |
| `entry_time` | TEXT | 可选精确时间 `HH:MM`（DayOne 历史数据或新写时记录） |
| `title` | TEXT | 可选短标题（通常为空，或用于 2022 专题/长文） |
| `content_md` | TEXT NOT NULL | 正文 Markdown（支持多级清单、加粗、链接、代码块；**不含** `#date/*` 冗余标签） |
| `content_plain` | TEXT NOT NULL | 去除 Markdown 语法的纯文本（用于摘要展示与 FTS5 索引） |
| `weather` | TEXT | 可选天气（如 `25 °C Partly Cloudy`） |
| `location` | TEXT | 可选原始地点文本（如 `示例路 1号, 示例市, 示例省, 中国` 或 `泉州洛伽寺`） |
| `place_name` | TEXT | 地理编码后的标准化地名/POI（如 `洛伽寺`、`示例公园`） |
| `country` | TEXT | 国家（如 `中国`） |
| `province` | TEXT | 省/直辖市/州（如 `示例省`、`福建省`） |
| `city` | TEXT | 结构化城市名（如 `示例市`、`资阳市`、`泉州市`，建立索引供足迹看板与筛选） |
| `district` | TEXT | 区/县（如 `某区`、`石狮市`） |
| `latitude` | REAL | 纬度（**严格统一存储 WGS-84 坐标系**，建立联合索引 `(latitude, longitude)`） |
| `longitude` | REAL | 经度（**严格统一存储 WGS-84 坐标系**） |
| `geocode_status` | TEXT DEFAULT 'none' | 地理编码状态：`none` \| `resolved` \| `manual` \| `ambiguous` \| `failed` |
| `source` | TEXT NOT NULL | 来源：`web` \| `cli` \| `app` \| `import_dayone` \| `import_obsidian_monthly` \| `import_obsidian_daily` |
| `client_id` | TEXT UNIQUE | 可选幂等键（防止 CLI / Agent 重试导致重复写入） |
| `legacy_meta_json` | TEXT | 迁移保留字段 JSON（原文件路径、块 ID 如 `dab1e1`、未解析双链清单等） |
| `pinned` | INTEGER DEFAULT 0 | 是否置顶/标星 |
| `sort_order` | INTEGER DEFAULT 0 | 同日无时间戳时的展示顺序 |
| `created_at` | TEXT NOT NULL | 创建时间 |
| `updated_at` | TEXT NOT NULL | 最后更新时间 |
| `deleted_at` | TEXT | 软删除时间（非空表示在回收站） |

### 3.5 `tags` & `entry_tags`（标签与多对多关联表）
- **`tags`**：`id` (INTEGER PK)、`name` (TEXT UNIQUE NOT NULL，去掉 `#log/` 前缀，如 `户外`、`家庭`、`旅行`)、`color` (TEXT 可选色值)、`icon` (TEXT 可选)、`is_pinned` (INTEGER DEFAULT 0)、`created_at`。
- **`entry_tags`**：`entry_id` (FK CASCADE)、`tag_id` (FK CASCADE)，联合主键 `(entry_id, tag_id)`。

### 3.6 `media` & `entry_media`（本地图片资产表）
- **`media`**：
  - `id` (TEXT PK, UUID)
  - `sha256` (TEXT UNIQUE NOT NULL — 用于内容去重)
  - `filename` (TEXT NOT NULL — 原始文件名)
  - `storage_path` (TEXT NOT NULL — 相对 `/data/assets/` 的路径)
  - `thumb_path` (TEXT — 相对 `/data/thumbs/` 的 WebP 缩略图路径)
  - `mime_type` (TEXT NOT NULL)
  - `size_bytes` (INTEGER NOT NULL)
  - `width` (INTEGER)、`height` (INTEGER)
  - `original_url` (TEXT — 历史迁移自腾讯云 COS 的原 URL，便于追溯与幂等重跑)
  - `taken_at` (TEXT — 可选 EXIF 拍摄时间或关联日记日期)
  - `created_at` (TEXT NOT NULL)
- **`entry_media`**：`entry_id` (FK CASCADE)、`media_id` (FK CASCADE)、`caption` (TEXT 可选)、`display_width` (INTEGER 可选，保留历史 `|600` 等展示 hints)、`sort_order` (INTEGER DEFAULT 0)，联合主键 `(entry_id, media_id)`。

### 3.7 `entries_fts`（全文检索虚拟表）
- 基于 SQLite `FTS5` 构建（建议使用 `trigram` 分词器或自定义双字切分策略，确保中文关键词任意子串均可精准命中），通过应用层事务或触发器在 `entries` 增删改时同步更新，索引 `title`、`content_plain`、`location`、`weather` 字段。

### 3.8 `geocode_cache` & `saved_places`（地理编码缓存与常用地点别名表）
- **`geocode_cache`**（降低外部 API 调用与加速批量解析）：
  - `query_normalized` (TEXT PK — 归一化后的查询地名)
  - `provider` (TEXT NOT NULL — `amap` \| `nominatim` \| `alias`)
  - `latitude` (REAL)、`longitude` (REAL)（统一 WGS-84）
  - `place_name`、`country`、`province`、`city`、`district` (TEXT)
  - `raw_json` (TEXT)、`created_at` (TEXT NOT NULL)
- **`saved_places`**（个人常用地点别名，解决“家”“老家”“公司”等口语表达的精准定位）：
  - `id` (INTEGER PK)
  - `alias` (TEXT UNIQUE NOT NULL — 如 `家`、`某小区`、`老家`、`公司`)
  - `keywords_json` (TEXT — 同义词数组，如 `["家里", "在家", "某小区家"]`)
  - `place_name`、`location`、`country`、`province`、`city`、`district` (TEXT)
  - `latitude` (REAL NOT NULL)、`longitude` (REAL NOT NULL)（WGS-84）
  - `created_at`、`updated_at` (TEXT NOT NULL)

### 3.9 `backups` & `app_settings`
- **`backups`**：`id` (TEXT PK)、`filename` (TEXT NOT NULL)、`kind` (`manual` \| `scheduled` \| `pre_restore`)、`size_bytes` (INTEGER)、`sha256` (TEXT)、`entry_count` (INTEGER)、`media_count` (INTEGER)、`status` (`ready` \| `failed`)、`note` (TEXT)、`created_at`。
- **`app_settings`**：`key` (TEXT PK)、`value_json` (TEXT)、`updated_at`（存储站点名称、自动备份 cron 表达式、保留份数、默认视图等）。

---

## 4. 功能需求详述

### 4.1 认证与安全模块
1. **首次初始化（Bootstrap）**：
   - 若 `users` 表为空，访问系统时自动引导至「初始化管理员账号」页面（或通过 Docker 环境变量 `INITIAL_ADMIN_USER` / `INITIAL_ADMIN_PASSWORD` 静默初始化）。
2. **登录与会话管理**：
   - 账号 + 密码登录，颁布 `HttpOnly` + `SameSite=Lax`（HTTPS 下 `Secure`）Cookie Session。
   - 登录接口内置防暴力破解限流（如单 IP 15 分钟最多尝试 10 次）。
   - 设置页支持修改密码、查看当前活跃设备并一键注销其他设备。
3. **API Token 管理**：
   - 在设置页创建 Token，指定名称与权限范围（`read` / `write` / `admin`）。
   - 明文 Token 仅在创建成功弹窗中展示一次，提供一键复制及示例 CLI 配置命令。
   - 支持随时吊销（Revoke）Token，吊销后立即失效。

---

### 4.2 Phase 1：展示、回顾与检索模块（前期核心重心）

#### 4.2.1 时间轴主视图（Timeline）
- **展示方式**：默认按时间倒序展示，以「日」为视觉分隔分组，日内展示该日的一条或多条 `entry` 卡片。
- **卡片内容**：
  - 顶部元信息条：精确时间（若有 `HH:MM`）、来源/天气/地点胶囊角标（如 `示例市 · 25 °C`）。
  - 正文区域：完整渲染 Markdown（支持多级嵌套列表、加粗/斜体、行内代码、代码块、外链新窗口打开；对历史遗留的 Obsidian 双链 `[[...]]` 以柔和样式标识显示纯文本/别名）。
  - 图片展示：单张自适应展示，2–9 张采用自适应网格排版（优先加载 WebP 缩略图），点击进入灯箱大图模式。
  - 底部标签行：以克制极简胶囊展示关联标签，点击任意标签即可一键进入筛选。
- **高效导航**：
  - 无限滚动 / 分页加载（游标分页，保证 800+ 天流畅滚动）。
  - 右侧（桌面端）或顶部抽屉（移动端）提供**年份 → 月份快速跳转轴**（仅显示有记录的年月，标注当月条数）。
  - 日历选择器：点击日历上有标记点的日期，直接定位到该日日记。

#### 4.2.2 「那年今日」（On This Day）
- 在时间轴顶部提供精致的折叠/横幅提醒卡片（若今天在历年有记录则直接展示数量与摘要），并设有独立的「那年今日」页面。
- 按年份倒序展示历年同一 `MM-DD` 的全部记录与照片，支持：
  - 切换查看任意指定月日（如翻看昨天或某个纪念日）。
  - 若当日历年无记录，提供「查看前后 3 天」或「随机漫步（Random Memory）」按钮，增强翻看趣味性。

#### 4.2.3 影像时光墙（Photo Gallery）
- 集中展示全部本地照片（含迁移的 1,240 张历史图与未来新上传图），按关联日记日期倒序排列，按「年 / 月」分组。
- 支持瀑布流或等比网格两种视图切换，默认懒加载 WebP 缩略图，兼顾手机流量与流畅度。
- 支持按**年份、标签、城市**筛选照片（例如一键只看 `#旅行` 或 `#家庭` 的所有照片）。
- **灯箱交互**：点击任意图片全屏预览原图，支持左右切换、手势滑动、缩放、下载原图，底部显示所属日期与日记摘录，点击**「查看当天日记」**直接定位跳转。

#### 4.2.4 数据洞察看板（Insights）
- **核心总览指标**：总记录天数、总条目数、总字数、总照片数、跨越年数。
- **年度活跃热力图**：类似 GitHub 贡献图的 365 天日历热力图，支持切换任意年份（2013–2026+），悬停显示当日条数，点击跳转当日日记。
- **年度对比柱状图**：按年统计记录天数与照片数趋势。
- **标签维度分布**：21+ 个标签的频次排行与占比，点击直接进入该标签的时间轴视图（并可预设快捷专题入口，如「高光时刻」= `大事记` + `成就` + `纪念`）。
- **足迹城市统计**：基于 `city` 字段统计历史记录过的城市榜单（如示例市、泉州市、杭州市、丽江市等），点击可筛选该城市相关日记。

#### 4.2.5 足迹地图与日历联动（Map & Calendar View）
- **交互式足迹地图**：
  - 全屏/宽屏极简地图画布，展示所有带经纬度的日记点位（含 2013–2017 年迁移的 696 条历史地点以及未来通过 Web/CLI 自动解析的地点）。
  - **智能聚合（Marker Clustering）**：缩放级别较小时自动聚合为城市/区域气泡（显示记录条数，悬停/点击可预览代表照片缩略图）；放大后展开精确到街道/景点的图钉（带照片的条目可显示迷你圆形缩略图图钉）。
  - **底图与坐标系工程规范**：
    - 支持现代极简浅色与深色底图随系统主题自动切换，底图瓦片源可配置（推荐高德/天地图以保证国内访问速度，备选 CartoDB Positron / OSM）。
    - **数据库严格只存 WGS-84 坐标**；前端仅在选用国内 GCJ-02 底图（如高德）时在渲染层实时做 WGS-84 → GCJ-02 偏移转换，选点保存时再逆转回 WGS-84，确保坐标永不漂移、随时可换底图。
- **地图 × 日历双向联动（核心交互）**：
  - **日历面板联动**：在地图一侧（桌面端侧栏 / 移动端底部可拉起抽屉）内嵌**月度日历与年份选择器**，日历上有地理足迹的日期会显示清晰标记点。
    - **日历驱动地图**：点击日历上的某一天，地图平滑飞转（`flyTo`）至当天所有打卡点位并高亮显示，同时列出当天日记卡片；切换为「按月 / 按年 / 自定义日期范围」模式时，地图即时只展示该时间段内的足迹（例如切到 `2026年1月` 即可完整呈现厦门 → 鼓浪屿 → 泉州洛伽寺的足迹）。
    - **地图驱动日历**：点击地图上任意点位或聚合气泡，侧栏/抽屉展开该地点对应的历史日记列表与日期列表，点击日期可定位回日历并直接打开该日详情。
  - **可选旅行轨迹连线（Route Mode）**：当时间范围限定为单日、某周、某月或叠加 `#旅行` 标签时，支持一键开启「按时间顺序绘制轨迹折线」，直观回看行程动线。
- **标签叠加筛选**：在地图页同样支持叠加 `#旅行`、`#美食`、`#户外`、`#家庭` 等标签过滤（例如一键查看「13 年美食地图」或「亲子户外地图」）。

#### 4.2.6 全局搜索与多维筛选
- 桌面端支持 `Cmd/Ctrl + K` 随时唤起全局搜索弹窗，移动端顶部常驻搜索入口。
- 支持**全文关键词搜索**（匹配正文、标题、地点，结果列表高亮命中片段）与**多维条件组合过滤**：
  - 时间范围（按年份、年月或自定义起止日期）
  - 多标签筛选（支持单选或多选交集/并集）
  - 是否包含图片（仅看图文 / 纯文字）
  - 城市筛选 / 标星置顶筛选

---

### 4.3 Phase 2：记录、编辑与本地媒体管理模块

#### 4.3.1 快捷新建日记（Quick Capture）
- 桌面端支持按快捷键 `N` 或点击顶部按钮打开，移动端底部导航栏居中设置醒目的 `+` 按钮。
- 表单要素：
  - **日期与时间**：默认今天（可自由补录历史日期）；时间默认留空或可选当前 `HH:MM`。
  - **正文编辑器**：简洁 Markdown 编辑器，支持 `Tab` / `Shift+Tab` 快捷缩进多级无序列表（延续你习惯的清单流手感）、粘贴剪贴板图片、拖拽上传多张图片、一键切换编辑/预览。
  - **标签选择**：展示高频标签快捷勾选 + 搜索输入 + 回车即建新标签。
  - **可选元信息**（默认折叠，按需展开）：天气、**地点与坐标**（输入地名支持自动地理编码补全、快捷选择「常用地点别名」、或在迷你地图上手动点击选点微调坐标）、标星置顶。
- 支持浏览器本地草稿自动暂存（`localStorage`），防止误关页面丢失未提交内容。

#### 4.3.2 编辑、删除与回收站
- 任意日记卡片支持「编辑」「标星」「删除」。
- 编辑时支持修改正文、日期/时间、标签、天气、地点与地图选点坐标，以及增删、拖拽调整图片顺序。
- 删除默认进入**回收站（软删除）**，回收站页面支持「还原」或「永久删除（同时提示是否清理无其他引用的图片）」。

#### 4.3.3 标签与常用地点管理
- **标签管理**：在设置或标签管理页支持：新建标签、修改名称与颜色、设置常用置顶、**合并标签**（例如把两个相近标签合并为一个，自动迁移所有关联日记）、删除无用标签。
- **常用地点别名管理（Saved Places）**：支持维护个人高频地点（如“家”“公司”“老家”及其同义词与精确坐标）；无论是网页快捷选择还是 Agent/CLI 自动识别，均会优先匹配别名表。
- **地理编码补全工具**：在设置页展示「含地点但缺少坐标的日记数」，支持一键批量触发地理编码补全，或在列表中逐条手动地图选点修正。

#### 4.3.4 本地图片资产管理
- **上传处理流程**：
  1. 校验文件类型（`jpg/jpeg/png/webp/gif/heic/avif`）与单图大小上限（默认 20MB，可配置）。
  2. 计算 SHA-256，若本地已有完全相同的图片则直接复用 `media` 记录（零冗余存储）。
  3. 原图保存至 `/data/assets/YYYY/YYYYMM/<uuid>.<ext>`；使用 `sharp` 自动按 EXIF 旋转并生成最大宽 800px、质量 80 的 WebP 缩略图至 `/data/thumbs/YYYY/YYYYMM/<uuid>.webp`。
  4. 提取并保存图片真实宽高，供前端瀑布流零抖动占位渲染。
- **图片访问鉴权**：`GET /api/v1/media/:id`（原图）与 `GET /api/v1/media/:id/thumb`（缩略图）均需携带有效 Cookie 或 Bearer Token，返回 `ETag` 与 `Cache-Control: private, max-age=31536000, immutable`。
- **资产维护**：设置页展示本地图片总数量与占用磁盘空间；提供「清理孤立媒体（未绑定任何日记且超过 24 小时的图片）」和「重建缩略图」工具。

---

### 4.4 数据备份、导出与安全恢复模块

#### 4.4.1 全量备份包格式
- 备份文件统一为标准 `.tar.gz` 压缩包，内部结构：
  ```text
  sandox-memo-backup-20261213-120000.tar.gz
  ├── manifest.json       # 格式版本号、应用版本、导出时间、条目数、图片数、各文件 SHA-256 校验和
  ├── db/
  │   └── memo.sqlite     # 通过 SQLite 在线备份 API（backup()）生成的事务一致性快照
  └── assets/             # 全部本地原图目录（不含可重建的 thumbs/，显著缩小备份体积）
  ```
- **触发方式**：
  1. **手动备份**：网页设置页或 CLI 一键触发，实时显示进度，完成后支持直接浏览器下载到本地。
  2. **定时自动备份**：服务端内置调度器，默认每日凌晨 03:00 自动备份至 `/data/backups/scheduled/`，默认保留最近 14 份（时间与保留份数可在设置页调整，超限自动清理旧包）。

#### 4.4.2 安全恢复流程（防误操作设计）
1. 用户在网页端上传 `.tar.gz` 备份包（或从服务器历史备份列表中选择一份）。
2. 服务端将其解压至临时目录，**严格校验 `manifest.json` 结构、格式版本以及所有文件 SHA-256**，校验失败直接拒绝并提示原因。
3. 前端展示**恢复预览摘要**：备份时间、包含日记条数、包含图片数、与当前线上数据的数量对比，要求用户显式输入确认词（如 `RESTORE`）后才可执行。
4. 确认执行恢复时：
   - 服务端先进入短暂维护锁，拒绝并发写入；
   - **自动对当前线上数据打一份 `pre-restore` 快照**存入 `/data/backups/pre-restore/`；
   - 关闭当前 SQLite 连接，原子替换 `memo.sqlite` 与 `assets/` 目录；
   - 重新打开数据库、触发缩略图按需/后台补齐、释放维护锁。
5. 若恢复中发生任何 I/O 异常，自动回滚至 `pre-restore` 快照。

#### 4.4.3 开放格式导出（反锁定保障）
- 除全量备份包外，提供「**导出可读 Markdown 归档（`.zip`）**」功能：按 `YYYY/YYYYMM.md` + `assets/` 导出纯文本 Markdown 和原图，确保用户随时脱离本系统也能完整阅读和归档人生记录。

---

## 5. UI / UX 与视觉设计规范

### 5.1 现代极简视觉风格
- **设计基调**：参考 Linear / flomo / Memos 的高信息密度、克制美学与清晰层次，让内容和照片成为绝对主角，UI 退居幕后。
- **色彩系统**：
  - **浅色模式**：柔和极浅灰/纯白背景（`#FAFAFA` / `#FFFFFF`）、细腻 1px 边框（`#E5E7EB`）、高对比炭黑正文（`#111827`）、柔和灰辅助元信息（`#6B7280`）。
  - **深色模式**：深邃石墨背景（`#0B0D10` / `#13161B`）、低对比边框（`#232830`）、护眼柔白文字（`#F3F4F6`）。
  - **强调色**：克制的单一主色（如沉静靛蓝或暖琥珀点缀），仅用于主要操作按钮、当前激活导航项与搜索高亮。
- **排版**：无衬线现代字体栈（Inter + PingFang SC / Microsoft YaHei / Noto Sans SC），数字采用等宽对齐（`tabular-nums`）提升日期与统计观感；正文行高 `1.7`，单栏阅读最大宽度约 `720px–780px`。

### 5.2 桌面端与移动端（PWA）布局
- **桌面端（>= 1024px）**：
  - 左侧固定极简侧边栏（宽 ~220px，可折叠）：Logo、搜索快捷键按钮、`+ 写日记`、主导航（时间轴、那年今日、影像墙、**足迹地图**、数据看板、回收站、设置与备份）、常用标签快捷列表。
  - 中间主内容区：干净留白、卡片流与清晰日期分组（地图页为沉浸式宽画布 + 日历联动侧栏）。
  - 右侧辅助栏（时间轴页）：迷你日历 / 年月跳转轨 / 活跃筛选条件。
- **移动端（< 768px）**：
  - 顶部精简栏：当前页面标题 + 搜索按钮 + 筛选抽屉按钮。
  - 底部固定导航栏（5 项）：`时间轴`、`足迹地图`、`+ 写日记`（突出主按钮）、`影像墙`、`更多（那年今日/看板/设置/备份）`。
  - 完整 PWA 支持：配置 `manifest.webmanifest`、图标集与 Service Worker（缓存前端静态壳，支持 iOS/Android「添加到主屏幕」全屏运行）。

### 5.3 快捷键体验（桌面端）
- `Cmd/Ctrl + K`：打开全局搜索
- `N`（非输入框状态）：打开新建日记弹窗
- `Esc`：关闭弹窗 / 灯箱 / 抽屉
- `←` / `→`（灯箱中）：切换上一张 / 下一张照片

---

## 6. RESTful API 规范（`/api/v1`）

所有接口均以 JSON 通信（媒体上传用 `multipart/form-data`，媒体读取与备份下载返回二进制流）。

### 6.1 统一约定
- **鉴权方式**：浏览器 Cookie（`smemo_session`）或 HTTP Header `Authorization: Bearer <token>`。
- **错误响应格式**：
  ```json
  {
    "error": {
      "code": "UNAUTHORIZED",
      "message": "Invalid or expired API token",
      "details": {}
    }
  }
  ```
- **分页规范**：时间轴与列表接口采用游标分页或标准 `page` / `limit`（默认 `limit=20`，最大 `100`），返回 `{ items, total, hasMore, nextCursor }`。

### 6.2 核心接口清单

| 分类 | 方法与路径 | 权限 | 说明 |
| :--- | :--- | :--- | :--- |
| **系统** | `GET /api/v1/health` | 公开 | 健康检查（供 Docker healthcheck 使用） |
| | `GET /api/v1/auth/status` | 公开 | 返回是否已初始化、当前是否已登录 |
| | `POST /api/v1/auth/setup` | 公开(仅首次) | 首次初始化管理员账号 |
| | `POST /api/v1/auth/login` | 公开 | 登录并设置 Cookie |
| | `POST /api/v1/auth/logout` | 登录 | 登出销毁当前 Session |
| | `POST /api/v1/auth/password` | 登录 | 修改密码 |
| **Token** | `GET /api/v1/tokens` | `admin`/登录 | 列出所有 API Token（仅前缀与元信息） |
| | `POST /api/v1/tokens` | `admin`/登录 | 创建新 Token（响应中唯一一次返回明文） |
| | `DELETE /api/v1/tokens/:id` | `admin`/登录 | 吊销指定 Token |
| **日记** | `GET /api/v1/entries` | `read` | 分页列表，支持 `year`/`month`/`from`/`to`/`tag`/`city`/`hasMedia`/`q`/`pinned`/`deleted` |
| | `GET /api/v1/entries/:id` | `read` | 获取单条日记详情（含标签、媒体、前后日导航） |
| | `POST /api/v1/entries` | `write` | 创建新日记（支持 `clientId` 幂等、`mediaIds`、自动建标签；传 `location` 未传经纬度时默认自动地理编码并优先匹配常用地点别名，支持 `autoGeocode: false` 关闭） |
| | `PATCH /api/v1/entries/:id` | `write` | 更新日记正文、日期、元信息、地点/坐标、标签、媒体顺序 |
| | `DELETE /api/v1/entries/:id` | `write` | 软删除至回收站（`?permanent=true` 永久删除） |
| | `POST /api/v1/entries/:id/restore` | `write` | 从回收站还原 |
| **地图/地理** | `GET /api/v1/map/points` | `read` | 获取足迹地图点位列表，支持 `year`/`month`/`date`/`from`/`to`/`tag`/`city` 筛选，返回轻量坐标、日期、标题摘要、首图缩略图 ID 与地点名 |
| | `POST /api/v1/geocode` | `read` | 地理编码查询（先查 `saved_places` 别名表 → 再查 `geocode_cache` → 最后调用外部 Geocoder，返回候选坐标与省市区） |
| | `GET /api/v1/places` | `read` | 列出个人常用地点别名 |
| | `POST /api/v1/places` | `write` | 新增常用地点别名（名称、同义词、坐标） |
| | `PATCH /api/v1/places/:id` | `write` | 编辑常用地点别名 |
| | `DELETE /api/v1/places/:id` | `write` | 删除常用地点别名 |
| | `POST /api/v1/entries/backfill-geocode` | `admin` | 批量对「有 `location` 但缺少坐标」的历史条目执行地理编码补全 |
| **回顾** | `GET /api/v1/on-this-day` | `read` | 那年今日（支持 `?monthDay=MM-DD&windowDays=0`） |
| | `GET /api/v1/entries/random` | `read` | 随机回顾若干条日记 |
| **媒体** | `POST /api/v1/media` | `write` | 上传图片（`multipart/form-data`，自动去重与生成缩略图） |
| | `GET /api/v1/media` | `read` | 影像墙分页列表，支持按 `year`/`tag`/`city` 筛选，返回关联条目摘要 |
| | `GET /api/v1/media/:id` | `read` | 获取原图二进制流（带 ETag） |
| | `GET /api/v1/media/:id/thumb` | `read` | 获取 WebP 缩略图二进制流 |
| | `DELETE /api/v1/media/:id` | `write` | 删除媒体（若仍被日记引用需确认或拒绝） |
| | `POST /api/v1/media/cleanup-orphans` | `admin` | 清理无引用孤立图片 |
| **标签** | `GET /api/v1/tags` | `read` | 获取全部标签及各自关联日记数量 |
| | `POST /api/v1/tags` | `write` | 创建标签 |
| | `PATCH /api/v1/tags/:id` | `write` | 重命名/改色/置顶 |
| | `POST /api/v1/tags/merge` | `write` | 将源标签合并至目标标签 |
| | `DELETE /api/v1/tags/:id` | `write` | 删除标签 |
| **统计** | `GET /api/v1/stats/overview` | `read` | 总览统计、年度分布、标签排行、城市足迹 |
| | `GET /api/v1/stats/heatmap` | `read` | 指定年份的 365 天活跃热力图数据（`?year=2025`） |
| | `GET /api/v1/stats/calendar` | `read` | 所有有记录的年月与每日条数（供导航轴与日历使用） |
| **备份** | `GET /api/v1/backups` | `admin` | 备份列表与磁盘占用 |
| | `POST /api/v1/backups` | `admin` | 立即触发全量备份 |
| | `GET /api/v1/backups/:id/download` | `admin` | 下载指定备份 `.tar.gz` |
| | `DELETE /api/v1/backups/:id` | `admin` | 删除指定历史备份 |
| | `POST /api/v1/backups/verify` | `admin` | 上传备份包并校验完整性，返回恢复预览摘要与临时 `restoreToken` |
| | `POST /api/v1/backups/restore` | `admin` | 凭 `restoreToken`（或已有备份 ID）执行安全恢复（先自动快照） |
| | `GET /api/v1/export/markdown` | `admin` | 导出可读 Markdown + 原图 `.zip` 归档 |
| **设置** | `GET /api/v1/settings` | `admin` | 读取系统配置（定时备份策略等） |
| | `PATCH /api/v1/settings` | `admin` | 更新系统配置 |

---

## 7. CLI 工具规格（`smemo` — 为人类与未来 AI Agent / Skill 设计）

CLI 是纯 HTTP API 客户端，可运行在 Windows / macOS / Linux 任意终端或 Agent 沙箱环境中，直接与远程部署的服务器交互。

### 7.1 配置与鉴权优先级
1. 命令行全局选项：`--url <server_url>`、`--token <api_token>`
2. 环境变量：`SMEMO_URL`、`SMEMO_TOKEN`
3. 本地配置文件：`~/.config/smemo/config.json`（Windows 为 `%APPDATA%\smemo\config.json`，权限限制仅当前用户可读）

### 7.2 命令清单与典型用法
```bash
# 1. 配置与连通性检测
smemo config set --url https://memo.example.com --token smemo_xxx
smemo config test --json

# 2. 写入新日记（核心命令，供未来 Agent Skill 调用）
# 传入 --location 时，服务端默认自动匹配常用地点别名或调用地理编码解析经纬度与省市区；
# 也支持显式指定 --lat / --lng 覆盖，或 --no-geocode 仅存文本不解析坐标
smemo add "带孩子去公园骑车，天气特别舒服" \
  --date 2026-12-13 \
  --time 16:30 \
  --tag 户外 --tag 家庭 \
  --sub "绕着湖骑了两圈" \
  --sub "顺路吃了碗牛肉面" \
  --location "示例市示例公园" \
  --weather "14 °C Sunny" \
  --image ./photo1.jpg --image ./photo2.jpg \
  --client-id "agent-msg-20261213-001" \
  --json

# 也支持从 stdin 读取完整 Markdown 正文，或先预演不真正写入
echo "- 今天完成了项目架构文档" | smemo add --stdin --tag 工作 --dry-run --json

# 3. 地理位置预检与常用地点管理（辅助 Agent 确认地点准确性）
smemo geocode "泉州洛伽寺" --json
smemo places list --json
smemo places add --alias "家" --keywords "家里,某小区家" --location "示例市某小区" --lat 30.xxxx --lng 104.xxxx --json

# 4. 查询、回顾与编辑（让 Agent 也能读历史日记辅助复盘）
smemo list --from 2026-01-01 --to 2026-12-31 --tag 成就 --city 示例市 --limit 20 --json
smemo search "泉州" --json
smemo on-this-day --json
smemo on-this-day --date 01-31 --json
smemo tags --json
smemo get <entry_id> --json
smemo update <entry_id> --append-sub "补充一条晚上的想法" --add-tag 感悟 --location "示例市某区" --json
smemo delete <entry_id> --json

# 5. 备份操作
smemo backup create --note "升级前手动备份" --json
smemo backup list --json
smemo backup download <backup_id> -o ./backup.tar.gz
```

### 7.3 面向 AI Agent / Skill 的工程规范
- **严格流分离**：启用 `--json` 时，`stdout` **只输出单段合法 JSON**，任何进度提示或调试日志一律输出到 `stderr`。
- **幂等防重**：`smemo add` 支持 `--client-id <key>`；若同一 `clientId` 重复提交，服务端返回已存在的条目而非创建重复记录，防止 Agent 重试造成重复日记。
- **Dry-Run 预览**：`--dry-run` 会在本地校验参数、解析标签与图片文件存在性，输出即将提交的 JSON Payload，不调用写接口。
- **规范退出码**：`0` 成功、`1` 未知/服务端错误、`2` 参数校验失败、`3` 鉴权失败（401/403）、`4` 网络不可达。

### 7.4 Agent + CLI 自动识别地理位置协作规范（供后续编写 Skill 参考）
当用户通过自然语言向 Agent 叙述日记内容时（例如：“今天下午带娃去泉州洛伽寺看海了，风超大但照片很出片” 或 “晚上在家里拼了三个小时立体拼图”），建议按以下两段式闭环处理地理位置，兼顾语义理解准确率与坐标精度：
1. **语义提取（Agent / Skill 层）**：
   - Skill 指令引导 Agent 从用户原话中抽取最具体的地点短语（如 `泉州洛伽寺`、`家里`、`示例市示例公园`），若上下文包含城市线索则补全为 `城市 + 地名` 提升解析命中率；若用户完全未提及地点则不传 `--location`。
   - 若用户提及口语化私人地点（如“回家”“回老家”），Agent 可先调用 `smemo places list --json` 核对或直接传入原词由服务端匹配 `saved_places` 别名表。
2. **坐标解析与回执（Server + CLI 层）**：
   - Agent 调用 `smemo add ... --location "<提取的地点>" --json`（必要时可先调用 `smemo geocode "<地点>" --json` 预检歧义）。
   - 服务端按 **「常用地点别名 (`saved_places`) → 本地缓存 (`geocode_cache`) → 可配置地理编码服务（高德 AMap / OSM Nominatim）」** 顺序自动解析，将 WGS-84 坐标与省/市/区写入条目。
   - CLI 返回的 JSON 明确包含解析结果，例如：
     ```json
     {
       "id": "01J...",
       "entryDate": "2026-12-13",
       "location": "泉州洛伽寺",
       "placeName": "洛伽寺",
       "city": "泉州市",
       "latitude": 24.7231,
       "longitude": 118.7495,
       "geocodeStatus": "resolved"
     }
     ```
   - Agent 根据 `geocodeStatus` 向用户简短反馈（如“已记录到 2026-12-13，并自动标注地点：福建泉州·洛伽寺”）；若为 `failed` 或 `ambiguous`，日记仍正常保存不阻断，Agent 可友好提示用户在网页端地图微调。

---

## 8. 独立一次性数据迁移脚本规格（`scripts/import-obsidian/`）

> **边界要求**：本脚本为**一次性独立 CLI 脚本**，不集成到 Web 后端与前端 UI 中。运行前**严禁修改**原 Obsidian 目录下的任何文件（纯只读解析）。

### 8.1 源数据实测画像（截至 2026-12-13）
目录：`D:\Sync\06_资源库\Obsidian\Sandox\07_日记`
- **文件统计**：共 **104 个 `.md` 文件**（排除 `.git` 和空 `.agents`），总计 **268,281 字符、7,840 行**，无本地图片文件。
- **文件分类与年份分布**：
  - `2013`–`2017`（48 个 `YYYYMM_日记.md`）：DayOne 迁移月度大纲，共 **508 天、779 条带 `HH:MM` 时间戳的记录、569 条天气、696 条地点、413 个 `DayOne 照片` 块**。
  - `2022`（13 个文件）：12 个单日模板 `YYYYMMDD_周X.md` + 1 个多日专题 `20221216_新冠记录.md`（含 `2022-12-15` 至 `2022-12-20` 共 6 天记录）。
  - `2023`–`2026.06`（40 个 `YYYYMM_日记.md`）：成熟月度清单流，共 **313 天、449 条一级事件**。
  - `2026/09`（3 个文件）：`20260905.md`、`20260914.md`、`20260921.md`（均为 122 字节空白模板，且 `20260905.md` 内部错写为 `2026-09-14`）。
- **语法一致性实测**：
  - 所有 88 个月度文件中，**100% 使用 `* ` 列表符与 `Tab` 缩进**，0 个非日期顶层节点，0 个非列表正文行，最大缩进深度为 4 级（仅 `2023\202311_日记.md` 第 38 行 1 处）。
  - **Frontmatter 注意事项**：104 个文件均有 YAML Frontmatter，但部分月度文件的 `date` 为后期编辑日期（如 `202301_日记.md` 的 `date: 2026-04-07`），**脚本必须忽略 Frontmatter 的 `date`**，严格以正文日期节点或单日文件名为准。
- **媒体与链接实测**：
  - **1,240 张图片**：100% 托管在 `https://example.com/pic/...`，0 张本地图。其中 1,224 处为独占一行的图片，**16 处为文字与图片同行**（如 `* 本月收支 ![](https://...)`）；**212 张带 Obsidian 宽度后缀**（如 `![image.png|600](...)`，宽值分布：`600`(202)、`400`(7)、`300`(2)、`500`(1)）。
  - **标签**：21 个 `#log/*` 标签（1,247 次）：`户外`(267)、`家庭`(243)、`购物`(148)、`美食`(145)、`日常`(86)、`旅行`(64)、`纪念`(39)、`游戏`(34)、`装修`(33)、`工作`(29)、`学习`(27)、`收入`(26)、`吐槽`(25)、`趣事`(22)、`教育`(21)、`成就`(18)、`大事记`(8)、`减重`(4)、`感悟`(4)、`目标`(3)、`折腾`(1)；另有 8 个早期非 `#log/` 标签（`#折腾`(5)、`#经验`(4)、`#短视频`(2)、`#00state/task`(1)、`#知识管理`(1)、`#教育`(1)、`#读书笔记`(1)、`#思考`(1)）。
  - **双链与块引用**：16 处 `[[...]]`（其中 3 处为日记内部块引用：`^dab1e1`、`^767ef8`、`^03a310`，13 处指向 Vault 内其他笔记）和 5 处外部网页链接。

### 8.2 四类文件解析与转换规则
1. **规则 A：`2013–2017` DayOne 月度大纲（`source = import_dayone`）**
   - 按顶层 `* YYYY.MM.DD #date/YYYY #date/MMDD` 切分「天」。
   - 读取 `\t* DayOne` 下的每条 `\t\t* HH:MM <内容>` 作为**一条独立的 `entry`**：
     - 提取 `entry_time = HH:MM`；
     - 从其子级提取 `天气：...` → `weather`、`地点：...` → `location`（并正则抽取 `city`，清洗掉如 `国示例省示例市` 等 OCR/导入前缀统一为 `示例市`、`资阳市`、`南充市`、`眉山市`、`丽江市`、`杭州市` 等标准城市名）；
     - 其余子级作为正文 Markdown 段落/列表保留；
     - 提取并剥离所有 `#log/*` 标签写入 `entry_tags`。
   - 读取同日 `\t* DayOne 照片` 下的图片列表：
     - 若当日仅有 1 条 `DayOne` 记录，全部照片直接挂在该条 `entry` 下；
     - 若当日有多条 `DayOne` 记录，将照片挂在该日**最后一条（或第一条，按统一规则，如挂在时间最晚的/首条记录或若当日无文本则新建一条纯照片记录）**，并在报告中列出多条+照片的日期以便核对。
2. **规则 B：`2023–2026.06` 成熟月度清单流（`source = import_obsidian_monthly`）**
   - 按顶层 `* YYYY.MM.DD #date/YYYY #date/MMDD [^blockId]` 切分「天」，记录可选 `legacy_block_id`。
   - 每个一级子节点（L1）转换为一条独立的 `entry`（按文件内顺序赋予 `sort_order`）：
     - L1 文本作为正文首段，L2–L4 缩进列表自动降级缩进（去掉前 2 级 Tab，变成干净的 Markdown 多级列表）保留在 `content_md` 中；
     - 识别并提取该子树内所有图片：纯图片行从正文中剥离转为 `entry_media`（保留顺序与 `|600` 中的 `display_width`），图文同行（16 处）剥离图片语法保留文字并将图片加入 `entry_media`；
     - 提取并剥离该子树内所有 `#log/*` 与其他 `#tag` 写入 `entry_tags`（不把 `#date/*` 当作普通标签导入）。
3. **规则 C：`2022` 单日文件与新冠专题（`source = import_obsidian_daily`）**
   - 12 个 `YYYYMMDD_周X.md`：以文件名提取 `entry_date`，移除 `# 标题` 行以及空白的模板章节（例如空的 `## 今日任务` 下只有 `- [ ] ` 或空的 `## 杂记` 下只有 `* `），保留有实质内容的章节、任务项、多级列表与围栏代码块（如 `20220516_周一.md` 的 shell 代码块），提取其中图片与标签，每天生成 1 条 `entry`。
   - 特例 `20221216_新冠记录.md`：按 `* **YYYYMMDD**` 拆分为 `2022-12-15` 至 `2022-12-20` 共 **6 条** `entry`（标题设为 `新冠记录`），顶部 `* 时段` 概要附于 `2022-12-15` 条目开头，自动打上 `健康` 或 `日常` 标签，内部两张图片正常提取并本地化。
4. **规则 D：空白模板过滤**
   - `20260905.md`、`20260914.md`、`20260921.md` 及任何去除空模板标记后无实质正文/图片的节点自动跳过，并在迁移报告中明确列出。
5. **标签清洗与双链处理**
   - 标签名统一去掉 `#log/` 和 `#` 前缀（例如 `#log/折腾` 与 `#折腾` 自动归一为 `折腾`，`#log/教育` 与 `#教育` 自动归一为 `教育`，`#00state/task` 可忽略或归类为 `待办`）。
   - 双链 `[[Target|Alias]]` 在展示/正文转换时，保留可读别名 `Alias`（无别名则保留 `Target`），同时将原始双链元数据写入 `legacy_meta_json` 以防信息丢失；3 处日记内部块引用（`^dab1e1` 等）在所有条目落库后可自动映射为新系统的条目引用关系。

### 8.3 图片本地化下载、历史地理编码与脚本运行方式
- 脚本支持两种模式：
  - **直接写库模式（推荐用于首次全量迁入）**：直接向目标 `/data/db/memo.sqlite` 与 `/data/assets/` 写入（导入前自动建库/执行迁移），速度极快，适合一次性离线初始化服务器数据卷。
  - **历史地点批量地理编码（`--geocode`）**：2013–2017 年已有 **696 条精确地点记录**，开启 `--geocode` 后，脚本自动按归一化地点去重并复用 `geocode_cache` 批量解析为 WGS-84 经纬度与省/市/区，使系统首次上线即可在「足迹地图」呈现完整历史足迹。
  - **参数支持**：
    ```bash
    pnpm --filter import-obsidian start \
      --source "D:\Sync\06_资源库\Obsidian\Sandox\07_日记" \
      --data-dir "./local-data" \
      --concurrency 8 \
      --retries 3 \
      --geocode \
      --geocoder amap \
      --dry-run        # 先仅解析校验、不写库不下载
    ```
  - 支持 `--skip-media-download`（开发期快速跑通纯文本）、断点续传（图片按 `original_url`、地点按 `geocode_cache` 均实现**完全幂等**）。
  - 运行结束输出详细的 `import-report.json` 与控制台汇总：成功导入天数/条目数、跳过文件列表、标签分布核对、图片下载成功/失败清单、地理编码成功/失败清单（失败项支持单独重试）。

---

## 9. Docker Compose 部署与运维方案

### 9.1 单容器架构
- `Dockerfile` 采用多阶段构建：
  1. Stage 1：安装依赖并构建 `packages/shared`、`apps/web`、`apps/server`。
  2. Stage 2（Node 22 Alpine/Slim 运行时）：仅拷贝生产依赖、编译后服务端代码及前端 `dist/` 静态文件；Hono 服务统一响应 `/api/v1/*` 与前端 SPA 路由回退。

### 9.2 `docker-compose.yml` 参考规格
```yaml
services:
  sandox-memo:
    build:
      context: ..
      dockerfile: docker/Dockerfile
    container_name: sandox-memo
    restart: unless-stopped
    ports:
      - "3000:3000"
    environment:
      - NODE_ENV=production
      - TZ=Asia/Shanghai
      - PORT=3000
      - DATA_DIR=/data
      - MAX_UPLOAD_MB=20
      - BACKUP_CRON=0 3 * * *
      - BACKUP_RETENTION_DAYS=14
      # 地理编码与地图底图配置（可选：amap 国内高精度 | nominatim 免费免 Key）
      - GEOCODER_PROVIDER=amap
      # - AMAP_API_KEY=your_amap_web_service_key
      - MAP_TILE_PROVIDER=amap
      # 首次启动可选初始化密码（初始化完成后可移除）
      # - INITIAL_ADMIN_USER=sandox
      # - INITIAL_ADMIN_PASSWORD=change_me_immediately
    volumes:
      - ./data:/data
    healthcheck:
      test: ["CMD", "wget", "-qO-", "http://127.0.0.1:3000/api/v1/health"]
      interval: 30s
      timeout: 5s
      retries: 3
```

### 9.3 生产部署与安全建议
- 前置 **Caddy** 或 **Nginx** 开启 HTTPS（PWA 与 `Secure` Cookie 强依赖 HTTPS）。
- 首次上线流程：
  1. 本机运行 `scripts/import-obsidian` 将 `07_日记` 与 1,240 张图片导入生成本地 `data/` 目录并核对报告；
  2. 将 `data/` 同步上传至服务器挂载目录；
  3. 服务器执行 `docker compose up -d`，浏览器打开完成管理员密码设置，即可立刻在电脑和手机上看到完整的 13 年时光日记。

---

## 10. 分期开发计划与验收标准

### Milestone 1：工程底座 + 独立数据导入脚本
- **交付物**：Monorepo 骨架、SQLite Schema（含地理坐标、`geocode_cache`、`saved_places`）+ Drizzle 迁移、鉴权与 API Token 机制、可插拔地理编码服务、独立脚本 `scripts/import-obsidian`（含完整单元测试覆盖 4 类历史格式）。
- **验收标准**：
  - 对 `D:\Sync\06_资源库\Obsidian\Sandox\07_日记` 运行 `--dry-run` 零报错，准确识别 88 个月度文件 + 13 个 2022 文件，自动跳过 3 个 2026/09 空白模板；
  - 实跑全量导入生成本地 `data/`，数据条数、天数、标签数、1,240 张本地图片与 WebP 缩略图数量核对一致，且 2013–2017 年 696 条历史地点完成批量地理编码；原 Obsidian 目录零改动。

### Milestone 2：Phase 1 Web 展示、回顾、足迹地图与检索（现代极简风）
- **交付物**：完整只读展示、地图日历联动与检索体验（PC + 手机响应式 + PWA）。
- **验收标准**：
  - 浏览器登录后流畅浏览 2013–2026 全部时间轴，年月跳转与日历定位精准；
  - 「那年今日」能准确聚合跨年同日记录；
  - 「影像时光墙」1,240 张照片缩略图秒开、灯箱预览清晰并能一键跳转至原日记；
  - **「足迹地图」**正确展示历史坐标聚合点，支持与月度日历/年月范围/标签双向联动（点日历飞转地图、点图钉看历史记录），开启轨迹连线显示清晰，国内底图与 WGS-84/GCJ-02 转换无偏移；
  - 「数据看板」正确展示年度热力图、标签统计与城市足迹；
  - `Cmd/Ctrl + K` 中文全文搜索与多维筛选响应迅速（< 100ms）；
  - 手机浏览器下布局舒适，支持添加到主屏幕（PWA）。

### Milestone 3：Phase 2 Web 写入管理 + 本地图片 + 地理管理 + 备份恢复
- **交付物**：新建/编辑日记（含地点自动解析与地图选点）、回收站、标签管理、常用地点别名管理与历史地理补全、本地图片上传与孤立清理、定时/手动备份、安全恢复、Markdown 归档导出。
- **验收标准**：
  - 网页端（PC 与手机）能流畅写日记、输入地点自动解析坐标或在地图上手动选点、粘贴/多选上传图片并实时生成缩略图、编辑排序与软删除恢复；
  - 常用地点别名（如“家”“老家”）配置后，新建日记输入别名能精准落点；
  - 备份包能一键下载并通过 SHA-256 校验；故意修改/删除测试数据后执行恢复，能够先自动生成 `pre-restore` 快照并完整无损恢复所有文字与图片；
  - 可成功导出可读 Markdown `.zip` 归档。

### Milestone 4：CLI 工具（`smemo`）+ Docker Compose 生产交付
- **交付物**：`apps/cli` 全部子命令（含地理预检 `geocode` 与常用地点 `places`）、`Dockerfile` + `docker-compose.yml`、部署与 CLI/Agent Skill 接入说明文档。
- **验收标准**：
  - 通过 API Token 使用 `smemo add`（含文字、多级子项、多标签、`--location` 自动地理编码/别名匹配、多图片、`--client-id` 幂等、`--dry-run`、`--json`）成功写入，并在返回 JSON 中包含解析后的城市与 WGS-84 经纬度，且网页端时间轴与足迹地图立即可见；
  - `smemo geocode` / `smemo places` / `smemo search` / `smemo on-this-day` / `smemo backup` 均返回规范 JSON 与正确退出码；
  - `docker compose up -d` 单命令可完整拉起服务，健康检查通过，容器重启后数据与图片完全持久保留。
