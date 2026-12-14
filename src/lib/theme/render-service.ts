/**
 * 主题渲染服务：把 ctx 交给 Handlebars 引擎渲染整页 HTML。
 *
 * - 注入预计算的 seo_head / theme_css / platform_enhance 字符串到 ctx
 *   （模板用 {{{seo_head}}} 等三花括号直接输出）
 * - fallback 链由引擎处理
 * - 不做整页缓存（模板编译缓存已在引擎内；service 数据有各自缓存），
 *   避免主题切换时旧缓存残留
 */

import { ApiError } from '@/lib/api/errors'
import { FAVICON_VERSION_SETTING_KEY, buildFaviconLinks } from '@/lib/favicon'
import { buildThemeCssBundle } from '@/lib/theme/css-bundle'
import { getMergedSettings } from '@/lib/services/theme-settings-service'
import { normalizeThemeName } from '@/lib/theme'
import { renderTemplate, templateExists } from '@/lib/theme/handlebars-engine'
import { buildNotFoundCtx } from '@/lib/theme/template-context'
import { publicNotFoundResponse, publicStaticErrorResponse } from '@/lib/theme/public-error-page'

export type PageKey = 'home' | 'post' | 'taxonomy' | 'categories' | 'tags' | 'search'

export type RenderInput = {
  pageKey: PageKey
  ctx: Record<string, unknown>
}

const PAGE_TEMPLATE_MAP: Record<PageKey, string> = {
  home: 'index',
  post: 'post',
  taxonomy: 'taxonomy',
  categories: 'categories',
  tags: 'tags',
  search: 'search',
}

type SeoCtx = {
  title: string
  description?: string
  canonical?: string
  robots?: string
  og?: Record<string, string>
  jsonld?: unknown
}

function escapeJsonForScript(json: string) {
  // JSON 字符串里转义 <、>、&，避免 </script> 提前结束 script 上下文；
  // 浏览器 JSON 解析器仍会还原为原字符。用 fromCharCode(92) 构造反斜杠，
  // 避免源码反斜杠转义歧义。
  const backslash = String.fromCharCode(92)
  return json.replace(/[<>&\u2028\u2029]/g, (c) => `${backslash}u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)
}

function esc(s: string) {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string))
}

function buildSeoHead(seo: SeoCtx | undefined): string {
  if (!seo) return ''
  const lines: string[] = []
  lines.push(`<title>${esc(seo.title)}</title>`)
  if (seo.description) lines.push(`<meta name="description" content="${esc(seo.description)}">`)
  if (seo.robots) lines.push(`<meta name="robots" content="${esc(seo.robots)}">`)
  if (seo.canonical) lines.push(`<link rel="canonical" href="${esc(seo.canonical)}">`)
  if (seo.og) for (const [k, v] of Object.entries(seo.og)) if (v) lines.push(`<meta property="${esc(k)}" content="${esc(v)}">`)
  if (seo.og) {
    const image = seo.og['og:image']
    lines.push(`<meta name="twitter:card" content="${image ? 'summary_large_image' : 'summary'}">`)
    for (const [twitterKey, ogKey] of [['twitter:title', 'og:title'], ['twitter:description', 'og:description'], ['twitter:image', 'og:image']]) {
      const value = seo.og[ogKey]
      if (value) lines.push(`<meta name="${twitterKey}" content="${esc(value)}">`)
    }
  }
  if (seo.jsonld) lines.push(`<script type="application/ld+json">${escapeJsonForScript(JSON.stringify(seo.jsonld))}</script>`)
  lines.push(`<link rel="alternate" type="application/rss+xml" title="${esc(seo.title)}" href="/rss.xml">`)
  lines.push(`<link rel="sitemap" type="application/xml" href="/sitemap.xml">`)
  return lines.join('\n')
}

const FONT_AWESOME = `<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/7.0.0/css/all.min.css" integrity="sha512-DxV+EoADOkOygM4IR9yXP8Sb2qwgidEmeqAEmDKIOfPRQZOWbXCzLC6vjbZyy0vPisbH2SyW27+ddLVCN+OMzQ==" crossorigin="anonymous" referrerPolicy="no-referrer">`

async function enrichCtx(ctx: Record<string, unknown>, slug: string): Promise<Record<string, unknown>> {
  const cssBundle = await buildThemeCssBundle()
  const faviconLinks = buildFaviconLinks((ctx as any).site?.icon, (ctx as any).settings?.[FAVICON_VERSION_SETTING_KEY])
  return {
    ...ctx,
    theme: { ...(ctx as any).theme, slug },
    seo_head: buildSeoHead((ctx as any).seo) + (faviconLinks ? `\n${faviconLinks}` : ''),
    theme_css: cssBundle?.css ? `<style>${cssBundle.css}</style>` : '',
    callout_css: cssBundle?.calloutCss ? `<style>${cssBundle.calloutCss}</style>` : '',
    katex_css_link: cssBundle?.katexCssLink || '',
    font_awesome: FONT_AWESOME,
    platform_enhance: `<script src="/enhance.js" defer></script><script src="/analytics.js" defer></script>`,
  }
}

/** 渲染整页 */
export async function renderThemePage(input: RenderInput): Promise<string> {
  const settings = await getMergedSettings()
  const slug = normalizeThemeName(settings.activeTheme)
  const enriched = await enrichCtx(input.ctx, slug)
  return renderTemplate({
    slug,
    template: PAGE_TEMPLATE_MAP[input.pageKey],
    layout: 'default',
    data: enriched,
  })
}

/**
 * 渲染 404 响应：主题提供 404.hbs 时走主题模板（套 default 布局），
 * 否则回退到平台内置 404 静态页（与 500/503 错误页同款样式）。
 */
export async function renderNotFoundResponse(): Promise<Response> {
  const settings = await getMergedSettings()
  const slug = normalizeThemeName(settings.activeTheme)

  if (await templateExists(slug, '404')) {
    try {
      const ctx = await buildNotFoundCtx()
      const enriched = await enrichCtx(ctx, slug)
      const html = await renderTemplate({ slug, template: '404', layout: 'default', data: enriched })
      return new Response(html, { status: 404, headers: { 'content-type': 'text/html; charset=utf-8' } })
    } catch (error) {
      console.error('[404] themed 404 render failed, falling back to built-in', error)
    }
  }

  return publicNotFoundResponse()
}

/**
 * 前台 Route Handler 的统一错误出口。
 *
 * 业务层（article / category / tag service）对不存在的资源抛出 ApiError 404，
 * 这里统一转为分层 404 响应（主题 404.hbs，否则内置 404 页）；
 * 数据库错误 → 503、其他未知错误 → 500 的静态回退页。
 * 各路由不应再自行判断 ApiError。
 */
export async function publicErrorResponse(error: unknown): Promise<Response> {
  if (error instanceof ApiError && error.status === 404) {
    return renderNotFoundResponse()
  }

  return publicStaticErrorResponse(error)
}
