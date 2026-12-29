import type { AnalyticsDimension } from '@prisma/client'
import { Prisma } from '@prisma/client'

import { getCountryByIp, isPrivateIp } from '@/lib/geoip'
import { extractReferrerDomain, isCrawlerUa, parseBrowser, parseOperatingSystem } from '@/lib/analytics/parse'
import { getSiteUrl } from '@/lib/services/setting-service'
import { getPrisma } from '@/lib/prisma'
import { pageMeta, paginate } from '@/lib/services/shared'
import { getPublicArticleWhere } from '@/lib/services/article-visibility'
import { getSiteSettingsMap } from '@/lib/services/setting-service'
import type { AnalyticsEventInput, AnalyticsLeaveInput, AnalyticsVisitorQuery } from '@/lib/validations/cms'

export type AnalyticsGranularity = 'day' | 'week' | 'month'
export type AnalyticsTrendPoint = {
  date: string
  views: number
  visitors: number
  viewsHuman: number
  visitorsHuman: number
}
export type AnalyticsBucket = {
  label: string
  slug: string
  views: number
  visitors: number
}
export type AnalyticsVisitRecord = {
  id: string
  createdAt: Date
  path: string
  contentType: string
  contentLabel: string
  contentSlug: string | null
  visitorId: string | null
  country: string | null
  ipAddress: string | null
  userAgent: string | null
  browser: string
  operatingSystem: string
  isBot: boolean | null
  referrer: string | null
  durationSeconds: number | null
  /** 正在访问：打开页面时已上报、尚未收到离开请求 */
  active: boolean
  browserFingerprint: string | null
  hardware: string | null
}

type RequestMetadata = {
  ipAddress?: string | null
  userAgent?: string | null
  country?: string | null
  siteHost?: string | null
}

type AnalyticsSettings = {
  analyticsEnabled: boolean
  analyticsCollectIp: boolean
  analyticsCollectUserAgent: boolean
  analyticsCollectReferrer: boolean
  analyticsCollectFingerprint: boolean
  analyticsCollectHardware: boolean
  ipinfoToken: string | null
}

type AnalyticsEventWithContent = Prisma.AnalyticsEventGetPayload<{
  include: {
    article: { select: { title: true; slug: true } }
    category: { select: { name: true; slug: true } }
    tag: { select: { name: true; slug: true } }
  }
}>

type OverviewOptions = {
  rangeDays: number
  trendGranularity: AnalyticsGranularity
}

const DEFAULT_ANALYTICS_RANGE_DAYS = 180

function toBoolean(value: unknown, fallback: boolean) {
  return typeof value === 'boolean' ? value : fallback
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

function normalizeSettings(settings: Record<string, unknown>): AnalyticsSettings {
  return {
    analyticsEnabled: toBoolean(settings.analyticsEnabled, true),
    analyticsCollectIp: toBoolean(settings.analyticsCollectIp, false),
    analyticsCollectUserAgent: toBoolean(settings.analyticsCollectUserAgent, false),
    analyticsCollectReferrer: toBoolean(settings.analyticsCollectReferrer, false),
    analyticsCollectFingerprint: toBoolean(settings.analyticsCollectFingerprint, false),
    analyticsCollectHardware: toBoolean(settings.analyticsCollectHardware, false),
    ipinfoToken: typeof settings.ipinfoToken === 'string' ? settings.ipinfoToken.trim() || null : null,
  }
}

async function getAnalyticsSettings() {
  return normalizeSettings(await getSiteSettingsMap())
}

function startOfDay(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate())
}

function addDays(date: Date, days: number) {
  const next = new Date(date)
  next.setDate(next.getDate() + days)
  return next
}

function formatDateKey(date: Date) {
  return date.toISOString().slice(0, 10)
}

function getWeekKey(date: Date) {
  const bucket = startOfDay(date)
  const day = bucket.getDay() || 7
  bucket.setDate(bucket.getDate() - day + 1)
  return formatDateKey(bucket)
}

function getMonthKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
}

function getGranularityKey(date: Date, granularity: AnalyticsGranularity) {
  if (granularity === 'week') return getWeekKey(date)
  if (granularity === 'month') return getMonthKey(date)
  return formatDateKey(date)
}

// Generate every granularity key (YYYY-MM-DD / week / month) in [start, end)
// so the trend chart can fill zero-value days instead of skipping them.
function generateGranularityKeys(start: Date, end: Date, granularity: AnalyticsGranularity): string[] {
  const keys: string[] = []
  const seen = new Set<string>()
  let cursor = startOfDay(start)
  const limit = startOfDay(addDays(end, -1))

  let iterations = 0
  while (cursor <= limit && iterations < 400) {
    const key = getGranularityKey(cursor, granularity)
    if (!seen.has(key)) {
      seen.add(key)
      keys.push(key)
    }
    cursor = addDays(cursor, 1)
    iterations++
  }

  return keys
}

function getRangeForDays(days: number) {
  const end = addDays(startOfDay(new Date()), 1)
  return { start: addDays(end, -days), end }
}

function getYesterdayRange() {
  const today = startOfDay(new Date())
  return { start: addDays(today, -1), end: today }
}

