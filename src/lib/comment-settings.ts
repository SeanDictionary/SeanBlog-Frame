import { ArticleCommentsMode as PrismaArticleCommentsMode } from '@prisma/client'
import { z } from 'zod'

/** 评论表单设置（站点设置 key），控制访客昵称 / 邮箱是否必填。 */
export const COMMENT_FORM_SETTINGS_KEY = 'commentFormSettings'

export const commentFormSettingsSchema = z.object({
  requireGuestName: z.boolean().default(false),
  requireGuestEmail: z.boolean().default(false),
}).strict()

export type CommentFormSettings = z.infer<typeof commentFormSettingsSchema>

export const DEFAULT_COMMENT_FORM_SETTINGS: CommentFormSettings = {
  requireGuestName: false,
  requireGuestEmail: false,
}

/** 宽松解析：结构不合法时回退默认值，避免影响前台评论提交。 */
export function normalizeCommentFormSettings(value: unknown): CommentFormSettings {
  const parsed = commentFormSettingsSchema.safeParse(value)
  return parsed.success ? parsed.data : DEFAULT_COMMENT_FORM_SETTINGS
}

export const ARTICLE_COMMENTS_MODES = ['enabled', 'readOnly', 'disabled'] as const

export type ArticleCommentsMode = (typeof ARTICLE_COMMENTS_MODES)[number]

export function isArticleCommentsMode(value: unknown): value is ArticleCommentsMode {
  return typeof value === 'string' && ARTICLE_COMMENTS_MODES.includes(value as ArticleCommentsMode)
}

export function resolveArticleCommentsMode(value: unknown): ArticleCommentsMode {
  return isArticleCommentsMode(value) ? value : 'enabled'
}

export function canDisplayArticleComments(mode: ArticleCommentsMode) {
  return mode !== 'disabled'
}

export function canSubmitArticleComments(mode: ArticleCommentsMode) {
  return mode === 'enabled'
}

export function toPrismaArticleCommentsMode(mode: ArticleCommentsMode): PrismaArticleCommentsMode {
  if (mode === 'readOnly') return PrismaArticleCommentsMode.READ_ONLY
  if (mode === 'disabled') return PrismaArticleCommentsMode.DISABLED
  return PrismaArticleCommentsMode.ENABLED
}

export function fromPrismaArticleCommentsMode(mode: PrismaArticleCommentsMode): ArticleCommentsMode {
  if (mode === PrismaArticleCommentsMode.READ_ONLY) return 'readOnly'
  if (mode === PrismaArticleCommentsMode.DISABLED) return 'disabled'
  return 'enabled'
}
