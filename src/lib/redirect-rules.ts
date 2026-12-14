import { z } from 'zod'

/**
 * URL 301 跳转规则：存于站点设置 `redirectRules`（JSON 数组），
 * 由 proxy.ts 在请求进入路由前匹配旧路径并返回 301。
 *
 * 规则字段：
 * - from：旧路径，必须以 / 开头，不含域名 / query / #；忽略末尾斜杠与百分号编码
 *   （浏览器发来的 /%E6%98%A5... 与规则里的 /春... 视为同一路径）。
 *   支持通配符：单独占一段路径的 `*` 匹配任意非空段，可出现多次，按顺序编号
 * - to：新路径（以 / 开头）或完整 http(s) URL；通配符规则里用 $1、$2… 引用 from 中捕获的段；
 *   原始 query 会原样透传
 * - enabled：默认 true；false 时规则保留但不生效
 * - note：可选备注
 *
 * 匹配顺序：先找精确匹配的规则，没有再按数组顺序尝试通配符规则。
 */

export const REDIRECT_RULES_SETTING_KEY = 'redirectRules'
export const MAX_REDIRECT_RULES = 500
const WILDCARD = '*'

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

/** `*` 只能独占一段：/tag/* 合法，/tag/a* 或 /tag/** 不合法。 */
function hasValidWildcards(value: string) {
  return value.split('/').every((segment) => segment === WILDCARD || !segment.includes(WILDCARD))
}

function countWildcards(value: string) {
  return value.split('/').filter((segment) => segment === WILDCARD).length
}

function reservedPrefixOf(value: string) {
  // 通配符段之前的字面前缀也要检查，/api/* 同样不允许
  const literalPrefix = value.split(`/${WILDCARD}`)[0]
  return RESERVED_SOURCE_PREFIXES.find((prefix) => literalPrefix === prefix || literalPrefix.startsWith(`${prefix}/`))
}

function isValidSourcePath(value: string) {
  return isInternalPath(value)
    && !value.includes('?')
    && !value.includes('#')
    && hasValidWildcards(value)
    && reservedPrefixOf(value) === undefined
}

function isValidTarget(value: string) {
  return isInternalPath(value) || /^https?:\/\/\S+$/i.test(value)
}

/** to 中引用的 $n 必须不超过 from 中的通配符数量。 */
function hasValidReferences(from: string, to: string) {
  const available = countWildcards(from)
  return [...to.matchAll(/\$(\d+)/g)].every((match) => Number(match[1]) >= 1 && Number(match[1]) <= available)
}

export const redirectRuleSchema = z.object({
  from: z.string().trim().min(1, '旧路径不能为空')
    .refine(isValidSourcePath, '旧路径必须以 / 开头，且不能包含域名、?、#，也不能是 /admin、/api、/_next、/uploads 下的路径；通配符 * 需单独占一段路径'),
  to: z.string().trim().min(1, '新地址不能为空')
    .refine(isValidTarget, '新地址必须是以 / 开头的站内路径，或完整的 http(s):// 地址'),
  enabled: z.boolean().default(true),
  note: z.string().trim().max(200, '备注最多 200 字').optional(),
}).strict()
  // to 中引用的 $n 必须不超过 from 中的通配符数量
  .superRefine((rule, context) => {
    if (!hasValidReferences(rule.from, rule.to)) {
      context.addIssue({ code: 'custom', path: ['to'], message: '新地址里的 $n 引用超出了旧路径中 * 的数量' })
    }
  })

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
      // 通配符规则把 $n 换回 * 后与旧路径相同，同样属于原地跳转（/tags/* → /tags/$1）
      const targetAsPattern = normalizeRedirectPath(rule.to.replace(/\$\d+/g, WILDCARD))
      if (target === normalizeRedirectPath(rule.from) || targetAsPattern === normalizeRedirectPath(rule.from)) {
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

/**
 * 规范化路径用于匹配：百分号解码（解码失败则原样保留）、去掉末尾斜杠（根路径除外），
 * 不做大小写折叠。
 */
export function normalizeRedirectPath(pathname: string) {
  let decoded = pathname
  try {
    decoded = decodeURIComponent(pathname)
  } catch {
    // 含非法百分号序列的路径保持原样
  }
  if (decoded.length > 1 && decoded.endsWith('/')) {
    return decoded.replace(/\/+$/, '')
  }
  return decoded
}

/** 把原始 query 透传到目标地址；目标自带 query 时合并。 */
export function appendSearch(target: string, search: string) {
  if (!search) return target
  return target.includes('?') ? `${target}&${search.slice(1)}` : `${target}${search}`
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** 把含 `*` 的旧路径编译为正则，`*` 段各占一个捕获组。 */
function compileWildcardSource(from: string) {
  const pattern = normalizeRedirectPath(from).split('/')
    .map((segment) => (segment === WILDCARD ? '([^/]+)' : escapeRegExp(segment)))
    .join('/')
  return new RegExp(`^${pattern}$`)
}

function substituteWildcards(target: string, match: RegExpMatchArray) {
  return target.replace(/\$(\d+)/g, (_, index: string) => match[Number(index)] ?? '')
}

export function resolveRedirect(rules: RedirectRule[], pathname: string, search: string) {
  const source = normalizeRedirectPath(pathname)
  const active = rules.filter((item) => item.enabled)

  // 1. 精确匹配优先（含解码后的中文路径）
  const exact = active.find((item) => !item.from.includes(WILDCARD) && normalizeRedirectPath(item.from) === source)
  if (exact) return appendSearch(exact.to, search)

  // 2. 通配符规则按数组顺序尝试
  for (const rule of active) {
    if (!rule.from.includes(WILDCARD)) continue
    const match = source.match(compileWildcardSource(rule.from))
    if (match) return appendSearch(substituteWildcards(rule.to, match), search)
  }

  return null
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
