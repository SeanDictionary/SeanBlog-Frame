import { handleApiError, json, parseJson } from '@/lib/api/response'
import { requireSameOriginRequest } from '@/lib/api/request-guard'
import { requireAdmin } from '@/lib/auth.utils'
import { adminLogActor, recordOperationLog } from '@/lib/services/operation-log-service'
import { isUpdateAvailable, startUpdate } from '@/lib/services/update-service'
import { z } from 'zod'

const startSchema = z.object({ mode: z.enum(['upgrade', 'rollback']).default('upgrade') }).strict()

/** 启动框架更新 / 回退（由 updater 服务执行 install.sh；app 随后被重建，前端轮询 status）。 */
export async function POST(request: Request) {
  try {
    const session = await requireAdmin()
    requireSameOriginRequest(request)
    if (!isUpdateAvailable()) {
      return json({ error: { code: 'UPDATER_UNAVAILABLE', message: '更新服务不可用：请确认已使用包含 updater 服务的 docker-compose.yml 重新执行 bash install.sh。' } }, { status: 503 })
    }
    const input = startSchema.parse(await parseJson(request))
    const state = await startUpdate(input.mode)

    await recordOperationLog({
      actor: adminLogActor(session),
      module: 'system',
      action: input.mode === 'rollback' ? 'rollback-start' : 'upgrade-start',
      targetType: 'deployment',
      targetId: state.id,
      summary: input.mode === 'rollback' ? `管理员发起框架回退（运行 ${state.id}）` : `管理员发起框架更新（运行 ${state.id}）`,
      result: 'SUCCESS',
      metadata: { runId: state.id, mode: input.mode },
      request,
    })

    return json({ state }, { status: 202 })
  } catch (error) {
    return handleApiError(error, { request, module: 'system', action: 'upgrade-start', targetType: 'deployment' })
  }
}
