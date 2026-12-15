import { handleApiError, json } from '@/lib/api/response'
import { requireAdmin } from '@/lib/auth.utils'
import { listRuns, isTaskRunStatus } from '@/lib/maintenance/service'

/** 任务运行历史（分页，可按任务 / 状态筛选，不含日志正文）。 */
export async function GET(request: Request) {
  try {
    await requireAdmin()
    const url = new URL(request.url)
    const page = Math.max(1, Number(url.searchParams.get('page')) || 1)
    const pageSize = Math.min(100, Math.max(1, Number(url.searchParams.get('pageSize')) || 20))
    const taskKey = url.searchParams.get('taskKey') || undefined
    const statusParam = url.searchParams.get('status') || undefined
    const status = statusParam && isTaskRunStatus(statusParam) ? statusParam : undefined
    return json(await listRuns({ page, pageSize, taskKey, status }))
  } catch (error) {
    return handleApiError(error)
  }
}
