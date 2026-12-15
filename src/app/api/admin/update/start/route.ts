import { handleApiError, json, parseJson } from '@/lib/api/response'
import { requireSameOriginRequest } from '@/lib/api/request-guard'
import { requireAdmin } from '@/lib/auth.utils'
import { adminLogActor } from '@/lib/services/operation-log-service'
import { isUpdateAvailable, startUpdate } from '@/lib/services/update-service'
import { z } from 'zod'

const startSchema = z.object({ mode: z.enum(['upgrade', 'rollback']).default('upgrade'), targetTag: z.string().trim().max(64).nullable().optional() }).strict()

/** 启动框架更新 / 回退：创建任务运行记录，由 updater 服务执行 install.sh，输出实时写入任务历史。 */
export async function POST(request: Request) {
  try {
    const session = await requireAdmin()
    requireSameOriginRequest(request)
    if (!isUpdateAvailable()) {
      return json({ error: { code: 'UPDATER_UNAVAILABLE', message: '更新服务不可用：请先在服务器上执行 bash install.sh 启用 updater 服务。' } }, { status: 503 })
    }
    const input = startSchema.parse(await parseJson(request))
    const { runId } = await startUpdate({ mode: input.mode, targetTag: input.targetTag ?? null, actor: adminLogActor(session) })
    return json({ runId }, { status: 202 })
  } catch (error) {
    return handleApiError(error, { request, module: 'system', action: 'upgrade-start', targetType: 'deployment' })
  }
}
