# SEO 与内容系统设计

## 1. 概述

SEO 是个人博客的核心能力之一。本系统在设计上保证：

- 所有公开内容对搜索引擎可发现、可索引
- metadata / Open Graph / JSON-LD 在路由层级自动生成
- URL 结构稳定、语义化、可预测
- 渲染策略为搜索引擎优化（SSR / ISR / SSG），不为客户端渲染

## 2. Markdown 内容工作流

### 2.1 编辑与存储

- 后台文章编辑器使用 Markdown，提供编辑 / 预览 / 分栏三种模式
- 编辑器为 Client Component，实时预览通过后台预览接口复用正式 Markdown 编译与清洗逻辑，并注入当前主题 CSS（`buildThemeCssBundle`），确保预览效果与前台一致
- 编辑器会将未保存内容自动保存到浏览器本地草稿，并在离开页面时提示确认
- 保存时 Markdown 原文写入 `content/articles/{articleId}/index.md`
- PostgreSQL 仅保存文章元数据与相对 `contentPath`，不再将正文作为权威内容源存储
- 后台文章列表的导入/导出使用 `.zip` 文章包：单篇文章导出为 `{slug}.zip`，多篇文章导出为 `articles.zip`；每篇文章包含 `article.json` 元数据、`article.md` 正文，以及可选的 `image/cover.*` 与 `image/article/*` 本地媒体资源
- 导入 ZIP 时服务端会校验路径穿越、条目数量、文件大小、重复 slug、缺失 `article.json` / `article.md`、本地媒体引用缺失和非法媒体类型；导入成功前不会写入数据库记录
- 导出 ZIP 时会将本地上传的封面和正文图片复制到文章包，并把正文中的本地图片路径改写为 `image/article/...`；外链图片保持原 URL

### 2.2 Markdown 编译 Pipeline

服务端编译使用 `unified` + `remark` + `rehype` 工具链：

- `remark-parse`：解析 Markdown
- `remark-gfm`：支持 GFM 语法（表格、任务列表、删除线等）
- `@shikijs/rehype`（Shiki）：代码块语法高亮，双主题 `github-light`/`github-dark`，支持 Shiki 全部内置语言；暗色通过 `--shiki-dark` CSS 变量在 `[data-theme="dark"]` 下切换；语言标签由 transformer 在 `<pre>` 上写入 `language-<lang>` 类与 `data-language` 属性供主题渲染
- `remark-math` + `rehype-katex`：数学公式渲染，支持 `$...$`（行内）和 `$$...$$`（块级）LaTeX 语法；KaTeX CSS 由框架内置注入
- 编译结果按详情请求即时生成，可由缓存层缓存
- 文章详情页由 `(public)` 路由组的 Route Handler 调用 `ThemeRenderService.render('post', ctx)` 渲染 Handlebars 主题模板输出整页 HTML；SEO 头部（title / meta / OG / canonical / JSON-LD）由 `{{{seo_head}}}` helper 注入到 `default.hbs` 的 `<head>`，不再使用 Next.js `generateMetadata`（详见 `theme-framework.md`）

### 2.3 文章状态流转

```
DRAFT → PUBLISHED → ARCHIVED
           ↑            │
           └────────────┘ (可以重新发布)
```

- **DRAFT**：仅管理员后台可见，不出现在任何公开页面
- **PUBLISHED**：公开可访问，出现在文章列表、分类、标签、搜索、sitemap 中；如果 `publishedAt` 是未来时间则到点后才公开
- **ARCHIVED**：URL 保留可访问，但不出现在文章列表和 sitemap 中

### 2.4 Slug 策略

- slug 从文章标题自动生成（中文标题会先做轻量拼音转换，再规范化为 `a-z0-9-`）
- 支持手动编辑
- 唯一性校验：创建/更新文章时检查是否与其他文章 slug 冲突
- 格式建议：`/articles/hello-world` — 语义化路径，不含日期，不给未来迁移造成负担
- 301 重定向不单独建表：在后台「设置 → URL 跳转」配置旧路径 → 新地址（站点设置 `redirectRules`），由 `src/proxy.ts` 在请求进入路由前匹配并返回 301（详见 `admin-and-auth.md` 6.3）

### 主动推送

文章发布 / 更新后平台自动推送给已启用的引擎（设置页「搜索引擎收录」）：IndexNow（Bing / Yandex / Naver 等，key 文件由 `/indexnow/<key>.txt` 提供）与百度普通收录 API；可在设置页手动补推首页与最近 20 篇文章。其余引擎依赖 sitemap。

### 结构化数据与社交卡片

