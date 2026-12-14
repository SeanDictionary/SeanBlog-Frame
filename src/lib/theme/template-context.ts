/**
 * 模板上下文构建：把平台 service 数据映射为 Handlebars ctx。
 * 主题只消费此 ctx，不接触数据源。
 */

import type { Route } from 'next'

import { unstable_cache, revalidateTag } from 'next/cache'

import { COMMENT_FORM_SETTINGS_KEY, fromPrismaArticleCommentsMode, normalizeCommentFormSettings } from '@/lib/comment-settings'
import { countContentWordsFromHtml, estimateReadingMinutesFromHtml } from '@/lib/content/reading-time'
import { getPublicArticleBySlug, getPublicArticleNavigation, listPublicArticles, searchArticles } from '@/lib/services/article-service'
import { getPublicCategoryBySlug, listPublicCategories } from '@/lib/services/category-service'
import { listArticleCommentThread } from '@/lib/services/comment-service'
import { getSiteSettingsMapSafe } from '@/lib/services/setting-service'
import { getMergedSettings } from '@/lib/services/theme-settings-service'
import { getPublicTagBySlug, listPublicTags } from '@/lib/services/tag-service'
import { TITLE_TEMPLATE_SETTING_KEY, renderPageTitle, withPageNumber, type TitleVars } from '@/lib/seo-title'

export /** 把站内相对地址（/uploads/…）补成绝对地址，供 og:image / JSON-LD 使用。 */
function absoluteUrl(value: string, siteUrl: string) {
  return /^https?:\/\//i.test(value) ? value : `${siteUrl}${value.startsWith('/') ? '' : '/'}${value}`
}

type SiteCtx = {
  title: string
  description: string
  url: string
  locale: string
  logo?: string | null
  icon?: string | null
}

export type SeoCtx = {
  title: string
  description?: string
  canonical?: string
  robots?: string
  og?: Record<string, string>
  jsonld?: unknown
}

export type PaginationCtx = {
  page: number
  pageCount: number
  total: number
  prevUrl?: string
  nextUrl?: string
  pages: Array<{ page: number; url: string; active: boolean }>
}

export type SidebarArticle = {
  id: string
  title: string
  slug: string
  publishedAt: Date | null
}

export type SidebarTag = {
  id: string
  name: string
  slug: string
}

export type SidebarCategory = {
  id: string
  name: string
  slug: string
  count: number
}

export type SidebarData = {
  recentArticles: SidebarArticle[]
  tags: SidebarTag[]
  categories: SidebarCategory[]
}

const EMPTY_SIDEBAR: SidebarData = { recentArticles: [], tags: [], categories: [] }

const loadSidebarData = unstable_cache(
  async (): Promise<SidebarData> => {
    try {
      const [recentResult, tagsResult, categoriesResult] = await Promise.all([
        listPublicArticles({ page: 1, pageSize: 5, sort: 'publishedAt' }),
        listPublicTags({ page: 1, pageSize: 50 }),
        listPublicCategories({ page: 1, pageSize: 50 }),
      ])

      return {
        recentArticles: recentResult.items.map((a) => ({
          id: a.id,
          title: a.title,
          slug: a.slug,
          publishedAt: a.publishedAt,
        })),
        tags: tagsResult.items.map((t) => ({
          id: t.id,
          name: t.name,
          slug: t.slug,
        })),
        categories: categoriesResult.items.map((c) => ({
          id: c.id,
          name: c.name,
          slug: c.slug,
          count: c._count.articles,
        })),
      }
    } catch (error) {
      console.error('Failed to load sidebar data.', error)
      return EMPTY_SIDEBAR
    }
  },
  ['sidebar-data'],
  { tags: ['sidebar'], revalidate: 300 }, // 5 分钟缓存
)

const HEADING_PATTERN = /<h([2-4])([^>]*)>([\s\S]*?)<\/h\1>/gi

/** 生成标题锚点 id：优先用文本 slug，纯非 ASCII 文本回退为 toc-N */
function slugify(text: string): string {
  return text.toLowerCase().replace(/<[^>]*>/g, '').trim()
    .replace(/[^\w\s-]/g, '').replace(/\s+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '')
}

