/**
 * 后台「框架更新 / 回退」任务。
 *
 * app 不直接操作 Docker：调用 compose 内网的 updater 服务（scripts/updater-server.mjs）
 * 在部署目录执行 install.sh，updater 把脚本的原始 stdout / stderr 逐字写入日志文件。
 * 本模块把这段输出原样追加到任务运行记录（MaintenanceTaskRun），因此刷新页面或
 * 应用重启后仍可在「任务历史」查看完整输出；运行状态由 updater 的退出码决定。
 */
import { parseTaskOutput } from '@/lib/maintenance/output-format'
import { readFileSync } from 'node:fs'

import { getPrisma } from '@/lib/prisma'
import { recordOperationLog } from '@/lib/services/operation-log-service'

const UPDATER_URL = process.env.UPDATER_URL ?? 'http://updater:8080'
const SECRETS_DIR = process.env.SECRETS_DIRECTORY ?? '/run/secrets'
const SYNC_CHUNK_LIMIT = 200_000

export const UPDATE_TASK_KEYS = {
  upgrade: 'framework-update',
  rollback: 'framework-rollback',
} as const

const TASK_NAMES = { [UPDATE_TASK_KEYS.upgrade]: '框架更新', [UPDATE_TASK_KEYS.rollback]: '框架回退' } as const

export type UpdaterState = {
  id: string | null
  mode: 'upgrade' | 'rollback' | null
  startedAt: string | null
  finishedAt: string | null
  exitCode: number | null
  error: string | null
  log: string
  nextOffset: number
}

type RunStats = { updaterRunId?: string; offset?: number; targetTag?: string; fromVersion?: string; remainder?: string }

function readToken() {
  try {
    return readFileSync(`${SECRETS_DIR}/update_token`, 'utf8').trim()
  } catch {
    return ''
  }
}

export function isUpdateAvailable() {
  return Boolean(readToken())
}

async function callUpdater(path: string, init?: RequestInit) {
  const token = readToken()
  if (!token) throw new Error('update token unavailable')
  const response = await fetch(`${UPDATER_URL}${path}`, {
    ...init,
    headers: { 'content-type': 'application/json', 'x-update-token': token },
    signal: AbortSignal.timeout(15_000),
    cache: 'no-store',
  })
  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>
  if (!response.ok) throw new Error((data.error as string) || `updater responded ${response.status}`)
  return data as unknown as UpdaterState
}

export function isUpdateTaskKey(key: string) {
  return key === UPDATE_TASK_KEYS.upgrade || key === UPDATE_TASK_KEYS.rollback
}

/**
 * 启动更新 / 回退：创建运行记录并触发 updater。updater 已有运行中的任务时直接沿用其输出，
 * 新建一条记录跟踪它（不会重复启动）。
 */
export async function startUpdate(input: { mode: 'upgrade' | 'rollback'; targetTag: string | null; actor: { id?: string | null; name?: string | null } | null }) {
  const taskKey = input.mode === 'rollback' ? UPDATE_TASK_KEYS.rollback : UPDATE_TASK_KEYS.upgrade
  const version = String((await import('@/../package.json')).default.version)
  const run = await getPrisma().maintenanceTaskRun.create({
    data: {
      taskKey,
      taskName: TASK_NAMES[taskKey],
      trigger: 'manual',
      status: 'running',
      appVersion: version,
      actorId: input.actor?.id ?? null,
      actorName: input.actor?.name ?? null,
      logs: [],
      stats: { targetTag: input.targetTag, fromVersion: version },
    },
  })

  let state: UpdaterState
  try {
    state = await callUpdater('/run', { method: 'POST', body: JSON.stringify({ mode: input.mode, targetTag: input.mode === 'upgrade' ? input.targetTag?.replace(/^v/, '') ?? null : null }) })
  } catch (error) {
    await finishRun(run.id, 'failed', error instanceof Error ? error.message : String(error), String(error))
    throw error
  }

  await recordOperationLog({
    actor: input.actor,
    module: 'system',
    action: input.mode === 'rollback' ? 'rollback-start' : 'upgrade-start',
    targetType: 'maintenance-run',
    targetId: run.id,
    summary: `启动${TASK_NAMES[taskKey]}（运行记录 ${run.id}，目标 ${input.targetTag ?? 'latest'}）`,
    result: 'SUCCESS',
    metadata: { runId: run.id, updaterRunId: state.id, targetTag: input.targetTag, runUrl: `/admin/tasks/runs/${run.id}` },
  })

  return { runId: run.id }
}

