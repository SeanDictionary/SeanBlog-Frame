import { adminLogActor } from '@/lib/services/operation-log-service'
import { randomUUID } from 'node:crypto'

import { getPrisma } from '@/lib/prisma'
import { Prisma } from '@prisma/client'
import packageJson from '@/../package.json'
import type { TaskContext, TaskDefinition, TaskLogEntry, TaskLogLevel } from './types'

const MAX_MESSAGE_LENGTH = 4000
const MAX_DATA_LENGTH = 4000
const MAX_LOG_ENTRIES = 5000
const FLUSH_INTERVAL_MS = 3000
/** 运行中的记录超过该时长仍未结束，视为进程重启导致的中断 */
const STALE_RUNNING_MS = 2 * 60 * 60 * 1000

const running = new Map<string, string>()

export function isTaskRunning(taskKey: string) {
  return running.has(taskKey)
}

export function getRunningRunId(taskKey: string) {
  return running.get(taskKey) ?? null
}

function truncate(value: string, max: number) {
  return value.length > max ? `${value.slice(0, max)}…[截断，共 ${value.length} 字符]` : value
}

function serializeData(data: unknown) {
  if (data === undefined) return undefined
  try {
    return truncate(typeof data === 'string' ? data : JSON.stringify(data), MAX_DATA_LENGTH)
  } catch {
    return '[无法序列化]'
  }
}

/** 创建运行上下文：日志先在内存累积，按间隔与结束时落库。 */
function createContext(runId: string, onFlush: () => void) {
  const entries: TaskLogEntry[] = []
  let dropped = 0
  let stats: Record<string, unknown> = {}
  const appVersion = String(packageJson.version)

  const push = (level: TaskLogLevel, message: string, data?: unknown) => {
    if (entries.length >= MAX_LOG_ENTRIES) { dropped++; return }
    entries.push({ t: new Date().toISOString(), level, m: truncate(String(message), MAX_MESSAGE_LENGTH), d: serializeData(data) })
  }

  const ctx: TaskContext = {
    runId,
    appVersion,
    log: {
      debug: (m, d) => push('debug', m, d),
      info: (m, d) => push('info', m, d),
      warn: (m, d) => push('warn', m, d),
      error: (m, d) => push('error', m, d),
    },
    progress: (current, total, label) => {
      stats = { ...stats, progress: { current, total, label } }
      push('info', `进度 ${current}/${total}${label ? `：${label}` : ''}`)
      onFlush()
    },
    setStats: (next) => { stats = { ...stats, ...next } },
    getStats: () => stats,
  }

  return {
    ctx,
    entries: () => entries,
    dropped: () => dropped,
    stats: () => stats,
  }
}

/**
 * 启动任务：创建运行记录并立即返回；任务在后台执行，期间按间隔落库日志，结束后写最终状态。
 * 同一任务同一时间只允许一个运行。
 */
export async function startTask(
  task: TaskDefinition,
  actor: { id?: string | null; name?: string | null } | null,
): Promise<{ runId: string }> {
  if (running.has(task.key)) throw new Error(`任务「${task.name}」正在运行中。`)
  const prisma = getPrisma()
  // 数据库级锁：taskKey 为主键，已在运行时插入会抛 P2002，多实例部署也不会重复启动
  // 进程重启会留下孤儿锁：没有运行中的记录时先清掉，再重新加锁
  if (await prisma.maintenanceTaskRun.count({ where: { taskKey: task.key, status: 'running' } }) === 0) {
    await prisma.maintenanceTaskLock.deleteMany({ where: { taskKey: task.key } })
  }
  const lockRunId = randomUUID()
  try {
    await prisma.maintenanceTaskLock.create({ data: { taskKey: task.key, runId: lockRunId } })
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new Error(`任务「${task.name}」正在运行中。`)
    }
    throw error
  }
  const run = await prisma.maintenanceTaskRun.create({
    data: {
      taskKey: task.key,
      taskName: task.name,
      trigger: 'manual',
      status: 'running',
      appVersion: String(packageJson.version),
      actorId: actor?.id ?? null,
      actorName: actor?.name ?? null,
      logs: [],
    },
  })
  running.set(task.key, run.id)

  await prisma.operationLog.create({
    data: {
      actorId: actor?.id ?? null,
      actorName: actor?.name ?? null,
      actorType: actor ? 'admin' : 'system',
      module: 'maintenance',
      action: 'run-start',
      targetType: 'maintenance-task',
      targetId: task.key,
      summary: `启动任务：${task.name}（运行记录 ${run.id}）`,
      result: 'SUCCESS',
      metadata: { runId: run.id, taskKey: task.key, appVersion: String(packageJson.version), runUrl: `/admin/tasks/runs/${run.id}` },
    },
  }).catch((error) => console.error('[maintenance] failed to write run-start log', error))

  void execute(task, run.id, actor)
  return { runId: run.id }
}

