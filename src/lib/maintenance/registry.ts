import type { TaskDefinition } from './types'
import { pruneOperationLogsTask } from './tasks/prune-operation-logs'
import { recalcExcerptsTask } from './tasks/recalc-excerpts'
import { rerenderContentTask } from './tasks/rerender-content'

/**
 * 内置维护任务注册表。随版本新增的内容迁移任务在这里登记，并在 sinceVersion 注明起始版本，
 * 后台会据此提示“升级到该版本后需要运行”。
 */
/** 框架更新 / 回退：由侧边栏版本号弹窗发起（经 updater 服务执行），这里只登记以便在任务列表展示运行记录。 */
export const frameworkUpdateTasks: Array<Omit<TaskDefinition, 'run'>> = [
  {
    key: 'framework-update',
    name: '框架更新',
    description: '把框架升级到最新 Release（或指定版本）。先备份，再拉取新镜像并用候选容器做健康验证，通过后替换正在运行的容器。完整输出在任务历史中实时查看；在侧边栏底部的版本号处发起。',
    tags: ['部署'],
    estimatedDuration: '1–3 分钟（取决于镜像下载速度）',
  },
  {
    key: 'framework-rollback',
    name: '框架回退',
    description: '把框架回退到上一次升级前的镜像版本，数据库不变。在侧边栏底部的版本号弹窗中发起。',
    tags: ['部署'],
    estimatedDuration: '约 1 分钟',
  },
]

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