/** 把 updater 的增量输出原样追加到运行记录；运行结束时写最终状态与操作日志。 */
export async function syncUpdateRun(runId: string) {
  const prisma = getPrisma()
  const run = await prisma.maintenanceTaskRun.findUnique({ where: { id: runId } })
  if (!run || !isUpdateTaskKey(run.taskKey) || run.status !== 'running') return

  const stats = (run.stats ?? {}) as RunStats
  const logs = Array.isArray(run.logs) ? (run.logs as Array<Record<string, unknown>>) : []
  let state: UpdaterState
  try {
    state = await callUpdater(`/status?offset=${Math.max(0, Math.floor(stats.offset ?? 0))}`)
  } catch {
    // updater 暂不可达（应用重启中 / 未启用）：保持 running，下次访问再同步
    return
  }

  // 按 output-format 的统一规范把原始输出逐行转换；不完整的末行留到下次续接
  let whole = `${stats.remainder ?? ''}${state.log ?? ''}`
  let truncated = false
  if (whole.length > SYNC_CHUNK_LIMIT) {
    // 单次同步有长度上限：只保留最近的部分，丢弃的部分记一条警告
    whole = whole.slice(-SYNC_CHUNK_LIMIT)
    truncated = true
  }
  const parsed = parseTaskOutput(whole)
  const nextLogs = [
    ...(truncated ? [{ t: new Date().toISOString(), level: 'warn', m: '输出过长，前面的部分未记录。' }] : []),
    ...(parsed.entries.length ? [...logs, ...parsed.entries] : logs),
  ]
  const nextStats = { ...stats, updaterRunId: state.id ?? stats.updaterRunId, offset: state.nextOffset, remainder: parsed.remainder.slice(0, 4096) }

  if (!state.finishedAt) {
    await prisma.maintenanceTaskRun.update({ where: { id: runId }, data: { logs: nextLogs as never, logCount: nextLogs.length, stats: nextStats as never } })
    return
  }

  await finishRun(runId, state.exitCode === 0 ? 'success' : 'failed', `exit code ${state.exitCode}`, state.error ?? undefined, nextLogs, nextStats)
}

async function finishRun(runId: string, status: 'success' | 'failed', summary: string, error: string | undefined, logs?: Array<Record<string, unknown>>, stats?: Record<string, unknown>) {
  const prisma = getPrisma()
  const run = await prisma.maintenanceTaskRun.findUnique({ where: { id: runId } })
  if (!run || run.status !== 'running') return
  await prisma.maintenanceTaskRun.update({
    where: { id: runId },
    data: {
      status,
      finishedAt: new Date(),
      durationMs: Date.now() - run.startedAt.getTime(),
      summary,
      error: error ?? null,
      logs: (logs ?? run.logs) as never,
      logCount: (logs ?? (run.logs as unknown[])).length,
      stats: (stats ?? run.stats) as never,
    },
  })
  await recordOperationLog({
    actor: { id: run.actorId, name: run.actorName, type: run.actorId ? 'admin' : 'system' },
    module: 'system',
    action: run.taskKey === UPDATE_TASK_KEYS.rollback ? 'rollback' : 'upgrade',
    targetType: 'maintenance-run',
    targetId: run.id,
    summary: `${run.taskName}${status === 'success' ? '完成' : '失败'}：${summary}`,
    result: status === 'success' ? 'SUCCESS' : 'FAILURE',
    error: status === 'failed' ? new Error(error ?? summary) : undefined,
    metadata: { runId: run.id, runUrl: `/admin/tasks/runs/${run.id}`, summary },
  })
}

/** 列表 / 详情访问时调用：同步进行中的更新记录。 */
export async function syncRunningUpdateRuns() {
  const running = await getPrisma().maintenanceTaskRun.findMany({ where: { status: 'running', taskKey: { in: Object.values(UPDATE_TASK_KEYS) } }, select: { id: true } })
  for (const run of running) await syncUpdateRun(run.id)
}

/** 当前进行中的更新 / 回退运行（用于弹窗显示“更新进行中”），没有则返回 null。 */
export async function getActiveUpdateRun() {
  const run = await getPrisma().maintenanceTaskRun.findFirst({
    where: { status: 'running', taskKey: { in: Object.values(UPDATE_TASK_KEYS) } },
    orderBy: { startedAt: 'desc' },
    select: { id: true, taskKey: true, taskName: true },
  })
  return run ?? null
}

/** 供更新弹窗轮询：返回运行记录的原始输出（已同步部分）。 */
export async function getUpdateRunLog(runId: string, offset: number) {
  await syncUpdateRun(runId)
  const run = await getPrisma().maintenanceTaskRun.findUnique({ where: { id: runId } })
  if (!run) return null
  const logs = (Array.isArray(run.logs) ? run.logs : []) as Array<{ m?: string }>
  const text = logs.map((entry) => entry.m ?? '').join('')
  return { status: run.status, finishedAt: run.finishedAt, exitSummary: run.summary, text: text.slice(offset), nextOffset: text.length }
}
