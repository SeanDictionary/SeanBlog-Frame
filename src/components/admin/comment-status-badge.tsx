import { Badge, type BadgeTone } from '@/components/ui/badge'

export type CommentStatusValue = 'PENDING' | 'APPROVED' | 'SPAM' | 'TRASHED'

const statusTone: Record<CommentStatusValue, BadgeTone> = {
  PENDING: 'amber',
  APPROVED: 'green',
  SPAM: 'orange',
  TRASHED: 'neutral',
}

/** 评论状态徽章：待审核 / 已通过 / 垃圾 / 回收站。 */
export function CommentStatusBadge({ status }: { status: CommentStatusValue }) {
  const copy = { PENDING: '待审核', APPROVED: '已通过', SPAM: '垃圾', TRASHED: '回收站' }[status]
  const icons = {
    PENDING: 'fa-regular fa-clock',
    APPROVED: 'fa-solid fa-check',
    SPAM: 'fa-solid fa-triangle-exclamation',
    TRASHED: 'fa-regular fa-trash-can',
  } satisfies Record<CommentStatusValue, string>

  return <Badge tone={statusTone[status]} className="inline-flex items-center gap-1.5"><i className={`${icons[status]} text-[0.65rem]`} aria-hidden="true" />{copy}</Badge>
}
