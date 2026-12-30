'use client'

import { useEffect } from 'react'

import { useAdminToast } from '@/components/admin/admin-toast-provider'

const STORAGE_KEY = 'seanblog:watched-task-runs'
const POLL_INTERVAL_MS = 5000

type WatchedRun = { id: string; taskKey: string; taskName: string }

function readWatched(): WatchedRun[] {
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY)
    const parsed = raw ? (JSON.parse(raw) as unknown) : []
    return Array.isArray(parsed) ? (parsed as WatchedRun[]).filter((item) => typeof item?.id === 'string') : []
  } catch {
    return []
  }
}

/**
 * 登记一个需要「完成时提醒」的运行记录（后台手动启动的维护任务、框架更新 / 回退）。
 * 存在 sessionStorage：刷新或切换后台页面后仍会提醒；关闭标签页后不再提醒。
 */
export function watchTaskRun(run: WatchedRun) {
  try {
    const next = [...readWatched().filter((item) => item.id !== run.id), run].slice(-20)
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next))
  } catch { /* 存储不可用时忽略 */ }
}

/** 后台全局：轮询已登记的运行记录，结束时弹出成功 / 失败提示。挂在后台布局中。 */
export function TaskRunCompletionNotifier() {
  const toast = useAdminToast()

  useEffect(() => {
    let timer = 0

    async function check() {
      const watched = readWatched()
      if (watched.length === 0) return
      const query = new URLSearchParams({ ids: watched.map((item) => item.id).join(',') })
      let items: Array<{ id: string; taskName: string; status: string; summary: string | null }> = []
      try {
        const response = await fetch(`/api/admin/tasks/runs/watch?${query}`, { headers: { 'same-origin': '1' }, cache: 'no-store' })
        if (!response.ok) return
        items = ((await response.json()) as { items?: typeof items }).items ?? []
      } catch {
        return
      }
      const finished = new Map(items.filter((item) => item.status !== 'running').map((item) => [item.id, item]))
      if (finished.size === 0) return
      const remaining = watched.filter((item) => !finished.has(item.id))
      try { window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(remaining)) } catch { /* 忽略 */ }
      for (const run of watched) {
        const result = finished.get(run.id)
        if (!result) continue
        const detail = `/admin/tasks/runs/${run.id}`
        if (result.status === 'success') toast.success(`任务「${result.taskName || run.taskName}」已完成${result.summary ? `：${result.summary}` : ''}`, { link: { href: detail, label: '查看运行详情' } })
        else toast.error(`任务「${result.taskName || run.taskName}」${result.status === 'interrupted' ? '已中断' : '运行失败'}${result.summary ? `：${result.summary}` : ''}`, { link: { href: detail, label: '查看运行详情' } })
      }
    }

    void check()
    timer = window.setInterval(() => { void check() }, POLL_INTERVAL_MS)
    return () => window.clearInterval(timer)
  }, [toast])

  return null
}