- 文章页 JSON-LD `Article`：headline / description / image / datePublished / dateModified / inLanguage / mainEntityOfPage / author / publisher（含 logo）/ articleSection / keywords；首页输出 `WebSite`。
- Open Graph：文章页含 `og:type=article`、`og:url`、`og:site_name`、`og:image`（有头图时）及 `article:*`；全站由 og 派生输出 `twitter:card`（有图 `summary_large_image`，否则 `summary`）与 `twitter:title / description / image`。
- 正文图片自动 `loading="lazy"`，`target="_blank"` 链接自动补 `rel="noopener noreferrer"`（渲染时处理，存库 `contentHtml` 需重渲染生效）。

## 3. Metadata 策略

### 3.1 每页面 metadata 生成

公开页面由 Route Handler 经主题渲染服务输出整页 HTML，页面级 metadata 由 `{{{seo_head}}}` Handlebars helper 注入到 `default.hbs` 的 `<head>`，等价于 `generateMetadata` 的能力。上下文由 `src/lib/theme/template-context.ts` 构建：

**文章详情页**：

- `title`：填写了 `metaTitle` 时原样输出；否则按站点设置 `titleTemplate`（后台「设置 → 站点信息」，默认 `{title} | {site}`）生成，占位符 `{title}` 为文章标题、`{category}` 为文章所属分类名（无分类时为空）、`{site}` 为站点名称。为空的占位符会连同相邻分隔符一起移除。实现见 `src/lib/seo-title.ts`
- `description`：`metaDescription || excerpt || 正文前 160 字`
- `openGraph`：`og:title`, `og:description`, `og:image`（封面图）, `og:type=article`；`og:title` 始终为文章裸标题，不走模板
- `alternates.canonical`：文章的绝对 URL

**分类页/标签页**：

- `title`：同一模板，`{title}` 与 `{category}` 均为分类/标签名称（默认输出 `名称 | 站点名称`）；第 2 页起追加 `| 第 N 页`
- `description`：分类描述（或标签文章数摘要）

**分类总页 / 标签总页**：

- `title`：`{title}` 为「分类」/「标签」（默认输出 `分类 | 站点名称`）；第 2 页起追加 `| 第 N 页`

**搜索页**：

- `title`：`{title}` 为「搜索：关键词」；第 2 页起追加 `| 第 N 页`

**首页**：

- `title`：`siteName`（不走模板）
- `description`：站点描述

### 3.2 全局 metadata fallback

在根 `layout.tsx` 中设置全局默认 metadata：

```typescript
export const metadata: Metadata = {
  title: {
    default: siteName,
    template: `%s | ${siteName}`,
  },
  description: siteDescription,
  // ...
}
```

### 3.3 Robots meta

公开可索引页面：

```typescript
robots: {
  index: true,
  follow: true,
  googleBot: {
    index: true,
    follow: true,
  },
}
```

后台 `/admin/*` 路径在 middleware 或根 layout 中添加 `X-Robots-Tag: noindex, nofollow` 头。

### 3.4 站点图标（favicon）

由 `src/lib/favicon.ts` 统一处理，前台经 `{{{seo_head}}}` 注入 `<head>`：

- 后台「站点信息 → 站点图标」`siteIcon` 填**站内** `/uploads/...` 图片时，保存接口（`src/app/api/admin/settings/route.ts`）自动用 sharp 生成三档图标写入 `storage/favicons/`（固定文件名，覆盖写入）：`favicon.ico`（48×48，PNG 内嵌 ICO）、`favicon-96x96.png`、`favicon-192x192.png`。缩放为等比 `contain` + 透明补边，不裁剪
- 源文件大小 + 修改时间记为版本，存于站点设置 `faviconVersion`，派生图标 URL 带上 `?v=版本`，换图后缓存自动刷新；派生失败或非站内图片时版本清空，前台回退为直接输出原图
- 派生文件由 `src/app/favicons/[name]/route.ts` 提供（白名单文件名、一年期 immutable 缓存）；根路径 `/favicon.ico` 始终由 `public/` 默认图标提供，供不解析 `<link>` 的爬虫兜底
- `siteIcon` 为空时输出 `public/` 默认三件套（`/favicon.ico`、`/favicon-96x96.png`、`/favicon-192x192.png`）
- 尺寸遵循 Google 要求：正方形、边长为 48 的倍数；主题模板不应再单独输出 `<link rel="icon">`，避免重复

## 4. Sitemap

通过 Next.js App Router 的 `sitemap.ts` 文件约定动态生成：

