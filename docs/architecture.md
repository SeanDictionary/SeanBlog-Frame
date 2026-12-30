# 系统架构设计

## 1. 架构概览

本系统采用 Next.js 单体全栈架构，前端、后台与 API 共享同一应用进程和类型系统，不引入独立后端服务。后台通过 `AdminIdentityBootstrap` 在页面注入访客指纹/硬件 cookie（由 `src/lib/client/identity.ts` 生成），用于无登录态下的访客识别与访问记录归因；主题样式经 `buildThemeCssBundle()` 统一构建，前台 `(public)/layout.tsx` 与 `/api/admin/articles/preview` 共用同一 CSS 包，确保编辑器预览与线上样式一致。

整体架构逻辑分层如下：

```
浏览器 / 客户端
        │
 ┌──────▼─────────────────────────────────────┐
 │           Next.js (单体全栈)                 │
 │                                             │
 │  ┌────────────────┐  ┌────────────────────┐ │
 │  │ Blog 前台       │  │ Admin 后台          │ │
 │  │ (SSR/ISR/SSG)  │  │ (RSC + Server       │ │
 │  │ 服务端组件只读  │  │  Actions 写)        │ │
 │  └───────┬────────┘  └─────────┬──────────┘ │
 │          │                     │             │
 │  ┌───────▼─────────────────────▼──────────┐ │
 │  │           Service 服务层                │ │
 │  │  article / comment / category /        │ │
 │  │  tag / user / search / seo / storage   │ │
 │  └───────────────────┬───────────────────┘ │
 │                      │                      │
 │  ┌───────────────────▼───────────────────┐ │
 │  │        数据访问层 (Prisma Client)       │ │
 │  └───────────────────┬───────────────────┘ │
 │                      │                      │
 │  ┌───────────────────▼───────────────────┐ │
 │  │      外部服务 (按阶段接入)              │ │
 │  │  Redis 缓存    Meilisearch             │ │
 │  │  Sentry 监控            │ │
 │  └───────────────────────────────────────┘ │
 └────────────────────────────────────────────┘
```

## 2. 核心设计决策

### 2.1 为什么选择单体全栈

- 单人项目不需要微服务级别的部署复杂度
- Next.js 的 Server Components、Server Actions、Route Handlers 覆盖了前端渲染、后台 API、表单提交的全部场景
- 类型系统从数据库到 UI 层共享，Prisma 生成的类型可以直接传递到前端
- 单仓库 + 单进程让本地开发、CI 构建、Docker 部署统一简化

### 2.2 Server Actions vs Route Handlers 的分工

**Server Actions** 用于：

- 后台管理中的所有表单提交（创建/编辑/删除文章、分类、标签）
- 需要管理员身份的写操作

**Route Handlers** (`/api/*`) 用于：

- Auth.js 回调路由
- 公开评论提交（游客、无需 auth 上下文但需要反垃圾处理）
- 图片上传回调
- 未来的 webhook 入口或外部服务回调

基本原则：能走 Server Action 的业务逻辑不走 Route Handler，除非是 auth 回调、外部集成等必须的场景。

### 2.3 前台与后台架构边界

前台 Blog：

- 全部为 Server Components 优先
- 服务端直调 service 层 → Prisma → PostgreSQL
- 文章详情页使用 ISR（`generateStaticParams` + `revalidate`）
- 列表页使用 ISR，分类/标签/搜索按策略处理
- 对构建无依赖的页面不依赖 `generateStaticParams`，保证新内容传播及时性

后台 Admin：

- 布局与导航为 Server Components
- 数据展示优先使用 Server Components 直接查询
- 表单提交使用 Server Actions（利用 React `useFormStatus` / `useActionState`）
- 富交互部分使用 Client Components（如 Markdown 编辑器、搜索筛选、确认弹窗）

## 3. 服务层设计

服务层 (`src/lib/services/`) 是 Prisma 之上的统一业务抽象：

| 服务 | 职责 |
|------|------|
| `articleService` | 文章 CRUD，slug 生成与唯一性校验，markdown → HTML 编译，状态流转 |
| `categoryService` | 分类 CRUD，slug 唯一性 |
| `tagService` | 标签 CRUD，slug 唯一性 |
| `commentService` | 评论提交，嵌套回复构建，审核流转，反垃圾标记 |
| `adminAuthService` | 管理员登录、密码重置与后台访问校验 |
| `seoService` | sitemap 生成，robots 策略，结构化数据 JSON-LD 生成 |
| `searchService` | 搜索统一接口（MVP：PG `ILIKE` on `searchText` 列 + 懒回填；后续可切 Meilisearch / Orama 等） |
| `analytics-service.ts` | 分析统计核心逻辑（趋势、总览、访客、访问记录） |
| `setting-service.ts` | 站点设置读写 |
| `comment-moderation-rules.ts` | 评论审核规则 |
| `comment-settings.ts` | 评论模式设置 |
| `geoip.ts` | IP 到国家/地区查询（ipinfo.io lite API） |

