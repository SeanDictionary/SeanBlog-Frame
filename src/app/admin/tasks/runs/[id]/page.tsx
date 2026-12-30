import type { Metadata } from 'next'
import Link from 'next/link'
import type { Route } from 'next'
import { notFound } from 'next/navigation'

import { AdminPageHeader } from '@/components/ui/page-header'
import { Badge } from '@/components/ui/badge'
import { Card, CardHeader } from '@/components/ui/card'
import { TaskRunLog } from '@/components/admin/task-run-log'
import { TaskRunRefresher } from '@/components/admin/task-run-refresher'
import { taskRunStatusBadges } from '@/lib/status-labels'
import { formatDateTime, formatDurationMs } from '@/lib/format'
import type { TaskOutputEntry } from '@/lib/maintenance/output-format'
import { getRun } from '@/lib/maintenance/service'
export const metadata: Metadata = { title: '任务运行详情' }

export const dynamic = 'force-dynamic'

const STATUS_STYLE: Record<string, string> = {
  running: 'border-blue-200 bg-blue-50 dark:border-blue-900 dark:bg-blue-950/30',
  success: 'border-green-200 bg-green-50 dark:border-green-900 dark:bg-green-950/30',
  failed: 'border-red-200 bg-red-50 dark:border-red-900 dark:bg-red-950/30',
  interrupted: 'border-neutral-200 bg-neutral-50 dark:border-neutral-800 dark:bg-neutral-900',
}

export default async function AdminTaskRunPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const run = await getRun(id).catch(() => null)
  if (!run) notFound()

  const status = taskRunStatusBadges[run.status]
  // 更新任务的 stats 里含有输出同步用的内部字段，不展示
  const INTERNAL_STATS = new Set(['offset', 'remainder', 'updaterRunId'])
  const rawStats = run.stats && typeof run.stats === 'object' ? (run.stats as Record<string, unknown>) : null
  const stats = rawStats ? Object.fromEntries(Object.entries(rawStats).filter(([key]) => !INTERNAL_STATS.has(key))) : null
  const hasStats = stats !== null && Object.keys(stats).length > 0
  const entries = run.logs as TaskOutputEntry[]
  const main: Array<{ key: string; value: string }> = [
    { key: '任务', value: run.taskName },
    { key: '开始时间', value: formatDateTime(run.startedAt) },
    { key: '结束时间', value: run.finishedAt ? formatDateTime(run.finishedAt) : '尚未结束' },
    { key: '耗时', value: run.durationMs === null ? '进行中' : formatDurationMs(run.durationMs) },
    { key: '触发方式', value: run.trigger === 'manual' ? '手动（后台）' : run.trigger },
    { key: '触发人', value: run.actorName ?? '系统' },
  ]
  const extra: Array<{ key: string; value: string }> = [
    { key: '框架版本', value: `v${run.appVersion}` },
    { key: '任务标识', value: run.taskKey },
    { key: '运行记录', value: run.id },
    { key: '日志条数', value: String(run.logCount) },
  ]

  return (
    <div className="mx-auto max-w-7xl">
      <AdminPageHeader
        title="任务运行详情"
        breadcrumb="后台管理 / 任务 / 运行详情"
        actions={run.status === 'running' ? <TaskRunRefresher status={run.status} /> : (
          <Link href={"/admin/tasks/runs" as Route} className="text-sm text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100">
            <i className="fa-solid fa-arrow-left mr-2 text-xs" aria-hidden="true" />任务历史
          </Link>
        )}
      />

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="flex flex-wrap items-center gap-3 text-xl font-semibold tracking-tight">{run.taskName}<Badge tone={status.tone}>{status.label}</Badge></h2>
            {run.summary && <p className="mt-1.5 text-sm text-neutral-600 dark:text-neutral-400">{run.summary}</p>}
          </div>
        </div>

        <dl className="mt-5 grid gap-x-8 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
          {main.map((row) => (
            <div key={row.key} className="flex gap-3"><dt className="w-16 shrink-0 text-neutral-500">{row.key}</dt><dd className="min-w-0 break-all">{row.value}</dd></div>
          ))}
        </dl>
        <dl className="mt-3 grid gap-x-8 gap-y-2 border-t border-neutral-100 pt-3 text-xs sm:grid-cols-2 lg:grid-cols-4 dark:border-neutral-900">
          {extra.map((row) => (
            <div key={row.key} className="flex gap-3"><dt className="w-16 shrink-0 text-neutral-500">{row.key}</dt><dd className="min-w-0 break-all font-mono text-neutral-600 dark:text-neutral-400">{row.value}</dd></div>
          ))}
        </dl>

        {run.error && (
          <div className={`mt-4 rounded-md border p-3 ${STATUS_STYLE[run.status] ?? STATUS_STYLE.interrupted}`}>
            <p className="text-sm font-medium text-red-700 dark:text-red-300">错误</p>
            <pre className="mt-1 max-h-64 overflow-auto whitespace-pre-wrap font-mono text-xs leading-5 text-red-800 dark:text-red-200">{run.error}</pre>
          </div>
        )}
        {hasStats && stats && (
          <div className="mt-4 rounded-md border border-neutral-200 p-3 dark:border-neutral-800">
            <p className="text-sm font-medium text-neutral-600 dark:text-neutral-400">统计</p>
            <pre className="mt-1 overflow-auto font-mono text-xs leading-5 text-neutral-700 dark:text-neutral-300">{JSON.stringify(stats, null, 2)}</pre>
          </div>
        )}
      </Card>

      <Card className="mt-6 overflow-hidden" padding="none">
        <CardHeader
          title="运行输出"
          description={`${run.logCount} 条记录`}
        />
        <TaskRunLog entries={entries} />
      </Card>
    </div>
  )
}
