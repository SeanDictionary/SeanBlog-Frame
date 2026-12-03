import type { AnalyticsFieldStats } from '@/lib/services/analytics-service'

type FieldStatsListProps = {
  /** 统计明细（默认已按计数降序，可含全量） */
  stats: AnalyticsFieldStats
  /** 只显示前 N 项，不传则显示全部 */
  limit?: number
  /** 空数据时的提示文案 */
  emptyText?: string
}

function formatPercent(count: number, total: number) {
  if (total <= 0) return '0%'
  const pct = (count / total) * 100
  if (pct > 0 && pct < 0.1) return '<0.1%'
  return `${pct.toFixed(1)}%`
}

/**
 * 访问来源字段分布的完整统计列表（统计值 / 计数·合计 / 百分占比），与
 * FieldStatsDialog / 统计总览卡片共用。传 `limit` 只展示前 N 项（合计与
 * 百分比仍基于全量统计，不因截断改变）。
 */
export function FieldStatsList({ stats, limit, emptyText = '暂无统计数据。' }: FieldStatsListProps) {
  if (stats.items.length === 0) {
    return <p className="py-6 text-center text-sm text-neutral-500">{emptyText}</p>
  }

  const visible = limit ? stats.items.slice(0, limit) : stats.items

  return (
    <div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-neutral-100 text-xs text-neutral-500 dark:border-neutral-900">
            <tr>
              <th className="py-2 pr-4">统计值</th>
              <th className="py-2 pr-4 text-right">计数 / 合计</th>
              <th className="py-2 pr-2 text-right">百分占比</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100 dark:divide-neutral-900">
            {visible.map((item) => (
              <tr key={item.label}>
                <td className="py-2.5 pr-4 font-medium">{item.label}</td>
                <td className="py-2.5 pr-4 text-right font-mono text-xs">{item.count} / {stats.total}</td>
                <td className="py-2.5 pr-2 text-right font-mono text-xs">{formatPercent(item.count, stats.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {stats.crawlerCount > 0 && (
        <p className="mt-3 border-t border-neutral-100 pt-3 text-xs text-neutral-500 dark:border-neutral-900">爬虫 {stats.crawlerCount} 条（不计入合计）</p>
      )}
    </div>
  )
}
