import type { Metadata } from 'next'
import Link from 'next/link'
import type { Route } from 'next'
import { notFound } from 'next/navigation'

import { Badge, type BadgeTone } from '@/components/ui/badge'
import { TaskRunRefresher } from '@/components/admin/task-run-refresher'
import { formatDateTime } from '@/lib/format'
import { getRun } from '@/lib/maintenance/service'
import { isUpdateTaskKey } from '@/lib/services/update-service'
export const metadata: Metadata = { title: '任务运行详情' }

export const dynamic = 'force-dynamic'

const statusLabels = { running: '运行中', success: '成功', failed: '失败', interrupted: '中断' } as const
const statusTones: Record<keyof typeof statusLabels, BadgeTone> = { running: 'blue', success: 'green', failed: 'red', interrupted: 'neutral' }
const levelStyles: Record<string, string> = {
  debug: 'text-neutral-500 dark:text-neutral-400',
  info: 'text-neutral-800 dark:text-neutral-200',
  warn: 'text-amber-700 dark:text-amber-300',
  error: 'text-red-600 dark:text-red-400',
}

function formatDuration(ms: number | null) {
  if (ms === null) return '进行中'
  return ms < 1000 ? `${ms} ms` : ms < 60_000 ? `${(ms / 1000).toFixed(1)} 秒` : `${Math.floor(ms / 60_000)} 分 ${Math.round((ms % 60_000) / 1000)} 秒`
}

export default async function AdminTaskRunPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const run = await getRun(id).catch(() => null)
  if (!run) notFound()

  const stats = run.stats && typeof run.stats === 'object' ? (run.stats as Record<string, unknown>) : null
  const rows: Array<{ key: string; value: string }> = [
    { key: '运行记录', value: run.id },
    { key: '任务', value: `${run.taskName}（${run.taskKey}）` },
    { key: '状态', value: statusLabels[run.status] },
    { key: '开始时间', value: formatDateTime(run.startedAt) },
    { key: '结束时间', value: run.finishedAt ? formatDateTime(run.finishedAt) : '-' },
    { key: '耗时', value: formatDuration(run.durationMs) },
    { key: '触发方式', value: run.trigger === 'manual' ? '手动（后台）' : run.trigger },
    { key: '触发人', value: run.actorName ?? '系统' },
    { key: '框架版本', value: `v${run.appVersion}` },
    { key: '日志条数', value: String(run.logCount) },
  ]

  return (
    <div className="mx-auto max-w-7xl">
      <header className="mb-6">
        <Link href="/admin/tasks/runs" className="text-sm text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100"><i className="fa-solid fa-arrow-left mr-2 text-xs" aria-hidden="true" />任务历史</Link>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="mb-2 text-sm text-neutral-500">后台管理 / 任务 / 运行详情</p>
            <h1 className="flex flex-wrap items-center gap-3 text-2xl font-semibold tracking-tight">{run.taskName}<Badge tone={statusTones[run.status]}>{statusLabels[run.status]}</Badge></h1>
          </div>
          {run.status === 'running' && <TaskRunRefresher runId={run.id} status={run.status} />}
        </div>
      </header>

      <section className="rounded-lg border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-950">
        <h2 className="mb-3 font-semibold">运行信息</h2>
        <dl className="grid gap-x-8 gap-y-2 text-sm sm:grid-cols-2 lg:grid-cols-3">
          {rows.map((row) => (
            <div key={row.key} className="flex gap-2"><dt className="w-20 shrink-0 text-neutral-500">{row.key}</dt><dd className="break-all font-mono text-xs leading-6 text-neutral-800 dark:text-neutral-200">{row.value}</dd></div>
          ))}
        </dl>
        {run.summary && <p className="mt-4 border-t border-neutral-100 pt-3 text-sm dark:border-neutral-900"><span className="text-neutral-500">摘要：</span>{run.summary}</p>}
        {run.error && (
          <div className="mt-4 rounded-md border border-red-200 bg-red-50 p-3 dark:border-red-900/60 dark:bg-red-950/30">
            <p className="text-sm font-medium text-red-700 dark:text-red-300">错误</p>
            <pre className="mt-1 max-h-64 overflow-auto whitespace-pre-wrap font-mono text-xs text-red-800 dark:text-red-200">{run.error}</pre>
          </div>
        )}
        {stats !== null && (
          <div className="mt-4 border-t border-neutral-100 pt-3 dark:border-neutral-900">
            <p className="text-sm font-medium text-neutral-600 dark:text-neutral-400">统计</p>
            <pre className="mt-1 overflow-auto rounded-md bg-neutral-50 p-3 font-mono text-xs leading-5 dark:bg-neutral-900">{JSON.stringify(stats, null, 2)}</pre>
          </div>
        )}
      </section>

      <section className="mt-6 rounded-lg border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-950">
        <div className="flex items-center justify-between border-b border-neutral-200 px-5 py-3 dark:border-neutral-800">
          <h2 className="font-semibold">运行输出<span className="ml-2 text-xs font-normal text-neutral-500">{run.logs.length} 条</span></h2>
          <div className="flex flex-wrap gap-3 text-xs text-neutral-500">
            {Object.entries(levelStyles).map(([level]) => <span key={level} className={levelStyles[level]}>{level}</span>)}
          </div>
        </div>
        {isUpdateTaskKey(run.taskKey) ? (
          <pre className="max-h-[70vh] overflow-auto whitespace-pre-wrap break-all p-5 font-mono text-xs leading-5 text-neutral-800 dark:text-neutral-200">{run.logs.map((entry) => entry.m).join('') || '暂无输出。'}</pre>
        ) : (
        <div className="max-h-[70vh] overflow-auto font-mono text-xs leading-6">
          {run.logs.length === 0 && <p className="p-5 text-neutral-500">暂无输出。</p>}
          {run.logs.map((entry, index) => (
            <div key={index} className="grid grid-cols-[10rem_3.5rem_1fr] gap-3 border-b border-neutral-100 px-5 py-1.5 last:border-b-0 dark:border-neutral-900">
              <span className="text-neutral-400">{entry.t.replace('T', ' ').replace('Z', '')}</span>
              <span className={levelStyles[entry.level] ?? levelStyles.info}>{entry.level}</span>
              <span className={`whitespace-pre-wrap break-all ${levelStyles[entry.level] ?? levelStyles.info}`}>
                {entry.m}
                {entry.d && <span className="mt-0.5 block whitespace-pre-wrap break-all text-neutral-500 dark:text-neutral-400">{entry.d}</span>}
              </span>
            </div>
          ))}
        </div>
        )}
      </section>
    </div>
  )
}
