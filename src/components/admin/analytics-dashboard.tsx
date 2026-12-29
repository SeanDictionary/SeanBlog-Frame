'use client'

import type { Route } from 'next'
import Link from 'next/link'
import { useEffect, useState } from 'react'

import { ExternalLink } from '@/components/common/external-link'
import { Badge } from '@/components/ui/badge'
import { Dialog } from '@/components/ui/dialog'
import { FieldStatsDialog, buildRangeLabel } from '@/components/admin/field-stats-dialog'
import type { AnalyticsStatsField, AnalyticsVisitRecord } from '@/lib/services/analytics-service'

import { formatDateTime, formatDurationShort, formatDurationFull } from '@/lib/format'

function isExternalUrl(value: string | null | undefined): value is string {
  return typeof value === 'string' && /^https?:\/\//i.test(value)
}

function contentHref(visit: AnalyticsVisitRecord): Route {
  if (visit.contentType === 'article' && visit.contentSlug) return `/articles/${visit.contentSlug}` as Route
  if (visit.contentType === 'category' && visit.contentSlug) return `/categories/${visit.contentSlug}` as Route
  if (visit.contentType === 'tag' && visit.contentSlug) return `/tags/${visit.contentSlug}` as Route
  return visit.path as Route
}

function referrerLabel(value: string | null) {
  if (value === null) return '未采集'
  if (value === '') return '直接访问'
  return value
}

// The fingerprint and hardware fields are stored as JSON objects (a single
// string column). Parse them here and map keys to Chinese labels so the
// detail dialog can spell out each component instead of showing the raw
// delimited string.
const FINGERPRINT_LABELS: Record<string, string> = {
  language: '语言',
  timezone: '时区',
  screenWidth: '屏幕宽度',
  screenHeight: '屏幕高度',
  devicePixelRatio: '像素比',
}

const HARDWARE_LABELS: Record<string, string> = {
  cores: 'CPU 核心数',
  memory: '内存',
  gpu: '显卡',
}

function toDetailParts(
  value: string | null,
  labels: Record<string, string>,
  format: (key: string, value: unknown) => string = (_key, val) => `${val}`,
): Array<{ label: string; value: string }> | null {
  if (!value) return null
  try {
    const data = JSON.parse(value) as Record<string, unknown>
    const entries = Object.entries(data)
      .filter(([key]) => key in labels)
      .map(([key, val]) => ({ label: labels[key], value: format(key, val) }))
    return entries.length ? entries : null
  } catch {
    return null
  }
}

