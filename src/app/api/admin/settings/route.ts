import { revalidatePath } from 'next/cache'

import { handleApiError, json, parseJson } from '@/lib/api/response'
import { requireSameOriginRequest } from '@/lib/api/request-guard'
import { requireAdmin } from '@/lib/auth.utils'
import { adminLogActor, diffChanges, recordOperation } from '@/lib/services/operation-log-service'
import { listSettings, upsertSetting, upsertSettings } from '@/lib/services/setting-service'
import { FAVICON_VERSION_SETTING_KEY, SITE_ICON_SETTING_KEY, generateFaviconVariants } from '@/lib/favicon'
import { TITLE_TEMPLATE_SETTING_KEY } from '@/lib/seo-title'
import { settingBulkUpdateSchema } from '@/lib/validations/cms'

const settingScopeLabels = {
  analytics: '访问统计设置',
  'public-layout': '页脚设置',
  'site-info': '站点信息',
} satisfies Record<string, string>

function revalidateSettings(keys: string[]) {
  if (keys.some((key) => key.startsWith('analytics'))) {
    revalidatePath('/admin/overview')
    revalidatePath('/admin/visitors')
  }

  if (keys.some((key) => key.startsWith('publicFooter') || ['siteName', 'siteDescription', 'siteUrl', TITLE_TEMPLATE_SETTING_KEY].includes(key))) {
    revalidatePath('/(public)', 'layout')
    revalidatePath('/rss.xml')
  }
}

export async function GET() {
  try {
    await requireAdmin()

    const settings = await listSettings()
    return json({ settings })
  } catch (error) {
    return handleApiError(error)
  }
}

export async function PUT(request: Request) {
  try {
    const session = await requireAdmin()
    requireSameOriginRequest(request)

    const body = await parseJson(request)
    const input = settingBulkUpdateSchema.parse(body)
    const keys = input.updates.map((update) => update.key)
    const beforeMap = Object.fromEntries((await listSettings()).filter((setting) => keys.includes(setting.key)).map((setting) => [setting.key, setting.value]))
    const settings = await recordOperation({
      actor: adminLogActor(session),
      module: 'setting',
      action: 'bulk-update',
      targetType: 'setting-group',
      targetId: input.scope,
      summary: `更新${settingScopeLabels[input.scope]}`,
      failureSummary: `更新${settingScopeLabels[input.scope]}失败`,
      metadata: (settings) => ({
        scope: input.scope,
        keys,
        count: keys.length,
        changes: diffChanges(beforeMap, Object.fromEntries(settings.map((setting) => [setting.key, setting.value])), {
          sensitive: ['ipinfoToken', 'baiduPushToken'],
          ignore: ['analyticsCollectIp'],
        }),
      }),
      failureMetadata: { scope: input.scope, keys, count: keys.length },
      request,
    }, () => upsertSettings(input.updates))

    revalidateSettings(keys)
    // siteIcon 变化时重新派生 favicon；失败或非站内图片时清空版本，前台回退为直接输出原图
    if (keys.includes(SITE_ICON_SETTING_KEY)) {
      const iconValue = input.updates.find((update) => update.key === SITE_ICON_SETTING_KEY)?.value
      let version = ''
      try {
        version = (await generateFaviconVariants(iconValue))?.version ?? ''
      } catch (error) {
        console.error('[favicon] generate variants failed:', error)
      }
      await upsertSetting(FAVICON_VERSION_SETTING_KEY, version)
    }

    return json({ settings })
  } catch (error) {
    return handleApiError(error, { request: request, module: 'setting', action: 'bulk-update', targetType: 'setting-group' })
  }
}
