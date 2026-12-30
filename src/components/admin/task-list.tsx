'use client'

import { Button } from '@/components/ui/button'
import { useConfirm } from '@/components/ui/dialog'
import { formatDurationMs } from '@/lib/format'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import type { Route } from 'next'
import { useState, useTransition } from 'react'

import { useAdminToast } from '@/components/admin/admin-toast-provider'
import { Badge } from '@/components/ui/badge'
import { taskRunStatusBadges } from '@/lib/status-labels'
import { watchTaskRun } from '@/components/admin/task-run-watch'

export type TaskItem = {
  key: string
  name: string
  description: string
  tags: string[]
  sinceVersion?: string
  estimatedDuration?: string
  caution?: string
  running: boolean
  runningRunId: string | null
  lastRun: { id: string; status: string; startedAt: string; finishedAt: string | null; durationMs: number | null; summary: string | null; appVersion: string; actorName: string | null } | null
  needsRun: boolean
}

export function TaskList({ tasks: initialTasks }: { tasks: TaskItem[] }) {
  const [confirmDialog, confirm] = useConfirm()
  const router = useRouter()
  const toast = useAdminToast()
  const [tasks, setTasks] = useState(initialTasks)
  const [pendingKey, setPendingKey] = useState<string | null>(null)
  const [, startTransition] = useTransition()

  async function run(task: TaskItem) {
    if (!(await confirm({ title: `运行任务「${task.name}」？`, message: task.caution ?? task.description, confirmLabel: '运行' }))) return
    setPendingKey(task.key)
    startTransition(async () => {
      try {
        const response = await fetch(`/api/admin/tasks/${encodeURIComponent(task.key)}/run`, { method: 'POST' })
        const data = (await response.json()) as { runId?: string; error?: { message?: string } }
        if (!response.ok || !data.runId) throw new Error(data.error?.message ?? '启动失败。')
        watchTaskRun({ id: data.runId, taskKey: task.key, taskName: task.name })
        toast.success(`任务「${task.name}」已开始运行。`)
        setTasks((previous) => previous.map((item) => (item.key === task.key ? { ...item, running: true, runningRunId: data.runId! } : item)))
        router.refresh()
      } catch (error) {
        toast.error(error instanceof Error ? error.message : '启动失败。')
      } finally {
        setPendingKey(null)
      }
    })
  }

  return (
    <div className="grid gap-4">
      {tasks.map((task) => (
        <article key={task.key} className={`rounded-lg border bg-white p-5 dark:bg-neutral-950 ${task.needsRun ? 'border-amber-300 dark:border-amber-700' : 'border-neutral-200 dark:border-neutral-800'}`}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-semibold">{task.name}</h2>
                {task.needsRun && <Badge tone="amber">升级到 v{task.sinceVersion} 后需运行</Badge>}
                {task.running && <Badge tone="blue">运行中</Badge>}
              </div>
              <p className="mt-2 max-w-3xl text-sm leading-6 text-neutral-600 dark:text-neutral-400">{task.description}</p>
              <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-neutral-500">
                <code className="rounded bg-neutral-100 px-1.5 py-0.5 font-mono dark:bg-neutral-900">{task.key}</code>
                {task.tags.map((tag) => <span key={tag} className="rounded-full border border-neutral-200 px-2 py-0.5 dark:border-neutral-800">{tag}</span>)}
                {task.estimatedDuration && <span>预计耗时 {task.estimatedDuration}</span>}
              </div>
            </div>
            {task.key.startsWith('framework-') ? (
              <span className="shrink-0 self-center text-xs text-neutral-500">在侧边栏底部版本号处发起</span>
            ) : (
              <Button variant="dark" size="md" disabled={task.running || pendingKey === task.key} onClick={() => run(task)}>
                {task.running ? '运行中…' : pendingKey === task.key ? '启动中…' : '运行'}
              </Button>
            )}
          </div>

          <div className="mt-4 border-t border-neutral-100 pt-3 text-sm dark:border-neutral-900">
            {task.running && task.runningRunId ? (
              <p className="text-neutral-600 dark:text-neutral-400">正在运行，<Link href={`/admin/tasks/runs/${task.runningRunId}` as Route} className="text-blue-600 hover:underline dark:text-blue-300">查看实时输出</Link>（页面会自动刷新）</p>
            ) : task.lastRun ? (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-neutral-600 dark:text-neutral-400">
                <span>最近运行：{new Date(task.lastRun.startedAt).toLocaleString('zh-CN')}</span>
                <Badge tone={taskRunStatusBadges[task.lastRun.status as keyof typeof taskRunStatusBadges]?.tone ?? 'neutral'}>{taskRunStatusBadges[task.lastRun.status as keyof typeof taskRunStatusBadges]?.label ?? task.lastRun.status}</Badge>
                <span>耗时 {formatDurationMs(task.lastRun.durationMs)}</span>
                {task.lastRun.summary && <span className="max-w-xl truncate" title={task.lastRun.summary}>{task.lastRun.summary}</span>}
                <Link href={`/admin/tasks/runs/${task.lastRun.id}` as Route} className="text-blue-600 hover:underline dark:text-blue-300">查看记录</Link>
              </div>
            ) : (
              <p className="text-neutral-500">尚未运行过</p>
            )}
          </div>
        </article>
      ))}
      {confirmDialog}
    </div>
  )
}