function VisitDetailDialog({ visit, onClose }: { visit: AnalyticsVisitRecord; onClose: () => void }) {
  const fingerprint = toDetailParts(visit.browserFingerprint, FINGERPRINT_LABELS)
  const hardware = toDetailParts(visit.hardware, HARDWARE_LABELS, (key, val) => key === 'memory' ? `${val} GB` : `${val}`)
  const fieldClass = 'grid grid-cols-[8rem_1fr] gap-2 py-2.5 border-b border-neutral-100 dark:border-neutral-900'
  const labelClass = 'text-sm text-neutral-500'
  const valueClass = 'min-w-0 break-all text-sm text-neutral-800 dark:text-neutral-100'

  return (
    <Dialog title={<span className="flex items-center gap-2">访问详情{visit.active && <Badge tone="green">正在访问</Badge>}{visit.isBot && <Badge tone="amber">爬虫访问</Badge>}</span>} onClose={onClose} maxWidth="lg">
        <dl className="divide-y divide-neutral-100 dark:divide-neutral-900">
          <div className={fieldClass}><dt className={labelClass}>访问时间</dt><dd className={valueClass}>{formatDateTime(visit.createdAt)}</dd></div>
          <div className={fieldClass}><dt className={labelClass}>访问时长</dt><dd className={valueClass}>{visit.active ? <ActiveVisitDuration createdAt={visit.createdAt} full /> : formatDurationFull(visit.durationSeconds)}</dd></div>
          <div className={fieldClass}><dt className={labelClass}>访客 ID</dt><dd className={valueClass}>{visit.visitorId ? <Link href={`/admin/visitors/${visit.visitorId}` as Route} className="font-mono text-xs hover:underline cursor-pointer">{visit.visitorId}</Link> : <span className="font-mono text-xs">未采集</span>}</dd></div>
          <div className={fieldClass}><dt className={labelClass}>内容类型</dt><dd className={valueClass}>{visit.contentType}</dd></div>
          <div className={fieldClass}><dt className={labelClass}>访问内容</dt><dd className={valueClass}><Link href={contentHref(visit)} className="font-medium">{visit.contentLabel}</Link><p className="mt-1 flex items-center gap-2 font-mono text-xs text-neutral-500"><span className="break-all">{visit.path}</span><a href={contentHref(visit) as string} target="_blank" rel="noreferrer" className="shrink-0 text-neutral-400 transition-colors hover:text-neutral-950 dark:hover:text-neutral-50" aria-label="在新窗口打开"><i className="fa-solid fa-arrow-up-right-from-square" aria-hidden="true" /></a></p></dd></div>
          <div className={fieldClass}><dt className={labelClass}>地区</dt><dd className={valueClass}>{visit.country ?? '未知'}</dd></div>
          <div className={fieldClass}><dt className={labelClass}>IP</dt><dd className={`font-mono text-xs ${valueClass}`}>{visit.ipAddress ?? '未采集'}</dd></div>
          <div className={fieldClass}><dt className={labelClass}>系统</dt><dd className={valueClass}>{visit.operatingSystem}</dd></div>
          <div className={fieldClass}><dt className={labelClass}>浏览器</dt><dd className={valueClass}>{visit.browser}</dd></div>
          <div className={fieldClass}><dt className={labelClass}>User-Agent</dt><dd className={`font-mono text-xs ${valueClass}`}>{visit.userAgent ?? '未采集'}</dd></div>
          <div className={fieldClass}><dt className={labelClass}>来源 URL</dt><dd className={valueClass}>{isExternalUrl(visit.referrer) ? <ExternalLink href={visit.referrer} className="font-medium text-neutral-800 transition-colors hover:text-blue-600 dark:text-neutral-100 dark:hover:text-blue-300">{visit.referrer}</ExternalLink> : <span>{referrerLabel(visit.referrer)}</span>}</dd></div>
          <div className={fieldClass}><dt className={labelClass}>浏览器指纹</dt><dd className={valueClass}>{fingerprint ? <ul className="space-y-0.5">{fingerprint.map((part) => <li key={part.label} className="flex justify-between gap-3"><span className="text-neutral-500">{part.label}</span><span className="font-mono">{part.value}</span></li>)}</ul> : <span>未采集</span>}</dd></div>
          <div className={fieldClass}><dt className={labelClass}>硬件信息</dt><dd className={valueClass}>{hardware ? <ul className="space-y-0.5">{hardware.map((part) => <li key={part.label} className="flex justify-between gap-3"><span className="text-neutral-500">{part.label}</span><span className="font-mono">{part.value}</span></li>)}</ul> : <span>未采集</span>}</dd></div>
        </dl>
    </Dialog>
  )
}

function StatsHeaderButton({ label, field, title, onOpen }: { label: string; field: AnalyticsStatsField; title: string; onOpen: (field: AnalyticsStatsField, title: string) => void }) {
  return (
    <button type="button" onClick={() => onOpen(field, title)} className="inline-flex items-center gap-1 text-neutral-500 transition-colors hover:text-neutral-950 dark:hover:text-neutral-50">
      {label}
      <i className="fa-solid fa-chart-simple text-[10px]" aria-hidden="true" />
    </button>
  )
}

/** 正在访问的记录：每秒刷新已停留时长（打开页面到当前的秒数） */
function ActiveVisitDuration({ createdAt, full = false }: { createdAt: Date | string; full?: boolean }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])
  const seconds = Math.max(0, Math.round((now - new Date(createdAt).getTime()) / 1000))
  return (
    <span className="inline-flex items-center gap-2">
      <Badge tone="green"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-green-500" aria-hidden="true" />正在访问</Badge>
      <span className="text-neutral-500">已停留 {full ? formatDurationFull(seconds) : formatDurationShort(seconds)}</span>
    </span>
  )
}

