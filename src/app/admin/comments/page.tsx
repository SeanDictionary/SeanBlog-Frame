import type { Metadata } from 'next'

import { AdminPageHeader } from '@/components/ui/page-header'
import { CommentStatus } from '@prisma/client'

import { commentStatusBadges } from '@/lib/status-labels'
import type { Route } from 'next'
import Link from 'next/link'

import { CommentModeration } from '@/components/admin/comment-moderation'
import { CommentFormSettingsManager } from '@/components/admin/comment-form-settings-manager'
import { FilterBar, FilterChip } from '@/components/ui/filter-bar'
import { CommentModerationRulesManager } from '@/components/admin/comment-moderation-rules-manager'
import { COMMENT_MODERATION_RULES_SETTING_KEY, normalizeCommentModerationRules } from '@/lib/comment-moderation-rules'
import { COMMENT_FORM_SETTINGS_KEY, normalizeCommentFormSettings } from '@/lib/comment-settings'
import { listComments } from '@/lib/services/comment-service'
import { getSiteSettingsMap } from '@/lib/services/setting-service'
export const metadata: Metadata = {
  title: '评论',
}


function getSelectedStatus(status: string | undefined) {
  return status && status in commentStatusBadges ? status as CommentStatus : undefined
}

export default async function AdminCommentsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>
}) {
  const { status: statusParam } = await searchParams
  const status = getSelectedStatus(statusParam)
  const [result, settings] = await Promise.all([
    listComments({ page: 1, pageSize: 100, status }),
    getSiteSettingsMap(),
  ])
  const moderationRules = normalizeCommentModerationRules(settings[COMMENT_MODERATION_RULES_SETTING_KEY])
  const commentFormSettings = normalizeCommentFormSettings(settings[COMMENT_FORM_SETTINGS_KEY])

  return (
    <div className="mx-auto max-w-7xl">
      <AdminPageHeader title="评论" breadcrumb="互动管理" />
      <div className="mb-7 space-y-4">
        <CommentFormSettingsManager initialSettings={commentFormSettings} />
        <CommentModerationRulesManager initialRules={moderationRules} />
      </div>
      <FilterBar className="mb-5" label="评论状态筛选">
        <FilterChip href="/admin/comments" active={!status}>全部</FilterChip>
        {(Object.keys(commentStatusBadges) as CommentStatus[]).map((value) => (
          <FilterChip key={value} href={`/admin/comments?status=${value}`} active={status === value}>{commentStatusBadges[value].label}</FilterChip>
        ))}
      </FilterBar>
      <p className="mb-4 text-sm text-neutral-500">
      </p>
      <CommentModeration initialComments={result.items} emptyMessage={status ? `当前没有${commentStatusBadges[status].label}评论。` : undefined} />
    </div>
  )
}
