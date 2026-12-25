import { revalidatePath } from 'next/cache'

import { badRequest } from '@/lib/api/errors'
import { handleApiError, json } from '@/lib/api/response'
import { requireSameOriginRequest } from '@/lib/api/request-guard'
import { requireAdmin } from '@/lib/auth.utils'
import { adminLogActor, recordOperation } from '@/lib/services/operation-log-service'
import { installThemePackageFromZip, readThemeManifest } from '@/lib/theme'
import { compareSemver } from '@/lib/semver'
import { downloadThemeUpdate, fetchThemeUpdateManifest } from '@/lib/theme-update'
import { assertThemeName, DEFAULT_THEME_NAME } from '@/lib/validations/theme'

/**
 * 一键更新主题（管理员手动触发）：重新拉取更新清单 → 版本必须更高 → 下载并校验
 * （https / 大小 / sha256 / slug）→ 复用 installThemePackageFromZip 的更新模式
 * （保留个性化设置、清理模板缓存）。
 */
export async function POST(request: Request, { params }: { params: Promise<{ name: string }> }) {
  try {
    const session = await requireAdmin()
    requireSameOriginRequest(request)

    const { name: rawName } = await params
    const name = rawName === 'default' ? DEFAULT_THEME_NAME : assertThemeName(rawName)
    const current = await readThemeManifest(name)
    if (!current.updateUrl) throw badRequest('This theme does not declare an update source.', 'THEME_UPDATE_UNAVAILABLE')

    const result = await recordOperation({
      actor: adminLogActor(session),
      module: 'theme',
      action: 'update',
      targetType: 'theme',
      targetId: name,
      summary: (r) => `更新主题：${name} ${r.previousVersion} → ${r.version}`,
      failureSummary: `更新主题失败：${name}`,
      metadata: (r) => ({ slug: name, previousVersion: r.previousVersion, version: r.version, bytes: r.bytes, warnings: r.warnings }),
      request,
    }, async () => {
      // 更新前强制刷新清单，避免用过期信息安装
      const manifest = await fetchThemeUpdateManifest(current.updateUrl!, { useCache: false })
      if (!manifest) throw badRequest('Unable to fetch the theme update manifest.', 'UPDATE_MANIFEST_UNAVAILABLE')
      if (manifest.slug !== name) throw badRequest('Update manifest slug does not match this theme.', 'UPDATE_SLUG_MISMATCH')

      if (compareSemver(manifest.version, current.version) <= 0) {
        throw badRequest(`The theme is already up to date (${current.version}).`, 'THEME_ALREADY_UP_TO_DATE')
      }

      const { file, bytes } = await downloadThemeUpdate(manifest, name)
      const installed = await installThemePackageFromZip(file, 'preserve', 'update')
      return { previousVersion: current.version, version: installed.manifest.version, bytes, warnings: installed.warnings }
    })

    revalidatePath('/admin/themes')
    revalidatePath('/(public)', 'layout')

    return json({ theme: { slug: name, ...result } })
  } catch (error) {
    return handleApiError(error, { request: request, module: 'theme', action: 'update', targetType: 'theme' })
  }
}
