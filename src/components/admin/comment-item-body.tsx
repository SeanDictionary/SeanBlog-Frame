'use client'

import Link from 'next/link'
import type { Route } from 'next'

import { ExternalLink } from '@/components/common/external-link'

/** 评论列表与访客详情共用的评论展示数据（作者、文章、时间、正文）。 */
export type CommentItemData = {
  guestName: string | null
  guestEmail: string | null
  guestLink: string | null
  visitorId?: string | null
  createdAt: Date
  content: string
  article?: { title: string; slug: string } | null
}

/**
 * 评论正文区：第一行作者（昵称 / 外链 / 邮箱 / 访客详情），第二行「文章 · 时间」，第三行内容。
 * 后台评论列表与访客详情页共用，保证两处展示一致。
 */
export function CommentItemBody({ comment, showVisitorLink = true }: { comment: CommentItemData; showVisitorLink?: boolean }) {
  return (
    <div className="min-w-0 flex-1 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        {/^https?:\/\//i.test(comment.guestLink ?? '') ? (
          <ExternalLink href={comment.guestLink ?? ''} className="font-medium text-neutral-950 dark:text-neutral-50 transition-colors hover:text-blue-600 dark:hover:text-blue-300">
            {comment.guestName || '匿名访客'} <i className="fa-solid fa-arrow-up-right-from-square text-[0.625rem]" aria-hidden="true" />
          </ExternalLink>
        ) : (
          <span className="font-medium text-neutral-950 dark:text-neutral-50">{comment.guestName || '匿名访客'}</span>
        )}
        {comment.guestEmail && (
          <span className="text-xs text-neutral-500">{comment.guestEmail}</span>
        )}
        {showVisitorLink && comment.visitorId && (
          <Link href={`/admin/visitors/${comment.visitorId}` as Route} className="text-xs text-neutral-950 dark:text-neutral-50 transition-colors hover:text-blue-600 dark:hover:text-blue-300" title={`查看访客 ${comment.visitorId} 详情`} onClick={(event) => event.stopPropagation()}>访客详情</Link>
        )}
      </div>
      <p className="mt-1 text-xs text-neutral-500">{comment.article?.title ?? '已删除文章'} · {comment.createdAt.toLocaleString('zh-CN')}</p>
      <p className="mt-3 whitespace-pre-wrap leading-6 text-neutral-700 dark:text-neutral-300">{comment.content}</p>
    </div>
  )
}