/**
 * 进行中的访问：打开页面时上报（durationSeconds 为空），离开时补写时长。
 * 超过该时长仍为空说明离开请求没有发出（浏览器崩溃、断网、页面被直接移除等），视为已离开。
 */
export const ACTIVE_VISIT_TIMEOUT_MS = 60 * 60_000

export function activeVisitWhere(now = new Date()): Prisma.AnalyticsEventWhereInput {
  return { durationSeconds: null, createdAt: { gte: new Date(now.getTime() - ACTIVE_VISIT_TIMEOUT_MS) } }
}

function isVisitActive(event: { durationSeconds: number | null; createdAt: Date }) {
  return event.durationSeconds === null && Date.now() - event.createdAt.getTime() < ACTIVE_VISIT_TIMEOUT_MS
}

function whereForDateRange(start?: Date, end?: Date): Prisma.AnalyticsEventWhereInput {
  if (!start && !end) return {}

  return {
    createdAt: {
      ...(start ? { gte: start } : {}),
      ...(end ? { lt: end } : {}),
    },
  }
}

async function resolveContent(input: AnalyticsEventInput) {
  const prisma = getPrisma()

  if (input.contentType === 'article' && input.slug) {
    // 仅对公开可见（已发布且发布时间已到）的文章解析并回写浏览量，
    // 避免攻击者用草稿 / 归档 / 未来发布文章的 slug 注水 viewCount。
    const article = await prisma.article.findFirst({ where: { slug: input.slug, ...getPublicArticleWhere() }, select: { id: true, categoryId: true, tags: { select: { tagId: true } } } })
    return {
      articleId: article?.id ?? null,
      categoryId: article?.categoryId ?? null,
      tagId: article?.tags[0]?.tagId ?? null,
    }
  }

  if (input.contentType === 'category' && input.slug) {
    const category = await prisma.category.findUnique({ where: { slug: input.slug }, select: { id: true } })
    return { articleId: null, categoryId: category?.id ?? null, tagId: null }
  }

  if (input.contentType === 'tag' && input.slug) {
    const tag = await prisma.tag.findUnique({ where: { slug: input.slug }, select: { id: true } })
    return { articleId: null, categoryId: null, tagId: tag?.id ?? null }
  }

  return { articleId: null, categoryId: null, tagId: null }
}


const PAGE_LABELS: Record<string, string> = {
  '/': '首页',
  '/search': '搜索',
  '/login': '登录',
  '/categories': '分类列表',
  '/tags': '标签列表',
}

function getContentLabel(event: AnalyticsEventWithContent) {
  if (event.article) return event.article.title
  if (event.category) return event.category.name
  if (event.tag) return `#${event.tag.name}`
  const base = event.path.split('?')[0]
  return PAGE_LABELS[base] ?? event.path
}

function getContentSlug(event: AnalyticsEventWithContent) {
  return event.article?.slug ?? event.category?.slug ?? event.tag?.slug ?? null
}

function serializeVisitRecord(event: AnalyticsEventWithContent): AnalyticsVisitRecord {
  return {
    id: event.id,
    createdAt: event.createdAt,
    path: event.path,
    contentType: event.contentType,
    contentLabel: getContentLabel(event),
    contentSlug: getContentSlug(event),
    visitorId: event.visitorId,
    country: event.country ?? (event.ipAddress == null ? '未采集' : isPrivateIp(event.ipAddress) ? '本地' : '未知'),
    ipAddress: event.ipAddress,
    userAgent: event.userAgent,
    // 直接用写入/回填时落库的派生列，不再在读取时解析 UA
    browser: event.browser ?? '未采集',
    operatingSystem: event.operatingSystem ?? '未采集',
    isBot: event.isBot,
    referrer: event.referrer,
    durationSeconds: event.durationSeconds,
    active: isVisitActive(event),
    browserFingerprint: event.browserFingerprint,
    hardware: event.hardware,
  }
}

function buildTrend(events: AnalyticsEventWithContent[], granularity: AnalyticsGranularity, rangeStart?: Date, rangeEnd?: Date): AnalyticsTrendPoint[] {
  const buckets = new Map<string, { date: string; views: number; visitors: Set<string>; viewsHuman: number; visitorsHuman: Set<string> }>()

  for (const event of events) {
    const key = getGranularityKey(event.createdAt, granularity)
    const bucket = buckets.get(key) ?? { date: key, views: 0, visitors: new Set<string>(), viewsHuman: 0, visitorsHuman: new Set<string>() }
    bucket.views += 1
    if (event.visitorId) bucket.visitors.add(event.visitorId)
    // 不含爬虫的访问量/访客数（isBot 为 true 即爬虫，排除；null/未判定当非爬虫）
    if (!event.isBot) {
      bucket.viewsHuman += 1
      if (event.visitorId) bucket.visitorsHuman.add(event.visitorId)
    }
    buckets.set(key, bucket)
  }

  // Fill in missing dates in the range with 0 values so the chart shows
  // a continuous x-axis instead of skipping days without visits.
  if (rangeStart && rangeEnd) {
    const allKeys = generateGranularityKeys(rangeStart, rangeEnd, granularity)
    for (const key of allKeys) {
      if (!buckets.has(key)) {
        buckets.set(key, { date: key, views: 0, visitors: new Set<string>(), viewsHuman: 0, visitorsHuman: new Set<string>() })
      }
    }
  }

  return [...buckets.values()]
    .map((bucket) => ({ date: bucket.date, views: bucket.views, visitors: bucket.visitors.size, viewsHuman: bucket.viewsHuman, visitorsHuman: bucket.visitorsHuman.size }))
    .sort((left, right) => left.date.localeCompare(right.date))
}

