# Changelog

本文件记录 SeanBlog Frame 的显著变更。格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，
版本号遵循 [语义化版本](https://semver.org/lang/zh-CN/)。

发布流程：发版时把 `## [Unreleased]` 移至新的 `## [版本号]` 段 → 更新 `package.json` 的 `version` → 打 `v*.*.*` 标签 → push 触发 CI，CI 从本文件提取对应版本段落作为 GitHub Release 正文。
新增变更时先写在 `## [Unreleased]` 下（插入时按整行匹配段标题，不要用字符串搜索：本段说明文字里也含有这个标题）。

> 主题仓库（SeanBlog-Themes）的发版约定不同：不打 tag，常规改动仅本地提交，仅正式发版时 bump `theme.yaml` version + CHANGELOG 版本段后 push。详见 `AGENTS.md`。

## [Unreleased]

## [0.7.13] - 2026-12-30

### Added

- 任务完成全局提醒：后台手动启动的任务（维护任务、框架更新 / 回退）结束时弹出成功 / 失败提示，并附运行详情链接；刷新或切换后台页面后仍会提醒。
- 更新弹窗显示「更新进行中 / 回退进行中」状态，并提供「查看运行详情」入口。
- `useAdminToast` 的提示支持附带跳转链接。

### Changed

- 任务运行输出统一规范（`src/lib/maintenance/output-format.ts`）：脚本输出用行首标记表达类型（`==> ` 步骤、`!  ` 警告、`!! ` 错误），更新 / 回退的原始输出按行解析后与维护任务日志使用同一结构，任务详情页由通用组件 `TaskRunLog` 渲染，不再按任务类型分支。
- 任务运行详情页重排：状态徽章与摘要、分组信息区、深色日志区（步骤、警告、错误、最终结果分色），支持一键复制输出；统计区不再显示输出同步用的内部字段。
- 确认框架更新或回退后直接跳转到本次运行的任务详情页，实时输出改在详情页查看；更新弹窗不再内嵌实时输出。
- 点击侧边栏版本号打开更新弹窗时重新检查新版本。
- 二次确认弹窗第二步同时显示操作说明；任务确认框在任务没有专门提示时显示任务描述（此前「清理过期操作日志」的确认框正文为空），并为该任务补充提示文字。
- 一键更新：代理地址为回环地址（`127.0.0.1` / `localhost`）时，`install.sh` 自动为 updater 容器记录 `host.docker.internal` 地址，`docker-compose.yml` 为 updater 增加 `host.docker.internal` 映射；在容器内下载失败且配置了代理时，明确提示检查代理是否允许容器连接。README 补充「服务器通过代理出网」说明。

## [0.7.12] - 2026-12-29

### Changed

- 媒体库：点击图片缩略图在弹窗中预览，图片铺满固定高度的正文区（底色随主题切换），滚轮以鼠标位置为中心缩放，底部提供 + / − 缩放（显示百分比，点击百分比恢复原始大小）与「原图」按钮；放大后可按住拖动查看，不显示滚动条。非图片文件仍为新窗口打开。
- 后台 `Dialog` 新增 `bodyClassName`（自定义正文区内边距与滚动方式），`LinkButton` 支持 `target` / `rel`。
- 访问统计改为打开页面即上报：访客记录与访问记录在打开页面时产生，后台访问统计实时可见；离开页面时通过新增的 `POST /api/analytics/events/leave` 补报停留时长（每个页面由 1 次请求变为 2 次，离开时的请求不阻塞页面）。
- 后台访问记录：尚未离开的访问显示「正在访问」徽章与实时已停留时长，新增「正在访问」筛选；超过 1 小时仍未收到离开请求的记录视为已离开。
- 后台 `Dialog` 新增 `layout="compact"` 紧凑布局（标题 + 说明 + 右下角按钮），确认框改用该布局，不再套用「标题栏 / 正文 / 页脚」三段式。

### Fixed

- 前台访客标识失效：引入 ESLint 的提交误删了 `public/analytics.js` 中的存储键常量，访客 ID 无法生成，导致访问事件的访客 ID 为空、浏览器提交的评论不带访客标识而被判为垃圾。
- 首次打开文章就评论被「无访客标识判垃圾」误判：访客记录此前在离开页面时才产生，现随打开页面时的上报产生。
- 媒体库：在页面内拖动缩略图等元素会被识别为拖入文件并触发上传，现忽略页面内发起的拖动，只有从外部拖入文件才进入上传态。

## [0.7.11] - 2026-12-25

### Changed

- 框架更新弹窗排版：状态提示（新版本 / 已是最新 / 检查失败 / 更新服务不可用）改为标题右侧胶囊，文案精简；更新说明去掉容器占满正文；「在 GitHub 查看」移到底部按钮左侧。

### Fixed

- 框架更新永远提示「已是最新版本」：版本比较把 `0.7.9` 按 `.` 切分后只取到 `0`，任何版本都被视为相等；`/api/health` 的待执行任务判断与主题更新比较存在同样问题，现统一使用 `src/lib/semver.ts` 的 `compareSemver`。

## [0.7.10] - 2026-12-20

### Fixed

- 后台弹窗打开时页面布局横向抖动：锁定滚动后滚动条消失，现用等宽 padding 补偿。
- 后台弹窗可能被页内 sticky 头部、侧边栏等层叠上下文遮挡：弹窗改为挂载到 body 并提升层级（z-index 100），toast 置于弹窗之上（120）。
- 后台分页组件显示错乱：组件被当作 flex 子项压缩到内容宽度（约 258px），且与外层容器形成双重分隔线。现分页占满一行、单条分隔线，「每页 N 条」作为组件右侧插槽统一放在分页行内；日志页原本手写的「上一页 / 下一页」链接改用同一组件并显示页码。

### Changed

- 数据模型：`MaintenanceTaskRun.trigger / status`、`OperationLog.actorType`（新增 `visitor`）改为 Prisma 枚举，迁移用 `USING` 转换存量数据；新增 `MaintenanceTaskLock` 表作为任务运行锁（`taskKey` 主键，启动时插入、结束删除），多实例部署下同一任务也不会重复运行。
- `Article` / `ArticleRevision` 的 `legacyContentMarkdown` / `legacyContentHtml` 字段改名为 `contentMarkdown` / `contentHtml`，`searchText` 列名改为驼峰；三条迁移仅重命名 / 转换列，不改数据。
- 主题模板 ctx 类型化：新增 `src/lib/theme/theme-context-types.ts`（`BaseCtx` 与各页面 ctx），`src` 下 `as any` 清零。
- 引入 ESLint（`eslint-config-next` + `no-explicit-any` / `consistent-type-imports` / `no-unused-vars`），`npm run lint`；清理多处死代码，`react-hooks/set-state-in-effect` 暂为警告。
- `docs/openapi.json` 重新生成，补齐任务、版本检查、一键更新、主题在线更新、IndexNow key 文件接口，版本号随 `package.json`。

## [0.7.9] - 2026-12-16

### Changed

- 版本检查的“固定查询 + 缓存维护”抽为公共工具：服务端 `createTtlCache`（按 key 的 TTL 内存缓存，可配置是否缓存失败、支持强制刷新），客户端 `useUpdateCheck` / `requestUpdateCheck`（进入页面自动检查、sessionStorage 保留上次结果、失败不写入存储、手动刷新）。框架版本检查与主题更新检查改为复用，行为不变（两处服务端缓存统一为 10 分钟）。

- 后台 UI 统一化：抽出通用 `Dialog` / `ConfirmDialog` / `useConfirm`，替换全部手写弹窗（访问详情、字段统计、日志详情、主题导入 / 导出 / 在线更新、框架更新与回退确认）与 10 处 `window.confirm`；`Button` 组件全站使用；新增 `AdminPageHeader`、`FilterBar` / `FilterChip`、`Table` 系列与 `Pagination` 复用，替换 13 个页面头部、筛选标签与 4 处手写分页；状态徽章文案 / 颜色集中到 `src/lib/status-labels.ts`；评论表单设置、评论审核规则、分类标签管理的行内提示改为全局 toast。纯重构，无功能变化。

### Fixed

- 更新弹窗在已是最新版本时内容为空：现显示「已是最新版本」与当前版本的更新说明；更新说明不再折叠，并用文章渲染管线（`markdownToHtml`）渲染 Markdown（标题、列表、表格、代码高亮），不再显示为纯文本。
- 回退不可靠：此前按升级前的镜像标签回退，而线上使用 `latest` 标签时回退会拉到同一镜像。现升级前记录运行容器的镜像 ID 与版本，回退时按镜像 ID 精确还原（本地打标签，不重新拉取）。
- 更新 / 回退按钮改为「更新」「回退」，并增加二次确认。

## [0.7.8] - 2026-12-15

### Added

- 后台一键更新：侧边栏版本号自动检查新版本，有新版时以橙色标签显示最新版本号；点击打开更新弹窗，显示当前 / 最新版本、发布说明与时间，「立即更新」由新增的 compose 服务 `updater`（复用 app 镜像，内含 docker CLI；仅 compose 内网可达，共享密钥校验，只执行 `install.sh`）执行备份 → 拉取 → 重建，弹窗内实时显示完整输出（app 重启期间暂停、恢复后自动续读）；同一弹窗可「回退上一版本」。更新启动与结果写入操作日志（模块 `system`）。`/api/admin/version` 现返回 Release 说明、链接与发布时间。从旧版本升级后需在服务器手动执行一次 `bash install.sh` 启用 updater 服务。 更新 / 回退作为「框架更新」「框架回退」任务记录在任务历史，`install.sh` 的原始 stdout / stderr 逐字实时写入运行记录，刷新页面或应用重启后仍可查看完整输出与结果。
- 部署与升级流程增强：
  - `install.sh` 升级流程改为「先拉取、再验证、后切换」：镜像拉取失败立即停止且不再用本地旧镜像重跑容器；用新镜像执行 `prisma migrate status` 只读预检数据库迁移状态（不一致即停止）；用新镜像启动候选容器做健康验证，失败时输出候选容器日志并停止，正在运行的容器不受影响；验证通过才替换，再次健康检查后清理候选容器。compose 只从 raw.githubusercontent.com 下载，失败即停止并原样输出错误，不再回退到其他来源。
  - `install.sh` 升级前自动备份（`pg_dump` + `content` / `uploads` / `themes` 卷打包到 `./backups/<时间戳>/`，默认保留 5 份，备份不完整则中止），只拉取并重建 `app` 容器（`SERVICES="app db"` 可同时更新数据库镜像），记录升级前镜像标签到 `.seanblog/previous-tag` 并写入 `.env` 的 `IMAGE_TAG`，支持 `ROLLBACK=1` 一键回退、`--check` 预检（含数据库镜像是否待更新）、`IMAGE_TAG=<版本>` 指定版本；每次升级写入 `.seanblog/upgrade.log`；就绪后提示后台待运行的升级任务数。
  - compose 中应用镜像标签改为 `${IMAGE_TAG:-latest}`。
  - 数据库迁移失败时应用不再崩溃循环：以维护模式启动（前台 503 提示页），`/api/health` 返回 `migration-failed`，升级脚本据此提示回退命令。
  - `/api/health` 新增 `pendingTasks`（待运行的升级任务数）。
  - 本地 compose 全流程演练后修正的问题：compose 固定项目名 `seanblog`；镜像内补齐 `bash` / `curl`；`install.sh` 以 LF 行尾随镜像分发（`.gitattributes`）；`ROLLBACK=1` 环境变量未生效、失败路径错误覆盖回退点与 `.env` 标签、`set -e` 下函数末尾条件为假导致脚本提前退出；updater 容器内健康检查改走服务名、备份目录使用宿主机路径、更新期间不重建 updater 自身；日志写入串行化避免并发覆盖；目标版本号从后台传给脚本。
- 操作日志增强（可追溯性）：
  - 更新类操作记录**变更字段及前后值**：文章（标题 / 摘要 / 状态 / SEO 字段等，正文只记长度）、站点设置（单项与批量）、主题设置、分类 / 标签、评论状态。凭据类设置（ipinfo token、百度推送 token）只记录是否变化，不记录内容；字符串按长度截断。
  - **未进入业务逻辑的失败也会记录**：参数校验（400，含具体校验问题）、未登录、同源校验、不存在、冲突、限流等，以 `<动作>-rejected` 记录；已由业务记录过的错误不重复记录。
  - **游客提交评论**记录一条日志（昵称、结果状态、是否带链接 / 访客标识、正文长度，附 IP / UA），限流、校验失败、评论关闭同样记录。
  - 错误信息上限 500 → 2000 字符，元数据上限 4KB → 8KB。
- 后台新增「任务」模块（侧边栏：任务列表 / 任务历史）。任务 是随框架版本发布的内容迁移与维护脚本，由管理员手动运行：
  - 任务列表：展示任务说明、标签、预计耗时与最近一次运行结果；带「升级到 vX 后需运行」标记的任务在升级后提示执行，成功运行一次后标记消失。目前内置「重渲染文章正文」「重算文章摘要」「清理过期操作日志」三个任务。
  - 任务历史：每次运行的触发人、开始 / 结束时间、耗时、结果、摘要、错误、框架版本与日志条数；详情页展示完整逐条输出（info / debug / warn / error，含每篇文章的处理结果与耗时）、统计信息与错误堆栈，运行中的任务每 5 秒自动刷新。
  - 平台操作日志只记录任务的启动与完成 / 失败（含运行记录 id、耗时、统计），并在日志页提供「查看运行记录」跳转。
  - 运行记录保存在新表 `MaintenanceTaskRun`；进程重启导致未结束的记录会被标记为「中断」。
- 文章新增 `excerptAuto` 标记：摘要留空保存时由正文自动生成并标记；手动填写后不再自动覆盖。正文变化且摘要为自动生成时，保存会重新生成摘要。

### Changed

- 文章「更新时间」（`updatedAt`）语义收紧为**内容最后一次变化**：后台保存时只有正文或标题发生变化才刷新；仅修改 SEO 字段、摘要、封面、slug、分类标签、评论模式、状态等元数据时保留原值。列表页批量发布 / 转草稿 / 归档同样不刷新更新时间。
### Fixed

- 访客浏览文章导致的更新时间刷新：浏览量 / 访客数自增此前走 Prisma `update`，每次访问都会触发 `@updatedAt`（自 2026-07-28 引入浏览计数起即存在），现改为原生 SQL 只更新计数字段。此前「更新于」展示、按更新时间排序和 sitemap `lastmod` 都会随流量变化。

## [0.7.7] - 2026-12-14

### Fixed

- IndexNow 推送返回 422：改为把 key 文件同时提供在站点根目录 `/<key>.txt`，请求不再携带 `keyLocation`（按协议默认位置校验；实测非根目录 `keyLocation` 会被部分搜索引擎判为站点不匹配）。推送失败时操作日志补充接口返回的 `errorCode` / `message` 原文。
- 设置页「站点信息」卡片点保存报 `Request validation failed.`：表单新增了页面标题模板 `titleTemplate` 字段，但批量更新接口的 site-info 允许键集合未包含它，导致整张卡片（站点名称、描述、URL、图标）都无法保存。

## [0.7.6] - 2026-12-14

### Added

- SEO 补全：文章页 Open Graph 增加 `og:url` / `og:site_name` / `og:image`（有头图时）/ `article:published_time` / `article:modified_time` / `article:section` / `article:tag`；所有页面自动输出 `twitter:card` 与 `twitter:title / description / image`；JSON-LD `Article` 补充 description、image、dateModified、inLanguage、mainEntityOfPage、author、publisher、articleSection、keywords，首页新增 `WebSite` 结构化数据；文章详情查询补充 `updatedAt`。sitemap 首页 `lastmod` 改为最近文章更新时间（原先恒为当前时间）。正文图片加 `loading="lazy" decoding="async"`，`target="_blank"` 外链补 `rel="noopener noreferrer"`（需重新渲染 `contentHtml` 后生效）。
- 设置页新增「搜索引擎收录」卡片，对接 IndexNow（Bing / Yandex / Naver / Seznam / Yep 共享）与百度普通收录 API：各自一个开关 + key / token（IndexNow 可一键生成 32 位 key，平台通过站点根目录 `/<key>.txt`（及 `/indexnow/<key>.txt`）提供 key 文件）。文章**发布或更新**后自动把文章 URL 推送给已启用的引擎（后台异步、失败只记日志不影响保存）；卡片上「全部推送」及各引擎区块内的「推送」可手动推送给全部或指定引擎：IndexNow 推送首页 + 全部已发布文章，百度推送首页 + 最近 N 篇（N 在按钮左侧输入框设置，默认 10）；百度渠道可在「普通收录 / 快速抓取」间 Tab 切换（二选一，共用 token，快速抓取走 `type=daily` 接口、需权益）；结果通过全局消息弹窗逐引擎反馈并保留在卡片内；附 sitemap 地址与 Bing / 百度 / Google / 360 / 头条站长平台入口。每次推送写入操作日志（模块 `seo`）。
- 新增「页面标题模板」设置（站点设置 `titleTemplate`，后台「设置 → 站点信息」卡片）：控制前台文章页、分类页、标签页、分类/标签总页、搜索页的 `<title>` 格式，占位符 `{title}`（页面标题）、`{category}`（文章分类名 / 分类或标签名）、`{site}`（站点名称），默认 `{title} | {site}`；值为空的占位符会连同相邻分隔符一起移除（如 `{title} | {category} | {site}` 在文章无分类时输出 `标题 | 站名`）。文章填写了 SEO 标题（`metaTitle`）时仍原样输出，不走模板。
- 列表页（分类页、标签页、分类/标签总页、搜索页）第 2 页起 `<title>` 追加 `| 第 N 页`，避免各页标题重复。
- URL 跳转规则支持通配符：`from` 中单独占一段路径的 `*` 匹配任意非空段，`to` 中用 `$1`、`$2`… 引用，例如 `/tag/*` → `/tags/$1` 一条规则覆盖所有旧标签页；精确匹配优先于通配符规则。校验新增 `$n` 超出 `*` 数量、通配规则原地跳转两种错误。匹配算法已经纯函数用例自检，后台保存与 proxy 跳转链路未在本地运行环境验证。
- 站点图标 `siteIcon` 支持自动派生 favicon：填站内 `/uploads/` 图片时，保存接口用 sharp 生成 48（PNG 内嵌 ICO）/ 96 / 192 三档图标到 `storage/favicons/`（固定文件名覆盖写入），等比缩放 + 透明补边、不裁剪；版本号记入站点设置 `faviconVersion`，派生图标经新路由 `/favicons/[name]?v=…` 提供并带 `?v=` 刷新缓存。前台 `<link rel="icon">` 补齐 `sizes` / `type` 与 `apple-touch-icon`；`siteIcon` 为空时回退到 `public/` 新增的默认图标三件套，后台 root layout 同样回退到 `/favicon.ico`。**sharp 派生与路由未在本地运行环境验证（未安装依赖），待后续开发测试覆盖。**

### Fixed

- 修复 URL 跳转规则无法匹配中文路径的问题：此前 `from` 与请求路径原样比较，浏览器发来的百分号编码路径（`/%E6%98%A5...`）与后台填写的中文（`/春秋杯...`）永远不相等，导致含中文 slug 的旧链接全部 404；现匹配前对两边做百分号解码（解码失败则原样保留）。
- 修复前台内页 `<title>` 缺少站点名称后缀、分类/标签总页标题仅为「分类」「标签」的问题：此前 `template-context.ts` 未按 `docs/seo-and-content.md` 3.1 所述拼接站名，现统一经标题模板生成；`og:title` 保持原裸标题不变。**本次改动未在本地运行环境验证（无数据库 / 未安装依赖），待后续开发测试覆盖。**

## [0.7.5] - 2026-12-13

### Added

- 后台主题页支持「检查更新 / 在线更新」：进入主题页自动在后台检查声明了 `updateUrl` 的主题（只检查不安装），主题包可在 `theme.yaml` 声明 `updateUrl`（https 更新清单，含版本 / zip 地址 / sha256 / changelog）。检查为只读操作；更新由管理员手动触发，平台重新拉取清单、校验 sha256 / 包大小 / slug 后，复用主题包更新模式安装（保留个性化设置、清理模板缓存），并记录操作日志。未声明 `updateUrl` 的主题不显示相关入口。
- 后台「访客详情」页新增「评论记录」卡片：列出该访客发表过的评论（所属文章、时间、状态、内容），没有评论时不显示。
- 新增「评论表单」设置（评论页卡片，站点设置 `commentFormSettings`）：「昵称必填」「邮箱必填」两个开关，默认均关闭。服务端在提交时强制校验（`GUEST_NAME_REQUIRED` / `GUEST_EMAIL_REQUIRED`），并经文章页 ctx `commentForm` 暴露给主题；`seanblog-default` 与 Cardinal 主题的评论表单据此为输入框加 `required` 与必填星号。

- 评论审核规则新增「无访客标识的评论标记为垃圾」开关（`commentModerationRules.spamWithoutVisitor`，默认关闭）：开启后，没有访客标识、或标识在访问记录中不存在的评论直接判为垃圾（不进入待审核，且以无访客入库、不创建虚假访客）。真人打开文章页时统计脚本已产生访客记录，因此不受影响；需开启访问统计。

### Changed

- 默认主题 `seanblog-default` 的作者改为 SeanDictionary。
- 主题卡片版本号改为圆角胶囊（绿色；有新版本时变黄并显示「New x.y.z」标签）。
- 主题页去掉「启用」按钮：点击非当前主题的卡片并确认后切换主题。

### Fixed

- 主题包 `theme.yaml` 的 `author` 按文档写成 `{ name }` 对象时后台显示「未知作者」：清单校验只接受字符串，现同时接受字符串与 `{ name }` 对象。
- 前台评论表单（主题渲染、`public/enhance.js` 提交）未附带 `visitorId`，导致所有真实访客通过页面发表的评论在后台都没有访客标识、无法关联访问记录（带 `visitorId` 的 React `CommentForm` 组件并未在公开页使用）。现访客标识改由访问统计脚本 `analytics.js` 以请求头 `X-SB-Visitor` 附加到同源 `POST` 请求（请求体不再携带，接口只认请求头）。
- 后台评论列表中填了网址的评论，作者名被错误显示为邮箱（无邮箱时显示「匿名评论」）：链接文字误用了 `guestEmail`。现作者名始终显示昵称（无昵称显示「匿名访客」），有网址时昵称带外链图标可点击跳转；邮箱改为仅在填写时单独显示，不再出现「匿名访客 · 匿名评论」的重复兜底文案。。访客标识链接由裸露的 ID 前 8 位改为「访客详情」文案（悬停显示完整 ID），点击不再触发该行评论的选中。

## [0.7.4] - 2026-12-12

### Fixed

- 文章公式（方程组、矩阵、行列式等）渲染缺部件：Markdown 管线原先先 `rehype-katex` 再 `rehype-sanitize`，净化白名单不含 `svg`/`path`，KaTeX 为方程组高括号、`\vec` 等箭头、超高矩阵定界符生成的内联 SVG 被整段删除（线上 `math-for-crypto-linear-algebra` 一篇即丢失 69 个 SVG）。现把 `rehype-sanitize` 调整到 `rehype-katex` 之前：净化面对的仍是 Markdown 原始 HTML，KaTeX 产出的可信标记不再被删减；脚本 / 事件属性等恶意内容净化行为不变（两处服务端缓存统一为 10 分钟）。已保存文章的 `contentHtml` 为保存时预渲染，需在后台调用 `POST /api/admin/articles/backfill-search?force=1` 全量重渲染一次（或在编辑器重新保存）才能生效。
- 后台文章编辑器预览未加载 KaTeX CSS，公式以 MathML 与 HTML 两套同时显示、字体错位。现预览容器注入 KaTeX 样式表，与前台一致。
- KaTeX CDN 样式表版本（0.16.9）与服务端渲染用的 `katex`（0.18.5）不一致，现对齐为 0.18.5。

## [0.7.3] - 2026-12-03

### Added

- 设置页新增「URL 跳转（301）」卡片：以 JSON 数组维护旧路径 → 新地址的永久跳转规则（站点设置 `redirectRules`，字段 `from` / `to` / `enabled` / `note`），由 `src/proxy.ts` 在请求进入路由前对前台 GET / HEAD 请求精确匹配并返回 301，忽略末尾斜杠、原始 query 自动透传，新地址支持站内路径与完整 http(s) 地址。保存时前后端双重校验（JSON 语法、旧路径重复、新旧相同、两两互跳死循环、`/admin` `/api` `/uploads` 保留前缀，错误精确到第几条），规则在 proxy 内做 30 秒 TTL 缓存。规则逻辑见 `src/lib/redirect-rules.ts`，加载见 `src/lib/services/redirect-service.ts`。

### Changed

- 统计总览页「访问来源地区」「访问系统」两张卡片与访问记录页列头统计弹窗的口径不一致：原先总览用 JS 内存聚合原始事件（`topValues`，country 为 NULL 记为「未知」、系统在读取时重新解析 UA），爬虫与「未采集 / 其他系统」哨兵值均被计入。现总览直接复用 `getAnalyticsFieldStats`（与 `/api/admin/analytics/field-stats` 同一逻辑：走落库派生列 groupBy、`isBot: false` 只计真人、排除 NULL / 未采集 / 其他哨兵值、含合计与百分比与爬虫单独计数），并移除 `topValues` 与两次全量事件拉取。同时将字段统计列表抽为可复用组件 `FieldStatsList`（支持 `limit` 指定只显示前 N 项），字段统计弹窗与总览卡片共用，保证两处展示同构。

### Fixed

- `proxy.ts` 位于项目根目录，而本项目使用 `src/app`，Next.js 16 只会在 `src/` 下查找 proxy 文件，导致 proxy 从未被执行（后台的 `X-Robots-Tag: noindex` 从未生效，仅靠 `admin/layout.tsx` 的服务端跳转兜底）。现移至 `src/proxy.ts`，生产构建的 `functions-config-manifest.json` 已登记 `/_middleware`，proxy 正常运行。同时 proxy 改为直接复用 `auth.ts` 的完整 `auth`（原先用无回调的 `authConfig` 构造，`session.user.id` 永远为空，一旦 proxy 真正运行会把已登录管理员也打回登录页）。
- 不存在的分类 / 标签路径（如 `/tags/xxx`、`/categories/xxx`）返回 500 错误页而非 404：业务层抛出的 `ApiError 404` 此前只有文章路由在 catch 里手工转为分层 404，分类、标签路由没有，而共用的 `publicErrorResponse` 只识别数据库错误。现把该职责收口到 `render-service.ts` 的 `publicErrorResponse`（`ApiError 404` → 主题 `404.hbs` / 内置 404，其余 → 静态 500/503 回退页），所有前台路由统一从 `render-service` 引入并删除文章路由的手写分支；`public-error-page.ts` 回归纯静态页（`publicStaticErrorResponse`）。

## [0.7.2] - 2026-09-10

### Added

- 新增《使用指南》文档 `docs/usage-guide.md`：面向博主/站长的完整日常使用文档，覆盖登录与认证、后台仪表盘、文章管理与写作（含 Callout/github-repo/friend-link 三种特殊卡片语法、代码块、KaTeX、GFM、原始 HTML）、文章字段、状态与定时发布、修订历史、ZIP 导入导出、分类标签、评论审核与黑名单、媒体库、主题管理与 Callout CSS 编辑、站点设置、访问分析、操作日志、SEO 自动生成，并附特殊卡片语法速查表。README「文档索引」同步加入链接。

### Fixed

- 文章编辑器预览与前台实际页面显示不一致：平台 `globals.css` 给 `.article-content a` 统一加了下划线（特异性 0,1,1），而主题（如 Cardinal）靠主题正文容器 scope（如 `.cf-post-content .gh-card__link`，特异性 0,2,0）才能覆盖回无下划线。但预览容器只挂 `article-content` 不挂主题容器 class，导致主题覆盖规则不命中，卡片链接出现下划线。现于 `.article-content` 块内追加 `.github-repo-card a, .friend-link-card a { text-decoration: none }` 作为平台兜底，不加 `.article-content` scope 保持特异性 0,1,1，靠层叠顺序压过正文链接规则；主题仍可用任意带 scope 的选择器（0,2,0）覆盖此兜底实现个性化样式，保证预览与前台一致且不锁死主题自由度。

### Changed

- github-repo / friend-link 卡片指令现同时支持三种写法：容器指令（`:::github-repo{...}\n:::`）、叶子指令（`::github-repo{...}` 两个冒号，推荐单行写法）、行内指令（`:github-repo{...}` 一个冒号）。此前仅支持容器指令。叶子指令和行内指令的多个连续卡片能正确包裹进网格。行内指令嵌在普通文本中间时，卡片会被提取为独立块（HTML 规范限制 `<p>` 不能包含块级元素）。使用文档同步更新语法示例。README 新增「使用指南」板块链接到完整使用文档。

## [0.7.1] - 2026-09-10

### Changed

- UA 解析拓充与标签简化：`parseBrowser` 在 `Chrome/` 兜底规则之前新增 App 内置 WebView 与厂商浏览器识别，修复微信/微博/支付宝/钉钉/飞书/QQ/夸克/华为/小米/OPPO/vivo/遨游/三星/Samsung/Opera 等 UA 因含 `Chrome/`（Chromium 内核）被误记为 Chrome 的问题（微信 iOS 无 `Chrome/` 原被记为"其他浏览器"）。同步补 iOS 客户端漏判：`CriOS/`→Chrome、`FxiOS/`→Firefox、`OPiOS/`→Opera（iOS 受 Apple 限制用 WKWebView，UA 不含 `Chrome/`/`Firefox/`/`OPR/`）。标签去掉"浏览器""内置浏览器"后缀，只取品牌 / 产品名（微信/微博/支付宝/钉钉/飞书/QQ/UC/360/搜狗/猎豹/百度/夸克/遨游/华为/小米/OPPO/vivo/三星），手机 QQ 客户端与 QQ 浏览器统一归"QQ"。OS 与爬虫解析不变。

### Fixed

- `install.sh` 拉取镜像失败回退本地旧镜像时，原先照常打出成功横幅、用户无从判断是否更新生效。现捕获 `docker compose pull` 结果：失败时在横幅首行用红色警告「镜像拉取失败，本次升级未生效，仍运行旧镜像」，并在末尾给出重试建议与当前运行版本（旧版镜像无 `version` 字段时显示「未知」），避免误判升级成功。

## [0.7.0] - 2026-09-10

### Added

- 访问记录页新增「访问来源字段分布」弹窗：在 `/admin/visits` 表头的「地区 / IP」「系统」「浏览器」「来源 URL」四列点击（带 `fa-chart-simple` 图标）即弹窗，按当前 `start/end` 日期范围聚合该字段全部值的分布，显示「统计值 / 计数·合计 / 百分占比」。本站内部跳转、直接访问、未采集、其他等哨兵值不纳入统计，合计只含已知值。
- `AnalyticsEvent` 新增派生列 `referrerDomain` / `operatingSystem` / `browser`（均 `String?`）与 `country` / `referrerDomain` / `operatingSystem` / `browser` 四个索引，供统计直接 `groupBy` 低基数列，避免对高基数原始 `referrer` / `userAgent` 聚合。
- 新增 `GET /api/admin/analytics/field-stats?field=country|referrer|os|browser&start=&end=`（仅 admin）：返回 `{ items: [{label,count}], total }`，统计前懒回填派生列。
- UA / 来源解析提取为公共模块 `src/lib/analytics/parse.ts`（`parseBrowser` / `parseOperatingSystem` / `extractReferrerDomain` / `normalizeHost` / `isCrawlerUa`），写入、访问记录展示、统计懒回填共用，保证解析口径一致。

### Changed

- UA 解析修正与拓充：`parseBrowser` 先判爬虫再判国产浏览器（QQ/UC/360/搜狗/猎豹/百度）→ Edge（含 `Edg/EdgA/EdgiOS`）→ Chrome/Firefox/Safari，修复 QQ 浏览器等被 `Chrome/` 抢匹配、Edge Android（`EdgA/`）漏判的问题；`parseOperatingSystem` 将 iOS（`iPhone|iPad|iPod`）提到 macOS 之前，修复 iPhone/iPad UA 里 `like Mac OS X` 导致 iOS 被误记为 macOS（dev 数据 135 条）。
- 爬虫识别并入 UA 解析：`parseBrowser` 对爬虫 UA 返回「爬虫」，新增 `isCrawlerUa`（`/bot|crawler|spider|slurp|externalhit|externalagent/i`，实测 18 爬虫全中、0 真人误判）。
- `AnalyticsEvent` 新增 `isBot Boolean?` 与 `@@index([isBot])`，写入时落值、统计前懒回填 NULL。趋势图与各字段统计统一用 `isBot` 排除爬虫，不再依赖 `browser='爬虫'` 过滤。
- 统计总览页全站访问趋势图新增「不含爬虫的访问量」线（绿色 `viewsHuman`），与「访问量」（蓝）、「访客数」（琥珀虚线）并列；`buildTrend` 按 `isBot` 拆分真人/爬虫访问量。
- 访问来源字段分布弹窗：爬虫不纳入合计，弹窗底部单独显示「爬虫 N 条（不计入合计）」；`GET /api/admin/analytics/field-stats` 响应新增 `crawlerCount`。
- 访问记录列表与详情按 `isBot` 标记爬虫：列表爬虫行醒目燕麦色背景（浏览器列显示「爬虫」）、详情弹窗标题旁显示「爬虫访问」徽标。访问详情的系统/浏览器改用存储字段（`operatingSystem`/`browser`）直接显示，不再在读取时解析 UA（`getAnalyticsVisitors` 统计前懒回填派生列，保证存量行也填好）。
- 后台统计总览页时间范围控制重构：移除「最近访问记录」「文章统计」「访问来源地区」「访问系统」四张卡片各自的独立时间选择器，合并为全站访问趋势卡片顶部的时间范围选择（`rangeDays`），单一控制趋势、文章统计、来源地区、访问系统四张卡片的数据采样；最近访问记录固定展示最新 20 条，不再受时间范围影响。原 URL query 参数 `trendRangeDays` / `articlesRangeDays` / `recentRangeDays` / `sourcesRangeDays` / `systemsRangeDays` 合并为 `rangeDays`（破坏性变更，不影响主题契约）。
- 总览页时间范围选择器从「全站访问趋势」卡片右上迁移至页面标题栏右侧（原「访客统计」跳转按钮位置），并移除「访客统计」跳转按钮（该入口仍可从侧边栏「访问记录」进入）。`AnalyticsTrendChart` 同步移除标题栏右上重复的图例 fallback（底部始终有图例），避免迁移后出现图例重复。

### Fixed

- 修复统计总览页切换到 90/180 天时控制台报 `Each child in a list should have a unique "key" prop` 的问题：作为 `toolbar` prop 传入 `AnalyticsTrendChart` 并在标题栏与兄弟节点并列渲染的范围选择表单元素缺少 `key`，React 19 在该元素由父组件创建、被子组件放入列表时提示缺 key。给该元素显式加上 `key` 即消除警告。

## [0.6.0] - 2026-09-09

### Added

- 主题包支持「就地更新」：上传安装时新增 `mode` 字段（`install` 默认 / `update`）。`update` 模式下 slug 已存在时先备份旧目录再覆盖写入，写入失败回滚到备份，**不删除 `ThemeCustomization` 数据库行**，用户自定义设置自然保留；可直接更新当前活跃主题（无需先切走）。若新版本号低于旧版本号，响应携带降级提示警告。后台「主题」页每张已安装主题卡新增「更新」按钮，复用导入确认弹窗并按 `mode=update` 提交。
- 新增站点设置 `siteIcon`（站点图标 URL / favicon）：后台「设置 → 站点信息」新增字段，保存后注入到前台主题渲染 `<head>` 的 `<link rel="icon">`（经 `enrichCtx` 追加到 `seo_head`，主题无需改动）与后台 root layout head；`ctx.site.icon` 供主题模板消费。
- 新增 `GET /api/admin/version` 接口：读取当前 `package.json` 版本，拉取 GitHub `SeanDictionary/SeanBlog-Frame` 的 latest release tag 做 semver 比较，带 5 分钟内存缓存。
- 后台侧边栏「SeanBlog Admin」下方新增小字版本行（当前版本号），点击触发版本检查；存在新版本时以绿色跟随显示新版本号，检查失败显示提示。
- `GET /api/health` 响应新增 `version`（来自打包进镜像的 `package.json.version`）：供 `install.sh` 在部署/升级时读取当前运行版本，无需鉴权。`install.sh` 据此在完成横幅打印「已升级 v旧 → v新 / 首次安装 v新 / 已运行 v新（未变化）」；应用未就绪或旧版 health 无 `version` 字段时省略版本行（向后兼容）。
- 搜索索引自愈：`searchArticles` 现在搜索前先检测是否有 `searchText` 为 NULL 的已发布文章，有则现算（`buildSearchText`，纯 regex 无 Shiki）并用 raw SQL 写库补齐，然后走正常列查询。搜索结果**不再依赖索引是否已预热**——索引只是缓存，缓存冷时在搜索路径上即时补齐（只发生一次，之后纯快路径）。0.5.0 升级后无需任何手动回填步骤即可搜索。
- 新增 `POST /api/admin/articles/backfill-search` 接口（仅 admin，记操作日志）：可选的「预热」操作，原地回填存量文章的 `contentHtml` / `searchText`（幂等，`?force=1` 全量重渲染、`?limit=N` 限量）。用 raw SQL 只写这两列、不触发 `@updatedAt`，故不改动文章更新时间。非必须——搜索现已自愈。

### Changed

- 文章渲染管线新增 `wrapFriendLinkGrid` 后处理步骤：将连续的 `<figure class="friend-link-card">` 自动包裹在 `<div class="friend-link-grid">` 容器中，供主题侧以 CSS Grid 实现自适应多列布局。
- 后台「主题」页设置读取统一走 `getThemeSettings`（与公开渲染同一条缓存路径），不再直接拼 `dbRow + schema 默认值`，消除 `settingsVersion` 未迁移前后台与前台显示不一致的窗口。
- `ThemesManager` 客户端 state 同步：活跃主题切换或 `themeSettings` prop 变化（如就地更新后服务端返回新值）时重建 `liveValues` / `themeSettingsState`，避免表单与 Callout CSS 显示旧主题/旧值。
- 保存主题设置时对「合并后的整体」跑一次 `validateThemeSettingsValues`，schema 收紧（如删除某 select 选项）时能及时发现库里残留旧值。
- 主题包导出显式排除磁盘上可能残留的 `theme-settings.json`，避免陈旧快照被打进发布包；`includeSettings=true` 时改用新鲜快照。
- 导入失败回滚区分 `install`/`update`：`install` 模式设置应用失败仍删整包回滚；`update` 模式不删已更新的文件（避免丢掉旧版）。

### Fixed

- 修复 ZIP 导入不回填 `contentHtml` / `searchText` 的问题：导入路径 `createArticleInTransaction` 此前创建后只写 `contentPath`，导致导入的文章 `searchText` 为 NULL（基于该列 `ILIKE` 的搜索失效，搜不到）、`contentHtml` 为 NULL（文章页每请求实时 Shiki 渲染 ~800ms）。现与 `createArticle` / `updateArticle` 一致，导入即预渲染 HTML 并生成搜索文本。
- 修复 `createArticle` / `updateArticle` / 导入路径写 `contentHtml` 列时用错字段名（写成 `contentHtml`，实际模型字段为 `legacyContentHtml`，`@map("contentHtml")`）导致这些路径运行时 `PrismaClientValidationError` 500 的问题。此前因站点文章均经导入而非后台新建/编辑产生，该 bug 未被触发。
- 修复 ZIP 导入不保留 `article.json` 的 `updatedAt` 的问题：此前导入虽在 `create` 时传入了 `updatedAt`，但随后的 `contentPath` update 被 Prisma `@updatedAt` 自动覆盖为当前时间，导致导入的文章更新时间全部变成导入时刻。现在该 update 中显式回写 `updatedAt`，导入的文章保留原更新时间。
- 修复维护性回填会踩文章更新时间的问题：`backfillArticleSearchContent` 原用 `prisma.article.update` 写 `contentHtml` / `searchText`，被 `@updatedAt` 自动覆盖 `updatedAt` 为当前时刻，会毁掉导入时保留的 WP 修改时间。现改用 raw SQL `UPDATE "Article" SET "contentHtml"=..., "search_text"=... WHERE "id"=...`，只动这两列、不碰 `updated_at`。搜索路径的懒回填同样用 raw SQL。
- 修复更新主题需「先卸载再上传」、卸载又禁止删除活跃主题导致的 4 步流程与设置丢失问题。
- 修复前台分类/标签页 404 误报 500：`publicErrorResponse` 现识别 `ApiError.status`，404 统一走主题 `404.hbs`（回退内置静态 404），其他业务错误码透传其 status。此前 `/tags/<不存在>`、`/categories/<不存在>` 因 `classifyError` 仅判数据库错误、忽略 `ApiError.status` 而返回 500；文章详情路由靠手写兜底才正确，现已清理该重复兜底。
- 修复 GitHub 风格提示框 `[!IMPORTANT]` / `[!CAUTION]` 拿不到对应配色的问题：`remark-github-admonitions-to-directives` 默认把 `IMPORTANT` 映射成 `info`、`CAUTION` 映射成 `danger`（为对齐 Docusaurus 词汇表），而主题 `callout.css` 配的是 `.callout--important` / `.callout--caution`，导致这两种写法命不中配色、回退灰。现给插件传自定义 `mapping`，让 `IMPORTANT`→`important`、`CAUTION`→`caution`，与指令写法 `:::important` / `:::caution` 同名同样式（对齐 GitHub 5 种词汇表）。同时把 `CALLOUT_TYPES` 收敛为这 5 种（note/tip/important/warning/caution），移除 `info` / `success` / `danger`：`:::info` 等不再渲染成提示框（已确认无存量内容使用）。`:::callout{type=...}` 显式形式不受影响，仍可作自定义逃生口。

### Removed

- 移除主题「主页预览 / 文章预览」功能（`/theme-preview` 路由、后台卡片上的两个预览入口、`docs` 预览小节及相关说明）。预览页本是平台内置的简化 React 骨架，无法真实反映主题 Handlebars 模板与模板级自定义设置（如 cardinal 的 `showTopBar`、`heroWidth`、`sidebarPosition` 等），易误导上线判断；直接移除该功能，主题效果以真实前台为准。后台「主题」页每张主题卡按钮随之重排为单行：启用 / 更新 / 导出 / 卸载（默认主题仅启用）。

### Upgrade Notes

从 0.5.0 升级到本版本需要手动执行以下步骤：

1. **数据库迁移**：容器启动时自动执行 `prisma migrate deploy`，新增 `contentHtml` 和 `searchText` 列。

2. **搜索索引**：无需手动操作。0.5.0 之前导入的文章 `searchText` / `contentHtml` 为 NULL，升级后**首次搜索会自动现算并用 raw SQL 补齐 `searchText`**（不改动文章更新时间），之后纯快路径——搜索结果不依赖索引是否预热。
   - `searchText`：搜索硬依赖，但懒回填已保证 NULL 行也能搜到并即时补齐，无需任何手动步骤。
   - `contentHtml`：仅文章页渲染性能优化。NULL 时文章页回退实时 Shiki 渲染（功能正确，~800ms，ISR 5 分钟兜底），不影响搜索。
   - （可选）想避免首次搜索的一次性现算成本、或预热 `contentHtml` 省掉文章页首次渲染，可在后台已登录态调一次 `POST /api/admin/articles/backfill-search`（幂等、raw SQL 不踩 `updatedAt`），返回 `{ processed, skipped, errored, total }`。非必须。
   - 0.5.0 之后新建 / 编辑 / 导入的文章已在各自写入路径自动生成这两列，不会再产生 NULL。

3. **更新 cardinal 主题**：后台「主题」页使用「更新」按钮上传新主题包（见 Added 第一条）。

4. **缓存失效**：ISR 缓存 5 分钟，发布后最多等 5 分钟所有页面自动刷新。或手动触发：
   ```bash
   curl http://localhost:3000/
   ```
## [0.5.0] - 2026-09-06

### Added

- 后台「文章」列表支持分页浏览、每页条数选择（20/50/100，默认 20）。分页导航与每页选择器样式对齐访问记录页（`/admin/visits`：`min-w-8` 圆角 pill + 省略号 + `每页 [select] 条`），置于文章表格卡片底部。页码与每页条数均为 URL 驱动（`page` / `pageSize` 查询参数），与现有搜索、状态/分类/标签过滤、排序参数协同：翻页保留全部过滤态，搜索/排序/切页数时自动回到第 1 页。修复此前 76 篇文章只展示前 20 条、无法翻页的问题。
- 统计总览页「最近访问记录」由最新 10 条增至 20 条。
- 全站 404 分层化：前台未匹配路径与不存在的文章 slug 统一返回 404 页。主题可在 `templates/404.hbs` 提供自定义 404（套 `default` 布局，ctx 含 `page:'404'`、站点/主题/侧边栏基础数据、`robots: noindex` 的 seo）；未提供时回退到平台内置 404 静态页（与 500/503 错误页同款样式，带「返回首页 / 返回上一页」按钮）。后台 `/admin/**` 未匹配路径走独立 `admin/not-found.tsx`（在 admin layout 内、需登录，带「返回后台首页」）。`/api/**` 未匹配路径返回 JSON `{error:{code:"NOT_FOUND",...}}`（4xx 契约），避免被前台兏底抢占而返回 HTML。

### Changed

- 不存在的文章 slug 不再返回纯文本 `Article not found`，改为走统一的 404 渲染入口（主题 404.hbs 或平台内置 404 页）。
- 主题契约扩展：新增**可选**模板 `404.hbs` 与 `templateExists` 探测，向后兼容（主题不提供则跳过）。
- 修订发版与 push 约定（见 `AGENTS.md` 与根 `CHANGELOG.md` 发布流程段）：Themes 仓库不打任何 tag、常规改动仅本地提交、仅正式发版时 bump `theme.yaml` version + CHANGELOG 版本段后 push 触发 CI；Frame 仓库常规改动保持原子化提交 + 同步 CHANGELOG、默认本地，仅迭代版本号时 bump `package.json` version + CHANGELOG 版本段 + 打 `v*.*.*` tag 后 push 触发 CI。

## [0.4.0] - 2026-09-05

### Added

- 媒体库支持分页浏览、每页条数选择（20/50/100，默认 20）与关键字搜索（按文件名/存储路径模糊匹配，防抖 350ms）。分页导航与每页选择器样式对齐访问记录页（`/admin/visits`：`min-w-8` 圆角 pill + 省略号 + `每页 [select] 条`），并置于媒体库卡片右上角。媒体网格改为 `auto-fill, minmax(240px,1fr)` 响应式布局，按窗口宽度灵活呈现 3 列或 4 列。

### Fixed

- 修复媒体库仅展示最新 100 张、更早的媒体（如先单独上传、随后批量导入文章附图时最早的那张）在后台不可见但仍可经 URL 访问的问题。根因：媒体页服务端硬编码 `page:1, pageSize:100` 并丢弃分页元信息，按 `createdAt desc` 截断后第 101 条以后的记录无法操作。现改为读取 `page/pageSize/q` 查询参数并完整分页，所有媒体均可翻页到达并删除；删除/上传后按当前页刷新或回到第 1 页，删尽当前末页时自动回退一页。
- 修复 `install.sh` 升级时只判断本地 `docker-compose.yml` 是否存在、从不与仓库最新版同步的问题。这会导致新版本引入的卷/服务（如 `seanblog_uploads`）不生效——镜像已是新版但 compose 仍是旧版，表现为数据不持久或功能异常。现改为始终拉取最新版比对：本地过期则备份（`docker-compose.yml.bak.<时间戳>`）后更新，相同则跳过，离线时回退本地版本。README「升级」章节同步补充警示：不要只用 `docker compose pull && up -d` 升级。

## [0.3.0] - 2026-09-04

### Fixed

- 修复后台「主题」页在客户端切换活跃主题后（如导入主题包后点击「启用」、或在多主题间切换），新主题中依赖默认值即勾选的级联设置项（典型如 Cardinal 的「侧边栏内容」默认含「个人简介」时，其下的头像/签名/自定义 HTML 等项）不显示、需刷新或重新勾选才出现的问题。根因是驱动显隐的 `liveValues` 仅在组件首次挂载时按当时活跃主题构建，切换主题后 schema 已变但 `liveValues` 未按新主题重新构建，导致 `computeVisibility` 把默认就应勾选的项判为不可见。现改为在活跃主题 slug 变化时重新由 schema 默认值 + 当前 `themeSettings` 构建 `liveValues`。
- 修复媒体库上传图片后前台无法查看（`/uploads/...` 返回 404）的问题。根因：上传文件写入 `public/uploads/`，而 Next.js 生产模式（standalone）仅在服务器启动时把 `public/` 文件清单缓存一次，运行时新增的文件不在缓存中、不会被服务（dev 模式 dev server 每次读文件系统，故本地开发不可见）。同时修复上传媒体在重建容器时丢失的问题（原 `public/uploads` 无持久化卷）。

### Changed

- 媒体存储迁出 `public/`：上传内容改写入独立存储根 `storage/uploads/`（可由 `UPLOADS_DIR` 覆盖；容器内 `/app/storage/uploads`，挂命名卷 `seanblog_uploads` 持久化），由新增的 catch-all 路由 `src/app/uploads/[...path]/route.ts` 流式服务（Content-Type、Range、长缓存、路径越界保护）。URL 前缀 `/uploads/` 不变；`Media.key` 规范化为相对存储根的相对路径（`media/{category}/{filename}`、`article-imports/{slug}/{filename}`），服务端按 URL 路径读取、不依赖 DB 查询。集中存储逻辑于 `src/lib/media/storage.ts`，为未来对象存储（S3/R2/MinIO）留接缝。文章导入附件同步迁入 `storage/uploads/article-imports/`。
- 新增一次性迁移脚本 `scripts/migrate-uploads-to-storage.mjs`（幂等、`--dry-run`），把历史 `public/uploads/*` 搬到 `storage/uploads/*` 并规范化 `Media.key`。

### 升级注意

升级到本版本后，需在服务器运行迁移脚本：

```bash
docker compose exec app node scripts/migrate-uploads-to-storage.mjs --dry-run   # 预览
docker compose exec app node scripts/migrate-uploads-to-storage.mjs             # 执行
```

## [0.2.1] - 2026-09-03

### Fixed

- 修复主题资源（`{{asset}}` 引用的 `assets/js/main.js` 等）在经 CDN/WAF 二次编码 URL 后返回 500 `INTERNAL_SERVER_ERROR` 的问题。根因是 `asset` helper 对路径做了 `encodeURIComponent`，`/` 被预编码成 `%2F`，再被中间层二次编码成 `%252F`，服务端解码一次后仍残留 `%2F` 导致文件命中失败。改为不再预编码斜杠，并在资源路由对查询串做防御性解码；缺失资源现返回 404 而非 500。

## [0.2.0] - 2026-09-03

### Added

- 部署支持通过 `APP_PORT` 环境变量自定义对外端口（默认 3000，仅改宿主机映射，容器内固定 3000）；`install.sh` 与 `docker-compose.yml` 均已支持。
- 后台设置页（站点信息 / 访问统计 / 页脚）保存通知统一为 toast 弹窗，替代底部红字提示。
- 页脚自定义 HTML（`publicFooterText`）与 RSS 显隐（`publicFooterShowRss`）接入 `seanblog-default` 主题 footer partial；容器为空样式，只继承字体颜色/大小，直接子元素 `margin` 清零，间距由内联 `style` 控制（`seanblog-default` 主题版本 2.1.0）。

### Changed

- CSRF 同源守卫（`requireSameOriginRequest`）在 `Origin` 未命中允许集合时回退检查 `sec-fetch-site`，修复反向代理/CDN 终结 TLS、`siteUrl` 缓存未预热等场景下合法后台请求被误判为跨站而 403 的问题；跨站 CSRF（`sec-fetch-site: cross-site`）仍被拦截。

### Removed

- 废弃的页头站点设置（`publicHeaderTitle`、`publicHeaderShowHome/ShowCategories/ShowTags/ShowSearch`）；页头导航/搜索/主题切换完全归主题 `theme.config.*` 控制。

## [0.1.0] - 2026-09-02

首个完整版本：一个面向长期使用的个人博客 CMS，用于替代 WordPress，基于 Next.js 单体全栈架构。

### Added

**内容与渲染**

- 文章管理：Markdown 文件存储，支持草稿 / 发布 / 归档 / 定时发布 / 置顶 / 修订历史 / ZIP 导入导出；区分文章与页面，页面不进首页列表
- Markdown 渲染管线：unified + remark/rehype + Shiki 代码高亮 + KaTeX 数学公式 + 标题自动锚点
- 分类与标签：slug 唯一性校验、批量操作
- 评论系统：嵌套回复、人工审核、黑名单规则、按文章关闭 / 只读

**后台管理**

- 媒体库：任意类型文件上传，按 MIME 分类存储，支持多选 / 粘贴 / 拖拽上传
- 后台概览仪表盘：统计卡片、文章热度、最近评论、趋势图
- 操作日志：记录浏览器指纹 / 硬件特征，保留期可配置，支持 CSV 导出

**主题系统**

- 基于 Handlebars 模板引擎 + 平台 `data-*` 渐进增强的前台主题框架
- 运行时上传与启用主题、版本化设置 schema（支持 select / range / textarea / list、条件显隐、1–2 层分组混用）、实时预览、设置快照导入导出与跨版本迁移
- 默认主题 `seanblog-default` 随镜像发布并种子到命名卷；`Cardinal` 主题设置兼容迁移

**访问分析**

- 访客与访问记录采集、每日物化统计、GeoIP 解析、GPU / 硬件特征规范化清洗后入库
- CSV 导出、交互式趋势图、访客维度下钻

**SEO**

- `seo_head` 注入 title / OpenGraph / canonical / JSON-LD
- `sitemap.xml`、`robots.txt`、`/rss.xml` 动态生成，站点 URL 来自后台设置运行时读取

**认证**

- Auth.js v5 Credentials Provider + JWT 会话，单管理员模式

**部署**

- Docker 多阶段构建：Next.js standalone 输出 + Postgres 16 + 一次性密钥初始化服务
- `docker-compose.yml` 编排：密钥生成、数据库健康检查、启动脚本自动 `migrate deploy` / 初始化管理员 / 初始化内容
- 单一 compose 文件同时声明 `image` 与 `build`：部署机只需下载 `docker-compose.yml` 即可拉镜像部署，加 `--build` 可从源码构建，无需维护两份文件
- `install.sh` 一键安装/升级脚本：自动检查依赖、下载 compose、拉镜像启动、等待就绪，并把首次管理员密码直接打印到终端
- GitHub Action：打 `v*.*.*` 标签自动构建多架构（amd64 / arm64）镜像推送 GHCR，并用本文件对应版本段落创建 GitHub Release
- 站点 URL 改为后台「站点信息」设置项运行时读取（带 30s 短缓存），镜像与站点域名解耦，无需重建即可改域名

**工程基线**

- TypeScript strict、Prisma 7、Tailwind CSS v4、Next.js 16 App Router（Turbopack）

### Security

- 内容安全策略（CSP）：放行 Google Fonts / cdnjs，其余默认收紧
- Handlebars 恢复默认 HTML 转义，修复评论存储型 XSS
- 主题 `cssVariable` 设置值在输出层转义，防 CSS 注入
- admin API same-origin 请求校验（Origin / Sec-Fetch-Site），防 CSRF
- 会话版本号吊销机制 + JWT `maxAge` 收紧到 7 天

### Added

- 新增 `:::github-repo` 与 `:::friend-link` 卡片 directive：
  - `:::github-repo{author="..." project="..." size="full|mini"}`：服务端拉取 GitHub API（进程内缓存 1h，可选 `GITHUB_TOKEN` 提速率），产出仓库名/描述/语言色点/stars/forks 卡片；失败降级为仅链接。`size="mini"` 为紧凑一行变体。
  - `:::friend-link{name="..." url="..." avatar="..." desc="..."}`：静态友链卡，多个连续自动排成网格；avatar 缺省回退首字母圆圈。
  - 平台 directive 产出 HTML，主题提供样式（已同步 seanblog-default + cardinal）；rehype-sanitize 放行 `a[target][rel]`、`img[alt]`、`figure`、`i` 等。
