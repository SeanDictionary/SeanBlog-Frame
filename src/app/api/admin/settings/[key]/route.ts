import { revalidatePath } from 'next/cache'

import { badRequest } from '@/lib/api/errors'
import { handleApiError, json, parseJson } from '@/lib/api/response'
import { requireSameOriginRequest } from '@/lib/api/request-guard'
import { requireAdmin } from '@/lib/auth.utils'
import { adminLogActor, diffChanges, recordOperation } from '@/lib/services/operation-log-service'
import { getSetting, upsertSetting } from '@/lib/services/setting-service'
import { COMMENT_FORM_SETTINGS_KEY, commentFormSettingsSchema } from '@/lib/comment-settings'
import { BAIDU_CHANNEL_KEY, BAIDU_PUSH_TOKEN_KEY, BAIDU_TOKEN_PATTERN, INDEXNOW_KEY_PATTERN, INDEXNOW_KEY_SETTING } from '@/lib/search-engine-push'
import { REDIRECT_RULES_SETTING_KEY, redirectRulesSchema } from '@/lib/redirect-rules'
import { themeExists } from '@/lib/theme'
import { settingInputSchema } from '@/lib/validations/cms'
import { assertThemeName } from '@/lib/validations/theme'

/** 值属于凭据的设置项：日志只记录是否变化，不记录内容 */
const SENSITIVE_SETTING_KEYS = ['ipinfoToken', 'baiduPushToken']

export async function GET(_request: Request, { params }: { params: Promise<{ key: string }> }) {
  try {
    await requireAdmin()

    const { key } = await params
    const setting = await getSetting(key)

    return json({ setting })
  } catch (error) {
    return handleApiError(error)
  }
}

export async function PUT(request: Request, { params }: { params: Promise<{ key: string }> }) {
  try {
    const session = await requireAdmin()
    requireSameOriginRequest(request)

    const [{ key }, body] = await Promise.all([params, parseJson(request)])
    const input = settingInputSchema.parse(body)
    const before = await getSetting(key).then((setting) => setting.value).catch(() => null)

    if (key === REDIRECT_RULES_SETTING_KEY) {
      // 301 跳转规则由 proxy 在每个前台请求上消费，入库前必须保证结构合法。
      input.value = redirectRulesSchema.parse(input.value)
    }

    if (key === COMMENT_FORM_SETTINGS_KEY) {
      input.value = commentFormSettingsSchema.parse(input.value)
    }

    if (key === INDEXNOW_KEY_SETTING && typeof input.value === 'string' && input.value && !INDEXNOW_KEY_PATTERN.test(input.value)) {
      throw badRequest('IndexNow key must be 32 hexadecimal characters.', 'INVALID_INDEXNOW_KEY')
    }

    if (key === BAIDU_CHANNEL_KEY && input.value !== 'normal' && input.value !== 'rapid') {
      throw badRequest('Baidu push channel must be normal or rapid.', 'INVALID_BAIDU_CHANNEL')
    }

    if (key === BAIDU_PUSH_TOKEN_KEY && typeof input.value === 'string' && input.value && !BAIDU_TOKEN_PATTERN.test(input.value)) {
      throw badRequest('Baidu push token format is invalid.', 'INVALID_BAIDU_TOKEN')
    }

    const setting = await recordOperation({
      actor: adminLogActor(session),
      module: 'setting',
      action: 'update',
      targetType: 'setting',
      targetId: key,
      summary: `更新设置：${key}`,
      failureSummary: `更新设置失败：${key}`,
      // 凭据类设置只记录“是否变化”，其余记录前后值
      metadata: (setting) => ({
        key,
        changes: SENSITIVE_SETTING_KEYS.includes(key)
          ? { value: { changed: before !== setting.value } }
          : diffChanges({ value: before }, { value: setting.value }),
      }),
      request,
    }, async () => {
      if (key === 'activeTheme') {
        const themeName = assertThemeName(input.value)

        if (!(await themeExists(themeName))) {
          throw badRequest('The selected theme does not exist.', 'THEME_NOT_FOUND')
        }
      }

      return upsertSetting(key, input.value)
    })

    if (key === 'activeTheme' || key.startsWith('publicFooter') || key.startsWith('theme')) {
      revalidatePath('/(public)', 'layout')
    }

    if (key.startsWith('adminSidebar')) {
      revalidatePath('/admin', 'layout')
    }

    if (key === 'adminDashboardCards') {
      revalidatePath('/admin')
    }

    return json({ setting })
  } catch (error) {
    return handleApiError(error, { request: request, module: 'setting', action: 'update', targetType: 'setting' })
  }
}