function buildContentBuckets(events: AnalyticsEventWithContent[]) {
  const byArticle = new Map<string, { label: string; slug: string; views: number; visitors: Set<string> }>()
  const byCategory = new Map<string, { label: string; slug: string; views: number; visitors: Set<string> }>()
  const byTag = new Map<string, { label: string; slug: string; views: number; visitors: Set<string> }>()

  for (const event of events) {
    if (event.article) {
      const bucket = byArticle.get(event.article.slug) ?? { label: event.article.title, slug: event.article.slug, views: 0, visitors: new Set<string>() }
      bucket.views += 1
      if (event.visitorId) bucket.visitors.add(event.visitorId)
      byArticle.set(event.article.slug, bucket)
    }

    if (event.category) {
      const bucket = byCategory.get(event.category.slug) ?? { label: event.category.name, slug: event.category.slug, views: 0, visitors: new Set<string>() }
      bucket.views += 1
      if (event.visitorId) bucket.visitors.add(event.visitorId)
      byCategory.set(event.category.slug, bucket)
    }

    if (event.tag) {
      const bucket = byTag.get(event.tag.slug) ?? { label: event.tag.name, slug: event.tag.slug, views: 0, visitors: new Set<string>() }
      bucket.views += 1
      if (event.visitorId) bucket.visitors.add(event.visitorId)
      byTag.set(event.tag.slug, bucket)
    }
  }

  const serializeBucket = (bucket: { label: string; slug: string; views: number; visitors: Set<string> }) => ({
    label: bucket.label,
    slug: bucket.slug,
    views: bucket.views,
    visitors: bucket.visitors.size,
  })
  const sortBuckets = (items: AnalyticsBucket[], take: number) => items.sort((left, right) => right.views - left.views || left.label.localeCompare(right.label, 'zh-CN')).slice(0, take)

  return {
    topArticles: sortBuckets([...byArticle.values()].map(serializeBucket), 10),
    topCategories: sortBuckets([...byCategory.values()].map(serializeBucket), 8),
    topTags: sortBuckets([...byTag.values()].map(serializeBucket), 8),
  }
}

async function incrementDailyStat(
  prisma: Prisma.TransactionClient,
  content: { articleId?: string | null; categoryId?: string | null; tagId?: string | null },
  createdAt: Date,
) {
  const date = startOfDay(createdAt)
  const rows: Array<{ dimension: AnalyticsDimension; contentId: string }> = [
    { dimension: 'all', contentId: '' },
  ]
  if (content.articleId) rows.push({ dimension: 'article', contentId: content.articleId })
  if (content.categoryId) rows.push({ dimension: 'category', contentId: content.categoryId })
  if (content.tagId) rows.push({ dimension: 'tag', contentId: content.tagId })

  await Promise.all(rows.map((row) => prisma.analyticsDailyStat.upsert({
    where: { date_dimension_contentId: { date, dimension: row.dimension, contentId: row.contentId } },
    create: { date, dimension: row.dimension, contentId: row.contentId, views: 1 },
    update: { views: { increment: 1 } },
  })))
}

export async function createAnalyticsEvent(input: AnalyticsEventInput, metadata: RequestMetadata) {
  const settings = await getAnalyticsSettings()

  if (!settings.analyticsEnabled) {
    return { skipped: true as const }
  }

  const prisma = getPrisma()
  const content = await resolveContent(input)
  const visitorId = input.visitorId ?? null
  const country = await getCountryByIp(metadata.ipAddress, settings.ipinfoToken)

  // Ensure the Visitor row exists before creating the event (FK)。用 upsert 避免并发
  // 首访时 findUnique+create 的竞态（P2002 → 500 丢失事件）。
  if (visitorId) {
    await prisma.visitor.upsert({
      where: { visitorId },
      create: { visitorId },
      update: { lastSeenAt: new Date(), visitCount: { increment: 1 } },
    })
  }

  const isNewArticleVisitor = content.articleId && visitorId
    ? await prisma.analyticsEvent.count({ where: { articleId: content.articleId, visitorId } }).then((count) => count === 0)
    : false

  // 派生列：与原始 referrer / userAgent 同步写入，供统计直接 groupBy，避免查询时
  // 对高基数原始列聚合。本站内部跳转与直接访问的 referrerDomain 落 null（统计自然排除）。
  const collectedReferrer = settings.analyticsCollectReferrer ? (input.referrer ?? '') : null
  const referrerDomain = collectedReferrer ? extractReferrerDomain(collectedReferrer, metadata.siteHost) : null
  const collectedUserAgent = settings.analyticsCollectUserAgent ? metadata.userAgent : null
  const operatingSystem = collectedUserAgent ? parseOperatingSystem(collectedUserAgent) : null
  const browser = collectedUserAgent ? parseBrowser(collectedUserAgent) : null
  const isBot = collectedUserAgent ? isCrawlerUa(collectedUserAgent) : false

  // 事件创建与每日统计增量放在同一事务，避免统计漂移（事件已存但 dailyStat 缺失）。
  const event = await prisma.$transaction(async (tx) => {
    const created = await tx.analyticsEvent.create({
      data: {
        path: input.path,
        contentType: input.contentType,
        ...content,
        visitorId,
        referrer: collectedReferrer,
        referrerDomain,
        country,
        ipAddress: settings.analyticsCollectIp ? metadata.ipAddress : null,
        userAgent: collectedUserAgent,
        operatingSystem,
        browser,
        isBot,
        browserFingerprint: settings.analyticsCollectFingerprint ? input.browserFingerprint : null,
        hardware: settings.analyticsCollectHardware ? input.hardware : null,
        durationSeconds: input.durationSeconds,
      },
    })
    await incrementDailyStat(tx, content, created.createdAt)
    return created
  })

  if (content.articleId) {
    // 浏览计数不是内容变化：用原生 SQL 绕过 Prisma 的 @updatedAt，避免每次访问都刷新文章更新时间
    await prisma.$executeRaw`
      UPDATE "Article"
      SET "viewCount" = "viewCount" + 1
          ${isNewArticleVisitor ? Prisma.sql`, "visitorCount" = "visitorCount" + 1` : Prisma.empty}
      WHERE "id" = ${content.articleId}
    `.catch(() => undefined)
  }

  return { skipped: false as const, event }
}

