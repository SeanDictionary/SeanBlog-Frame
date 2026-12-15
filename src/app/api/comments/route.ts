import { created, handleApiError, parseJson } from '@/lib/api/response'
import { requireSameOriginRequest } from '@/lib/api/request-guard'
import { createComment } from '@/lib/services/comment-service'
import { recordOperationLog } from '@/lib/services/operation-log-service'
import { commentInputSchema } from '@/lib/validations/cms'

export async function POST(request: Request) {
  try {
    // 评论是未认证但会改变 DB 状态的写入，校验同源避免跨站表单 CSRF。
    requireSameOriginRequest(request)
    const body = await parseJson(request)
    const input = commentInputSchema.parse(body)

    const comment = await createComment(input, request)

    // 游客评论是未登录写入：记录结果（含被黑名单 / 无访客标识判为垃圾、限流、文章关闭等失败），
    // 便于追溯垃圾评论来源。评论正文不写入日志（metadata 净化会剔除），只记长度。
    await recordOperationLog({
      actor: { name: input.guestName?.trim() || null, type: 'guest' },
      module: 'comment',
      action: 'guest-create',
      targetType: 'comment',
      targetId: comment.id,
      summary: `游客提交评论：${input.guestName?.trim() || '匿名'}（${comment.status === 'PENDING' ? '待审核' : comment.status === 'APPROVED' ? '已通过' : '已判为垃圾'}）`,
      result: 'SUCCESS',
      metadata: {
        articleId: comment.articleId,
        parentId: comment.parentId ?? null,
        status: comment.status,
        hasVisitor: Boolean(request.headers.get('x-sb-visitor')),
        hasLink: Boolean(comment.guestLink),
        textLength: comment.content.length,
      },
      request,
      requestDetails: 'security',
    })

    return created({ comment })
  } catch (error) {
    // 校验 / 同源 / 限流 / 文章关闭等未进入业务或业务抛出的失败同样记录
    return handleApiError(error, { request, module: 'comment', action: 'guest-create', targetType: 'comment' })
  }
}