function getHeadings(html: string) {
  const headings: Array<{ id: string; text: string; level: number }> = []
  const used = new Map<string, number>()
  let fallbackIdx = 0
  const contentHtml = html.replace(HEADING_PATTERN, (m, lvl: string, attrs: string, inner: string) => {
    const text = inner.replace(/<[^>]*>/g, '').trim()
    if (!text) return m
    const existing = (attrs.match(/id=["']([^"']+)["']/i) || [])[1]
    let id = existing || slugify(text) || `toc-${fallbackIdx++}`
    // 去重：同名追加序号
    if (!existing) {
      const n = used.get(id) ?? 0
      used.set(id, n + 1)
      if (n > 0) id = `${id}-${n}`
    }
    headings.push({ id, text, level: Number(lvl) })
    // 若原标签缺 id，回填进去（否则前端无法跳转锚点）
    if (!existing) return `<h${lvl} id="${id}"${attrs}>${inner}</h${lvl}>`
    return m
  })
  return { contentHtml, headings }
}

function stripHtml(s: string) {
  return s.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim()
}

/** 按后台 titleTemplate 模板生成页面 <title>；列表页第 2 页起追加页码。 */
function pageTitle(base: { site: SiteCtx; settings: Record<string, unknown> }, vars: Omit<TitleVars, 'site'>, page = 1) {
  const title = renderPageTitle(base.settings[TITLE_TEMPLATE_SETTING_KEY], { ...vars, site: base.site.title })
  return withPageNumber(title, page)
}

function buildPagination(basePath: string, page: number, pageCount: number, total: number, params: Record<string, string | undefined> = {}): PaginationCtx {
  const pages: PaginationCtx['pages'] = []
  for (let p = 1; p <= pageCount; p++) {
    const sp = new URLSearchParams()
    for (const [k, v] of Object.entries(params)) if (v && k !== 'page') sp.set(k, v)
    if (p > 1) sp.set('page', String(p))
    const q = sp.toString()
    pages.push({ page: p, url: q ? `${basePath}?${q}` : basePath, active: p === page })
  }
  const pageUrl = (p: number) => {
    const sp = new URLSearchParams()
    for (const [k, v] of Object.entries(params)) if (v && k !== 'page') sp.set(k, v)
    if (p > 1) sp.set('page', String(p))
    const q = sp.toString()
    return q ? `${basePath}?${q}` : basePath
  }
  return {
    page,
    pageCount,
    total,
    prevUrl: page > 1 ? pageUrl(page - 1) : undefined,
    nextUrl: page < pageCount ? pageUrl(page + 1) : undefined,
    pages,
  }
}

async function baseCtx(): Promise<{ settings: Record<string, unknown>; site: SiteCtx; theme: { slug: string; config: Record<string, unknown> }; sidebarData: SidebarData }> {
  const [settings, sidebarData] = await Promise.all([
    getMergedSettings(),
    loadSidebarData(),
  ])
  const site: SiteCtx = {
    title: typeof settings.siteName === 'string' && settings.siteName.trim() ? settings.siteName : 'SeanBlog',
    description: typeof settings.siteDescription === 'string' ? settings.siteDescription : '',
    url: typeof settings.siteUrl === 'string' && settings.siteUrl.trim() ? settings.siteUrl.replace(/\/$/, '') : 'http://localhost:3000',
    locale: 'zh-CN',
    logo: typeof settings.siteLogo === 'string' ? settings.siteLogo : null,
    icon: typeof settings.siteIcon === 'string' && settings.siteIcon.trim() ? settings.siteIcon : null,
  }
  const themeSlug = typeof settings.activeTheme === 'string' && settings.activeTheme !== 'default' ? settings.activeTheme : 'seanblog-default'
  return { settings, site, theme: { slug: themeSlug, config: settings as Record<string, unknown> }, sidebarData }
}

// --- 各页面 ctx 构建 ---

