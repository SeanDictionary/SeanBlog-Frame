import packageJson from '@/../package.json'
import { markdownToHtml } from '@/lib/content/markdown'
import { handleApiError, json } from '@/lib/api/response'
import { requireAdmin } from '@/lib/auth.utils'

const REPO = 'SeanDictionary/SeanBlog-Frame'

export type VersionCheckResult = {
  current: string
  latest: string | null
  hasUpdate: boolean
  checkedAt: string
  /** 最新 Release 的说明（Markdown 原文）与用文章渲染管线生成的 HTML */
  releaseNotes: string | null
  releaseNotesHtml: string | null
  releaseUrl: string | null
  publishedAt: string | null
}

type CachedCheck = { result: VersionCheckResult; expiresAt: number }

const CACHE_TTL_MS = 5 * 60_000
let cache: CachedCheck | null = null

/** 简单语义化版本比较；无法解析的段视为 0。返回 -1/0/1。 */
function compareSemver(left: string, right: string) {
  const parse = (value: string) => value
    .replace(/^v/i, '')
    .split(/[.+-]/)[0]
    .split('.')
    .map((part) => Number.parseInt(part, 10))
    .filter((n) => Number.isFinite(n))
  const l = parse(left)
  const r = parse(right)
  if (!l.length || !r.length) return 0
  for (let i = 0; i < Math.max(l.length, r.length); i += 1) {
    const a = l[i] ?? 0
    const b = r[i] ?? 0
    if (a !== b) return a < b ? -1 : 1
  }
  return 0
}

type LatestRelease = { tag: string; notes: string; url: string | null; publishedAt: string | null }

async function fetchLatestRelease(): Promise<LatestRelease | null> {
  // GitHub 未授权速率限制 60/小时/IP；调用方已有 5 分钟内存缓存兜底。
  const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
    headers: { accept: 'application/vnd.github+json', 'user-agent': 'SeanBlog-Frame' },
    next: { revalidate: 0 },
  })
  if (res.status === 404) return null // 仓库尚无 release
  if (!res.ok) {
    // 403 多为未授权调用的速率限制（60 次/小时/IP）；向上抛出，让前端显示“检查失败”而不是误报“已是最新”
    const retryAfter = res.headers.get('x-ratelimit-reset')
    throw new Error(`GitHub releases/latest responded ${res.status}${retryAfter ? ` (rate limit resets at ${new Date(Number(retryAfter) * 1000).toISOString()})` : ''}`)
  }
  const data = (await res.json()) as { tag_name?: string; body?: string | null; html_url?: string; published_at?: string | null }
  const tag = typeof data.tag_name === 'string' && data.tag_name.trim() ? data.tag_name.trim() : null
  if (!tag) return null
  return { tag, notes: (data.body ?? '').slice(0, 20_000), url: data.html_url ?? null, publishedAt: data.published_at ?? null }
}

async function performCheck(): Promise<VersionCheckResult> {
  const current = String(packageJson.version)
  // 查询失败直接抛出：由 handleApiError 返回 502，前端据此显示“检查失败”；失败结果不写入缓存
  const release = await fetchLatestRelease()
  return {
    current,
    latest: release?.tag ?? null,
    releaseNotesHtml: release?.notes ? await markdownToHtml(release.notes) : null,
    hasUpdate: release ? compareSemver(current, release.tag) < 0 : false,
    checkedAt: new Date().toISOString(),
    releaseNotes: release?.notes ?? null,
    releaseUrl: release?.url ?? null,
    publishedAt: release?.publishedAt ?? null,
  }
}

export async function GET() {
  try {
    await requireAdmin()

    const now = Date.now()
    if (cache && cache.expiresAt > now) {
      return json(cache.result)
    }

    const result = await performCheck()
    cache = { result, expiresAt: now + CACHE_TTL_MS }
    return json(result)
  } catch (error) {
    return handleApiError(error)
  }
}
