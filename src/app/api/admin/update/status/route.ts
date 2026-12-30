import { notFound } from '@/lib/api/errors'
import { handleApiError, json } from '@/lib/api/response'
import { requireAdmin } from '@/lib/auth.utils'
import { getActiveUpdateRun, getUpdateRunLog } from '@/lib/services/update-service'

/**
 * 更新任务状态。带 runId 时返回该运行的增量原始输出；不带时返回当前是否有进行中的更新 / 回退。
 * app 重启期间请求会失败，前端自行重试。
 */
export async function GET(request: Request) {
  try {
    await requireAdmin()
    const url = new URL(request.url)
    const runId = url.searchParams.get('runId') ?? ''
    if (!runId) return json({ active: await getActiveUpdateRun() })
    const offset = Number(url.searchParams.get('offset') || 0)
    const result = await getUpdateRunLog(runId, Number.isFinite(offset) ? offset : 0)
    if (!result) throw notFound('Task run not found.')
    return json(result)
  } catch (error) {
    return handleApiError(error, { request, module: 'system', action: 'upgrade-status', targetType: 'deployment' })
  }
}
