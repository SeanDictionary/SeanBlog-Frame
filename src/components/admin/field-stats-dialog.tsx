'use client'

import { useEffect, useState } from 'react'

import { FieldStatsList } from '@/components/admin/field-stats-list'
import { Dialog } from '@/components/ui/dialog'
import type { AnalyticsStatsField } from '@/lib/services/analytics-service'

type FieldStatsDialogProps = {
  field: AnalyticsStatsField
  title: string
  start?: string
  end?: string
  rangeLabel: string
  onClose: () => void
}

type StatsRow = { label: string; count: number }
type StatsData = { items: StatsRow[]; total: number; crawlerCount: number }

/** 访问来源字段分布弹窗。on mount 懒取 /api/admin/analytics/field-stats。 */
export function FieldStatsDialog({ field, title, start, end, rangeLabel, onClose }: FieldStatsDialogProps) {
  const [data, setData] = useState<StatsData | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    const params = new URLSearchParams()
    params.set('field', field)
    if (start) params.set('start', start)
    if (end) params.set('end', end)
    fetch(`/api/admin/analytics/field-stats?${params.toString()}`, { credentials: 'same-origin' })
      .then(async (response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        const json = (await response.json()) as StatsData
        if (!cancelled) setData(json)
      })
      .catch((reason) => {
        if (!cancelled) setError(reason instanceof Error ? reason.message : String(reason))
      })
    return () => {
      cancelled = true
    }
  }, [field, start, end])

  return (
    <Dialog title={title} description={`统计范围：${rangeLabel}`} onClose={onClose} maxWidth="lg">
        {error ? (
          <p className="py-10 text-center text-sm text-red-600 dark:text-red-400">加载失败：{error}</p>
        ) : data === null ? (
          <p className="py-10 text-center text-sm text-neutral-500">加载中…</p>
        ) : data.items.length === 0 ? (
          <p className="py-10 text-center text-sm text-neutral-500">暂无统计数据。</p>
        ) : (
          <FieldStatsList stats={data} />
        )}
    </Dialog>
  )
}

/** 由 start/end 字符串构建"统计范围"副标题文案。 */
export function buildRangeLabel(start?: string, end?: string): string {
  if (start && end) return `${start} 至 ${end}`
  if (start) return `${start} 至今`
  if (end) return `截至 ${end}`
  return '有史以来'
}