/** 从页面路径推断内容类型与 slug，与统计脚本 getContent 一致（离开请求只带 path）。 */
function contentFromPath(path: string): Pick<AnalyticsEventInput, 'contentType' | 'slug'> {
  const match = path.match(/^\/(articles|categories|tags)\/([^/]+)/)
  if (!match) return { contentType: 'page', slug: null }
  return { contentType: match[1] === 'articles' ? 'article' : match[1] === 'categories' ? 'category' : 'tag', slug: decodeURIComponent(match[2]) }
}

/**
 * 访客离开页面时补写停留时长。优先更新该访客在同一路径上最近一条进行中的访问；
 * 找不到时（打开时的上报被取消或未到达）直接创建一条带时长的完整访问，保证不丢记录。
 */
export async function recordVisitLeave(input: AnalyticsLeaveInput, metadata: RequestMetadata) {
  const settings = await getAnalyticsSettings()
  if (!settings.analyticsEnabled) return { skipped: true as const }

  const prisma = getPrisma()
  const pending = input.visitorId
    ? await prisma.analyticsEvent.findFirst({
        where: { visitorId: input.visitorId, path: input.path, ...activeVisitWhere() },
        orderBy: { createdAt: 'desc' },
        select: { id: true },
      })
    : null

  if (pending) {
    await prisma.analyticsEvent.update({ where: { id: pending.id }, data: { durationSeconds: input.durationSeconds } })
    return { skipped: false as const, updated: true as const, event: null }
  }

  const result = await createAnalyticsEvent({ ...contentFromPath(input.path), path: input.path, visitorId: input.visitorId, durationSeconds: input.durationSeconds }, metadata)
  return { ...result, updated: false as const }
}


function sumViewsInRange(stats: Array<{ date: Date; views: number }>, start: Date | undefined, end: Date | undefined) {
  return stats
    .filter((s) => (!start || s.date >= start) && (!end || s.date < end))
    .reduce((sum, s) => sum + s.views, 0)
}

function countVisitorsSince(lastSeen: Array<{ lastSeenAt: Date }>, since: Date) {
  return lastSeen.filter((v) => v.lastSeenAt >= since).length
}

