# `smemo` CLI 使用手册与 AI Agent / Skill 接入指南

`smemo` 是 Sandox Memo 的纯 HTTP API 命令行客户端，专为人类终端记录与 AI Agent / Skill 自动化调用设计。

## 1. 安装与运行

在仓库根目录执行：

```bash
# 构建 CLI
pnpm --filter @sandox-memo/shared build
pnpm --filter @sandox-memo/cli build

# 方式 A：通过仓库脚本运行
pnpm smemo --help

# 方式 B：全局链接 `smemo` 命令
cd apps/cli && pnpm link --global
smemo --version
```

## 2. 配置与鉴权优先级

配置按以下优先级生效（高优先级覆盖低优先级）：

1. 命令行全局参数：`--url <server_url>`、`--token <api_token>`、`--config <path>`
2. 环境变量：`SMEMO_URL`、`SMEMO_TOKEN`、`SMEMO_CONFIG`
3. 本地配置文件：
   - Windows：`%APPDATA%\smemo\config.json`
   - macOS / Linux：`~/.config/smemo/config.json`（权限 `0600`）

```bash
# 保存配置（先在 Web 设置页创建 API Token）
smemo config set --url https://memo.example.com --token smemo_xxx

# 查看当前生效配置（Token 自动脱敏）
smemo config show --json

# 测试连通性与 Token 有效性
smemo config test --json
```

## 3. 面向 AI Agent 的工程契约

- **严格流分离**：启用 `--json` 时，`stdout` **仅输出单段合法 JSON**；错误与进度信息统一输出至 `stderr`（`--json` 模式下错误亦为结构化 JSON `{"error":{"code","message"}}`）。
- **规范退出码**：
  - `0`：成功
  - `1`：未知错误 / 服务端错误（5xx / 404 / 409）
  - `2`：参数校验失败（日期/时间格式错误、缺少必填参数、图片文件不存在等）
  - `3`：鉴权失败（401 未认证 / 403 权限不足 / 缺少 Token）
  - `4`：网络不可达（连接超时、DNS 解析失败、服务未启动）
- **幂等防重**：`smemo add --client-id <unique_key>` 在重复调用时返回已存在的条目，避免 Agent 重试造成重复日记。
- **Dry-Run 预演**：`smemo add ... --dry-run --json` 仅在本地校验参数与图片存在性并输出即将提交的 Payload，不触发任何写操作。

## 4. 命令速查

### 4.1 写入日记（`add`）

```bash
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

# 从 stdin 读取 Markdown 并预演
echo "- 今天完成了项目架构文档" | smemo add --stdin --tag 工作 --dry-run --json

# 显式指定坐标或关闭自动地理编码
smemo add "海边散步" --location "泉州洛伽寺" --lat 24.7231 --lng 118.7495 --json
smemo add "随手记" --location "某地" --no-geocode --json
```

### 4.2 地理预检与常用地点别名（`geocode` / `places`）

```bash
smemo geocode "泉州洛伽寺" --json
smemo places list --json
smemo places add --alias "家" --keywords "家里,某小区家" --location "示例市某小区" --city "示例市" --lat 30.0000 --lng 104.0000 --json
smemo places delete 1 --json
```

### 4.3 查询、回顾与编辑（`list` / `search` / `on-this-day` / `tags` / `get` / `update` / `delete` / `restore`）

```bash
smemo list --from 2026-01-01 --to 2026-12-31 --tag 成就 --city 示例市 --limit 20 --json
smemo search "泉州" --json
smemo on-this-day --json
smemo on-this-day --date 01-31 --window 1 --json
smemo tags --json
smemo get <entry_id> --json
smemo update <entry_id> --append-sub "补充一条晚上的想法" --add-tag 感悟 --location "示例市某区" --json
smemo delete <entry_id> --json
smemo restore <entry_id> --json
```

### 4.4 备份管理（需 `admin` 权限 Token）

```bash
smemo backup create --note "升级前手动备份" --json
smemo backup list --json
smemo backup download <backup_id> -o ./backup.tar.gz --json
```

## 5. AI Agent / Skill 协作最佳实践

当构建自定义日记记录 Skill（如 Codex / Claude / OpenClaw Skill）时，建议遵循以下流程：

1. **提取结构化要素**：从用户的自然语言描述中提取正文、子项（`--sub`）、日期/时间、标签（`--tag`）以及最具体的地点短语（如 `示例市示例公园`、`家里`）。
2. **地点解析闭环**：
   - 若用户提到私人地点（“家”“回老家”“公司”），可先执行 `smemo places list --json` 核对或直接将原词传给 `--location`，服务端会优先匹配 `saved_places` 别名表。
   - 若地名可能存在同名歧义，可先调用 `smemo geocode "<地点>" --city "<城市>" --json` 预检。
3. **幂等写入与反馈**：
   - 为每次对话消息生成确定性 `--client-id`（如 `agent-<session>-<turn>`），调用 `smemo add ... --json`。
   - 读取返回 JSON 中的 `geocodeStatus`、`city`、`placeName` 向用户简短确认；若 `geocodeStatus` 为 `failed` 或 `ambiguous`，提示用户日记已保存，稍后可在网页端地图微调落点。
