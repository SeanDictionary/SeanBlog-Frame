import type { Metadata } from 'next'
import Link from 'next/link'
import type { Route } from 'next'

import { Badge, type BadgeTone } from '@/components/ui/badge'
import { Pagination } from '@/components/pagination'
import { formatDateTime } from '@/lib/format'
import { isTaskRunStatus, listRuns } from '@/lib/maintenance/service'
import { maintenanceTasks } from '@/lib/maintenance/registry'
export const metadata: Metadata = { title: '任务历史' }

export const dynamic = 'force-dynamic'

const statusLabels = { running: '运行中', success: '成功', failed: '失败', interrupted: '中断' } as const
const statusTones: Record<keyof typeof statusLabels, BadgeTone> = { running: 'blue', success: 'green', failed: 'red', interrupted: 'neutral' }

function formatDuration(ms: number | null) {
  if (ms === null) return '-'
  return ms < 1000 ? `${ms} ms` : ms < 60_000 ? `${(ms / 1000).toFixed(1)} 秒` : `${Math.floor(ms / 60_000)} 分 ${Math.round((ms % 60_000) / 1000)} 秒`
}

type Props = { searchParams: Promise<Record<string, string | undefined>> }

export default async function AdminTaskRunsPage({ searchParams }: Props) {
  const params = await searchParams
  const page = Math.max(1, Number(params.page) || 1)
  const status = params.status && isTaskRunStatus(params.status) ? params.status : undefined
  const taskKey = params.taskKey && maintenanceTasks.some((t) => t.key === params.taskKey) ? params.taskKey : undefined
  const result = await listRuns({ page, pageSize: 20, status, taskKey })

  const buildHref = (overrides: Record<string, string | null>) => {
    const query = new URLSearchParams()
    for (const [key, value] of Object.entries({ taskKey: taskKey, status, ...overrides })) if (value) query.set(key, value)
    const text = query.toString()
    return `/admin/tasks/runs${text ? `?${text}` : ''}` as Route
  }

  const filterClass = 'rounded-md border border-neutral-300 bg-white px-3 py-1.5 text-sm outline-none dark:border-neutral-700 dark:bg-neutral-900'

  return (
    <div className="mx-auto max-w-7xl">
      <header className="mb-8">
        <p className="mb-2 text-sm text-neutral-500">后台管理 / 任务</p>
        <h1 className="text-3xl font-semibold tracking-tight">任务历史</h1>
        <p className="mt-3 max-w-2xl text-sm leading-6 text-neutral-500">每次任务运行的触发人、耗时、结果与逐条输出。点击「详情」查看完整日志与统计数据。</p>
      </header>

      <div className="mb-5 flex flex-wrap items-center gap-2 text-sm">
        <Link href={buildHref({ taskKey: null, status: null, page: null })} className={filterClass}>全部</Link>
        {maintenanceTasks.map((task) => (
          <Link key={task.key} href={buildHref({ taskKey: task.key, page: null })} aria-current={taskKey === task.key ? 'page' : undefined} className={`${filterClass} ${taskKey === task.key ? 'border-neutral-950 bg-neutral-950 text-white dark:border-neutral-100 dark:bg-neutral-100 dark:text-neutral-950' : ''}`}>{task.name}</Link>
        ))}
        <span className="mx-1 h-5 w-px bg-neutral-300 dark:bg-neutral-700" />
        {(Object.keys(statusLabels) as Array<keyof typeof statusLabels>).map((value) => (
          <Link key={value} href={buildHref({ status: value, page: null })} aria-current={status === value ? 'page' : undefined} className={`${filterClass} ${status === value ? 'border-neutral-950 bg-neutral-950 text-white dark:border-neutral-100 dark:bg-neutral-100 dark:text-neutral-950' : ''}`}>{statusLabels[value]}</Link>
        ))}
      </div>

      <div className="overflow-x-auto rounded-lg border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-950">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-neutral-200 bg-neutral-50 text-xs text-neutral-500 dark:border-neutral-800 dark:bg-neutral-900">
            <tr>
              <th className="px-4 py-3 font-medium">任务</th>
              <th className="px-4 py-3 font-medium">开始时间</th>
              <th className="px-4 py-3 font-medium">耗时</th>
              <th className="px-4 py-3 font-medium">结果</th>
              <th className="px-4 py-3 font-medium">摘要 / 错误</th>
              <th className="px-4 py-3 font-medium">触发人</th>
              <th className="px-4 py-3 font-medium">版本</th>
              <th className="px-4 py-3 font-medium">日志</th>
              <th className="px-4 py-3 font-medium"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100 dark:divide-neutral-900">
            {result.items.length === 0 && (
              <tr><td colSpan={9} className="px-4 py-10 text-center text-neutral-500">没有符合条件的运行记录。</td></tr>
            )}
            {result.items.map((run) => (
              <tr key={run.id} className="align-top">
                <td className="px-4 py-3 font-medium">{run.taskName}</td>
                <td className="px-4 py-3 whitespace-nowrap text-neutral-600 dark:text-neutral-400">{formatDateTime(run.startedAt)}</td>
                <td className="px-4 py-3 whitespace-nowrap text-neutral-600 dark:text-neutral-400">{formatDuration(run.durationMs)}</td>
                <td className="px-4 py-3"><Badge tone={statusTones[run.status]}>{statusLabels[run.status]}</Badge></td>
                <td className="max-w-md px-4 py-3">
                  <p className="truncate text-neutral-700 dark:text-neutral-300" title={run.summary ?? ''}>{run.summary ?? '-'}</p>
                  {run.error && <p className="truncate font-mono text-xs text-red-600 dark:text-red-400" title={run.error}>{run.error.split('\n')[0]}</p>}
                </td>
                <td className="px-4 py-3 text-neutral-600 dark:text-neutral-400">{run.actorName ?? '系统'}</td>
                <td className="px-4 py-3 font-mono text-xs text-neutral-500">v{run.appVersion}</td>
                <td className="px-4 py-3 text-neutral-600 dark:text-neutral-400">{run.logCount} 条</td>
                <td className="px-4 py-3 text-right"><Link href={`/admin/tasks/runs/${run.id}` as Route} className="text-blue-600 hover:underline dark:text-blue-300">详情</Link></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pagination currentPage={result.meta.page} pageCount={result.meta.pageCount} hrefForPage={(p) => buildHref({ page: String(p) })} />
      <p className="mt-4 text-xs text-neutral-500">共 {result.meta.total} 条记录</p>
    </div>
  )
}
