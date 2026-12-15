import type { Metadata } from 'next'

import { AdminPageHeader } from '@/components/ui/page-header'

import { Button } from '@/components/ui/button'
import type { OperationLogResult } from '@prisma/client'

import { operationLogResultBadges } from '@/lib/status-labels'

import { Badge, type BadgeTone } from '@/components/ui/badge'
import { Card, CardHeader } from '@/components/ui/card'
import { ExportCsvButton, buildExportHref } from '@/components/ui/empty-state'
import { formatDateTime } from '@/lib/format'
import { listOperationLogs } from '@/lib/services/operation-log-service'
import { operationLogQuerySchema } from '@/lib/validations/cms'
import { LogsTable } from '@/components/admin/logs-table'
export const metadata: Metadata = {
  title: '操作日志',
}


type AdminLogsPageProps = {
  searchParams: Promise<Record<string, string | undefined>>
}

function buildHref(params: Record<string, string | undefined>, overrides: Record<string, string | null>) {
  const searchParams = new URLSearchParams()

  for (const [key, value] of Object.entries(params)) {
    if (value && !(key in overrides)) searchParams.set(key, value)
  }

  for (const [key, value] of Object.entries(overrides)) {
    if (value) searchParams.set(key, value)
  }

  const query = searchParams.toString()
  return `/admin/logs${query ? `?${query}` : ''}`
}

export default async function AdminLogsPage({ searchParams }: AdminLogsPageProps) {
  const rawSearchParams = await searchParams
  const query = operationLogQuerySchema.parse(rawSearchParams)
  const result = await listOperationLogs(query)
  const previousHref = result.meta.page > 1 ? buildHref(rawSearchParams, { page: String(result.meta.page - 1) }) : null
  const nextHref = result.meta.page < result.meta.pageCount ? buildHref(rawSearchParams, { page: String(result.meta.page + 1) }) : null

  return (
    <div className="mx-auto max-w-7xl">
      <AdminPageHeader
        title="操作日志"
        breadcrumb="后台管理 / 操作记录"
        description="记录前后台关键写操作的时间、操作人、内容、结果和错误信息，支持筛选与 CSV 导出。"
        actions={(
      <ExportCsvButton href={buildExportHref('/api/admin/logs/export', rawSearchParams)} />
        )}
      />

      <form action="/admin/logs" className="mb-6 grid gap-3 rounded-lg border border-neutral-200 bg-white p-4 text-sm dark:border-neutral-800 dark:bg-neutral-950 md:grid-cols-[minmax(0,1.4fr)_minmax(0,0.8fr)_minmax(0,0.8fr)_auto]">
        <label className="grid gap-1.5">关键词<input name="q" defaultValue={query.q ?? ''} placeholder="搜索操作、对象、错误信息" className="h-10 rounded-md border border-neutral-300 bg-white px-3 dark:border-neutral-700 dark:bg-neutral-900" /></label>
        <label className="grid gap-1.5">模块<input name="module" defaultValue={query.module ?? ''} placeholder="article / comment" className="h-10 rounded-md border border-neutral-300 bg-white px-3 dark:border-neutral-700 dark:bg-neutral-900" /></label>
        <label className="grid gap-1.5">结果<select name="result" defaultValue={query.result ?? ''} className="h-10 rounded-md border border-neutral-300 bg-white px-3 dark:border-neutral-700 dark:bg-neutral-900"><option value="">全部</option><option value="SUCCESS">成功</option><option value="FAILURE">失败</option></select></label>
        <div className="flex items-end"><Button variant="dark" size="md">应用</Button></div>
      </form>

      <Card>
        <CardHeader
          title="日志记录"
          description={`共 ${result.meta.total} 条记录，第 ${result.meta.page} / ${Math.max(1, result.meta.pageCount)} 页。`}
          action={
            <div className="flex gap-2 text-sm">{previousHref ? <a href={previousHref} className="rounded-md border border-neutral-300 px-3 py-1.5 dark:border-neutral-700">上一页</a> : <span className="rounded-md border border-neutral-200 px-3 py-1.5 text-neutral-400 dark:border-neutral-800">上一页</span>}{nextHref ? <a href={nextHref} className="rounded-md border border-neutral-300 px-3 py-1.5 dark:border-neutral-700">下一页</a> : <span className="rounded-md border border-neutral-200 px-3 py-1.5 text-neutral-400 dark:border-neutral-800">下一页</span>}</div>
          }
        />
        <LogsTable items={result.items} />
      </Card>
    </div>
  )
}
