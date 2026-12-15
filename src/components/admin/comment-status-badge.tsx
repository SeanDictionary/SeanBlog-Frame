import { Badge } from '@/components/ui/badge'
import { commentStatusBadges } from '@/lib/status-labels'

export type CommentStatusValue = keyof typeof commentStatusBadges

/** 评论状态徽章，文案与颜色来自 lib/status-labels。 */
export function CommentStatusBadge({ status }: { status: CommentStatusValue }) {
  const badge = commentStatusBadges[status]
  return <Badge tone={badge.tone}>{badge.label}</Badge>
}