export async function getAnalyticsOverview(options: OverviewOptions) {
  const prisma = getPrisma()
  const retentionDays = DEFAULT_ANALYTICS_RANGE_DAYS
  const normalizeRange = (days: number) => clamp(Math.round(days), 1, retentionDays)
  const range = getRangeForDays(normalizeRange(options.rangeDays))
  const currentYearStart = new Date(startOfDay(new Date()).getFullYear(), 0, 1)
  const todayStart = startOfDay(new Date())
  const yesterdayRange = getYesterdayRange()
  const sevenDayRange = getRangeForDays(7)
  const thirtyDayRange = getRangeForDays(30)
  const ninetyDayRange = getRangeForDays(90)
  const retentionRange = getRangeForDays(retentionDays)

  // 趋势需 isBot 区分爬虫与真人访问量，先懒回填，保证 fetch 出来的事件 isBot 已判定。
  await ensureIsBotWarmed()

  // 来源地区与系统统计复用 getAnalyticsFieldStats（与访问记录页的列头弹窗同一套
  // 逻辑：走落库派生列、排除爬虫与未采集哨兵值），保证两页数字一致。
  const [trendEvents, articleEvents, recentEvents, topCountries, topSystems, yesterdayEvents] = await Promise.all([
    prisma.analyticsEvent.findMany({
      where: whereForDateRange(range.start, range.end),
      orderBy: { createdAt: 'asc' },
      include: { article: { select: { title: true, slug: true } }, category: { select: { name: true, slug: true } }, tag: { select: { name: true, slug: true } } },
    }),
    prisma.analyticsEvent.findMany({
      where: whereForDateRange(range.start, range.end),
      include: { article: { select: { title: true, slug: true } }, category: { select: { name: true, slug: true } }, tag: { select: { name: true, slug: true } } },
    }),
    prisma.analyticsEvent.findMany({
      orderBy: { createdAt: 'desc' },
      take: 20,
      include: { article: { select: { title: true, slug: true } }, category: { select: { name: true, slug: true } }, tag: { select: { name: true, slug: true } } },
    }),
    getAnalyticsFieldStats('country', { start: range.start, end: range.end }),
    getAnalyticsFieldStats('os', { start: range.start, end: range.end }),
    prisma.analyticsEvent.findMany({ where: whereForDateRange(yesterdayRange.start, yesterdayRange.end), select: { visitorId: true } }),
  ])

  // Materialized views and visitors from the dedicated tables (no full-table event scan).
  const [allDaily, allVisitors] = await Promise.all([
    prisma.analyticsDailyStat.findMany({ where: { dimension: 'all' }, select: { date: true, views: true } }),
    prisma.visitor.findMany({ select: { lastSeenAt: true } }),
  ])

  const yesterdayVisitorCount = new Set(yesterdayEvents.map((e) => e.visitorId).filter(Boolean)).size

  return {
    retentionDays,
    range: normalizeRange(options.rangeDays),
    trend: buildTrend(trendEvents, options.trendGranularity, range.start, range.end),
    trendGranularity: options.trendGranularity,
    topArticles: buildContentBuckets(articleEvents).topArticles,
    recentVisits: recentEvents.map(serializeVisitRecord),
    periodStats: [
      { label: '今天', views: sumViewsInRange(allDaily, todayStart, addDays(todayStart, 1)), visitors: countVisitorsSince(allVisitors, todayStart) },
      { label: '昨天', views: sumViewsInRange(allDaily, yesterdayRange.start, yesterdayRange.end), visitors: yesterdayVisitorCount },
      { label: '近 7 天', views: sumViewsInRange(allDaily, sevenDayRange.start, undefined), visitors: countVisitorsSince(allVisitors, sevenDayRange.start) },
      { label: '近 30 天', views: sumViewsInRange(allDaily, thirtyDayRange.start, undefined), visitors: countVisitorsSince(allVisitors, thirtyDayRange.start) },
      { label: '近 90 天', views: sumViewsInRange(allDaily, ninetyDayRange.start, undefined), visitors: countVisitorsSince(allVisitors, ninetyDayRange.start) },
      { label: `近 ${retentionDays} 天`, views: sumViewsInRange(allDaily, retentionRange.start, undefined), visitors: countVisitorsSince(allVisitors, retentionRange.start) },
      { label: '今年', views: sumViewsInRange(allDaily, currentYearStart, undefined), visitors: countVisitorsSince(allVisitors, currentYearStart) },
      { label: '有史以来', views: sumViewsInRange(allDaily, undefined, undefined), visitors: allVisitors.length },
    ],
    topCountries,
    topSystems,
  }
}

export async function getAnalyticsVisitors(query: AnalyticsVisitorQuery) {
  const prisma = getPrisma()
  // 访问记录列表/详情直接用派生列显示，先懒回填 isBot / os / browser，保证存量行也填好。
  await ensureIsBotWarmed()
  await ensureUaDerivedWarmed()
  const where: Prisma.AnalyticsEventWhereInput = {
    ...whereForDateRange(query.start ? startOfDay(query.start) : undefined, query.end ? addDays(startOfDay(query.end), 1) : undefined),
    ...(query.status === 'active' ? activeVisitWhere() : {}),
  }
  const [items, total] = await Promise.all([
    prisma.analyticsEvent.findMany({
      where,
      ...paginate(query.page, query.pageSize),
      orderBy: { createdAt: 'desc' },
      include: {
        article: { select: { title: true, slug: true } },
        category: { select: { name: true, slug: true } },
        tag: { select: { name: true, slug: true } },
      },
    }),
    prisma.analyticsEvent.count({ where }),
  ])

  return {
    items: items.map(serializeVisitRecord),
    meta: pageMeta(total, query.page, query.pageSize),
  }
}

export type AnalyticsStatsField = 'country' | 'referrer' | 'os' | 'browser'

export type AnalyticsFieldStats = {
  items: Array<{ label: string; count: number }>
  total: number
  crawlerCount: number
}

/**
 * 懒回填 operatingSystem / browser（从 userAgent 派生）。统计前自愈：缓存冷时
 * 在查询路径上按 distinct userAgent 现算并写库补齐，补完即纯快路径；之后新建事件
 * 已在 createAnalyticsEvent 同步写入这两列，不再产生 NULL。AnalyticsEvent 无
 * @updatedAt，updateMany 不会改动 createdAt。
 */
async function ensureUaDerivedWarmed() {
  const prisma = getPrisma()
  const where: Prisma.AnalyticsEventWhereInput = {
    userAgent: { not: null },
    OR: [{ operatingSystem: null }, { browser: null }],
  }
  if ((await prisma.analyticsEvent.count({ where })) === 0) return 0
  const rows = await prisma.analyticsEvent.findMany({
    where,
    select: { userAgent: true },
    distinct: ['userAgent'],
    take: 2000,
  })
  let filled = 0
  for (const { userAgent } of rows) {
    const operatingSystem = parseOperatingSystem(userAgent)
    const browser = parseBrowser(userAgent)
    const result = await prisma.analyticsEvent.updateMany({
      where: { userAgent, OR: [{ operatingSystem: null }, { browser: null }] },
      data: { operatingSystem, browser },
    })
    filled += result.count
  }
  return filled
}

