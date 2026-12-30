# SeanBlog Frame

一个面向长期使用的个人博客 CMS，用于替代 WordPress。基于 Next.js 单体全栈架构，前端、后台与 API 共享同一应用进程和类型系统。

## 技术栈

- **框架**：Next.js 16（App Router + Turbopack，`output: 'standalone'`）
- **语言**：TypeScript（strict）
- **数据库**：PostgreSQL 16 + Prisma 7
- **认证**：Auth.js v5（Credentials Provider + JWT session，单管理员模式）
- **样式**：Tailwind CSS v4
- **前台主题**：Handlebars 模板引擎 + 平台 data-* 渐进增强（见 `docs/theme-framework.md`）
- **内容**：Markdown（unified/remark/rehype）+ Shiki 代码高亮 + KaTeX 数学公式
- **部署**：Docker / docker-compose（Next.js standalone + Postgres + 密钥初始化）

## 主要能力

- 文章（Markdown 文件存储 / 草稿 / 发布 / 归档 / 定时发布 / 置顶 / 修订历史 / ZIP 导入导出 / 文章与页面区分）
- 分类、标签（slug 唯一性、批量操作）
- 评论（嵌套回复、审核、黑名单规则、按文章关闭/只读）
- 媒体库（任意类型文件上传，按 MIME 分类，多选 / 粘贴 / 拖拽）
- 主题系统（运行时上传启用、设置 schema、预览、导入导出）
- 访问分析（访客 / 访问记录、每日物化统计、GeoIP、CSV 导出、交互式趋势图）
- 操作日志（含浏览器指纹 / 硬件特征，保留期可配，CSV 导出）
- SEO（`seo_head` 注入 title/OG/canonical/JSON-LD、`sitemap.xml`、`robots.txt`、`/rss.xml`）
- 后台概览仪表盘（统计卡片、文章热度、最近评论、趋势图）

## 使用指南

如果你是博主 / 站长，想了解如何登录后台、写文章、使用特殊卡片语法（Callout 提示框 / GitHub 仓库卡片 / 友链卡片）、管理评论与媒体、切换主题、配置访问分析等日常操作，请阅读 [《使用指南》](docs/usage-guide.md)。

## 环境变量

| 变量 | 必填 | 说明 |
|------|------|------|
| `DATABASE_URL` | 是 | PostgreSQL 连接串，如 `postgresql://postgres:pwd@host:5432/seanblog_frame?schema=public` |
| `AUTH_SECRET` | 是 | Auth.js JWT 签名密钥，用 `openssl rand -base64 32` 生成 |
| `TRUST_PROXY_HEADERS` | 看部署 | `true` 时信任 `X-Forwarded-For`（反向代理后必须为 `true` 才能正确限流与采集访客 IP）；直连暴露时设 `false` |
| `SECRETS_DIRECTORY` | Docker 用 | 密钥文件目录，默认 `/run/secrets`，由 compose `secrets` 服务生成 |
| `UPLOADS_DIR` | 否 | 用户上传内容存储根，默认 `<cwd>/storage/uploads`（容器内 `/app/storage/uploads`，由命名卷 `seanblog_uploads` 持久化）。仅在自定义存储位置时覆盖 |

> 站点 URL（`siteUrl`）不再使用环境变量，改为后台「站点信息」设置项运行时读取，缺省 `http://localhost:3000`。生产部署后在 `/admin` 设置真实域名即可，无需重建镜像。

## 本地开发

1. 准备 `.env.local`（仓库根，不纳入版本控制）：

   ```env
   DATABASE_URL=postgresql://postgres:postgres@localhost:5432/seanblog_frame?schema=public
   AUTH_SECRET=用 openssl rand -base64 32 生成
   ```

   > 站点 URL 在后台「站点信息」设置项配置，无需 `.env.local`。

2. 初始化数据库与管理员：

   ```bash
   npm install
   npx prisma migrate dev          # 应用基线迁移（首次建表）
   node scripts/initialize-admin.mjs      # 创建管理员并输出密码（仅首次）
   node scripts/initialize-content.mjs    # 文章表为空时创建欢迎文章
   npm run dev
   ```

打开 `http://localhost:3000`，后台在 `/admin`，用输出的管理员密码登录。

## Docker 部署（推荐）

