'use client'

import { useEffect, useRef, useState } from 'react'

import Link from 'next/link'
import type { Route } from 'next'

import { useAdminToast } from '@/components/admin/admin-toast-provider'
import { Button } from '@/components/ui/button'
import { ConfirmDialog, Dialog } from '@/components/ui/dialog'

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

type StatusResponse = { status: 'running' | 'success' | 'failed' | 'interrupted'; finishedAt: string | null; exitSummary: string | null; text: string; nextOffset: number; error?: { message?: string } }

const POLL_INTERVAL_MS = 1500

/**
 * 版本信息与一键更新弹窗：显示当前 / 最新版本与发布说明，确认后由 updater 服务执行更新，
 * 弹窗内实时滚动显示完整输出。app 在更新期间会被重建，期间显示“服务重启中”，恢复后自动续读。
 */
export function UpdateDialog({ version, onOpen }: { version: VersionInfo; onOpen?: () => void }) {
  const [open, setOpen] = useState(false)
  const [runId, setRunId] = useState<string | null>(null)
  const [status, setStatus] = useState<StatusResponse['status'] | null>(null)
  const [exitSummary, setExitSummary] = useState<string | null>(null)
  const [unavailable, setUnavailable] = useState(false)
  const [starting, setStarting] = useState(false)
  const [confirming, setConfirming] = useState<'upgrade' | 'rollback' | null>(null)
  const outputRef = useRef<HTMLPreElement | null>(null)
  const offsetRef = useRef(0)
  const logRef = useRef('')
  const [logText, setLogText] = useState('')
  const toast = useAdminToast()

  function openDialog() {
    setOpen(true)
    // 弹窗每次打开都重新检查，避免显示页面加载时的旧结果
    onOpen?.()
    setUnavailable(false)
    if (runId) void refreshStatus()
  }

  async function refreshStatus() {
    if (!runId) return
    try {
      const response = await fetch(`/api/admin/update/status?runId=${encodeURIComponent(runId)}&offset=${offsetRef.current}`, { headers: { 'same-origin': '1' } })
      const data = (await response.json()) as StatusResponse
      if (!response.ok) throw new Error(data.error?.message ?? '状态读取失败')
      if (data.text) logRef.current = (logRef.current + data.text).slice(-200_000)
      offsetRef.current = data.nextOffset
      setStatus(data.status)
      setExitSummary(data.exitSummary)
      setLogText(logRef.current)
    } catch {
      // app 自身重启期间请求会失败，轮询会继续重试
    }
  }

  // 弹窗打开且处于运行中时轮询增量日志
  // refreshStatus 只依赖 runId 与 refs；status/starting 变化时重建定时器
  useEffect(() => {
    if (!open) return
    if (!(status === 'running' || starting)) return
    const timer = setInterval(() => { void refreshStatus() }, POLL_INTERVAL_MS)
    // refreshStatus 只读取 runId/offsetRef，二者变化时 status 也会变化并重建定时器
    return () => clearInterval(timer)
  }, [open, status, starting])

  // 自动滚到底部
  useEffect(() => {
    const element = outputRef.current
    if (element) element.scrollTop = element.scrollHeight
  }, [logText])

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
      offsetRef.current = 0
      logRef.current = ''
      setLogText('')
      setRunId(data.runId)
      setStatus('running')
      toast.success(mode === 'rollback' ? '正在回退，可在任务历史查看进度…' : '正在更新，可在任务历史查看进度…')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '启动失败。')
    } finally {
      setStarting(false)
    }
  }

  const running = status === 'running' || starting
  // 标题右侧的状态胶囊：优先级 检查中 / 失败 / 服务不可用 / 有新版本 / 已是最新
  const statusPill = version.checking
    ? { text: '检查中', className: 'bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300' }
    : version.error
      ? { text: '检查失败', className: 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300', hint: 'GitHub 接口不可达或请求次数超限，稍后再试；更新与回退功能不受影响' }
      : unavailable
        ? { text: '更新服务不可用', className: 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300', hint: '请先在服务器上执行 bash install.sh 启用 updater 服务' }
        : version.hasUpdate && version.latest
          ? { text: `新版本 ${version.latest}`, className: 'bg-orange-100 text-orange-700 dark:bg-orange-950 dark:text-orange-300' }
          : { text: '已是最新', className: 'bg-green-100 text-green-700 dark:bg-green-950 dark:text-green-300' }
  const _finished = status === 'success' || status === 'failed'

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
              ? <>v{version.current} <span className="ml-1 rounded-full bg-orange-100 px-1.5 py-0.5 font-medium text-orange-700 dark:bg-orange-950 dark:text-orange-300">新版本 {version.latest}</span></>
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
              {!running && !unavailable && version.hasUpdate && <Button variant="dark" className="bg-orange-600 hover:bg-orange-700 dark:bg-orange-600 dark:hover:bg-orange-700 dark:text-white" onClick={() => setConfirming('upgrade')}>更新</Button>}
              {!running && !unavailable && <Button variant="outline" onClick={() => setConfirming('rollback')} title="回到上一次升级前的版本">回退</Button>}
              <Button variant="outline" onClick={() => setOpen(false)}>关闭</Button>
            </>
          )}
        >
          {version.releaseNotesHtml && (
            <div className="article-content" dangerouslySetInnerHTML={{ __html: version.releaseNotesHtml }} />
          )}

          {(logText || running) && (
            <div className="grid gap-1">
              <p className="flex items-center justify-between text-xs font-medium text-neutral-600 dark:text-neutral-400">
                <span>{running ? <span className="text-blue-600 dark:text-blue-300">更新输出（实时，原样显示 install.sh 的输出）…</span> : status === 'success' ? <span className="text-green-700 dark:text-green-400">更新完成</span> : <span className="text-red-600 dark:text-red-400">更新失败{exitSummary ? `（${exitSummary}）` : ''}</span>}</span>
                {runId && <Link href={`/admin/tasks/runs/${runId}` as Route} className="text-blue-600 hover:underline dark:text-blue-300">在任务历史中查看</Link>}
              </p>
              <pre ref={outputRef} className="h-64 overflow-auto whitespace-pre-wrap break-all rounded-md bg-neutral-950 p-3 font-mono text-xs leading-5 text-neutral-100">{logText || (running ? '等待输出…' : '')}</pre>
              {running && <p className="text-xs text-neutral-500">刷新或离开页面不影响更新；服务重启期间输出会暂停，恢复后自动继续。</p>}
            </div>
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
        onConfirm={() => { if (confirming) start(confirming) }}
        onClose={() => setConfirming(null)}
      />
    </>
  )
}
