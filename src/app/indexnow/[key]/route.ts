import { INDEXNOW_KEY_SETTING } from '@/lib/search-engine-push'
import { getSiteSettingsMapSafe } from '@/lib/services/setting-service'

export const dynamic = 'force-dynamic'

/** IndexNow key 文件：GET /indexnow/<key>.txt 返回 key 本身（供 Bing 等校验站点所有权）。 */
export async function GET(_request: Request, { params }: { params: Promise<{ key: string }> }) {
  const { key: rawKey } = await params
  const key = rawKey.replace(/\.txt$/i, '')
  const configured = (await getSiteSettingsMapSafe())[INDEXNOW_KEY_SETTING]
  if (typeof configured !== 'string' || !configured || configured !== key) {
    return new Response('Not Found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } })
  }
  return new Response(key, { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=300' } })
}