async function execute(task: TaskDefinition, runId: string, actor: { id?: string | null; name?: string | null } | null) {
  const prisma = getPrisma()
  const state = createContext(runId, () => { void flush(runId, state) })
  const startedAt = Date.now()

  const flushStats = async (final: { status: 'success' | 'failed'; summary?: string; error?: string }) => {
    const dropped = state.dropped()
    const logs = state.entries()
    if (dropped > 0) logs.push({ t: new Date().toISOString(), level: 'warn', m: `日志条数超过上限 ${MAX_LOG_ENTRIES}，后续 ${dropped} 条未记录。` })
    await prisma.maintenanceTaskRun.update({
      where: { id: runId },
      data: {
        status: final.status,
        finishedAt: new Date(),
        durationMs: Date.now() - startedAt,
        summary: final.summary ?? null,
        error: final.error ? truncate(final.error, 2000) : null,
        stats: state.stats() as Prisma.InputJsonValue,
        logCount: logs.length,
        logs: logs as unknown as Prisma.InputJsonValue,
      },
    }).catch((error) => console.error('[maintenance] failed to persist run', error))
  }

  let result: { status: 'success' | 'failed'; summary?: string; error?: string }
  try {
    state.ctx.log.info(`任务开始：${task.name}`, { taskKey: task.key, appVersion: state.ctx.appVersion, actor: actor?.name ?? null })
    const outcome = await task.run(state.ctx)
    result = { status: 'success', summary: outcome.summary }
    state.ctx.log.info(`任务完成：${outcome.summary}`)
  } catch (error) {
    const message = error instanceof Error ? (error.stack ?? error.message) : String(error)
    state.ctx.log.error(`任务失败：${error instanceof Error ? error.message : String(error)}`)
    result = { status: 'failed', error: message }
  } finally {
    running.delete(task.key)
    await prisma.maintenanceTaskLock.deleteMany({ where: { taskKey: task.key, runId } }).catch(() => undefined)
  }

  await flushStats(result)

  await prisma.operationLog.create({
    data: {
      actorId: actor?.id ?? null,
      actorName: actor?.name ?? null,
      actorType: actor ? 'admin' : 'system',
      module: 'maintenance',
      action: 'run',
      targetType: 'maintenance-task',
      targetId: task.key,
      summary: result.status === 'success'
        ? `任务完成：${task.name}，${result.summary ?? ''}`
        : `任务失败：${task.name}，${result.error?.split('\n')[0] ?? ''}`,
      result: result.status === 'success' ? 'SUCCESS' : 'FAILURE',
      errorCode: result.status === 'failed' ? 'TASK_FAILED' : undefined,
      errorMessage: result.status === 'failed' ? truncate(result.error ?? '', 500) : undefined,
      metadata: { runId, taskKey: task.key, durationMs: Date.now() - startedAt, logCount: state.entries().length, stats: state.stats() as Prisma.InputJsonObject, runUrl: `/admin/tasks/runs/${runId}` },
    },
  }).catch((error) => console.error('[maintenance] failed to write run-result log', error))
}

async function flush(runId: string, state: ReturnType<typeof createContext>) {
  await getPrisma().maintenanceTaskRun.update({
    where: { id: runId },
    data: { logs: state.entries() as unknown as Prisma.InputJsonValue, logCount: state.entries().length, stats: state.stats() as Prisma.InputJsonValue },
  }).catch(() => undefined)
}

/** 把遗留的 running 记录（进程重启导致）标记为 interrupted；返回受影响条数。 */
export async function markInterruptedRuns() {
  const cutoff = new Date(Date.now() - STALE_RUNNING_MS)
  const inMemory = [...running.values()]
  const result = await getPrisma().maintenanceTaskRun.updateMany({
    where: { status: 'running', startedAt: { lt: cutoff }, taskKey: { notIn: ['framework-update', 'framework-rollback'] }, ...(inMemory.length ? { id: { notIn: inMemory } } : {}) },
    data: { status: 'interrupted', finishedAt: new Date(), error: '运行超时未结束（可能因服务重启中断）' },
  })
  return result.count
}

export function taskActor(session: { user?: { id?: string | null; name?: string | null } } | null) {
  return adminLogActor(session)
}
