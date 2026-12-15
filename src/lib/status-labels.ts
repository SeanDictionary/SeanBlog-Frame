import type { BadgeTone } from '@/components/ui/badge'

/**
 * 后台各处状态徽章的文案与颜色集中定义，避免同一状态在多个页面各自映射。
 * 组件中统一通过 xxxStatusBadge[status] 取 { label, tone }。
 */
export type StatusBadge = { label: string; tone: BadgeTone }

export const commentStatusBadges: Record<'PENDING' | 'APPROVED' | 'SPAM' | 'TRASHED', StatusBadge> = {
  PENDING: { label: '待审核', tone: 'amber' },
  APPROVED: { label: '已通过', tone: 'green' },
  SPAM: { label: '垃圾', tone: 'orange' },
  TRASHED: { label: '回收站', tone: 'neutral' },
}

export const articleStatusBadges: Record<'DRAFT' | 'PUBLISHED' | 'ARCHIVED', StatusBadge> = {
  DRAFT: { label: '草稿', tone: 'neutral' },
  PUBLISHED: { label: '已发布', tone: 'green' },
  ARCHIVED: { label: '已归档', tone: 'amber' },
}

export const taskRunStatusBadges: Record<'running' | 'success' | 'failed' | 'interrupted', StatusBadge> = {
  running: { label: '运行中', tone: 'blue' },
  success: { label: '成功', tone: 'green' },
  failed: { label: '失败', tone: 'red' },
  interrupted: { label: '中断', tone: 'neutral' },
}

export const operationLogResultBadges: Record<'SUCCESS' | 'FAILURE', StatusBadge> = {
  SUCCESS: { label: '成功', tone: 'green' },
  FAILURE: { label: '失败', tone: 'red' },
}