服务层的存在是为了：

- 让 Server Components 和 Server Actions 不直接依赖 Prisma 调用细节
- 方便后续替换底层实现（例如从 PG FTS 切到 Meilisearch 时只改 `searchService`）
- 统一处理事务、缓存失效和权限检查入口

## 4. 数据流

### 4.1 前台读路径

```
用户请求 → Next.js 路由 → Server Component
  → service 层 → Prisma Client → PostgreSQL
  → 组件渲染 → HTML 返回
  → (ISR 缓存命中则直接返回缓存)
```

### 4.2 后台写路径

```
用户操作 → Client Component → Server Action
  → requireAdmin() 校验 → Zod 校验
  → service 层 → Prisma Client → PostgreSQL
  → revalidatePath / revalidateTag
  → 返回结果 / redirect
```

### 4.3 公开 API 路径

```
请求 → /api/* Route Handler
  → 可选 auth 解析（不强制）
  → Zod 校验 → service 层 → Prisma Client
  → JSON Response
```

公开页面由 `(public)/*/route.ts` 经 `render-service.ts` 渲染 Handlebars 主题模板返回 HTML。`render-service.ts` 预计算 `platform_enhance` ctx 字符串（包含 `enhance.js` 与 `analytics.js` 两个 `<script defer>`），主题模板通过 `{{{platform_enhance}}}` 输出，无需主题包单独引用。`/analytics.js` 为 vanilla 访问埋点脚本，在 `pagehide` / `visibilitychange→hidden` 时通过 `navigator.sendBeacon` 上报 `/api/analytics/events`，身份生成与 `src/lib/client/identity.ts` 共用 localStorage key 与 fingerprint/hardware 格式。

## 5. 认证与授权架构

采用 Auth.js v5 + Credentials Provider + JWT session 策略，服务于唯一管理员登录：

- `src/lib/auth.ts`：Auth.js 配置入口
- `src/lib/auth.config.ts`：与会话策略 / provider 无关的基础配置，由 `auth.ts` 展开使用
- `src/lib/auth.utils.ts`：`requireAdmin` / `isAdminAuthenticated` 等服务端工具函数
- `src/proxy.ts`（Next.js 16 proxy，固定 Node.js runtime，直接复用 `auth.ts` 的完整 `auth`，因此 `session.user.id` 与后台一致）：保护 `/admin/*` 路径（检查 session，未登录跳转 `/login`，已登录打 `X-Robots-Tag: noindex`）；其余前台路径按站点设置 `redirectRules` 匹配旧路径并返回 301（见 `src/lib/redirect-rules.ts` 与 `src/lib/services/redirect-service.ts`）。注意：使用 `src/app` 目录时 proxy 文件必须放在 `src/` 下，根目录的 `proxy.ts` 会被 Next 忽略

为什么不使用数据库 session？因为当前单管理员模式只需要二元后台鉴权，JWT session 策略足够表达“是否为已登录管理员”，也避免引入 Account / Session / VerificationToken 等额外表。

## 6. 工程目录约定

```
src/
  app/          # App Router 路由（前后台共用）
  components/
    ui/         # 共享 UI 原语（Card, Button, Badge, EmptyState, ExportCsvButton, LinkButton）
    admin/admin-identity-bootstrap.tsx  # 后台指纹/硬件 cookie 注入
    admin/analytics-dashboard.tsx        # 访问记录表格 + 详情对话框
    admin/analytics-trend-chart.tsx     # 交互式 SVG 趋势图表
    common/external-link.tsx            # 外部链接确认模态框
  lib/          # 核心基础设施
    prisma.ts   # Prisma 客户端单例
    auth.ts     # Auth.js 配置
    auth.config.ts
    auth.utils.ts   # 单管理员鉴权工具函数
    env.ts      # 环境变量 Zod 校验
    utils.ts    # 通用工具函数
    format.ts   # 集中式日期/时长格式化函数（formatDateTime, formatDate, formatDurationShort 等）
    geoip.ts    # ipinfo.io lite 地区查询
    validations/ # Zod schema 文件
    services/   # 业务服务层
    content/    # 内容处理模块（markdown.ts 渲染管线、article-content.ts 文件管理、reading-time.ts 阅读时间计算）
    theme/      # 主题相关模块目录
      css-bundle.ts # 主题 CSS 包构建（前台布局与编辑器预览共用）
    client/identity.ts # 客户端访客 ID/指纹/硬件辅助函数
  hooks/        # 客户端 react hooks
  styles/       # 全局样式与 markdown 渲染样式
```

