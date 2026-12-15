'use client'

import { useEffect, useRef, useState } from 'react'

import Link from 'next/link'
import type { Route } from 'next'

import { useAdminToast } from '@/components/admin/admin-toast-provider'

export type VersionInfo = {
  current: string
  latest: string | null
  hasUpdate: boolean
  releaseNotes: string | null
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
export function UpdateDialog({ version }: { version: VersionInfo }) {
  const [open, setOpen] = useState(false)
  const [runId, setRunId] = useState<string | null>(null)
  const [status, setStatus] = useState<StatusResponse['status'] | null>(null)
  const [exitSummary, setExitSummary] = useState<string | null>(null)
  const [unavailable, setUnavailable] = useState(false)
  const [starting, setStarting] = useState(false)
  const [confirming, setConfirming] = useState<'upgrade' | 'rollback' | null>(null)
  const [confirmStep, setConfirmStep] = useState(1)
  const outputRef = useRef<HTMLPreElement | null>(null)
  const offsetRef = useRef(0)
  const logRef = useRef('')
  const [logText, setLogText] = useState('')
  const toast = useAdminToast()

  function openDialog() {
    setOpen(true)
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
  useEffect(() => {
    if (!open) return
    if (!(status === 'running' || starting)) return
    const timer = setInterval(() => { void refreshStatus() }, POLL_INTERVAL_MS)
    return () => clearInterval(timer)
  }, [open, status, starting])

  // 自动滚到底部
  useEffect(() => {
    const element = outputRef.current
    if (element) element.scrollTop = element.scrollHeight
  }, [logText])

  async function start(mode: 'upgrade' | 'rollback') {
    setConfirming(null)
    setConfirmStep(1)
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
  const finished = status === 'success' || status === 'failed'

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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-labelledby="update-dialog-title">
          <div className="flex max-h-[85vh] w-full max-w-2xl flex-col rounded-xl border border-neutral-200 bg-white shadow-xl dark:border-neutral-800 dark:bg-neutral-950">
            <div className="border-b border-neutral-200 px-6 py-4 dark:border-neutral-800">
              <h2 id="update-dialog-title" className="text-lg font-semibold">框架更新</h2>
              <p className="mt-1 text-sm text-neutral-500">
                当前 <code className="font-mono">v{version.current}</code>
                {version.hasUpdate && version.latest && <> · 最新 <code className="font-mono text-orange-700 dark:text-orange-300">{version.latest}</code></>}
                {version.publishedAt && <span className="ml-2">发布于 {new Date(version.publishedAt).toLocaleDateString('zh-CN')}</span>}
              </p>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4 text-sm">
              {version.error && (
                <p className="mb-4 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-amber-800 dark:border-amber-700 dark:bg-amber-950/30 dark:text-amber-200">新版本检查失败（GitHub 接口不可达或请求次数超限），请稍后再试；更新与回退功能不受影响。</p>
              )}
              {!version.hasUpdate && !version.checking && !version.error && (
                <p className="mb-4 rounded-md border border-green-200 bg-green-50 px-3 py-2 text-green-800 dark:border-green-900 dark:bg-green-950/30 dark:text-green-200">已是最新版本。</p>
              )}
              {version.releaseNotes && (
                <details className="mb-4" open>
                  <summary className="cursor-pointer font-medium">{version.hasUpdate ? '更新说明' : '当前版本的更新说明'}</summary>
                  <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap rounded-md bg-neutral-50 p-3 font-sans text-xs leading-5 text-neutral-700 dark:bg-neutral-900 dark:text-neutral-300">{version.releaseNotes}</pre>
                  {version.releaseUrl && <a href={version.releaseUrl} target="_blank" rel="noopener noreferrer" className="mt-1 inline-block text-xs text-blue-600 hover:underline dark:text-blue-300">在 GitHub 查看</a>}
                </details>
              )}

              {unavailable && (
                <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-amber-800 dark:border-amber-700 dark:bg-amber-950/30 dark:text-amber-200">
                  一键更新服务不可用。请先在服务器上用最新 compose 重新执行一次 <code className="font-mono">bash install.sh</code>（会启用 updater 服务），之后即可在这里更新。
                </div>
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
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-neutral-200 px-6 py-4 dark:border-neutral-800">
              <p className="text-xs text-neutral-500">更新前会自动备份数据库与内容，期间站点短暂不可用（通常 10–30 秒）。</p>
              <div className="flex gap-2">
                {!running && !unavailable && version.hasUpdate && (
                  <button type="button" onClick={() => { setConfirmStep(1); setConfirming('upgrade') }} className="rounded-md bg-orange-600 px-4 py-2 text-sm font-medium text-white hover:bg-orange-700">更新</button>
                )}
                {!running && !unavailable && (
                  <button type="button" onClick={() => { setConfirmStep(1); setConfirming('rollback') }} title="回到上一次升级前的版本" className="rounded-md border border-neutral-300 px-3 py-2 text-sm dark:border-neutral-700">回退</button>
                )}
                <button type="button" onClick={() => setOpen(false)} className="rounded-md border border-neutral-300 px-4 py-2 text-sm dark:border-neutral-700">关闭</button>
              </div>
            </div>
          </div>

          {confirming && (
            <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4" role="alertdialog" aria-modal="true">
              <div className="w-full max-w-md rounded-xl border border-neutral-200 bg-white p-6 shadow-xl dark:border-neutral-800 dark:bg-neutral-950">
                <h3 className="text-lg font-semibold">
                  {confirming === 'rollback' ? (confirmStep === 1 ? '回退到上一版本？' : '再次确认：执行回退') : (confirmStep === 1 ? `更新到 ${version.latest}？` : '再次确认：执行更新')}
                </h3>
                <p className="mt-2 text-sm leading-6 text-neutral-600 dark:text-neutral-400">
                  {confirming === 'rollback'
                    ? (confirmStep === 1
                        ? '将使用升级前记录的镜像重新创建应用容器，数据库不会改动。若该版本升级时执行过数据库迁移，回退后旧版本可能无法在新表结构上正常运行。'
                        : '回退期间站点短暂不可用，且不可撤销（需要再次升级才能回到新版本）。确定继续吗？')
                    : (confirmStep === 1
                        ? '将先备份数据库与内容，再拉取新镜像、用候选容器验证，通过后替换正在运行的容器。更新期间后台与站点短暂不可用。'
                        : '更新过程中请勿关闭服务器或停止容器。确定继续吗？')}
                </p>
                <div className="mt-6 flex justify-end gap-2">
                  <button type="button" onClick={() => setConfirming(null)} className="rounded-md border border-neutral-300 px-4 py-2 text-sm dark:border-neutral-700">取消</button>
                  {confirmStep === 1
                    ? <button type="button" onClick={() => setConfirmStep(2)} className="rounded-md bg-neutral-950 px-4 py-2 text-sm font-medium text-white dark:bg-neutral-100 dark:text-neutral-950">继续</button>
                    : <button type="button" onClick={() => start(confirming)} className={`rounded-md px-4 py-2 text-sm font-medium text-white ${confirming === 'rollback' ? 'bg-neutral-950 dark:bg-neutral-100 dark:text-neutral-950' : 'bg-orange-600 hover:bg-orange-700'}`}>确定{confirming === 'rollback' ? '回退' : '更新'}</button>}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </>
  )
}
