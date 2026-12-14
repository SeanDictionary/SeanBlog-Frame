import { z } from 'zod'

import { badRequest } from '@/lib/api/errors'
import { handleApiError, json, parseJson } from '@/lib/api/response'
import { requireSameOriginRequest } from '@/lib/api/request-guard'
import { requireAdmin } from '@/lib/auth.utils'
import { getPrisma } from '@/lib/prisma'
import { articleUrls, BAIDU_MANUAL_PUSH_DEFAULT, readSearchEnginePushSettings, type PushEngine, type PushResult } from '@/lib/search-engine-push'
import { notifySearchEngines } from '@/lib/services/search-engine-push-service'
import { getSiteUrl, listSettings } from '@/lib/services/setting-service'

const INDEXNOW_MAX_ARTICLES = 1000

const pushRequestSchema = z.object({
  engines: z.array(z.enum(['indexnow', 'baidu'])).min(1).max(2).optional(),
  // 百度手动推送的最近文章数（默认 10，接口单次上限 2000 条）
  baiduLimit: z.number().int().min(1).max(2000).default(BAIDU_MANUAL_PUSH_DEFAULT),
}).strict()

/** 手动向搜索引擎推送（用于首次接入或补推）：IndexNow 推首页 + 全部已发布文章，百度推首页 + 最近 baiduLimit 篇。 */
export async function POST(request: Request) {
  try {
    await requireAdmin()
    requireSameOriginRequest(request)

    const input = pushRequestSchema.parse(await parseJson(request))
    const config = readSearchEnginePushSettings(Object.fromEntries((await listSettings()).map((s) => [s.key, s.value])))
    const engines = (input.engines ?? (['indexnow', 'baidu'] as PushEngine[])).filter((engine) => (engine === 'indexnow' ? config.indexNowEnabled : config.baiduPushEnabled))
    if (engines.length === 0) {
      throw badRequest('No search engine push is enabled. Configure IndexNow or Baidu push first.', 'SEO_PUSH_NOT_ENABLED')
    }

    const siteUrl = await getSiteUrl()
    const articles = await getPrisma().article.findMany({
      where: { status: 'PUBLISHED', isPage: false },
      orderBy: { publishedAt: 'desc' },
      take: INDEXNOW_MAX_ARTICLES,
      select: { slug: true },
    })
    const slugs = articles.map((a) => a.slug)
    const results: PushResult[] = []
    let urls = 0
    for (const engine of engines) {
      const engineSlugs = engine === 'baidu' ? slugs.slice(0, input.baiduLimit) : slugs
      const list = [siteUrl, ...articleUrls(engineSlugs, siteUrl)]
      urls += list.length
      results.push(...(await notifySearchEngines({ urls: list, reason: 'manual', engines: [engine] })))
    }

    return json({ urls, results })
  } catch (error) {
    return handleApiError(error)
  }
}
