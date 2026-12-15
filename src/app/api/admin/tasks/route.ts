import { handleApiError, json } from '@/lib/api/response'
import { requireAdmin } from '@/lib/auth.utils'
import { allTaskTags, maintenanceTasks } from '@/lib/maintenance/registry'
import { listTasks } from '@/lib/maintenance/service'

/** 任务列表：任务定义 + 最近一次运行 + 是否需要运行（升级任务）。 */
export async function GET() {
  try {
    await requireAdmin()
    const tasks = await listTasks()
    return json({ tasks, tags: allTaskTags(), total: maintenanceTasks.length })
  } catch (error) {
    return handleApiError(error)
  }
}
