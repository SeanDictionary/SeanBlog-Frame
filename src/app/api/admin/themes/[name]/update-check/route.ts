import { handleApiError, json } from '@/lib/api/response'
import { requireSameOriginRequest } from '@/lib/api/request-guard'
import { requireAdmin } from '@/lib/auth.utils'
import { readThemeManifest } from '@/lib/theme'
import { checkThemeUpdate } from '@/lib/theme-update'
import { assertThemeName, DEFAULT_THEME_NAME } from '@/lib/validations/theme'

/** 检查主题是否有新版本（只读）：按 theme.yaml 的 updateUrl 拉取更新清单并与本地版本比对。 */
export async function GET(request: Request, { params }: { params: Promise<{ name: string }> }) {
  try {
    await requireAdmin()
    requireSameOriginRequest(request)

    const { name: rawName } = await params
    const name = rawName === 'default' ? DEFAULT_THEME_NAME : assertThemeName(rawName)
    const manifest = await readThemeManifest(name)

    if (!manifest.updateUrl) {
      return json({ check: null })
    }

    const check = await checkThemeUpdate({ currentVersion: manifest.version, updateUrl: manifest.updateUrl })
    return json({ check })
  } catch (error) {
    return handleApiError(error)
  }
}
