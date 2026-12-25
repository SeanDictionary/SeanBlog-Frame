import type { Metadata } from 'next'

import { AdminPageHeader } from '@/components/ui/page-header'
import Link from 'next/link'
import type { Route } from 'next'

import { Badge } from '@/components/ui/badge'
import { taskRunStatusBadges } from '@/lib/status-labels'
import { Table, TableEmpty, TableFrame, Td, Th, THead } from '@/components/ui/table'
import { FilterBar, FilterChip } from '@/components/ui/filter-bar'
import { Pagination } from '@/components/pagination'
import { formatDateTime, formatDurationMs } from '@/lib/format'
import { isTaskRunStatus, listRuns } from '@/lib/maintenance/service'
import { maintenanceTasks } from '@/lib/maintenance/registry'
export const metadata: Metadata = { title: '任务历史' }

export const dynamic = 'force-dynamic'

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


  return (
    <div className="mx-auto max-w-7xl">
      <AdminPageHeader title="任务历史" breadcrumb="后台管理 / 任务" description="每次任务运行的触发人、耗时、结果与逐条输出。点击「详情」查看完整日志与统计数据。" />

      <FilterBar className="mb-5" label="任务与状态筛选">
        <FilterChip href={buildHref({ taskKey: null, status: null, page: null })} active={!taskKey && !status}>全部</FilterChip>
        {maintenanceTasks.map((task) => (
          <FilterChip key={task.key} href={buildHref({ taskKey: task.key, page: null })} active={taskKey === task.key}>{task.name}</FilterChip>
        ))}
        <span className="mx-1 h-5 w-px bg-neutral-300 dark:bg-neutral-700" aria-hidden="true" />
        {(Object.keys(taskRunStatusBadges) as Array<keyof typeof taskRunStatusBadges>).map((value) => (
          <FilterChip key={value} href={buildHref({ status: value, page: null })} active={status === value}>{taskRunStatusBadges[value].label}</FilterChip>
        ))}
      </FilterBar>

      <TableFrame>
        <Table>
          <THead>
            <tr>
              <Th>任务</Th><Th>开始时间</Th><Th>耗时</Th><Th>结果</Th><Th>摘要 / 错误</Th><Th>触发人</Th><Th>版本</Th><Th>日志</Th><Th />
            </tr>
          </THead>
          <tbody className="divide-y divide-neutral-100 dark:divide-neutral-900">
            {result.items.length === 0 && <TableEmpty colSpan={9}>没有符合条件的运行记录。</TableEmpty>}
            {result.items.map((run) => (
              <tr key={run.id} className="hover:bg-neutral-50 dark:hover:bg-neutral-900/40">
                <Td className="font-medium">{run.taskName}</Td>
                <Td className="whitespace-nowrap text-neutral-600 dark:text-neutral-400">{formatDateTime(run.startedAt)}</Td>
                <Td className="whitespace-nowrap text-neutral-600 dark:text-neutral-400">{formatDurationMs(run.durationMs)}</Td>
                <Td><Badge tone={taskRunStatusBadges[run.status].tone}>{taskRunStatusBadges[run.status].label}</Badge></Td>
                <Td className="max-w-md">
                  <p className="truncate text-neutral-700 dark:text-neutral-300" title={run.summary ?? ''}>{run.summary ?? '-'}</p>
                  {run.error && <p className="truncate font-mono text-xs text-red-600 dark:text-red-400" title={run.error}>{run.error.split('\n')[0]}</p>}
                </Td>
                <Td className="text-neutral-600 dark:text-neutral-400">{run.actorName ?? '系统'}</Td>
                <Td className="font-mono text-xs text-neutral-500">v{run.appVersion}</Td>
                <Td className="text-neutral-600 dark:text-neutral-400">{run.logCount} 条</Td>
                <Td className="text-right"><Link href={`/admin/tasks/runs/${run.id}` as Route} className="text-blue-600 hover:underline dark:text-blue-300">详情</Link></Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </TableFrame>
      <div className="mt-4 border-t border-neutral-200 px-4 pt-4 text-sm dark:border-neutral-800">
        <Pagination currentPage={result.meta.page} pageCount={result.meta.pageCount} hrefForPage={(p) => buildHref({ page: String(p) })} />
      </div>
      <p className="mt-4 text-xs text-neutral-500">共 {result.meta.total} 条记录</p>
    </div>
  )
}
