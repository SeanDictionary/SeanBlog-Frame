# AGENTS.md

## 当前阶段

当前项目处于开发阶段，前期项目研判和框架的初步开发已经实现，相关 doc 文档已完成。

由于产品未实际上线，开发中涉及到对结构的修改和调整时，不需要考虑前向兼容性问题，可以直接进行修改和调整，以及必要的破坏性修改，如果该修改确实为最佳实现。**但「破坏性修改」有边界，见 [破坏性修改的边界](#破坏性修改的边界)。**

开发、修改、新增过程中，需要对涉及到的所有文档进行及时更新，保持文档的准确性和完整性。**文档更新是提交的硬性要求，见 [文档与变更记录](#文档与变更记录)。**

开发阶段可以按需创建测试数据，因为测试环境和生产环境是分离的，测试数据不会影响生产环境的数据，不需要清理测试数据，测试数据可以长期保留。

## 双仓库工作流（Frame × Themes）

本项目跨两个 git 仓库，必须理解二者关系，否则极易在错误仓库提交或漏改。

- **Frame 仓库**（`D:/Github/SeanBlog-Frame`，`origin: SeanDictionary/SeanBlog-Frame`）：测试环境，`npm run dev` → `http://localhost:3000`。
  - `themes/*` 被 `.gitignore` 忽略（`/themes/*`，仅 `!/themes/seanblog-default` 例外），是**本地测试副本**，**不入库**。改主题文件后直接被 dev server 读取生效，用于实时验证。
  - Frame 仅提交**平台侧**改动：`src/`、`public/`（含 `public/enhance.js`、`public/analytics.js` 等平台脚本）、`docs/`、`prisma/`、`scripts/`、根 `CHANGELOG.md` 等。
- **Themes 仓库**（`D:/Github/SeanBlog-Themes`，`origin: SeanDictionary/SeanBlog-Themes`）：主题源码，**唯一提交源**。
  - 每个主题一个目录（如 `cardinal/`），含 `theme.yaml`、`assets/`、`partials/`、`templates/`、`CHANGELOG.md`、`README.md`。
- **同步规则**：任何主题改动必须**同步修改两个仓库**——Frame 的 `themes/<theme>/*`（测试）与 Themes 的 `<theme>/*`（提交）。两边的文件内容必须一致（行尾差异 CRLF/LF 由各仓库既有约定处理，不影响内容）。
- **提交规则**：主题改动只提交到 **Themes**；平台侧改动只提交到 **Frame**。不要把 `themes/*` 的改动提交进 Frame，也不要在 Themes 提交平台脚本。

### 平台-主题契约（data-\* / helpers / ctx）

`public/enhance.js`、`public/analytics.js` 与主题的 `data-sb-*` 属性、Handlebars helpers、ctx 字段、`theme.yaml` 的 `settingsSchema` 字段共同构成**平台-主题契约**。

- 改平台脚本时，必须保证**旧主题（至少 `seanblog-default`）不挂**：新增行为只接线存在的元素，缺失即跳过（向后兼容）；或同步更新默认主题的 markup。
- 改主题 markup 引入新 `data-sb-*` 槽位时，需在对应平台脚本接线，并说明哪些是必需、哪些可选。
- 改 helper 签名 / ctx 字段 / `settingsSchema` 字段语义时，属于契约破坏，见 [破坏性修改的边界](#破坏性修改的边界)。

## 文档与变更记录

「及时更新文档」具体化为以下硬性要求：

- **每次提交若涉及行为 / 结构 / 配置 / 接口 / 设置项变更，必须同步更新对应 CHANGELOG**，无变更则可跳过：
  - Frame 改动 → 根 `CHANGELOG.md` 的 `## [Unreleased]` 段（按 Keep a Changelog 的 Added/Changed/Fixed/Removed 分类）。
  - 主题改动 → `SeanBlog-Themes/<theme>/CHANGELOG.md` 的 `## [Unreleased]`（发版时再移至 `## [版本号]`）。
- **其他文档随变更同步**：`README.md`、`docs/` 下架构文档（`theme-framework.md`、`theme-development.md`、`data-model.md` 等）、`theme.yaml` 的 `settingsSchema` 说明、`settingsVersion` 等。新增/重命名字段必须同步文档。
- **接口变更**：新增或修改 `/api/**` 路由后，运行 `node scripts/build-openapi.mjs` 重新生成 `docs/openapi.json`（新接口需在脚本中登记），与代码同一次提交。
- **代码检查**：提交前 `npm run typecheck` 与 `npm run lint` 均应通过（`react-hooks/set-state-in-effect` 等少量规则目前为警告）。
- **版本迭代**：
  - 主题发版（仅 Themes 仓库）：bump `theme.yaml` 的 `version`（语义化版本）→ 把 `## [Unreleased]` 移至新的 `## [版本号]` 段 → 提交 → push 触发 CI。**Themes 仓库不打任何 tag**（仓库托管多个主题，仓库级 tag 会歧义）；常规主题改动仅本地提交，不到正式发版不 push。
  - Frame 发版：`npm run typecheck && npm run lint` → `node scripts/build-openapi.mjs`（接口有变更时）→ 把 `## [Unreleased]` 移至新的 `## [版本号]` 段 → bump `package.json` 的 `version` → 打 `v*.*.*` tag → push 触发 CI（CI 从 CHANGELOG 提取对应版本段作 GitHub Release 正文）。常规 Frame 改动保持原子化提交 + 同步 CHANGELOG，默认本地，不到发版不 push。
- 不要把 CHANGELOG 当事后补丁：提交信息与 CHANGELOG 条目应在同一次提交中一起出现。

## 验证要求

- **UI / 交互 / 样式 / 布局改动，必须在 `localhost:3000` 用浏览器实际验证**，不能仅靠代码审阅。可用 `chrome-devtools`、`playwright` mcp 工具。
- 涉及可视属性（间距、尺寸、弹窗定位、对齐）时，**用 `evaluate` 取实测数值**（坐标、宽高、计算样式）佐证，不只靠截图或主观判断；模型无法看图时实测数值是唯一可靠证据。
- 修复类改动：先复现（记录坏状态的实测值）→ 改 → 再测（记录好状态的实测值），两相对照写入汇报。
- 涉及数据/导入/导出时，用 admin API 或 `prisma` 实测数量/状态确认，不要只看「没报错」。

## 破坏性修改的边界

开发阶段允许破坏性修改，但**边界如下**：

- **可破坏（框架内部）**：Prisma schema、内部 service、内部 API、admin UI 组件、构建配置、`docs/` 架构文档。直接改，不需前向兼容。
- **尽量稳定（公开契约）**：平台-主题契约（`data-sb-*` 属性名、helper 名与签名、ctx 字段、`theme.yaml` `settingsSchema` 字段语义）。必须破坏时：
  1. 同步更新 `seanblog-default` 主题；
  2. 同步更新所有受影响主题（cardinal 等）；
  3. 同步更新 `docs/theme-development.md` 等契约文档；
  4. 在 CHANGELOG 中显式标注为破坏性变更（`Changed`/`Removed`）。
- **站点数据**：迁移、删表、改字段类型等会影响存量数据的操作，即便在开发阶段也需在执行前确认（参见全局 AGENTS 的敏感命令要求）。

## 开发约束

- 保持代码的简洁性，避免过度设计和复杂化
- 遵循最佳实践和设计模式，确保代码的可读性和可扩展性
- 避免重复代码，提取公共逻辑和组件
- 涉及到 ui/ux 设计部分，请遵循现代设计原则，确保界面美观、易用。可以使用 `ui-ux-pro-max`, `web-design-guidelines`, `frontend-design`, `vercel-react-view-transitions` 等相关 skill，并且搭配 `chrome-devtools`, `playwright` 这两个浏览器自动化 mcp 工具

## 组件复用约束（后台 UI）

后台界面已经抽出一套公共组件，**开发新功能或修改现有页面时必须优先复用，禁止再手写同类组件或复制样式字符串**。新增可复用组件前先确认 `src/components/ui/` 与 `src/components/common/` 中是否已有。

| 需求 | 必须使用 | 禁止 |
|---|---|---|
| 弹窗 | `Dialog`（`@/components/ui/dialog`）：遮罩、Esc、焦点；默认三段式（标题栏 / 正文 / 页脚）用于表单与详情，`layout="compact"`（标题 + 说明 + 右下角按钮）用于确认框等短提示；内容需铺满正文时传 `bodyClassName` | 手写 `fixed inset-0` 弹窗 |
| 确认框 | `ConfirmDialog` 组件或 `useConfirm()`（同一文件）；破坏性操作传 `danger`，重大操作传 `requireReconfirm` | `window.confirm` / `alert` / `prompt`（仅浏览器同步离开保护可用 `confirm`） |
| 按钮 | `Button`（`@/components/ui/button`）：`variant` dark / outline / danger / danger-outline，`size` xs / sm / md；`type="submit"` 需显式传入 | 手写 `<button className="rounded-md bg-neutral-950 …">` 之类的样式串 |
| 状态徽章 | `Badge` + `@/lib/status-labels` 中集中的文案 / 颜色映射 | 在各页面重复定义「待审核 / 已通过 …」映射 |
| 页面头部 | `AdminPageHeader`（`@/components/ui/page-header`） | 复制「小字路径 + h1」结构 |
| 筛选标签 | `FilterBar` / `FilterChip`（`@/components/ui/filter-bar`） | 复制 chip 链接样式 |
| 表格 | `TableFrame` / `Table` / `THead` / `Th` / `Td` / `TableEmpty`（`@/components/ui/table`）；分页用 `Pagination` | 新增手写 `<table>` 与分页按钮 |
| 开关 | `Switch`（`@/components/ui/switch`） | 原生 checkbox 充当开关 |
| 操作反馈 | `useAdminToast()`：成功 / 失败统一 toast | 行内 `role="status"` 文字作为唯一反馈 |
| 耗时 / 日期格式 | `@/lib/format`（`formatDurationMs` 等） | 组件内再写格式化函数 |
| 任务运行输出 | `TaskRunLog`（`@/components/admin/task-run-log`）：按 `src/lib/maintenance/output-format.ts` 的统一规范渲染，脚本输出用其中的行首标记（`==> ` 步骤、`!  ` 警告、`!! ` 错误） | 在页面里按任务类型分支渲染输出、给单个任务写专门的展示逻辑 |
| 任务完成提醒 | `watchTaskRun()` + `TaskRunCompletionNotifier`（`@/components/admin/task-run-watch`） | 在各页面各自轮询任务状态并弹提示 |
| Markdown 渲染 | 服务端 `markdownToHtml` + `.article-content` 容器 | 用 `<pre>` 直接显示 Markdown 原文 |
| 服务端固定查询外部资源（带 TTL 缓存） | `createTtlCache`（`@/lib/services/ttl-cache`）：按 key 缓存、可选缓存失败、支持强制刷新 | 各自用 Map / 变量手写 TTL 缓存 |
| 客户端“进入页面自动检查 + sessionStorage 保留上次结果” | `useUpdateCheck` / `requestUpdateCheck`（`@/components/admin/use-update-check`） | 在组件内手写 fetch + sessionStorage 读写 |

约定：
- 公共组件只放与业务无关的 UI；带业务逻辑的组合（如评论状态徽章）放 `src/components/admin/` 并引用公共组件。
- 需要新的公共组件时，先抽出至少两处重复实现再新增，并在 `docs/architecture.md`「后台 UI 组件」中登记。
- 公共组件的视觉规范以现有实现为准（中性色、`rounded-md`、`text-sm`）；不要在业务页面覆盖 `Button` 的核心配色。
- UI 改动后需在 `localhost:3000` 用浏览器实测弹窗的 Esc / 遮罩关闭与焦点、按钮禁用态、深色模式。

## 缓存目录（`.cache/`）

`.cache/` 是本仓库的**本地工作 / 暂存目录**，已在 `.gitignore` 中忽略（`/.cache/` 与历史遗留的 `/cache/`），**不入库**。以下约束适用于 agent 与人工操作。

- **用途定位**：仅存放**中间产物 / 支持材料**，例如：
  - 竞品 / 设计调研快照（截图、抓站报告）；
  - bug 复现截图、一次性诊断 / 探测脚本（`probe-*`、`repro-*`、`ssh_*` 等）；
  - 临时 HTML / log / 预览 markdown；
  - 导入数据暂存（如 `wp-import/` 这类大体积迁移素材）。
- **不存放项目资产**：凡需被 `src/` / `public/` / `docs/` / `scripts/` 等正式目录引用的代码、配置、文档，一律不放进 `.cache/`。`.cache/` 内的文件默认视为「无引用、可丢弃」，与全局 AGENTS 的「Cache Management」语义一致。
- **命名与组织**：按任务 / 来源建子目录（`.cache/<task>/...`），文件不散落根；不同任务的产物不混放同一子目录。导入数据等大体积项保持独立子目录（如 `.cache/wp-import/`）。
- **目录统一**：统一使用 `.cache/`，**不再使用根级 `cache/` 目录**（已清理合并到 `.cache/`）。新任务若需缓存目录，一律落到 `.cache/` 下。
- **生命周期**：
  - 中间产物可随时清理；任务完成后或定期清理已失去参考价值的调研 / 调试产物，避免目录膨胀。
  - 清理前评估每一项：确认无在用、无被正式目录引用（`grep -rn cache/ src docs scripts` 应为空）；**导入数据暂存（`wp-import/` 等）默认保留**，删除前需与用户确认。
  - 删除涉及大体积目录或不可重建的导入素材时，按敏感操作处理（先列清单、确认后执行）。
- **不作为项目变更**：`.cache/` 的增删不进 CHANGELOG、不进 git 提交，仅作为完成任务的支持材料。

## 提交规范

- 遵循 [Conventional Commits](https://www.conventionalcommits.org/)：`feat` / `fix` / `docs` / `refactor` / `chore` / `perf`，可带 scope，如 `feat(cardinal): …`、`fix(search): …`、`fix(install): …`。
- 提交信息首行简短，正文说明动机/根因/影响（参考仓库历史风格）。
- 一次提交一个完整意图，不要把无关改动混在一起；跨仓库相关改动分别提交到各自仓库。
- **默认 push 策略**：
  - **Themes 仓库**：常规改动仅本地提交、不 push；仅在正式发版（bump `theme.yaml` version + CHANGELOG 版本段，不打 tag）时 push 触发 CI。
  - **Frame 仓库**：常规改动保持原子化提交 + 同步 CHANGELOG，默认本地不 push；仅在迭代版本号时（bump `package.json` version + CHANGELOG 版本段 + 打 `v*.*.*` tag）push 触发 CI。

## 后台管理员

admin
_FOE2V6t07LvT6B1cTjlBIOuVQNiSBP7

如果密码不对可以使用脚本重新生成密码，同时需要告知用户，并更新上方密码
