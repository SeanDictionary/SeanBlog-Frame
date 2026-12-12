'use client'

import { useState, useTransition } from 'react'

import { Card } from '@/components/ui/card'
import { Switch } from '@/components/ui/switch'
import { COMMENT_FORM_SETTINGS_KEY, type CommentFormSettings } from '@/lib/comment-settings'

type ApiResponse = {
  error?: { message?: string }
  setting?: { value: unknown }
}

type CommentFormSettingsManagerProps = {
  initialSettings: CommentFormSettings
}

/** 评论表单设置：访客昵称 / 邮箱是否必填（服务端强制校验，主题按 ctx.commentForm 渲染必填标记）。 */
export function CommentFormSettingsManager({ initialSettings }: CommentFormSettingsManagerProps) {
  const [settings, setSettings] = useState(initialSettings)
  const [message, setMessage] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()

  function save(formData: FormData) {
    const next: CommentFormSettings = {
      requireGuestName: formData.get('requireGuestName') === 'on',
      requireGuestEmail: formData.get('requireGuestEmail') === 'on',
    }

    startTransition(async () => {
      setMessage(null)

      try {
        const response = await fetch(`/api/admin/settings/${COMMENT_FORM_SETTINGS_KEY}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ value: next }),
        })
        const data = (await response.json()) as ApiResponse

        if (!response.ok || !data.setting) {
          throw new Error(data.error?.message ?? '保存失败。')
        }

        setSettings(next)
        setMessage('评论表单设置已保存。')
      } catch (error) {
        setMessage(error instanceof Error ? error.message : '保存失败。')
      }
    })
  }

  return (
    <Card padding="md">
      <form action={save} className="grid gap-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-semibold">评论表单</h2>
          <div className="flex items-center gap-3">
            {message && <p className="text-sm text-neutral-500" role="status">{message}</p>}
            <button disabled={isPending} type="submit" className="rounded-md bg-neutral-950 px-4 py-2 text-sm font-medium text-white disabled:opacity-60 dark:bg-neutral-100 dark:text-neutral-950">
              {isPending ? '正在保存…' : '保存设置'}
            </button>
          </div>
        </div>
        <div className="flex flex-wrap gap-x-8 gap-y-3">
          <label className="inline-flex items-center gap-3 text-sm font-medium">
            <Switch name="requireGuestName" checked={settings.requireGuestName} onChange={(value) => setSettings((previous) => ({ ...previous, requireGuestName: value }))} label="昵称必填" />
            昵称必填
          </label>
          <label className="inline-flex items-center gap-3 text-sm font-medium">
            <Switch name="requireGuestEmail" checked={settings.requireGuestEmail} onChange={(value) => setSettings((previous) => ({ ...previous, requireGuestEmail: value }))} label="邮箱必填" />
            邮箱必填
          </label>
        </div>
      </form>
    </Card>
  )
}
