import { conflict, notFound } from '@/lib/api/errors'
import { handleApiError, json } from '@/lib/api/response'
import { requireSameOriginRequest } from '@/lib/api/request-guard'
import { requireAdmin } from '@/lib/auth.utils'
import { getTask } from '@/lib/maintenance/registry'
import { getRunningRunId, startTask, taskActor } from '@/lib/maintenance/runner'

/** 启动一次任务运行（后台执行，立即返回运行记录 id）。 */
export async function POST(request: Request, { params }: { params: Promise<{ key: string }> }) {
  try {
    const session = await requireAdmin()
    requireSameOriginRequest(request)

    const { key } = await params
    const task = getTask(key)
    if (!task) throw notFound('Task not found.')

    const runningId = getRunningRunId(key)
    if (runningId) throw conflict('Task is already running.')

    const { runId } = await startTask(task, taskActor(session))
    return json({ runId, status: 'running' }, { status: 202 })
  } catch (error) {
    return handleApiError(error)
  }
}
