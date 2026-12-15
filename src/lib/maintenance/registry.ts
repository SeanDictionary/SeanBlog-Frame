import type { TaskDefinition } from './types'
import { pruneOperationLogsTask } from './tasks/prune-operation-logs'
import { recalcExcerptsTask } from './tasks/recalc-excerpts'
import { rerenderContentTask } from './tasks/rerender-content'

/**
 * 内置维护任务注册表。随版本新增的内容迁移任务在这里登记，并在 sinceVersion 注明起始版本，
 * 后台会据此提示“升级到该版本后需要运行”。
 */
export const maintenanceTasks: TaskDefinition[] = [
  rerenderContentTask,
  recalcExcerptsTask,
  pruneOperationLogsTask,
]

export function getTask(key: string) {
  return maintenanceTasks.find((task) => task.key === key) ?? null
}

export function allTaskTags() {
  return [...new Set(maintenanceTasks.flatMap((task) => task.tags))].sort()
}