## 7. 未来扩展边界

以下能力在架构上预留了接口，但不阻塞 MVP。

### 7.1 缓存层

通过 `searchService` 和 `articleService` 预留缓存注入点。MVP 不引入 Redis，后续接入时：

- 在 service 层内部加入缓存读取/失效逻辑
- 上层 Server Component 和 Server Action 不受影响

### 7.2 搜索引擎

`searchService` 是搜索的统一入口。MVP 在 `Article.searchText`（列名 `searchText`，存标题 + 摘要 + 正文去 Markdown 符号后的纯文本）上用 PostgreSQL `ILIKE` 做模糊匹配，关键词按空格 / `+` 拆分、多词 `OR`（命中任一即返回），按 `publishedAt desc` 排序。该列由 `buildSearchText` 在新建 / 编辑 / 导入时生成；**搜索前若检测到 `searchText` 为 NULL 的已发布文章会现算并用 raw SQL 补齐（懒回填，不触发 `@updatedAt`）**，故搜索结果不依赖索引是否预热——索引只是缓存，缓存冷时在搜索路径即时补齐，补完即纯快路径。搜索弹窗和搜索结果页高亮命中的标题 / 摘要关键词。后续切换到 Meilisearch / Typesense / Orama 等时只需替换 `searchService` 内部实现，不影响前端路由和组件。

### 7.3 媒体存储

媒体上传写入独立存储目录 `<cwd>/storage/uploads/`（可由 `UPLOADS_DIR` 环境变量覆盖；容器内为 `/app/storage/uploads`，挂命名卷 `seanblog_uploads` 持久化），脱离 Next.js 的 `public/`——生产模式下 `public/` 文件清单在启动时一次性缓存，运行时写入的文件不会被服务。文件经统一存储层 `src/lib/media/storage.ts` 写入与删除（原子写入、冲突自增、路径越界保护）。

上传内容通过路由 `src/app/uploads/[...path]/route.ts` 流式服务，URL 前缀 `/uploads/` 不变：按扩展名设 `Content-Type`、支持 Range 请求（视频/音频拖动）、设长缓存。媒体库 `Media.key` 为相对存储根的相对路径（形如 `media/{category}/{filename}`），仅用于删除与未来对象存储接入；服务端按 URL 路径读取文件，不依赖 DB 查询。文章导入附件归入 `storage/uploads/article-imports/<slug>/`。未引入对象存储抽象，后续确有 S3 / R2 / MinIO 需求时只需替换 `storage.ts` 的 write/read/delete 实现，URL 与数据模型不变。文章中引用外部 `https://` 图片可直接写在 Markdown 中，无需登记到媒体库。

> 历史版本将上传文件存于 `public/uploads/`，升级到本版本后需运行一次性迁移 `node scripts/migrate-uploads-to-storage.mjs`（支持 `--dry-run`，幂等可重复执行）把历史文件搬到 `storage/uploads/` 并规范化 `Media.key`。

### 7.4 AI 功能

AI 写作辅助（摘要生成、草稿扩写、标题优化）计划在 Phase 4 接入。届时在服务层新增 `aiService`，负责调用外部 API，不与核心数据库逻辑耦合。

## 8. 后台 UI 组件

后台公共组件位于 `src/components/ui/`，业务组件位于 `src/components/admin/`，复用规则见根目录 `AGENTS.md`「组件复用约束」。

