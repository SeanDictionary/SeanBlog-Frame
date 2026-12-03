import { getPrisma } from '@/lib/prisma'
import { normalizeRedirectRules, REDIRECT_RULES_SETTING_KEY, type RedirectRule } from '@/lib/redirect-rules'

// 规则短缓存：proxy 对每个前台请求都要查规则，不能每次查库。
// 后台保存后最多 TTL 时间内生效（proxy 与路由是独立进程内缓存，无法主动失效）。
const REDIRECT_RULES_CACHE_TTL_MS = 30_000
let redirectRulesCache: { rules: RedirectRule[]; expiresAt: number } | null = null

export async function getRedirectRules(): Promise<RedirectRule[]> {
  const now = Date.now()
  if (redirectRulesCache && redirectRulesCache.expiresAt > now) {
    return redirectRulesCache.rules
  }

  let rules: RedirectRule[] = []
  try {
    const setting = await getPrisma().siteSetting.findUnique({ where: { key: REDIRECT_RULES_SETTING_KEY } })
    if (setting) {
      let value: unknown = setting.value
      try {
        value = JSON.parse(setting.value)
      } catch {
        // 保留原始字符串，交给 normalizeRedirectRules 判定为非法
      }
      rules = normalizeRedirectRules(value)
    }
  } catch (error) {
    console.error('[redirect] failed to load redirectRules, skipping redirects:', error)
  }

  redirectRulesCache = { rules, expiresAt: now + REDIRECT_RULES_CACHE_TTL_MS }
  return rules
}