/**
 * 懒回填 referrerDomain（从 referrer 派生）。历史数据无请求上下文，退化用后台
 * siteUrl 的 host 判定本站内部跳转；siteUrl 未配置时退化为 localhost，老数据的
 * 本站跳转可能无法完全排除（新写入不受影响——写入时用真实请求 host）。
 */
async function ensureReferrerDomainWarmed() {
  const prisma = getPrisma()
  const where: Prisma.AnalyticsEventWhereInput = {
    referrer: { not: '' },
    referrerDomain: null,
  }
  if ((await prisma.analyticsEvent.count({ where })) === 0) return 0
  let selfHost: string | null = null
  try {
    selfHost = new URL(await getSiteUrl()).hostname
  } catch {
    selfHost = null
  }
  const rows = await prisma.analyticsEvent.findMany({
    where,
    select: { referrer: true },
    distinct: ['referrer'],
    take: 5000,
  })
  let filled = 0
  for (const { referrer } of rows) {
    const referrerDomain = extractReferrerDomain(referrer, selfHost)
    const result = await prisma.analyticsEvent.updateMany({
      where: { referrer, referrerDomain: null },
      data: { referrerDomain },
    })
    filled += result.count
  }
  return filled
}

const OS_SENTINELS = ['其他系统', '未采集']
const BROWSER_SENTINELS = ['其他浏览器', '未采集', '爬虫']

/**
 * 懒回填 isBot（从 userAgent 派生）。isBot 为 nullable：NULL = 未判定。统计前自愈——
 * UA 为空的行落 false（当作非爬虫），UA 非空的按 isCrawlerUa 落 true/false。按
 * distinct userAgent 处理，补完后纯快路径（之后新写入已在 createAnalyticsEvent 落值）。
 */
async function ensureIsBotWarmed() {
  const prisma = getPrisma()
  const where: Prisma.AnalyticsEventWhereInput = { isBot: null }
  if ((await prisma.analyticsEvent.count({ where })) === 0) return 0
  // UA 为空的行直接落 false
  await prisma.analyticsEvent.updateMany({ where: { isBot: null, userAgent: null }, data: { isBot: false } })
  // UA 非空的按 distinct UA 判定
  const rows = await prisma.analyticsEvent.findMany({
    where: { isBot: null, userAgent: { not: null } },
    select: { userAgent: true },
    distinct: ['userAgent'],
    take: 2000,
  })
  let filled = 0
  for (const { userAgent } of rows) {
    const result = await prisma.analyticsEvent.updateMany({
      where: { isBot: null, userAgent },
      data: { isBot: isCrawlerUa(userAgent) },
    })
    filled += result.count
  }
  return filled
}

/**
 * 按字段聚合访问来源分布。统计前懒回填派生列，NULL / 未采集 / 其他等哨兵值不纳入
 * 统计（合计只含已知值）。返回按计数降序的明细与合计。
 */
export async function getAnalyticsFieldStats(
  field: AnalyticsStatsField,
  range: { start?: Date; end?: Date },
): Promise<AnalyticsFieldStats> {
  const prisma = getPrisma()
  // isBot 统一懒回填（趋势图与字段统计都用它排除爬虫）
  await ensureIsBotWarmed()
  if (field === 'os' || field === 'browser') {
    await ensureUaDerivedWarmed()
  } else if (field === 'referrer') {
    await ensureReferrerDomainWarmed()
  }
  // country 无法从其他列派生，不回填；NULL 自然排除。

  const dateWhere = whereForDateRange(range.start, range.end)
  // 爬虫不纳入合计，单独计入 crawlerCount
  const crawlerCount = await prisma.analyticsEvent.count({ where: { ...dateWhere, isBot: true } })
  const humanWhere = { ...dateWhere, isBot: false }
  let rows: Array<{ label: string; count: number }> = []

  if (field === 'country') {
    const groups = await prisma.analyticsEvent.groupBy({
      by: ['country'],
      where: { ...humanWhere, NOT: [{ country: null }] },
      _count: { _all: true },
    })
    rows = groups.map((g) => ({ label: g.country ?? '未知', count: g._count._all }))
  } else if (field === 'referrer') {
    const groups = await prisma.analyticsEvent.groupBy({
      by: ['referrerDomain'],
      where: { ...humanWhere, NOT: [{ referrerDomain: null }] },
      _count: { _all: true },
    })
    rows = groups.map((g) => ({ label: g.referrerDomain ?? '未知', count: g._count._all }))
  } else if (field === 'os') {
    const groups = await prisma.analyticsEvent.groupBy({
      by: ['operatingSystem'],
      where: { ...humanWhere, operatingSystem: { notIn: OS_SENTINELS } },
      _count: { _all: true },
    })
    rows = groups.map((g) => ({ label: g.operatingSystem ?? '未知', count: g._count._all }))
  } else {
    const groups = await prisma.analyticsEvent.groupBy({
      by: ['browser'],
      where: { ...humanWhere, browser: { notIn: BROWSER_SENTINELS } },
      _count: { _all: true },
    })
    rows = groups.map((g) => ({ label: g.browser ?? '未知', count: g._count._all }))
  }

  rows.sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'zh-CN'))
  const total = rows.reduce((sum, r) => sum + r.count, 0)
  return { items: rows, total, crawlerCount }
}

