import { handleApiError, json } from '@/lib/api/response'
import { requireAdmin } from '@/lib/auth.utils'
import { getRunStatuses } from '@/lib/maintenance/service'

/**
 * 任务完成提醒轮询：按运行记录 id 批量返回状态（不含日志）。
 * 前端把手动启动的运行记录 id 记在 sessionStorage，结束后弹出全局提示。
 */
export async function GET(request: Request) {
  try {
    await requireAdmin()
    const ids = (new URL(request.url).searchParams.get('ids') ?? '')
      .split(',')
      .map((id) => id.trim())
      .filter((id) => /^[a-z0-9]{8,40}$/i.test(id))
      .slice(0, 50)
    if (ids.length === 0) return json({ items: [] })
    return json({ items: await getRunStatuses(ids) })
  } catch (error) {
    return handleApiError(error)
  }
}
