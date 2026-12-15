/**
 * 后台一键更新：app 不直接操作 Docker，而是调用 compose 内网的 updater 服务
 * （scripts/updater-server.mjs，复用 app 镜像、挂载 Docker socket），
 * 由它在部署目录执行 install.sh（备份 → 拉取 app 镜像 → 重建 → 健康检查）。
 * 更新期间 app 会被重建而短暂不可用；输出由 updater 持续写入文件，app 恢复后继续读取。
 */
import { readFileSync } from 'node:fs'

import { recordOperationLog } from '@/lib/services/operation-log-service'
import { getSetting, upsertSetting } from '@/lib/services/setting-service'

const UPDATER_URL = process.env.UPDATER_URL ?? 'http://updater:8080'
const SECRETS_DIR = process.env.SECRETS_DIRECTORY ?? '/run/secrets'
const ACK_SETTING_KEY = 'updateResultAcknowledgedAt'

export type UpdateRunState = {
  id: string | null
  mode: 'upgrade' | 'rollback' | null
  startedAt: string | null
  finishedAt: string | null
  exitCode: number | null
  error: string | null
  running: boolean
  log: string
  nextOffset: number
}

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
  return data
}

/** 启动升级或回退；updater 正在运行时返回 running 状态而不重复启动。 */
export async function startUpdate(mode: 'upgrade' | 'rollback'): Promise<UpdateRunState> {
  try {
    return normalize(await callUpdater('/run', { method: 'POST', body: JSON.stringify({ mode }) }))
  } catch (error) {
    if ((error as Error).message === 'conflict') return normalize(await callUpdater('/status'))
    throw error
  }
}

export async function getUpdateStatus(offset = 0): Promise<UpdateRunState> {
  return normalize(await callUpdater(`/status?offset=${Math.max(0, Math.floor(offset))}`))
}

/** 服务重启后 app 重新启动时调用：updater 不在线（未启用 / 启动中）视为不可用。 */
export async function isUpdaterReachable() {
  if (!readToken()) return false
  try {
    await callUpdater('/status')
    return true
  } catch {
    return false
  }
}

function normalize(data: Record<string, unknown>): UpdateRunState {
  const finishedAt = (data.finishedAt as string | null) ?? null
  return {
    id: (data.id as string | null) ?? null,
    mode: (data.mode as 'upgrade' | 'rollback' | null) ?? null,
    startedAt: (data.startedAt as string | null) ?? null,
    finishedAt: finishedAt,
    exitCode: (data.exitCode as number | null) ?? null,
    error: (data.error as string | null) ?? null,
    running: Boolean(data.id) && !finishedAt,
    log: (data.log as string) ?? '',
    nextOffset: Number(data.nextOffset ?? 0),
  }
}

/**
 * 若 updater 报告的上一次运行已结束且尚未写入操作日志（以 finishedAt 去重），
 * 记录一条结果日志。app 在更新期间会重启，因此结果由重启后的首次状态查询补记。
 */
export async function acknowledgeFinishedRun(state: UpdateRunState, actor: { id?: string | null; name?: string | null } | null) {
  if (!state.finishedAt || !state.id) return
  const acknowledged = String((await getSetting(ACK_SETTING_KEY).catch(() => null))?.value ?? '')
  if (acknowledged === state.finishedAt) return
  const ok = state.exitCode === 0
  await recordOperationLog({
    actor,
    module: 'system',
    action: state.mode === 'rollback' ? 'rollback' : 'upgrade',
    targetType: 'deployment',
    targetId: state.id,
    summary: ok
      ? `框架${state.mode === 'rollback' ? '回退' : '更新'}完成（updater 运行 ${state.id}）`
      : `框架${state.mode === 'rollback' ? '回退' : '更新'}失败：退出码 ${state.exitCode}${state.error ? `，${state.error}` : ''}`,
    result: ok ? 'SUCCESS' : 'FAILURE',
    error: ok ? undefined : new Error(`exit code ${state.exitCode ?? 'unknown'}`),
    metadata: { runId: state.id, mode: state.mode, startedAt: state.startedAt, finishedAt: state.finishedAt, exitCode: state.exitCode, logTail: state.log.slice(-1500) },
  })
  await upsertSetting(ACK_SETTING_KEY, state.finishedAt).catch(() => undefined)
}
