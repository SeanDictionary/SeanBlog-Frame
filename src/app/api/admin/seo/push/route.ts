import { z } from 'zod'

import { badRequest } from '@/lib/api/errors'
import { handleApiError, json, parseJson } from '@/lib/api/response'
import { requireSameOriginRequest } from '@/lib/api/request-guard'
import { requireAdmin } from '@/lib/auth.utils'
import { getPrisma } from '@/lib/prisma'
import { articleUrls, readSearchEnginePushSettings, type PushEngine } from '@/lib/search-engine-push'
import { notifySearchEngines } from '@/lib/services/search-engine-push-service'
import { getSiteUrl, listSettings } from '@/lib/services/setting-service'

const pushRequestSchema = z.object({
  engines: z.array(z.enum(['indexnow', 'baidu'])).min(1).max(2).optional(),
  limit: z.number().int().min(1).max(100).default(20),
}).strict()

/** 手动向搜索引擎推送：首页 + 最近 N 篇已发布文章（用于首次接入或补推）。 */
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
      take: input.limit,
      select: { slug: true },
    })
    const urls = [siteUrl, ...articleUrls(articles.map((a) => a.slug), siteUrl)]
    const results = await notifySearchEngines({ urls, reason: 'manual', engines })

    return json({ urls: urls.length, results })
  } catch (error) {
    return handleApiError(error)
  }
}
