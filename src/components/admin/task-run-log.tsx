'use client'

import { useState } from 'react'

import { Button } from '@/components/ui/button'
import type { TaskOutputEntry } from '@/lib/maintenance/output-format'

// 输出区固定为深色底，文字颜色不随主题变化
const TEXT_STYLES: Record<string, string> = {
  debug: 'text-neutral-500',
  info: 'text-neutral-200',
  warn: 'text-amber-300',
  error: 'text-red-300',
}

/**
 * 任务运行输出的通用渲染：只按 output-format 规范里的 level / kind 映射样式，
 * 不区分任务类型。没有 kind 的条目（维护任务日志、存量记录）按普通文本显示。
 */
export function TaskRunLog({ entries }: { entries: TaskOutputEntry[] }) {
  const [copied, setCopied] = useState(false)
  const text = entries.map((entry) => entry.m).join('\n')

  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    } catch { /* 剪贴板不可用时忽略 */ }
  }

  if (entries.length === 0) return <p className="px-5 py-8 text-center text-sm text-neutral-500">暂无输出。</p>

  return (
    <div className="flex flex-col">
      <div className="flex justify-end px-4 py-2">
        <Button variant="outline" size="xs" onClick={copy}>{copied ? '已复制' : '复制输出'}</Button>
      </div>
      <div className="max-h-[70vh] overflow-auto rounded-b-lg bg-neutral-950 p-4 font-mono text-xs leading-6 text-neutral-100">
        {entries.map((entry, index) => {
          const kind = entry.kind ?? 'text'
          if (kind === 'divider') return <div key={index} className="my-2 border-t border-neutral-700" />
          if (kind === 'step') {
            return (
              <div key={index} className="mt-3 flex items-start gap-2 first:mt-0">
                <span className="mt-0.5 text-blue-400" aria-hidden="true"><i className="fa-solid fa-angle-right" /></span>
                <span className="font-semibold text-white">{entry.m}</span>
              </div>
            )
          }
          if (kind === 'result') {
            const ok = entry.level !== 'error'
            return (
              <div key={index} className={`mt-3 flex items-start gap-2 border-t pt-3 ${ok ? 'text-green-400' : 'text-red-400'}`}>
                <span className="mt-0.5" aria-hidden="true"><i className={`fa-solid ${ok ? 'fa-circle-check' : 'fa-circle-xmark'}`} /></span>
                <span>{entry.m.replace(/^\[updater\] (\w+) finished with exit code (\d+).*$/, (_match, mode: string, code: string) => `${mode === 'rollback' ? '回退' : '更新'}结束，退出码 ${code}`)}</span>
              </div>
            )
          }
          if (entry.m === '') return <div key={index} className="h-3" />
          return (
            <div key={index} className={`whitespace-pre-wrap break-all ${TEXT_STYLES[entry.level] ?? TEXT_STYLES.info}`}>
              {entry.m}
              {entry.d && <span className="mt-0.5 block whitespace-pre-wrap break-all text-neutral-500">{entry.d}</span>}
            </div>
          )
        })}
      </div>
    </div>
  )
}