function escapeCsv(value: unknown) {
  const text = value === null || value === undefined ? '' : String(value)
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

function visitToCsvRow(visit: AnalyticsVisitRecord) {
  return [
    visit.createdAt.toISOString(),
    visit.visitorId ?? '',
    visit.path,
    visit.contentType,
    visit.contentLabel,
    visit.country ?? '',
    visit.ipAddress ?? '',
    visit.operatingSystem,
    visit.browser,
    visit.durationSeconds ?? '',
    visit.referrer ?? '',
    visit.userAgent ?? '',
    visit.browserFingerprint ?? '',
    visit.hardware ?? '',
  ]
}


export async function exportAnalyticsVisitorsCsv(query: AnalyticsVisitorQuery) {
  const end = query.end ? addDays(startOfDay(query.end), 1) : addDays(startOfDay(new Date()), 1)
  const start = query.start ? startOfDay(query.start) : addDays(end, -DEFAULT_ANALYTICS_RANGE_DAYS)
  const result = await getAnalyticsVisitors({ ...query, start, end, page: 1, pageSize: 10000 })
  const rows = [
    ['createdAt', 'visitorId', 'path', 'contentType', 'content', 'country', 'ipAddress', 'operatingSystem', 'browser', 'durationSeconds', 'referrer', 'userAgent', 'browserFingerprint', 'hardware'],
    ...result.items.map(visitToCsvRow),
  ]

  return rows.map((row) => row.map(escapeCsv).join(',')).join('\n')
}

export type VisitorRecord = {
  visitorId: string
  firstSeenAt: Date
  lastSeenAt: Date
  visitCount: number
  totalDurationSeconds: number
  topArticleTitle: string | null
  topArticleSlug: string | null
  topArticleViews: number
  eventCount: number
}

export async function getVisitors(query: { page: number; pageSize: number }): Promise<{ items: VisitorRecord[]; meta: { total: number; page: number; pageSize: number; pageCount: number } }> {
  const prisma = getPrisma()
  const [visitors, total] = await Promise.all([
    prisma.visitor.findMany({
      orderBy: { lastSeenAt: 'desc' },
      ...paginate(query.page, query.pageSize),
      select: { visitorId: true, firstSeenAt: true, lastSeenAt: true, visitCount: true },
    }),
    prisma.visitor.count(),
  ])

  // For each visitor, fetch aggregate stats from their events.
  const items: VisitorRecord[] = await Promise.all(
    visitors.map(async (v) => {
      const events = await prisma.analyticsEvent.findMany({
        where: { visitorId: v.visitorId },
        select: {
          durationSeconds: true,
          articleId: true,
          article: { select: { title: true, slug: true } },
        },
      })

      const totalDurationSeconds = events
        .map((e) => e.durationSeconds ?? 0)
        .reduce((sum, d) => sum + d, 0)

      // Find the most-visited article.
      const articleCounts = new Map<string, { title: string; slug: string; count: number }>()
      for (const e of events) {
        if (!e.articleId || !e.article) continue
        const existing = articleCounts.get(e.articleId)
        if (existing) {
          existing.count += 1
        } else {
          articleCounts.set(e.articleId, { title: e.article.title, slug: e.article.slug, count: 1 })
        }
      }
      const topArticle = [...articleCounts.values()].sort((a, b) => b.count - a.count)[0] ?? null

      return {
        ...v,
        totalDurationSeconds,
        topArticleTitle: topArticle?.title ?? null,
        topArticleSlug: topArticle?.slug ?? null,
        topArticleViews: topArticle?.count ?? 0,
        eventCount: events.length,
      }
    }),
  )

  return {
    items,
    meta: pageMeta(total, query.page, query.pageSize),
  }
}

/** 访客详情里的评论摘要（不含邮箱等敏感字段）。 */
export type VisitorComment = {
  id: string
  content: string
  status: 'PENDING' | 'APPROVED' | 'SPAM' | 'TRASHED'
  guestName: string | null
  guestEmail: string | null
  guestLink: string | null
  createdAt: Date
  article: { title: string; slug: string } | null
}

export type VisitorDetail = {
  visitorId: string
  firstSeenAt: Date
  lastSeenAt: Date
  visitCount: number
  totalDurationSeconds: number
  eventCount: number
  topArticles: Array<{ title: string; slug: string; views: number; visitors: number }>
  topCategories: Array<{ title: string; slug: string; views: number }>
  topTags: Array<{ title: string; slug: string; views: number }>
  topReferrers: Array<{ referrer: string; count: number }>
  fingerprints: Array<{ browserFingerprint: string; count: number }>
  hardwareInfos: Array<{ hardware: string; count: number }>
  topCountries: Array<{ country: string; count: number }>
  topBrowsers: Array<{ browser: string; count: number }>
  topSystems: Array<{ os: string; count: number }>
  comments: VisitorComment[]
  recentVisits: AnalyticsVisitRecord[]
}

export async function getVisitorDetail(visitorId: string): Promise<VisitorDetail | null> {
  const prisma = getPrisma()
  const visitor = await prisma.visitor.findUnique({ where: { visitorId } })
  if (!visitor) return null

  const events = await prisma.analyticsEvent.findMany({
    where: { visitorId },
    orderBy: { createdAt: 'desc' },
    include: {
      article: { select: { title: true, slug: true } },
      category: { select: { name: true, slug: true } },
      tag: { select: { name: true, slug: true } },
    },
  })

  const totalDurationSeconds = events.map((e) => e.durationSeconds ?? 0).reduce((s, d) => s + d, 0)

  // Article stats
  const articleMap = new Map<string, { title: string; slug: string; views: number; visitors: Set<string> }>()
  for (const e of events) {
    if (!e.articleId || !e.article) continue
    const existing = articleMap.get(e.articleId)
    if (existing) { existing.views++; if (e.visitorId) existing.visitors.add(e.visitorId) }
    else articleMap.set(e.articleId, { title: e.article.title, slug: e.article.slug, views: 1, visitors: new Set(e.visitorId ? [e.visitorId] : []) })
  }
  const topArticles = [...articleMap.values()].map(a => ({ title: a.title, slug: a.slug, views: a.views, visitors: a.visitors.size })).sort((a, b) => b.views - a.views)

  // Category stats
  const catMap = new Map<string, { title: string; slug: string; views: number }>()
  for (const e of events) {
    if (!e.categoryId || !e.category) continue
    const ex = catMap.get(e.categoryId)
    if (ex) ex.views++
    else catMap.set(e.categoryId, { title: e.category.name, slug: e.category.slug, views: 1 })
  }
  const topCategories = [...catMap.values()].sort((a, b) => b.views - a.views)

  // Tag stats
  const tagMap = new Map<string, { title: string; slug: string; views: number }>()
  for (const e of events) {
    if (!e.tagId || !e.tag) continue
    const ex = tagMap.get(e.tagId)
    if (ex) ex.views++
    else tagMap.set(e.tagId, { title: e.tag.name, slug: e.tag.slug, views: 1 })
  }
  const topTags = [...tagMap.values()].sort((a, b) => b.views - a.views)

  // Referrer stats
  const refMap = new Map<string, number>()
  for (const e of events) {
    if (!e.referrer || e.referrer === '') continue
    refMap.set(e.referrer, (refMap.get(e.referrer) ?? 0) + 1)
  }
  const topReferrers = [...refMap.entries()].map(([referrer, count]) => ({ referrer, count })).sort((a, b) => b.count - a.count)

  // Fingerprint stats
  const fpMap = new Map<string, number>()
  for (const e of events) {
    if (!e.browserFingerprint) continue
    fpMap.set(e.browserFingerprint, (fpMap.get(e.browserFingerprint) ?? 0) + 1)
  }
  const fingerprints = [...fpMap.entries()].map(([browserFingerprint, count]) => ({ browserFingerprint, count })).sort((a, b) => b.count - a.count)

  // Hardware stats
  const hwMap = new Map<string, number>()
  for (const e of events) {
    if (!e.hardware) continue
    hwMap.set(e.hardware, (hwMap.get(e.hardware) ?? 0) + 1)
  }
  const hardwareInfos = [...hwMap.entries()].map(([hardware, count]) => ({ hardware, count })).sort((a, b) => b.count - a.count)

  // Country stats
  const countryMap = new Map<string, number>()
  for (const e of events) {
    const c = e.country ?? '未知'
    countryMap.set(c, (countryMap.get(c) ?? 0) + 1)
  }
  const topCountries = [...countryMap.entries()].map(([country, count]) => ({ country, count })).sort((a, b) => b.count - a.count)

  // Browser/OS stats
  const browserMap = new Map<string, number>()
  const osMap = new Map<string, number>()
  for (const e of events) {
    const b = parseBrowser(e.userAgent)
    browserMap.set(b, (browserMap.get(b) ?? 0) + 1)
    const os = parseOperatingSystem(e.userAgent)
    osMap.set(os, (osMap.get(os) ?? 0) + 1)
  }
  const topBrowsers = [...browserMap.entries()].map(([browser, count]) => ({ browser, count })).sort((a, b) => b.count - a.count)
  const topSystems = [...osMap.entries()].map(([os, count]) => ({ os, count })).sort((a, b) => b.count - a.count)

  const comments = (await prisma.comment.findMany({
    where: { visitorId },
    orderBy: { createdAt: 'desc' },
    include: { article: { select: { title: true, slug: true } } },
  })).map((c) => ({ id: c.id, content: c.content, status: c.status, guestName: c.guestName, guestEmail: c.guestEmail, guestLink: c.guestLink, createdAt: c.createdAt, article: c.article }))

  return {
    visitorId: visitor.visitorId,
    firstSeenAt: visitor.firstSeenAt,
    lastSeenAt: visitor.lastSeenAt,
    visitCount: visitor.visitCount,
    totalDurationSeconds,
    eventCount: events.length,
    topArticles,
    topCategories,
    topTags,
    topReferrers,
    fingerprints,
    hardwareInfos,
    topCountries,
    topBrowsers,
    topSystems,
    recentVisits: events.slice(0, 10).map(serializeVisitRecord),
    comments,
  }
}
