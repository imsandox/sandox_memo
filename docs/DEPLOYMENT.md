# Sandox Memo 生产部署与运维指南

## 1. 运行时数据卷结构（`/data`）

单容器运行期间，所有持久化数据均保存在容器内 `/data` 目录（宿主机默认挂载 `./data`）：

```text
/data/
├── db/memo.sqlite          # SQLite 主库（WAL + FTS5）
├── assets/YYYY/YYYYMM/     # 原始上传及迁移图片
├── thumbs/YYYY/YYYYMM/     # WebP 缩略图（可随时重建）
└── backups/
    ├── manual/             # 手动备份包 (.tar.gz)
    ├── scheduled/          # 定时自动备份包
    └── pre-restore/        # 每次恢复前自动生成的安全快照
```

## 2. 首次上线流程（含历史数据迁移）

1. **在本机运行一次性 Obsidian 迁移脚本**（纯只读，不会修改原 Obsidian 目录）：
   ```bash
   # 先 dry-run 校验
   pnpm --filter import-obsidian start \
     --source "D:\Sync\06_资源库\Obsidian\Sandox\07_日记" \
     --data-dir "./local-data" \
     --dry-run

   # 全量导入（含图片本地化与历史地点地理编码）
   pnpm --filter import-obsidian start \
     --source "D:\Sync\06_资源库\Obsidian\Sandox\07_日记" \
     --data-dir "./local-data" \
     --concurrency 8 \
     --retries 3 \
     --geocode \
     --geocoder amap
   ```
2. **上传数据目录至服务器**：将生成的 `local-data/` 内容同步到服务器的 `docker/data/` 目录。
3. **启动容器**：
   ```bash
   cd docker
   docker compose up -d --build
   ```
4. **验证健康检查**：
   ```bash
   docker compose ps
   curl -s http://127.0.0.1:3000/api/v1/health
   ```
5. **完成初始化**：浏览器打开站点，设置管理员账号密码即可查看完整历史日记。

## 3. 环境变量说明

| 变量 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `PORT` | `3000` | 服务监听端口 |
| `DATA_DIR` | `/data` | 数据卷目录 |
| `TZ` | `Asia/Shanghai` | 容器时区（影响定时备份与默认日期） |
| `MAX_UPLOAD_MB` | `20` | 单张图片上传大小上限（MB） |
| `BACKUP_CRON` | `0 3 * * *` | 定时自动备份 Cron 表达式 |
| `BACKUP_RETENTION_DAYS` | `14` | 自动备份保留天数 |
| `GEOCODER_PROVIDER` | `nominatim` | 地理编码服务：`amap`（国内推荐）或 `nominatim` |
| `AMAP_API_KEY` | 空 | 高德 Web 服务 API Key（使用 `amap` 时填写） |
| `MAP_TILE_PROVIDER` | `amap` | 地图底图：`amap` / `carto` / `osm` |
| `COOKIE_SECURE` | `false` | 启用 HTTPS 反向代理后建议设为 `true` |
| `INITIAL_ADMIN_USER` | 空 | 可选：首次启动静默初始化管理员用户名 |
| `INITIAL_ADMIN_PASSWORD` | 空 | 可选：首次启动静默初始化管理员密码（至少 8 位） |

## 4. HTTPS 反向代理（Caddy 示例）

PWA 安装与 `Secure` Cookie 依赖 HTTPS，推荐使用 Caddy 自动申请证书：

```caddyfile
memo.example.com {
    reverse_proxy 127.0.0.1:3000
}
```

配置完成后，将 `docker-compose.yml` 中的 `COOKIE_SECURE=true` 并重启容器：

```bash
docker compose up -d
```

## 5. 升级、备份与安全恢复

- **升级前手动备份**（Web 设置页或 CLI）：
  ```bash
  smemo backup create --note "升级前备份" --json
  ```
- **升级服务**：
  ```bash
  git pull
  cd docker
  docker compose up -d --build
  ```
- **安全恢复**：
  - 在 Web「设置 → 备份与恢复」中上传或选择 `.tar.gz` 备份包，先执行完整性校验（SHA-256 + 清单预览），输入确认词后执行恢复。
  - 恢复前系统会自动将当前 `/data` 打包至 `/data/backups/pre-restore/`，并短暂锁定写请求以保证原子切换。
