import type { Metadata } from 'next'

import { AdminPageHeader } from '@/components/ui/page-header'
import { readFile } from 'node:fs/promises'
import path from 'node:path'

import { ThemesManager } from '@/components/admin/themes-manager'
import { listSettings } from '@/lib/services/setting-service'
import { getThemeSettings } from '@/lib/services/theme-settings-service'
import { listThemes, readThemeManifest } from '@/lib/theme'
export const metadata: Metadata = {
  title: '主题',
}


function normalizeActiveTheme(value: unknown) {
  return typeof value === 'string' && value !== 'default' ? value : 'seanblog-default'
}

async function readCalloutPreset(themeSlug: string): Promise<string | null> {
  try {
    const manifest = await readThemeManifest(themeSlug)
    const cssPath = path.join(process.cwd(), 'themes', manifest.slug, 'assets', 'callout.css')
    return await readFile(cssPath, 'utf8')
  } catch {
    return null
  }
}

export default async function AdminThemesPage() {
  const [settings, themes] = await Promise.all([listSettings(), listThemes()])
  const activeTheme = normalizeActiveTheme(settings.find((s) => s.key === 'activeTheme')?.value)
  // 统一走 getThemeSettings（与公开渲染同一条缓存路径）：settingsVersion 迁移 + 合并 schema 默认值，
  // 避免后台直接读 dbRow 导致迁移前显示与前台不一致。
  const [calloutPreset, themeSettings] = await Promise.all([
    readCalloutPreset(activeTheme),
    getThemeSettings(activeTheme).catch(() => ({})),
  ])

  return (
    <div className="mx-auto max-w-7xl">
      <AdminPageHeader title="主题" breadcrumb="系统管理" description="集中管理主题包、自定义样式和页脚设置。主题包定义前台布局和配色，Callout CSS 随主题切换。" />
      <ThemesManager
        initialSettings={settings}
        availableThemes={themes}
        calloutPreset={calloutPreset ?? ''}
        activeThemeSlug={activeTheme}
        themeSettings={themeSettings}
      />
    </div>
  )
}
