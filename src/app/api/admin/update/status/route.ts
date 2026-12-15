import { handleApiError, json } from '@/lib/api/response'
import { requireAdmin } from '@/lib/auth.utils'
import { acknowledgeFinishedRun, getUpdateStatus, isUpdaterReachable } from '@/lib/services/update-service'

/** 更新运行状态与增量日志；服务重启后的首次调用会把已结束运行的结果补记到操作日志。 */
export async function GET(request: Request) {
  try {
    const session = await requireAdmin()
    if (!(await isUpdaterReachable())) {
      return json({ available: false, state: null })
    }
    const url = new URL(request.url)
    const offset = Number(url.searchParams.get('offset') || 0)
    const state = await getUpdateStatus(offset)
    await acknowledgeFinishedRun(state, { id: session.user.id, name: session.user.name })
    return json({ available: true, state })
  } catch (error) {
    return handleApiError(error, { request, module: 'system', action: 'upgrade-status', targetType: 'deployment' })
  }
}