```typescript
// app/sitemap.ts
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const articles = await articleService.getAllPublished()
  const categories = await categoryService.getAll()
  const tags = await tagService.getAll()

  return [
    { url: baseUrl, lastModified: new Date(), changeFrequency: 'daily', priority: 1 },
    // 文章
    ...articles.map(a => ({
      url: `${baseUrl}/articles/${a.slug}`,
      lastModified: a.updatedAt,
      changeFrequency: 'weekly' as const,
      priority: 0.8,
    })),
    // 分类
    ...categories.map(c => ({
      url: `${baseUrl}/categories/${c.slug}`,
      changeFrequency: 'weekly' as const,
      priority: 0.5,
    })),
    // 标签
    ...tags.map(t => ({
      url: `${baseUrl}/tags/${t.slug}`,
      changeFrequency: 'weekly' as const,
      priority: 0.5,
    })),
  ]
}
```

## 5. Robots.txt

通过 `robots.ts` 文件约定生成：

```typescript
// app/robots.ts
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: '/admin/',
    },
    sitemap: `${baseUrl}/sitemap.xml`,
  }
}
```

## 6. 结构化数据（JSON-LD）

文章详情页输出 `BlogPosting` schema：

- 通过 `<script type="application/ld+json">` 注入
- 包含：`headline`, `description`, `datePublished`, `dateModified`, `author`, `image`, `url`
- 后续可扩展面包屑的 `BreadcrumbList` schema

## 7. RSS Feed

在 Phase 2 通过 Route Handler 或文件约定生成：

- `/rss.xml`（或 `/feed.xml`）
- 包含文章标题、摘要、发布日期、作者、链接
- 按发布时间倒序排列最近 N 篇文章
- 由 Route Handler 动态生成，每次请求即时构建

## 8. 渲染策略

不同页面采用不同的渲染策略以平衡性能和内容新鲜度：

| 页面类型 | 策略 | 缓存 | 说明 |
|----------|------|------|------|
| 首页（文章列表） | 动态渲染（Route Handler + 主题模板） | 按主题 / slug tag（`unstable_cache`） | 公开查询实时过滤未来发布时间的文章；置顶与排序在 service 层完成 |
| 文章详情页 | 动态渲染（Route Handler + 主题模板） | 按主题 + slug tag | 正文即时渲染 Markdown；预览接口复用同一渲染管线与主题 CSS |
| 分类归档页 | 动态渲染 | 按主题 tag | 同上 |
| 标签归档页 | 动态渲染 | 按主题 tag | 同上 |
| 搜索结果页 | 动态渲染 | 不缓存 | 空格 / `+` 拆分多关键词，`OR`（命中任一即返回），`publishedAt desc` 排序；`searchText` 列为 NULL 的行搜索时懒回填补齐，结果不依赖索引预热；标题 / 摘要高亮 |
| sitemap.xml | 动态生成（`export const dynamic = 'force-dynamic'`） | 按请求 | `sitemap.ts` 每请求查询已发布文章 / 分类 / 标签 |
| robots.txt | 静态约定 | - | `robots.ts` 生成 |
| rss.xml | 动态生成 | 按请求 | 已发布文章倒序 |

## 9. 图片与 SEO

- 封面图建议使用 WebP / AVIF 格式，通过 Next.js `next/image` 组件优化
- 文章内图片使用 alt 文本（Markdown 中 `![alt text](url)`）
- 图片使用延迟加载（`loading="lazy"`）
- 封面图尺寸建议 1200×630（适配 Open Graph）

## 10. 前端语义化

博客前台页面使用语义化 HTML 标签：

- `<article>`：文章卡片和详情
- `<section>`：页面内容区块
- `<nav>`：导航和分页
- `<time>`：发布时间
- `<header>` / `<footer>`：页面头部和底部
- `<main>`：主内容区

## 11. SEO 检查清单

MVP 完成时应确认以下 SEO 要点均覆盖：

- [x] 首页、文章页、分类页、标签页有独立 `title` 和 `description`（由 `seo_head` helper 注入）
- [x] 文章页有 `og:title`, `og:description`, `og:image`, `og:type=article`
- [x] 文章页有 `canonical` URL
- [x] 文章页有 `BlogPosting` JSON-LD
- [x] `sitemap.xml` 包含所有已发布文章、分类、标签
- [x] `robots.txt` 禁止 `/admin`，指向 sitemap
- [x] 后台 `/admin` 路径返回 `X-Robots-Tag: noindex`（由 `src/proxy.ts` 设置）
- [x] 前端使用语义化 HTML 标签（主题模板输出）
- [x] 图片有 alt 文本（Markdown `![alt](url)`）
- [x] 页面在禁用 JS 的情况下仍可读取主要内容（服务端渲染整页 HTML，平台增强脚本渐进增强）