export async function buildHomeCtx(searchParams: { page?: string; sort?: string }) {
  const base = await baseCtx()
  const page = parsePage(searchParams.page)
  const sort = (searchParams.sort ?? 'publishedAt') as any
  const result = await listPublicArticles({ page, pageSize: 12, sort, hidePages: true })
  const pinned = page === 1 && sort === 'publishedAt' ? result.items.filter((a: any) => a.isPinned) : []
  // posts 始终含全部文章（含置顶），由主题决定是否单独展示置顶区；
  // 关闭置顶区时置顶文章按顺序混入列表。
  const posts = result.items.map(normalizePost)

  return {
    ...base,
    page: 'home',
    posts,
    pinned: pinned.map(normalizePost),
    pagination: buildPagination('/', page, result.meta.pageCount, result.meta.total, { sort: sort !== 'publishedAt' ? sort : undefined }),
    sort,
    sortOptions: [
      { value: 'publishedAt', label: '发布时间', href: '/' },
      { value: 'updatedAt', label: '更新时间', href: '/?sort=updatedAt' },
      { value: 'viewCount', label: '浏览量', href: '/?sort=viewCount' },
      { value: 'commentCount', label: '评论数', href: '/?sort=commentCount' },
    ],
    seo: {
      title: base.site.title,
      description: base.site.description,
      canonical: `${base.site.url}/`,
      og: { 'og:type': 'website', 'og:title': base.site.title, 'og:description': base.site.description, 'og:url': `${base.site.url}/`, 'og:site_name': base.site.title },
      jsonld: {
        '@context': 'https://schema.org',
        '@type': 'WebSite',
        name: base.site.title,
        description: base.site.description || undefined,
        url: `${base.site.url}/`,
        inLanguage: 'zh-CN',
      },
    } as SeoCtx,
  }
}

export async function buildPostCtx(slug: string) {
  const base = await baseCtx()
  const article = await getPublicArticleBySlug(slug)
  const a = article as any
  const [navigation, comments, siteSettings] = await Promise.all([
    getPublicArticleNavigation(slug, base.theme.config.articleNavOrder === 'updatedAt' ? 'updatedAt' : 'publishedAt'),
    listArticleCommentThread(a.id).catch(() => []),
    getSiteSettingsMapSafe(),
  ])
  const { contentHtml, headings } = getHeadings(a.contentHtml)
  const readingMinutes = estimateReadingMinutesFromHtml(contentHtml)
  const wordCount = countContentWordsFromHtml(contentHtml)
  const commentsMode = fromPrismaArticleCommentsMode(a.commentsMode)
  const image = a.coverImage ? absoluteUrl(a.coverImage, base.site.url) : undefined

  return {
    ...base,
    page: 'post',
    post: {
      id: a.id,
      title: a.title,
      slug: a.slug,
      excerpt: a.excerpt,
      coverImage: a.coverImage,
      publishedAt: a.publishedAt,
      updatedAt: a.updatedAt,
      viewCount: a.viewCount,
      category: a.category,
      tags: (a.tags ?? []).map((t: any) => ({ id: t.id ?? t.tag?.id, name: t.name ?? t.tag?.name, slug: t.slug ?? t.tag?.slug, description: t.description ?? t.tag?.description })),
      readingMinutes,
      wordCount,
    },
    content: contentHtml,
    toc: headings,
    navigation,
    comments,
    commentsMode,
    commentForm: normalizeCommentFormSettings(siteSettings[COMMENT_FORM_SETTINGS_KEY]),
    seo: {
      // 文章填了 SEO 标题（metaTitle）时原样输出，不走模板
      title: a.metaTitle || pageTitle(base, { title: a.title, category: a.category?.name }),
      description: a.metaDescription || stripHtml(a.excerpt || contentHtml).slice(0, 160),
      canonical: `${base.site.url}/articles/${a.slug}`,
      og: {
        'og:type': 'article',
        'og:title': a.metaTitle || a.title,
        'og:description': a.metaDescription || stripHtml(a.excerpt || contentHtml).slice(0, 160),
        'og:url': `${base.site.url}/articles/${a.slug}`,
        'og:site_name': base.site.title,
        ...(image ? { 'og:image': image } : {}),
        'article:published_time': a.publishedAt?.toISOString() ?? '',
        'article:modified_time': a.updatedAt?.toISOString() ?? '',
        ...(a.category ? { 'article:section': a.category.name } : {}),
        ...(a.tags?.[0] ? { 'article:tag': a.tags.map((t: any) => t.name).filter(Boolean).join(', ') } : {}),
      },
      jsonld: {
        '@context': 'https://schema.org',
        '@type': 'Article',
        headline: a.title,
        description: a.metaDescription || stripHtml(a.excerpt || contentHtml).slice(0, 160),
        image: image ? [image] : undefined,
        datePublished: a.publishedAt?.toISOString(),
        dateModified: a.updatedAt?.toISOString(),
        inLanguage: 'zh-CN',
        mainEntityOfPage: { '@type': 'WebPage', '@id': `${base.site.url}/articles/${a.slug}` },
        author: { '@type': 'Person', name: base.site.title, url: `${base.site.url}/` },
        publisher: { '@type': 'Organization', name: base.site.title, url: `${base.site.url}/`, ...(base.site.icon ? { logo: { '@type': 'ImageObject', url: absoluteUrl(base.site.icon, base.site.url) } } : {}) },
        ...(a.category ? { articleSection: a.category.name } : {}),
        ...(a.tags?.length ? { keywords: a.tags.map((t: any) => t.name).filter(Boolean).join(', ') } : {}),
      },
    } as SeoCtx,
  }
}