只需一个 [`docker-compose.yml`](https://github.com/SeanDictionary/SeanBlog-Frame/blob/main/docker-compose.yml) 文件即可部署，镜像由 CI 在打 `v*.*.*` 标签时自动构建并发布到 GHCR（多架构 `amd64` / `arm64`）：

```
ghcr.io/seandictionary/seanblog-frame:latest
```

### 一键部署（推荐）

部署机只要有 Docker，执行官方安装脚本即可（自动下载 compose、拉镜像、启动、等待就绪、并把首次管理员密码打印到终端）

脚本完成后会直接输出管理员账号/密码和后台地址。打开 `http://<服务器IP>:3000/admin` 登录，到「站点信息」设置项填写真实域名（如 `https://blog.example.com`），保存后即时生效，无需重建镜像。

默认暴露宿主机 `3000` 端口。需改用别的端口时，用环境变量 `APP_PORT` 指定（容器内端口固定 3000，仅改对外映射）：

```bash
bash -c "$(curl -fsSL https://raw.githubusercontent.com/SeanDictionary/SeanBlog-Frame/main/install.sh)"
APP_PORT=8080 bash -c "$(curl -fsSL https://raw.githubusercontent.com/SeanDictionary/SeanBlog-Frame/main/install.sh)"
```

也可在部署目录放 `.env` 持久化（compose 自动读取）：

```env
APP_PORT=8080
```

### 手动部署

不想用脚本时，拿 compose 文件直接启动：

```bash
curl -O https://raw.githubusercontent.com/SeanDictionary/SeanBlog-Frame/main/docker-compose.yml
docker compose up -d        # 首次会拉取镜像、生成密钥、建表、初始化管理员/欢迎文章
# 首次管理员密码在 app 容器日志：docker compose logs app | grep -A3 'Administrator password'
```

### 升级

重跑安装脚本即可升级（自动同步最新 `docker-compose.yml`、拉取最新镜像并重启）：

```bash
bash install.sh            # 升级到最新版
bash install.sh --check    # 只检查：当前版本 / 目标标签 / 将更新的服务 / 数据库镜像是否有更新
IMAGE_TAG=0.7.8 bash install.sh   # 安装或切换到指定版本
ROLLBACK=1 bash install.sh        # 回退到上一次升级前的版本
SERVICES="app db" bash install.sh # 同时更新数据库镜像（默认只更新 app）
```

#### 后台一键更新

后台侧边栏底部的版本号会自动检查 GitHub 最新 Release：有新版本时以橙色标签显示在当前版本旁。点击版本号打开更新弹窗，可查看更新说明、发布时间，点「立即更新」确认后，由 compose 中的 `updater` 服务在部署目录执行 `install.sh`（流程与手动升级相同：备份 → 拉取 → 候选容器验证 → 切换），`install.sh` 的原始输出逐字实时显示在弹窗中，同时作为「框架更新」任务写入**任务历史**（侧边栏「任务 → 任务历史」），刷新页面或应用重启后仍可查看完整输出与最终结果。「回退上一版本」也在同一弹窗，记录为「框架回退」任务。

> 一键更新需要 compose 中的 `updater` 服务（挂载 Docker socket，仅 compose 内网可达，用共享密钥校验，只会执行 `install.sh`）。从旧版本升级后，需在服务器上手动执行一次 `bash install.sh` 以启用该服务，之后即可在后台更新。

#### 服务器通过代理出网

服务器需要经 HTTP 代理访问 GitHub 时，在登录环境里设置 `HTTPS_PROXY` / `HTTP_PROXY`（如写入 `/etc/profile.d/xxx.sh`），`install.sh` 会把它写入 `.env`，拉取镜像与下载部署文件都走代理。

后台一键更新在 `updater` 容器内执行 `install.sh`，容器内的 `127.0.0.1` 指向容器自身。代理地址是回环地址（`127.0.0.1` / `localhost`）时，`install.sh` 会自动为容器记录一份 `host.docker.internal` 的地址，无需手动修改。这要求代理：

- 监听 Docker 网桥地址（如 `172.17.0.1`）或允许局域网连接，容器才能连上；服务器本机通过同一个地址也可使用代理；
- 不要把代理端口开放到公网（用云安全组或防火墙拦截）。

配置后在部署目录执行 `docker compose up -d updater` 使容器重新读取代理地址。更新前的代理连通性检查失败时，脚本会给出明确提示并停止，不会改动线上容器。

#### 手动升级

每次升级脚本会依次：

1. 从 `raw.githubusercontent.com` 同步最新 `docker-compose.yml`（本地有改动先备份）；下载失败视为网络问题，直接停止并输出错误，由管理员处理网络后重试。服务器需要代理才能访问 GitHub 时，执行 `HTTPS_PROXY=http://127.0.0.1:7891 bash install.sh`（curl 会使用该代理；脚本会把它写入 `.env`，后台一键更新时 updater 容器同样使用）
2. **备份**：`pg_dump` 导出数据库，并打包 `content` / `uploads` / `themes` 三个卷到 `./backups/<时间戳>/`（默认保留最近 5 份，`KEEP_BACKUPS` 可调）。备份不完整时中止升级（`FORCE=1` 可跳过）
3. 把目标标签写入 `.env` 的 `IMAGE_TAG`；切换前记录当前镜像标签、运行容器的镜像 ID 与版本到 `.seanblog/`（回退按镜像 ID 精确还原，不受 `latest` 标签滚动影响；请勿用 `docker image prune` 删除旧镜像）
4. 拉取 **app** 镜像（数据库容器不动；需要给 PostgreSQL 打补丁时用 `SERVICES="app db"`）。拉取失败立即停止，**不会**用本地旧镜像重跑容器
5. 用新镜像执行 `prisma migrate status`（只读）检查线上数据库与迁移历史是否一致，不一致则停止并输出 Prisma 原始报错
6. 用新镜像启动一个**候选容器**做健康验证（不影响正在运行的容器）；验证失败则输出候选容器日志并停止
7. 验证通过后替换正在运行的 app 容器，再次等待 `/api/health` 就绪；通过后清理候选容器
8. 打印版本变化、耗时，以及后台待运行的升级任务数；在 `.seanblog/upgrade.log` 留一条记录

更新与回退的运行输出会完整保存在后台「任务 → 任务历史」的运行详情里，按统一规范显示步骤、警告、错误与最终结果。

若新版本的数据库迁移失败，应用会以**维护模式**启动（前台返回 503 提示页，不会用错误的表结构对外服务），脚本会提示执行 `ROLLBACK=1 bash install.sh` 回退。

> ⚠️ **不要只用 `docker compose pull && up -d` 升级**。它不会更新 `docker-compose.yml`、不做备份、会重建数据库容器，也无法回退。若必须手动升级，请先重新下载 compose 并自行备份：
>
> ```bash
> curl -fsSL https://raw.githubusercontent.com/SeanDictionary/SeanBlog-Frame/main/docker-compose.yml -o docker-compose.yml
> docker compose pull app && docker compose up -d app   # migrate deploy 自动应用新迁移
> ```

`bash install.sh --check` 可在不改动任何东西的前提下查看当前版本、目标标签、将更新的服务以及数据库镜像是否有更新。

安装脚本会把运行参数写入部署目录的 `.env`：`IMAGE_TAG`（镜像标签）、`APP_PORT`（端口），以及通过环境变量传入的可选项 `IMAGE_NAME`（镜像仓库地址，默认 GHCR，可用于镜像加速站）、`INSTALL_RAW_BASE`（compose 下载地址，默认 GitHub raw）、`HOST_DEPLOY_DIR`（部署目录的宿主机路径，updater 备份时需要）。

镜像标签由 `.env` 中的 `IMAGE_TAG` 控制（缺省 `latest`），compose 启动时读取；`install.sh` 会维护它，手动 `docker compose up -d` 也会沿用同一版本。

命名卷保留所有数据，重建容器不丢失（数据库、文章、主题、密钥、上传媒体、后台设置）。**生产库切勿 `migrate reset`。**

> 升级到将媒体存储迁出 `public/` 的版本后，需运行一次性迁移把历史上传文件搬到新存储位置并规范化 `Media.key`（幂等、支持 `--dry-run`）：
>
> ```bash
> docker compose exec app node scripts/migrate-uploads-to-storage.mjs --dry-run   # 先预览
> docker compose exec app node scripts/migrate-uploads-to-storage.mjs             # 执行
> ```

### 从源码构建（可选）

自行改了代码或离线场景，加 `--build` 即从本地源码构建（compose 同时声明了 `image` 与 `build`，由命令决定拉镜像还是本地构建）：

```bash
# 需要完整源码
git clone https://github.com/SeanDictionary/SeanBlog-Frame.git
cd SeanBlog-Frame
docker compose up -d --build
```

### 启动后自动完成

1. `secrets` 服务生成 `auth_secret` / `postgres_password` 写入命名卷
2. `db`（Postgres 16）启动并健康检查
3. `app` 启动，入口脚本 `scripts/start-production.sh` 依次执行：
   - 从密钥卷读取密码并 export `AUTH_SECRET` / `DATABASE_URL`
   - `prisma migrate deploy`（应用迁移，首启建表）
   - `initialize-admin.mjs`（管理员不存在则创建）
   - `initialize-content.mjs`（文章表为空则创建欢迎文章）
   - `exec node server.js`（Next.js standalone）

默认主题 `seanblog-default` 随镜像发布，首次启动种子到 `themes` 命名卷。

### 获取管理员密码

使用 `install.sh` 部署时，脚本会在启动就绪后**直接把首次管理员密码打印到终端**，无需手动查日志。

手动部署或脚本未抓到时，从 app 容器日志获取：

```bash
docker compose logs app | grep -A3 "Administrator password"
```

仅首次创建时输出，后续启动不再打印（管理员已存在）。重置密码：

```bash
docker compose exec app node scripts/reset-admin-password.mjs
```

### 配置与反向代理

- 站点 URL 由后台「站点信息」设置项运行时读取（带短缓存），修改域名后保存即可生效，无需 `--build`。
- compose 默认 `TRUST_PROXY_HEADERS: "true"`，适配"容器在反代后"的典型拓扑。若直接暴露 3000 端口到公网（不推荐），改 `"false"` 以防 `X-Forwarded-For` 被客户端伪造。
- 反向代理（Caddy / Nginx）需将 `X-Forwarded-For`、`X-Forwarded-Proto` 透传，并终止 HTTPS。Caddy 示例：

  ```caddyfile
  blog.example.com {
    reverse_proxy localhost:3000
  }
  ```

### 数据持久化与备份

命名卷：`seanblog_pgdata`（数据库）、`seanblog_secrets`（密钥）、`seanblog_content`（文章 Markdown）、`seanblog_themes`（主题包）、`seanblog_uploads`（用户上传媒体与文章导入附件）。

`bash install.sh` 每次升级前自动备份到 `./backups/<时间戳>/`：`db.sql.gz`（数据库）、`content.tgz`、`uploads.tgz`、`themes.tgz`、`meta.txt`（升级前后版本）。手动备份 / 恢复：

```bash
# 备份数据库
docker compose exec db pg_dump -U postgres seanblog_frame | gzip > backup-$(date +%F).sql.gz

# 恢复数据库（会覆盖现有数据，先停掉 app）
docker compose stop app
gunzip -c backups/<时间戳>/db.sql.gz | docker compose exec -T db psql -U postgres seanblog_frame
docker compose start app

# 恢复内容 / 上传 / 主题卷（以 content 为例）
docker compose stop app
docker run --rm -v seanblog_content:/c -v "$PWD/backups/<时间戳>":/b alpine sh -c 'cd /c && tar xzf /b/content.tgz'
docker compose start app
```

### 运维

```bash
docker compose logs -f app            # 实时日志
docker compose restart app            # 重启应用（不动数据库）
docker compose ps                      # 查看健康状态（app 有 /api/health 探活）
bash install.sh --check                # 检查是否有新版本、数据库镜像是否待更新
ROLLBACK=1 bash install.sh             # 回退到上一次升级前的版本（后台版本号弹窗里也可操作）
cat .seanblog/upgrade.log              # 升级历史（时间 / 模式 / 前后标签 / 结果 / 耗时）
```

`/api/health` 返回 `{ status, version, pendingTasks }`：`status` 为 `ok` 或 `migration-failed`（迁移失败、维护模式），`pendingTasks` 是升级后尚未运行的内容迁移任务数，后台「任务」页可执行。

操作日志保留期可在后台设置（默认 365 天），定期清理（建议外部 cron 每日）：

```bash
docker compose exec app node scripts/prune-operation-logs.mjs
```

## 从源码部署（无 Docker）

```bash
npm ci
npx prisma generate
npm run build                         # 输出 .next/standalone
export DATABASE_URL=... AUTH_SECRET=...
node .next/standalone/server.js       # 监听 :3000
```

站点 URL 在后台「站点信息」设置项配置，缺省 `http://localhost:3000`。

需自行管理 Postgres、密钥、`content/` 与 `themes/` 目录的持久化。

## 常用脚本

| 命令 | 作用 |
|------|------|
| `npm run dev` | 本地开发 |
| `npm run build` | 生产构建（standalone） |
| `npm run typecheck` | 类型检查 |
| `npm run db:migrate` | Prisma 迁移（开发） |
| `npm run db:studio` | Prisma Studio 可视化数据 |
| `npm run admin:reset-password` | 重置管理员密码 |
| `npm run logs:prune` | 清理过期操作日志 |
| `node scripts/build-openapi.mjs` | 由实际路由重建 `docs/openapi.json` |

## 文档索引

- [使用指南](docs/usage-guide.md)
- [PRD - 产品需求](docs/prd.md)
- [系统架构设计](docs/architecture.md)
- [数据模型与数据库设计](docs/data-model.md)
- [后台与权限设计](docs/admin-and-auth.md)
- [SEO 与内容系统设计](docs/seo-and-content.md)
- [主题框架设计](docs/theme-framework.md)
- [主题开发指引](docs/theme-development.md)
- [OpenAPI 规范](docs/openapi.json)

## 许可证

AGPL-3.0-only
