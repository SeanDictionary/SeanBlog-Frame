import { z } from 'zod'

/**
 * URL 301 跳转规则：存于站点设置 `redirectRules`（JSON 数组），
 * 由 proxy.ts 在请求进入路由前匹配旧路径并返回 301。
 *
 * 规则字段：
 * - from：旧路径，必须以 / 开头，不含域名 / query / #；精确匹配（忽略末尾斜杠）
 * - to：新路径（以 / 开头）或完整 http(s) URL；原始 query 会原样透传
 * - enabled：默认 true；false 时规则保留但不生效
 * - note：可选备注
 */

export const REDIRECT_RULES_SETTING_KEY = 'redirectRules'
export const MAX_REDIRECT_RULES = 500

export type RedirectRule = {
  from: string
  to: string
  enabled: boolean
  note?: string
}

const RESERVED_SOURCE_PREFIXES = ['/admin', '/api', '/_next', '/uploads']

function isInternalPath(value: string) {
  return value.startsWith('/') && !value.startsWith('//')
}

function isValidSourcePath(value: string) {
  return isInternalPath(value)
    && !value.includes('?')
    && !value.includes('#')
    && !RESERVED_SOURCE_PREFIXES.some((prefix) => value === prefix || value.startsWith(`${prefix}/`))
}

function isValidTarget(value: string) {
  return isInternalPath(value) || /^https?:\/\/\S+$/i.test(value)
}

export const redirectRuleSchema = z.object({
  from: z.string().trim().min(1, '旧路径不能为空')
    .refine(isValidSourcePath, '旧路径必须以 / 开头，且不能包含域名、?、#，也不能是 /admin、/api、/_next、/uploads 下的路径'),
  to: z.string().trim().min(1, '新地址不能为空')
    .refine(isValidTarget, '新地址必须是以 / 开头的站内路径，或完整的 http(s):// 地址'),
  enabled: z.boolean().default(true),
  note: z.string().trim().max(200, '备注最多 200 字').optional(),
}).strict()

export const redirectRulesSchema = z.array(redirectRuleSchema).max(MAX_REDIRECT_RULES, `最多 ${MAX_REDIRECT_RULES} 条规则`)
  .superRefine((rules, context) => {
    const seen = new Map<string, number>()

    rules.forEach((rule, index) => {
      const source = normalizeRedirectPath(rule.from)
      const previousIndex = seen.get(source)

      if (previousIndex !== undefined) {
        context.addIssue({
          code: 'custom',
          path: [index, 'from'],
          message: `旧路径与第 ${previousIndex + 1} 条规则重复：${rule.from}`,
        })
        return
      }

      seen.set(source, index)
    })

    const bySource = new Map(rules.map((rule) => [normalizeRedirectPath(rule.from), rule]))

    rules.forEach((rule, index) => {
      if (!isInternalPath(rule.to)) return

      const target = normalizeRedirectPath(rule.to)
      if (target === normalizeRedirectPath(rule.from)) {
        context.addIssue({ code: 'custom', path: [index, 'to'], message: `第 ${index + 1} 条规则的新旧地址相同：${rule.from}` })
        return
      }

      // 两两互跳会形成死循环；更长的链路（A→B→C）允许，由浏览器/搜索引擎自然跟随。
      const chained = bySource.get(target)
      if (chained && normalizeRedirectPath(chained.to) === normalizeRedirectPath(rule.from)) {
        context.addIssue({ code: 'custom', path: [index, 'to'], message: `第 ${index + 1} 条规则与「${chained.from}」的规则互相跳转，会形成死循环` })
      }
    })
  })

/** 规范化路径用于匹配：去掉末尾斜杠（根路径除外），不做大小写折叠。 */
export function normalizeRedirectPath(pathname: string) {
  if (pathname.length > 1 && pathname.endsWith('/')) {
    return pathname.replace(/\/+$/, '')
  }
  return pathname
}

/** 把原始 query 透传到目标地址；目标自带 query 时合并。 */
export function appendSearch(target: string, search: string) {
  if (!search) return target
  return target.includes('?') ? `${target}&${search.slice(1)}` : `${target}${search}`
}

export function resolveRedirect(rules: RedirectRule[], pathname: string, search: string) {
  const source = normalizeRedirectPath(pathname)
  const rule = rules.find((item) => item.enabled && normalizeRedirectPath(item.from) === source)
  return rule ? appendSearch(rule.to, search) : null
}

/** 宽松解析：结构不合法时回退为空列表，避免一条坏规则让整个前台无法访问。 */
export function normalizeRedirectRules(value: unknown): RedirectRule[] {
  const parsed = redirectRulesSchema.safeParse(value)
  if (parsed.success) return parsed.data

  if (value !== undefined && value !== null) {
    console.warn('[redirect] invalid redirectRules setting, ignoring:', parsed.error.issues.map((issue) => issue.message).join('; '))
  }
  return []
}

export function formatRedirectRulesError(error: z.ZodError) {
  return error.issues
    .map((issue) => {
      const index = issue.path[0]
      const prefix = typeof index === 'number' ? `第 ${index + 1} 条规则：` : ''
      return `${prefix}${issue.message}`
    })
    .join('；')
}
