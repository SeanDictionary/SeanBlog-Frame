import { z } from 'zod'

import { badRequest } from '@/lib/api/errors'
import { handleApiError, json, parseJson } from '@/lib/api/response'
import { requireSameOriginRequest } from '@/lib/api/request-guard'
import { requireAdmin } from '@/lib/auth.utils'
import { getPrisma } from '@/lib/prisma'
import { articleUrls, readSearchEnginePushSettings, type PushEngine, type PushResult } from '@/lib/search-engine-push'
import { notifySearchEngines } from '@/lib/services/search-engine-push-service'
import { getSiteUrl, listSettings } from '@/lib/services/setting-service'

/** 百度 API 每日配额约 10 条，手动推送只推最近 10 篇；IndexNow 无配额限制，推送全部已发布文章。 */
export const BAIDU_MANUAL_PUSH_LIMIT = 10
const INDEXNOW_MAX_ARTICLES = 1000

const pushRequestSchema = z.object({
  engines: z.array(z.enum(['indexnow', 'baidu'])).min(1).max(2).optional(),
}).strict()

/** 手动向搜索引擎推送（用于首次接入或补推）：IndexNow 推首页 + 全部已发布文章，百度推首页 + 最近 10 篇。 */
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
      const engineSlugs = engine === 'baidu' ? slugs.slice(0, BAIDU_MANUAL_PUSH_LIMIT) : slugs
      const list = [siteUrl, ...articleUrls(engineSlugs, siteUrl)]
      urls += list.length
      results.push(...(await notifySearchEngines({ urls: list, reason: 'manual', engines: [engine] })))
    }

    return json({ urls, results })
  } catch (error) {
    return handleApiError(error)
  }
}