| 组件 | 文件 | 说明 |
|---|---|---|
| `Dialog` / `ConfirmDialog` / `useConfirm` | `ui/dialog.tsx` | 统一弹窗与确认框（遮罩、Esc、焦点管理、二次确认） |
| `Button` / `LinkButton` | `ui/button.tsx` | 统一按钮（dark / outline / danger / danger-outline；xs / sm / md） |
| `Badge` | `ui/badge.tsx` | 状态徽章；文案与颜色映射集中在 `src/lib/status-labels.ts` |
| `Switch` | `ui/switch.tsx` | 开关 |
| `AdminPageHeader` | `ui/page-header.tsx` | 后台页面头部 |
| `FilterBar` / `FilterChip` | `ui/filter-bar.tsx` | 列表筛选标签 |
| `TableFrame` / `Table` / `THead` / `Th` / `Td` / `TableEmpty` | `ui/table.tsx` | 表格基础样式；分页用 `components/pagination.tsx` |
| `Card` / `EmptyState` / `ExportCsvButton` | `ui/card.tsx`、`ui/empty-state.tsx` | 卡片、空状态、CSV 导出 |
| `useAdminToast` | `admin/admin-toast-provider.tsx` | 全局操作反馈 |
| `useUpdateCheck` / `requestUpdateCheck` | `admin/use-update-check.ts` | 进入页面自动检查 + sessionStorage 保留结果 + 手动刷新（框架版本、主题更新检查共用） |
| `createTtlCache` | `lib/services/ttl-cache.ts` | 服务端按 key 的 TTL 内存缓存（GitHub API 10 分钟只缓存成功；主题清单 10 分钟含失败；执行更新前可强制刷新） |
| `CommentStatusBadge`、`CommentItemBody`、`FieldStatsList` | `admin/*` | 带业务的可复用组合 |

## 9. 部署与升级流程

- **镜像**：CI 在 `v*.*.*` 标签时构建多阶段镜像（`Dockerfile`）推到 GHCR，同时更新 `latest`。compose 中 `app` / `secrets` 的镜像标签由 `.env` 的 `IMAGE_TAG` 决定（缺省 `latest`），因此同一份 compose 可以运行任意已发布版本。
- **首次安装 / 升级 / 回退**：统一由 `install.sh` 完成（`--check` 预检、`ROLLBACK=1` 回退）。升级顺序：同步 compose → 备份（`pg_dump` + `content` / `uploads` / `themes` 卷）→ 记录当前标签到 `.seanblog/previous-tag` → 只拉取并重建 `app`（`SERVICES` 可指定同时更新数据库镜像）→ 等待 `/api/health` → 提示待运行的升级任务 → 写 `.seanblog/upgrade.log`。
- **容器启动**（`scripts/start-production.sh`）：读取密钥卷 → 首次复制默认主题 → `prisma migrate deploy` → 初始化管理员 / 示例内容 → 启动服务。迁移失败时不退出（避免崩溃循环），而是带 `SB_MIGRATION_FAILED=1` 以**维护模式**启动：`src/proxy.ts` 对所有请求返回 503，`/api/health` 报告 `migration-failed`，升级脚本据此提示回退。
- **后台一键更新**：compose 服务 `updater`（复用 app 镜像，内含 docker CLI 与 compose 插件；挂载 `/var/run/docker.sock` 与部署目录；端口只在 compose 内网 `expose`）运行 `scripts/updater-server.mjs`，只接受带共享密钥 `x-update-token`（密钥卷中的 `update_token`）的两个请求：`POST /run`（执行 `install.sh`，mode 为 upgrade / rollback）和 `GET /status?offset=`（状态与增量日志）。app 侧 `src/lib/services/update-service.ts` 调用它，API 为 `/api/admin/update/start`、`/api/admin/update/status`；前端 `UpdateDialog` 轮询显示输出。app 在更新中被重建，运行结果由重启后的首次状态查询补记到操作日志（以 `finishedAt` 去重）。
- **升级后的数据处理**：版本相关的内容迁移以「任务」形式登记在 `src/lib/maintenance/registry.ts`，由管理员在后台运行，运行记录见 `MaintenanceTaskRun`；`/api/health.pendingTasks` 给出待运行数量。
- **运行输出规范**：所有写入运行记录的输出都按 `src/lib/maintenance/output-format.ts` 的统一规范落库（`MaintenanceTaskRun.logs[].kind`：`step` / `text` / `divider` / `result`），任务详情页用 `TaskRunLog` 统一渲染，不按任务类型适配。脚本类输出（`install.sh`）用行首标记表达类型：`==> ` 步骤、`!  ` 警告、`!! ` 错误，结束行 `[updater] <mode> finished with exit code <n>` 为最终结果。
- **任务完成提醒**：后台手动启动的运行记录 id 记在 sessionStorage，`TaskRunCompletionNotifier` 每 5 秒调用 `/api/admin/tasks/runs/watch` 轮询，结束时弹出全局提示并附运行详情链接。
- **数据**：五个命名卷（数据库、密钥、文章、主题、上传）。备份与恢复命令见 README「数据持久化与备份」。
