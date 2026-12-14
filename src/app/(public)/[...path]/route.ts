import { INDEXNOW_KEY_PATTERN, INDEXNOW_KEY_SETTING } from '@/lib/search-engine-push'
import { getSiteSettingsMapSafe } from '@/lib/services/setting-service'
import { renderNotFoundResponse } from '@/lib/theme/render-service'

export const dynamic = 'force-dynamic'

// 兜底 catch-all：所有未匹配到更具体路由的前台路径（含真正不存在的路径）
// 都在这里返回 404。主题提供 404.hbs 时走主题模板，否则回退到平台内置 404 页。
// 选用必选 catch-all [...path]（而非 [[...path]]）是为了不与根 route.ts（首页 /）冲突。
// 例外：IndexNow 要求 key 文件可按根目录 /<key>.txt 访问（默认校验位置），这里直接命中返回。
export async function GET(_request: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const { path } = await params
  const [first] = path
  if (first && INDEXNOW_KEY_PATTERN.test(first.replace(/\.txt$/, ''))) {
    const configured = (await getSiteSettingsMapSafe())[INDEXNOW_KEY_SETTING]
    if (configured === first.replace(/\.txt$/, '')) {
      return new Response(configured as string, { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=300' } })
    }
  }
  return renderNotFoundResponse()
}
