/**
 * 主题模板 ctx 的类型定义（平台-主题契约的一部分）。
 *
 * 每个页面的 ctx = BaseCtx（站点 / 设置 / 主题 / 侧边栏）+ 页面专属字段。
 * 主题是 Handlebars 模板，这些类型不参与运行时，但描述了模板中可用的全部字段，
 * 供主题开发者在编辑器中获得补全与校验（见 docs/theme-development.md）。
 */
import type { listPublicCategories } from '@/lib/services/category-service'
import type { listPublicTags } from '@/lib/services/tag-service'
import type { CommentThread } from '@/lib/services/comment-service'
import type { PublicArticleDetail, PublicArticleListItem, PublicArticleNavigation } from '@/lib/services/article-service'
import type { PublicArticleSort } from '@/lib/validations/cms'

export type SiteCtx = {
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

export type SidebarArticle = { id: string; title: string; slug: string; publishedAt: Date | null }
export type SidebarTag = { id: string; name: string; slug: string }
export type SidebarCategory = { id: string; name: string; slug: string; count: number }
export type SidebarData = { recentArticles: SidebarArticle[]; tags: SidebarTag[]; categories: SidebarCategory[] }

export type ThemeConfigCtx = {
  /** 当前主题 slug */
  slug: string
  /** 合并后的主题设置（theme.yaml 默认值 + 后台自定义），对应模板中的 theme.config.* */
  config: Record<string, unknown>
}

/** 所有页面共有的基础 ctx */
export type BaseCtx = {
  settings: Record<string, unknown>
  site: SiteCtx
  theme: ThemeConfigCtx
  sidebarData: SidebarData
}

export type SortOptionCtx = { value: PublicArticleSort; label: string; href: string }

/** 列表 / 卡片使用的文章精简结构 */
export type PostCardCtx = {
  id: string
  title: string
  slug: string
  excerpt: string | null
  coverImage: string | null
  isPinned: boolean
  publishedAt: Date | null
  updatedAt: Date
  viewCount: number
  commentCount: number
  category: PublicArticleListItem['category']
  tags: Array<{ id: string; name: string; slug: string }>
  url: string
}

export type HomeCtx = BaseCtx & {
  page: 'home'
  posts: PostCardCtx[]
  pinned: PostCardCtx[]
  pagination: PaginationCtx
  sort: PublicArticleSort
  sortOptions: SortOptionCtx[]
  seo: SeoCtx
}

export type TaxonomyCtx = BaseCtx & {
  page: 'taxonomy'
  taxonomy: { name: string; slug: string; description: string | null; type: 'category' | 'tag' }
  posts: PostCardCtx[]
  pagination: PaginationCtx
  seo: SeoCtx
}

export type TaxonomyIndexCtx = BaseCtx & {
  page: 'categories' | 'tags'
  categories?: Awaited<ReturnType<typeof listPublicCategories>>['items']
  tags?: Awaited<ReturnType<typeof listPublicTags>>['items']
  pagination: PaginationCtx
  seo: SeoCtx
}

export type PostCtx = BaseCtx & {
  page: 'post'
  post: Pick<PublicArticleDetail, 'id' | 'title' | 'slug' | 'excerpt' | 'coverImage' | 'publishedAt' | 'updatedAt' | 'viewCount' | 'category'> & {
    tags: Array<{ id: string; name: string; slug: string; description: string | null }>
    readingMinutes: number
    wordCount: number
  }
  content: string
  toc: Array<{ id: string; text: string; level: number }>
  navigation: PublicArticleNavigation
  comments: CommentThread[]
  commentsMode: string
  commentForm: { requireGuestName: boolean; requireGuestEmail: boolean }
  seo: SeoCtx
}

export type SearchCtx = BaseCtx & {
  page: 'search'
  query: string
  posts: PostCardCtx[]
  pagination: PaginationCtx
  seo: SeoCtx
}

export type NotFoundCtx = BaseCtx & { page: '404'; seo: SeoCtx }

/** 任意页面的 ctx；render-service 的 enrichCtx 会在此基础上追加 seo_head / theme_css / platform_enhance 等注入字段 */
export type ThemeCtx = BaseCtx & { page: string; seo?: SeoCtx } & Record<string, unknown>
