import { notFound } from '@/lib/api/errors'
import { getPrisma } from '@/lib/prisma'
import type { Prisma } from '@prisma/client'
import { frameworkUpdateTasks, maintenanceTasks } from './registry'
import { getRunningRunId, isTaskRunning, markInterruptedRuns } from './runner'
import { syncRunningUpdateRuns } from '@/lib/services/update-service'
import type { TaskDefinition, TaskLogEntry, TaskRunRecord, TaskRunStatus } from './types'

const STATUS_VALUES: TaskRunStatus[] = ['running', 'success', 'failed', 'interrupted']

/** 与 /api/admin/version 相同的语义化版本比较；无法解析返回 0。 */
function compareSemver(left: string, right: string) {
  const parse = (value: string) => value.replace(/^v/i, '').split(/[.+-]/)[0].split('.').map((p) => Number.parseInt(p, 10)).filter((n) => Number.isFinite(n))
  const l = parse(left)
  const r = parse(right)
  for (let i = 0; i < Math.max(l.length, r.length); i++) {
    const a = l[i] ?? 0
    const b = r[i] ?? 0
    if (a !== b) return a < b ? -1 : 1
  }
  return 0
}

function toRunRecord(run: Omit<Prisma.MaintenanceTaskRunGetPayload<Record<string, never>>, 'logs'> & { logs?: unknown }): TaskRunRecord {
  const { logs: _, ...rest } = run
  return { ...rest, stats: rest.stats ?? null }
}

export type TaskListItem = Omit<TaskDefinition, 'run'> & {
  running: boolean
  runningRunId: string | null
  lastRun: TaskRunRecord | null
  /** 升级任务：当前版本尚未成功运行过 */
  needsRun: boolean
}

export async function listTasks(): Promise<TaskListItem[]> {
  await markInterruptedRuns()
  const prisma = getPrisma()

  return Promise.all([...maintenanceTasks, ...frameworkUpdateTasks.map((task) => ({ ...task, run: async () => ({ summary: '' }) }))].map(async (task): Promise<TaskListItem> => {
    const last = await prisma.maintenanceTaskRun.findFirst({ where: { taskKey: task.key }, orderBy: { startedAt: 'desc' }, omit: { logs: true } })
    const lastRun = last ? toRunRecord(last) : null
    // 升级任务：没有任何一次成功运行的 appVersion ≥ sinceVersion 时提示需要运行
    const needsRun = Boolean(task.sinceVersion)
      && (lastRun === null || lastRun.status !== 'success' || compareSemver(lastRun.appVersion, task.sinceVersion!) < 0)
    const { run: _run, ...definition } = task
    return {
      ...definition,
      running: isTaskRunning(task.key),
      runningRunId: getRunningRunId(task.key),
      lastRun,
      needsRun,
    }
  }))
}

export async function listRuns(input: { page: number; pageSize: number; taskKey?: string; status?: TaskRunStatus }) {
  await markInterruptedRuns()
  await syncRunningUpdateRuns().catch(() => undefined)
  const where = {
    ...(input.taskKey ? { taskKey: input.taskKey } : {}),
    ...(input.status ? { status: input.status } : {}),
  }
  const prisma = getPrisma()
  const [total, runs] = await Promise.all([
    prisma.maintenanceTaskRun.count({ where }),
    prisma.maintenanceTaskRun.findMany({ where, orderBy: { startedAt: 'desc' }, skip: (input.page - 1) * input.pageSize, take: input.pageSize, omit: { logs: true } }),
  ])
  const pageCount = Math.max(1, Math.ceil(total / input.pageSize))
  return {
    items: runs.map(toRunRecord),
    meta: { total, page: input.page, pageSize: input.pageSize, pageCount },
  }
}

export async function getRun(id: string) {
  await markInterruptedRuns()
  await syncRunningUpdateRuns().catch(() => undefined)
  const run = await getPrisma().maintenanceTaskRun.findUnique({ where: { id } })
  if (!run) throw notFound('Task run not found.')
  const logs = Array.isArray(run.logs) ? (run.logs as TaskLogEntry[]) : []
  return { ...toRunRecord(run), logs }
}

export function isTaskRunStatus(value: unknown): value is TaskRunStatus {
  return typeof value === 'string' && STATUS_VALUES.includes(value as TaskRunStatus)
}
