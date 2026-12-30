'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import type { Route } from 'next'

import { useAdminToast } from '@/components/admin/admin-toast-provider'
import { Button } from '@/components/ui/button'
import { ConfirmDialog, Dialog } from '@/components/ui/dialog'
import { watchTaskRun } from '@/components/admin/task-run-watch'

export type VersionInfo = {
  current: string
  latest: string | null
  hasUpdate: boolean
  releaseNotes: string | null
  releaseNotesHtml: string | null
  releaseUrl: string | null
  publishedAt: string | null
  checking: boolean
  error: boolean
}

type ActiveRun = { id: string; taskKey: string; taskName: string }

/**
 * 版本信息与一键更新弹窗：显示当前 / 最新版本与发布说明，二次确认后由 updater 服务执行更新，
 * 随即跳转到这次运行的任务详情页查看实时输出；运行结束由后台全局提醒提示结果。
 */
export function UpdateDialog({ version, onOpen }: { version: VersionInfo; onOpen?: () => void }) {
  const router = useRouter()
  const toast = useAdminToast()
  const [open, setOpen] = useState(false)
  const [unavailable, setUnavailable] = useState(false)
  const [starting, setStarting] = useState(false)
  const [activeRun, setActiveRun] = useState<ActiveRun | null>(null)
  const [confirming, setConfirming] = useState<'upgrade' | 'rollback' | null>(null)

  // 打开弹窗时重新检查新版本，并确认是否有更新正在进行
  function openDialog() {
    setOpen(true)
    setUnavailable(false)
    onOpen?.()
    void fetch('/api/admin/update/status', { headers: { 'same-origin': '1' }, cache: 'no-store' })
      .then(async (response) => (response.ok ? ((await response.json()) as { active: ActiveRun | null }).active : null))
      .then((active) => setActiveRun(active ?? null))
      .catch(() => { /* app 重启期间读不到状态，按无进行中任务处理 */ })
  }

  // 弹窗打开且不处于启动中时，每 5 秒刷新“是否有更新正在进行”
  useEffect(() => {
    if (!open || starting) return
    const timer = window.setInterval(() => {
      void fetch('/api/admin/update/status', { headers: { 'same-origin': '1' }, cache: 'no-store' })
        .then(async (response) => (response.ok ? ((await response.json()) as { active: ActiveRun | null }).active : null))
        .then((active) => setActiveRun(active ?? null))
        .catch(() => { /* 忽略 */ })
    }, 5000)
    return () => window.clearInterval(timer)
  }, [open, starting])

  async function start(mode: 'upgrade' | 'rollback') {
    setConfirming(null)
    setStarting(true)
    try {
      const response = await fetch('/api/admin/update/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'same-origin': '1' },
        body: JSON.stringify({ mode, ...(mode === 'upgrade' && version.latest ? { targetTag: version.latest.replace(/^v/, '') } : {}) }),
      })
      const data = (await response.json()) as { runId?: string; error?: { message?: string } }
      if (response.status === 503) { setUnavailable(true); return }
      if (!response.ok || !data.runId) throw new Error(data.error?.message ?? '启动失败。')
      const taskName = mode === 'rollback' ? '框架回退' : '框架更新'
      watchTaskRun({ id: data.runId, taskKey: mode === 'rollback' ? 'framework-rollback' : 'framework-update', taskName })
      setOpen(false)
      toast.info(mode === 'rollback' ? '已开始回退，正在打开运行详情…' : '已开始更新，正在打开运行详情…')
      router.push(`/admin/tasks/runs/${data.runId}` as Route)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '启动失败。')
    } finally {
      setStarting(false)
    }
  }

  const running = starting || activeRun !== null
  // 标题右侧的状态胶囊：优先级 检查中 / 检查失败 / 更新服务不可用 / 更新进行中 / 有新版本 / 已是最新
  const statusPill = version.checking
    ? { text: '检查中', className: 'bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300' }
    : version.error
      ? { text: '检查失败', className: 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300', hint: 'GitHub 接口不可达或请求次数超限，稍后再试；更新与回退功能不受影响' }
      : unavailable
        ? { text: '更新服务不可用', className: 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300', hint: '请先在服务器上执行 bash install.sh 启用 updater 服务' }
        : running
          ? { text: activeRun?.taskKey.endsWith('rollback') ? '回退进行中' : '更新进行中', className: 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300' }
          : version.hasUpdate && version.latest
            ? { text: `新版本 ${version.latest}`, className: 'bg-orange-100 text-orange-700 dark:bg-orange-950 dark:text-orange-300' }
            : { text: '已是最新', className: 'bg-green-100 text-green-700 dark:bg-green-950 dark:text-green-300' }

  return (
    <>
      <button
        type="button"
        onClick={openDialog}
        disabled={version.checking}
        title="查看版本信息 / 更新"
        className="mt-0.5 block text-left text-[11px] font-normal leading-tight text-neutral-400 transition-colors hover:text-neutral-600 disabled:opacity-60 dark:text-neutral-500 dark:hover:text-neutral-300"
      >
        {version.checking
          ? '检查更新中…'
          : version.error
            ? `v${version.current}（检查失败）`
            : version.hasUpdate && version.latest
              ? <>v{version.current} <span className="ml-1 rounded-full bg-orange-100 px-1.5 py-0.5 font-medium text-orange-700 dark:bg-orange-950 dark:text-orange-300">New</span></>
              : `v${version.current}`}
      </button>

      {open && (
        <Dialog
          title={(
            <span className="flex w-full items-center justify-between gap-3">
              <span>框架更新</span>
              <span title={statusPill.hint ?? undefined} className={`rounded-full px-2 py-0.5 text-xs font-medium ${statusPill.className}`}>{statusPill.text}</span>
            </span>
          )}
          description={(
            <>
              当前 <code className="font-mono">v{version.current}</code>
              {version.hasUpdate && version.latest && <> · 最新 <code className="font-mono text-orange-700 dark:text-orange-300">{version.latest}</code></>}
              {version.publishedAt && <span className="ml-2"> · 发布于 {new Date(version.publishedAt).toLocaleDateString('zh-CN')}</span>}
            </>
          )}
          onClose={() => setOpen(false)}
          footer={(
            <>
              {version.releaseUrl && <a href={version.releaseUrl} target="_blank" rel="noopener noreferrer" className="mr-auto text-xs text-blue-600 hover:underline dark:text-blue-300">在 GitHub 查看<i className="fa-solid fa-arrow-up-right-from-square ml-1 text-[0.625rem]" aria-hidden="true" /></a>}
              {activeRun && !starting && <Button variant="dark" onClick={() => router.push(`/admin/tasks/runs/${activeRun.id}` as Route)}>查看运行详情</Button>}
              {!running && !unavailable && version.hasUpdate && <Button variant="dark" className="bg-orange-600 hover:bg-orange-700 dark:bg-orange-600 dark:hover:bg-orange-700 dark:text-white" onClick={() => setConfirming('upgrade')}>更新</Button>}
              {!running && !unavailable && <Button variant="outline" onClick={() => setConfirming('rollback')} title="回到上一次升级前的版本">回退</Button>}
              <Button variant="outline" onClick={() => setOpen(false)}>关闭</Button>
            </>
          )}
        >
          {activeRun && (
            <p className="mb-4 rounded-md border border-blue-200 bg-blue-50 px-3 py-2 text-blue-800 dark:border-blue-900 dark:bg-blue-950/30 dark:text-blue-200">
              {starting ? '正在启动…' : `${activeRun.taskName}正在进行，完成后会在这里提示；期间不能再次更新或回退。`}
            </p>
          )}
          {version.releaseNotesHtml && (
            <div className="article-content" dangerouslySetInnerHTML={{ __html: version.releaseNotesHtml }} />
          )}
        </Dialog>
      )}

      <ConfirmDialog
        open={confirming !== null}
        title={confirming === 'rollback' ? '回退到上一版本' : `更新到 ${version.latest ?? ''}`}
        message={confirming === 'rollback'
          ? '将使用升级前记录的镜像重新创建应用容器，数据库不会改动。若该版本升级时执行过数据库迁移，回退后旧版本可能无法在新表结构上正常运行。'
          : '将先备份数据库与内容，再拉取新镜像、用候选容器验证，通过后替换正在运行的容器。更新期间后台与站点短暂不可用。'}
        confirmLabel={confirming === 'rollback' ? '回退' : '更新'}
        requireReconfirm
        onConfirm={() => { if (confirming) void start(confirming) }}
        onClose={() => setConfirming(null)}
      />
    </>
  )
}