export function VisitRecordTable({ visits, tiny = false, statsScope }: { visits: AnalyticsVisitRecord[]; tiny?: boolean; statsScope?: { start?: string; end?: string } }) {
  const [activeId, setActiveId] = useState<string | null>(null)
  const [statsField, setStatsField] = useState<{ field: AnalyticsStatsField; title: string } | null>(null)
  const activeVisit = visits.find((visit) => visit.id === activeId) ?? null
  const openStats = (field: AnalyticsStatsField, title: string) => setStatsField({ field, title })

  return (
    <>
      <div className="overflow-x-auto -mx-5">
        <table className={`w-full text-left text-sm ${!tiny && 'min-w-5xl'}`}>
          <thead className="border-b border-neutral-100 text-xs text-neutral-500 dark:border-neutral-900">
            <tr>
              {tiny ? (
                <>
                  <th className="py-2 pl-5 pr-4">访问时间</th>
                  <th className="py-2 pr-4">访问时长</th>
                  <th className="py-2 pr-4">访问内容</th>
                  <th className="py-2 pr-5">来源 URL</th>
                </>
              ) : (
                <>
                  <th className="py-2 pl-5 pr-4">访问时间</th>
                  <th className="py-2 pr-4">访问时长</th>
                  <th className="py-2 pr-4">访问内容</th>
                  <th className="py-2 pr-4">{statsScope ? <StatsHeaderButton label="地区 / IP" field="country" title="来源地区分布" onOpen={openStats} /> : '地区 / IP'}</th>
                  <th className="py-2 pr-4">{statsScope ? <StatsHeaderButton label="系统" field="os" title="操作系统分布" onOpen={openStats} /> : '系统'}</th>
                  <th className="py-2 pr-4">{statsScope ? <StatsHeaderButton label="浏览器" field="browser" title="浏览器分布" onOpen={openStats} /> : '浏览器'}</th>
                  <th className="py-2 pr-5">{statsScope ? <StatsHeaderButton label="来源 URL" field="referrer" title="来源站点分布" onOpen={openStats} /> : '来源 URL'}</th>
                </>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100 dark:divide-neutral-900">
            {visits.map((visit) => (
              <tr
                key={visit.id}
                onClick={() => setActiveId(visit.id)}
                className={`cursor-pointer transition-colors ${activeId === visit.id ? 'bg-blue-50/70 dark:bg-blue-950/20' : visit.isBot ? 'bg-amber-50/70 dark:bg-amber-950/20' : 'hover:bg-neutral-50 dark:hover:bg-neutral-900/60'}`}
              >
                <td className="py-3 pl-5 pr-4 font-mono text-xs"><span className="block">{formatDateTime(visit.createdAt)}</span></td>
                <td className="py-3 pr-4">{visit.active ? <ActiveVisitDuration createdAt={visit.createdAt} /> : formatDurationShort(visit.durationSeconds)}</td>
                <td className="py-3 pr-4"><Link href={contentHref(visit)} onClick={(event) => event.stopPropagation()} className="block max-w-52 truncate font-medium hover:text-blue-600">{visit.contentLabel}</Link><p className="mt-0.5 flex items-center gap-2 font-mono text-xs text-neutral-500"><span className="max-w-48 truncate">{visit.contentSlug ?? visit.path}</span><a href={contentHref(visit) as string} target="_blank" rel="noreferrer" onClick={(event) => event.stopPropagation()} className="shrink-0 text-neutral-400 transition-colors hover:text-neutral-950 dark:hover:text-neutral-50" aria-label="在新窗口打开"><i className="fa-solid fa-arrow-up-right-from-square" aria-hidden="true" /></a></p></td>
                {tiny ? null : (
                  <>
                    <td className="py-3 pr-4"><span className="block">{visit.country ?? '未知'}</span><span className="mt-0.5 block font-mono text-xs text-neutral-500">{visit.ipAddress ?? '未采集'}</span></td>
                    <td className="py-3 pr-4">{visit.operatingSystem}</td>
                    <td className="py-3 pr-4">{visit.browser}</td>
                  </>
                )}
                <td className="py-3 pr-5">{isExternalUrl(visit.referrer) ? <ExternalLink href={visit.referrer} className="block max-w-56 truncate text-neutral-500 transition-colors hover:text-neutral-900 dark:hover:text-neutral-100">{visit.referrer}</ExternalLink> : <span className="block max-w-56 truncate text-neutral-500">{referrerLabel(visit.referrer)}</span>}</td>
              </tr>
            ))}
            {visits.length === 0 && <tr><td colSpan={7} className="py-10 text-center text-neutral-500">暂无访问记录。</td></tr>}
          </tbody>
        </table>
      </div>
      {activeVisit && <VisitDetailDialog visit={activeVisit} onClose={() => setActiveId(null)} />}
      {statsField && statsScope && (
        <FieldStatsDialog
          field={statsField.field}
          title={statsField.title}
          start={statsScope.start}
          end={statsScope.end}
          rangeLabel={buildRangeLabel(statsScope.start, statsScope.end)}
          onClose={() => setStatsField(null)}
        />
      )}
    </>
  )
}
