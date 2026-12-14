import type { MetadataRoute } from 'next'

export const dynamic = 'force-dynamic'

import { getPublicArticleWhere } from '@/lib/services/article-visibility'
import { getPrisma } from '@/lib/prisma'
import { getSiteSettingsMap } from '@/lib/services/setting-service'

function normalizeBaseUrl(value: unknown) {
  const siteUrl = typeof value === 'string' && value.trim() ? value : 'http://localhost:3000'
  return siteUrl.replace(/\/$/, '')
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [settings, articles, categories, tags] = await Promise.all([
    getSiteSettingsMap(),
    getPrisma().article.findMany({
      where: getPublicArticleWhere(),
      orderBy: { publishedAt: 'desc' },
      select: {
        slug: true,
        updatedAt: true,
      },
    }),
    getPrisma().category.findMany({
      orderBy: { name: 'asc' },
      select: {
        slug: true,
        updatedAt: true,
      },
    }),
    getPrisma().tag.findMany({
      orderBy: { name: 'asc' },
      select: {
        slug: true,
        updatedAt: true,
      },
    }),
  ])

  const baseUrl = normalizeBaseUrl(settings.siteUrl)

  // 首页 lastmod 取最近一次文章更新时间；恒为当前时间会让搜索引擎不再信任整站 lastmod
  const latestArticleUpdate = articles[0]?.updatedAt

  return [
    {
      url: baseUrl,
      lastModified: latestArticleUpdate ?? new Date(),
      changeFrequency: 'daily',
      priority: 1,
    },
    ...articles.map((article) => ({
      url: `${baseUrl}/articles/${article.slug}`,
      lastModified: article.updatedAt,
      changeFrequency: 'weekly' as const,
      priority: 0.8,
    })),
    ...categories.map((category) => ({
      url: `${baseUrl}/categories/${category.slug}`,
      lastModified: category.updatedAt,
      changeFrequency: 'weekly' as const,
      priority: 0.5,
    })),
    ...tags.map((tag) => ({
      url: `${baseUrl}/tags/${tag.slug}`,
      lastModified: tag.updatedAt,
      changeFrequency: 'weekly' as const,
      priority: 0.5,
    })),
  ]
}