export async function buildTaxonomyCtx(type: 'category' | 'tag', slug: string, searchParams: { page?: string }) {
  const base = await baseCtx()
  const page = parsePage(searchParams.page)
  const info = type === 'category' ? await getPublicCategoryBySlug(slug) : await getPublicTagBySlug(slug)
  const result = await listPublicArticles({ page, pageSize: 12, [type]: slug } as any)
  const basePath = type === 'category' ? `/categories/${slug}` : `/tags/${slug}`
  return {
    ...base,
    page: 'taxonomy',
    taxonomy: { name: info.name, slug: info.slug, description: info.description ?? null, type },
    posts: result.items.map(normalizePost),
    pagination: buildPagination(basePath, page, result.meta.pageCount, result.meta.total),
    seo: { title: pageTitle(base, { title: info.name, category: info.name }, page), description: info.description ?? '', canonical: `${base.site.url}${basePath}` } as SeoCtx,
  }
}

export async function buildCategoriesIndexCtx(searchParams: { page?: string }) {
  const base = await baseCtx()
  const page = parsePage(searchParams.page)
  const result = await listPublicCategories({ page, pageSize: 30 })
  return {
    ...base,
    page: 'categories',
    categories: result.items,
    pagination: buildPagination('/categories', page, result.meta.pageCount, result.meta.total),
    seo: { title: pageTitle(base, { title: '分类' }, page), canonical: `${base.site.url}/categories` } as SeoCtx,
  }
}

export async function buildTagsIndexCtx(searchParams: { page?: string }) {
  const base = await baseCtx()
  const page = parsePage(searchParams.page)
  const result = await listPublicTags({ page, pageSize: 50 })
  return {
    ...base,
    page: 'tags',
    tags: result.items,
    pagination: buildPagination('/tags', page, result.meta.pageCount, result.meta.total),
    seo: { title: pageTitle(base, { title: '标签' }, page), canonical: `${base.site.url}/tags` } as SeoCtx,
  }
}

export async function buildSearchCtx(query: string, searchParams: { page?: string }) {
  const base = await baseCtx()
  const page = parsePage(searchParams.page)
  const result = await searchArticles({ q: query, page, pageSize: 12 })
  return {
    ...base,
    page: 'search',
    query,
    posts: result.items.map(normalizePost),
    pagination: buildPagination('/search', page, result.meta.pageCount, result.meta.total, { q: query }),
    seo: { title: pageTitle(base, { title: `搜索：${query}` }, page), canonical: `${base.site.url}/search?q=${encodeURIComponent(query)}` } as SeoCtx,
  }
}

/**
 * 404 页 ctx：仅含站点/主题/侧边栏基础数据 + noindex seo，供主题 404.hbs 使用。
 * 主题未提供 404.hbs 时，平台不调用本函数（回退到内置 404 静态页）。
 */
export async function buildNotFoundCtx() {
  const base = await baseCtx()
  return {
    ...base,
    page: '404',
    seo: {
      title: `404 页面不存在 - ${base.site.title}`,
      description: '你访问的页面不存在，或已被移除/改名。',
      robots: 'noindex',
    } as SeoCtx,
  }
}

// --- 归一化 ---

function normalizePost(a: any) {
  return {
    id: a.id,
    title: a.title,
    slug: a.slug,
    excerpt: a.excerpt,
    coverImage: a.coverImage,
    isPinned: a.isPinned,
    publishedAt: a.publishedAt,
    updatedAt: a.updatedAt,
    viewCount: a.viewCount,
    commentCount: a._count?.comments ?? 0,
    category: a.category,
    tags: (a.tags ?? []).map((t: any) => ({ id: t.id ?? t.tag?.id, name: t.name ?? t.tag?.name, slug: t.slug ?? t.tag?.slug })),
    url: `/articles/${a.slug}` as Route,
  }
}

function parsePage(v: string | undefined) {
  const n = Number.parseInt(v ?? '1', 10)
  return Number.isSafeInteger(n) && n > 0 ? n : 1
}
