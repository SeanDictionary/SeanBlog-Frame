'use client'

import { Button } from '@/components/ui/button'
import { useConfirm } from '@/components/ui/dialog'
import { useState, useTransition } from 'react'

import { COMMENT_MODERATION_RULES_SETTING_KEY, parseCommentBlacklistText, validateCommentBlacklistRules, type CommentModerationRules } from '@/lib/comment-moderation-rules'
import { useAdminToast } from '@/components/admin/admin-toast-provider'
import { Card } from '@/components/ui/card'
import { Switch } from '@/components/ui/switch'

type ApiResponse = {
  error?: { message?: string }
  setting?: { value: unknown }
}

type CommentModerationRulesManagerProps = {
  initialRules: CommentModerationRules
}

export function CommentModerationRulesManager({ initialRules }: CommentModerationRulesManagerProps) {
  const [confirmDialog, confirm] = useConfirm()
  const [rules, setRules] = useState(initialRules)
  const [autoApprove, setAutoApprove] = useState(initialRules.autoApprove)
  const [spamWithoutVisitor, setSpamWithoutVisitor] = useState(initialRules.spamWithoutVisitor)
  const toast = useAdminToast()
  const [isPending, startTransition] = useTransition()

  async function save(formData: FormData) {
    const nextRules: CommentModerationRules = {
      autoApprove: formData.get('autoApprove') === 'on',
      spamWithoutVisitor: formData.get('spamWithoutVisitor') === 'on',
      blacklist: parseCommentBlacklistText(String(formData.get('blacklist') ?? '')),
    }

    const invalidRegexRules = validateCommentBlacklistRules(nextRules.blacklist)

    if (invalidRegexRules.length > 0) {
      toast.error(`黑名单正则无效：${invalidRegexRules[0].value}（${invalidRegexRules[0].message}）`)
      return
    }

    if (nextRules.autoApprove && nextRules.blacklist.length === 0) {
      const confirmed = await confirm({ title: '黑名单为空且开启默认通过？', message: '保存后所有新评论都会自动通过。', confirmLabel: '继续保存' })
      if (!confirmed) return
    }

    startTransition(async () => {

      try {
        const response = await fetch(`/api/admin/settings/${COMMENT_MODERATION_RULES_SETTING_KEY}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ value: nextRules }),
        })
        const data = (await response.json()) as ApiResponse

        if (!response.ok || !data.setting) {
          throw new Error(data.error?.message ?? '保存失败。')
        }

        setRules(nextRules)
        setAutoApprove(nextRules.autoApprove)
        setSpamWithoutVisitor(nextRules.spamWithoutVisitor)
      toast.error('评论自动审批规则已保存。')
      } catch (error) {
      toast.error(error instanceof Error ? error.message : '保存失败。')
      }
    })
  }

  return (
    <Card padding="md">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <h2 className="font-semibold">黑名单自动审批</h2>
      </div>

      <form action={save} className="mt-5 grid gap-4">
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          <label className="inline-flex items-center gap-3 text-sm font-medium">
            <Switch name="autoApprove" checked={autoApprove} onChange={setAutoApprove} label="默认通过未命中评论" />
            默认通过未命中评论
          </label>
          <label className="inline-flex items-center gap-3 text-sm font-medium">
            <Switch name="spamWithoutVisitor" checked={spamWithoutVisitor} onChange={setSpamWithoutVisitor} label="无访客标识的评论标记为垃圾" />
            无访客标识的评论标记为垃圾（依赖访问统计）
          </label>
        </div>
        <label className="grid gap-1.5 text-sm font-medium">
          <textarea
            name="blacklist"
            defaultValue={rules.blacklist.join('\n')}
            rows={4}
            placeholder="换行分隔多个规则，例如：垃圾广告 或 /加\\s*微信/i"
            className="rounded-md border border-neutral-300 bg-white p-3 font-normal leading-6 outline-none focus:border-blue-600 dark:border-neutral-700 dark:bg-neutral-900 dark:focus:border-blue-400"
          />
          <span className="text-xs font-normal text-neutral-500">普通文本按关键词包含匹配；正则请使用 <code>/pattern/flags</code> 格式，例如 <code>/加\\s*微信/i</code>。规则会同时匹配评论内容、昵称和邮箱。</span>
        </label>
        <div>
          <Button variant="dark" size="md" disabled={isPending} type="submit">
            {isPending ? '正在保存…' : '保存规则'}
          </Button>
        </div>
      </form>
      {confirmDialog}
    </Card>
  )
}
