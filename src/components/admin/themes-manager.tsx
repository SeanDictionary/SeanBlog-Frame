'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { Card } from '@/components/ui/card'
import { Switch } from '@/components/ui/switch'
import { CalloutCssEditor } from '@/components/admin/callout-css-editor'
import { useAdminToast } from '@/components/admin/admin-toast-provider'
import { DEFAULT_CALLOUT_CSS } from '@/lib/content/callout-css'
import type { ThemeSettingSchemaItem, SettingsSchema, ThemePackageSummary } from '@/lib/theme'
import { flattenSchemaItems } from '@/lib/theme/schema-utils'
import { computeVisibility } from '@/lib/theme/setting-condition'

type Setting = {
  id: string
  key: string
  value: unknown
}

type UpdateCheck = {
  current: string
  latest: string | null
  hasUpdate: boolean
  changelog?: string
  checkedAt: string
  error?: string
}

const UPDATE_CHECK_STORAGE_KEY = 'seanblog:theme-update-checks'

type ThemesManagerProps = {
  initialSettings: Setting[]
  availableThemes: ThemePackageSummary[]
  calloutPreset: string
  activeThemeSlug: string
  themeSettings: Record<string, unknown>
}

type ApiResponse = {
  error?: { message?: string }
  setting?: Setting
  settings?: Setting[]
  theme?: string
  settingsApplied?: boolean
  warnings?: string[]
}

function settingValue(settings: Setting[], key: string, fallback = '') {
  const value = settings.find((setting) => setting.key === key)?.value
  return typeof value === 'string' ? value : fallback
}

function getActiveThemeSlug(settings: Setting[]) {
  const value = settingValue(settings, 'activeTheme', 'seanblog-default')
  return value === 'default' ? 'seanblog-default' : value
}

function themeSettingValue(settings: Record<string, unknown>, item: ThemeSettingSchemaItem) {
  const value = settings[item.key]
  return value ?? item.default ?? ''
}

/** 由 schema 默认值 + 已保存设置构建一份用于驱动显隐的 live 值表。 */
function buildLiveValues(schema: SettingsSchema, saved: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = { ...saved }
  for (const item of flattenSchemaItems(schema)) {
    if (result[item.key] === undefined && item.default !== undefined) {
      result[item.key] = item.default
    }
  }
  return result
}

export function ThemesManager({ initialSettings, availableThemes, calloutPreset, activeThemeSlug, themeSettings }: ThemesManagerProps) {
  const router = useRouter()
  const toast = useAdminToast()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [settings, setSettings] = useState(initialSettings)
  const [themes, setThemes] = useState(availableThemes)
  const [importSettingsMode, setImportSettingsMode] = useState<'ignore' | 'preserve' | 'restore'>('preserve')
  const [importMode, setImportMode] = useState<'install' | 'update'>('install')
  const [updateTarget, setUpdateTarget] = useState<ThemePackageSummary | null>(null)
  const [includeSettingsOnExport, setIncludeSettingsOnExport] = useState(false)
  const [pendingImportFile, setPendingImportFile] = useState<File | null>(null)
  const [exportTarget, setExportTarget] = useState<ThemePackageSummary | null>(null)
  const [updateChecks, setUpdateChecks] = useState<Record<string, UpdateCheck | null>>({})
  const [checkingSlug, setCheckingSlug] = useState<string | null>(null)
  const [updatingSlug, setUpdatingSlug] = useState<string | null>(null)
  const [onlineUpdateTarget, setOnlineUpdateTarget] = useState<{ theme: ThemePackageSummary; check: UpdateCheck } | null>(null)
  const [themeSettingsState, setThemeSettingsState] = useState<Record<string, unknown>>(themeSettings)
  const [isPending, startTransition] = useTransition()
  const activeTheme = getActiveThemeSlug(settings)
  const activeThemePackage = themes.find((theme) => theme.slug === activeTheme) ?? themes[0]
  // 驱动设置项按需显隐的实时值表：随控件交互更新，保存后与后端同步
  const [liveValues, setLiveValues] = useState<Record<string, unknown>>(() =>
    activeThemePackage ? buildLiveValues(activeThemePackage.settingsSchema, themeSettings) : {},
  )
  // 当活跃主题切换、或活跃主题的 themeSettings prop 变化（例如就地更新后服务端返回新值）时，
  // 用 schema 默认值 + 最新 themeSettings 重建 liveValues / themeSettingsState，避免表单显示旧值。
  const prevThemeRef = useRef<{ slug: string | undefined; settings: Record<string, unknown> }>({
    slug: activeThemePackage?.slug,
    settings: themeSettings,
  })
  useEffect(() => {
    const prev = prevThemeRef.current
    const slugChanged = activeThemePackage?.slug !== prev.slug
    const settingsChanged = prev.settings !== themeSettings
    prevThemeRef.current = { slug: activeThemePackage?.slug, settings: themeSettings }
    if (!activeThemePackage) return
    if (slugChanged || settingsChanged) {
      setLiveValues(buildLiveValues(activeThemePackage.settingsSchema, themeSettings))
      setThemeSettingsState(themeSettings)
    }
  }, [activeThemePackage, themeSettings])
  // 二级分组折叠状态：默认全部展开
  const [expandedSubs, setExpandedSubs] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {}
    if (activeThemePackage) {
      for (const group of Object.values(activeThemePackage.settingsSchema)) {
        if (!Array.isArray(group)) {
          for (const subName of Object.keys(group)) {
            initial[subName] = true
          }
        }
      }
    }
    return initial
  })
  // 含级联隐藏的可见性映射：随 liveValues 变化重算
  const visibilityMap = activeThemePackage
    ? computeVisibility(activeThemePackage.settingsSchema, liveValues)
    : {}

  function updateValue(key: string, value: unknown) {
    setLiveValues((prev) => ({ ...prev, [key]: value }))
  }

  function toggleSub(subName: string) {
    setExpandedSubs((prev) => ({ ...prev, [subName]: !prev[subName] }))
  }

  function applySetting(setting: Setting) {
    setSettings((previous) => previous.some((item) => item.key === setting.key)
      ? previous.map((item) => item.key === setting.key ? setting : item)
      : [...previous, setting])
  }

  /** 点击非当前主题的卡片切换主题，确认后生效，避免误触。 */
  function switchThemeByCardClick(event: React.MouseEvent, theme: ThemePackageSummary) {
    // 卡片内按钮 / 链接 / 控件的点击不触发切换
    if ((event.target as HTMLElement).closest('button, a, input, select, textarea, label')) return
    if (isPending || theme.slug === activeTheme) return
    if (!window.confirm(`切换到主题「${theme.name}」？前台将立即使用该主题。`)) return
    saveSetting('activeTheme', theme.slug)
  }

  function saveSetting(key: string, value: unknown) {
    startTransition(async () => {
      

      try {
        const response = await fetch(`/api/admin/settings/${encodeURIComponent(key)}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ value }),
        })
        const data = (await response.json()) as ApiResponse

        if (!response.ok || !data.setting) {
          throw new Error(data.error?.message ?? '保存失败。')
        }

        applySetting(data.setting)
        
        router.refresh()
      } catch (error) {
        toast.error(error instanceof Error ? error.message : '保存失败。')
      }
    })
  }


  function saveCalloutCss(css: string) {
    if (!activeThemePackage) return
    startTransition(async () => {
      
      try {
        const response = await fetch(`/api/admin/themes/${activeThemePackage.slug}/settings`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ settings: { calloutCustomCss: css } }),
        })
        const data = await response.json()
        if (!response.ok) throw new Error(data.error?.message ?? 'Callout CSS 保存失败。')
        setThemeSettingsState((prev) => ({ ...prev, calloutCustomCss: css }))
        
        router.refresh()
      } catch (error) {
        toast.error(error instanceof Error ? error.message : 'Callout CSS 保存失败。')
      }
    })
  }


  function saveThemeSettings(formData: FormData) {
    if (!activeThemePackage) return

    startTransition(async () => {
      
      try {
        const newSettings: Record<string, unknown> = {}
        const vis = computeVisibility(activeThemePackage.settingsSchema, liveValues)
        for (const item of flattenSchemaItems(activeThemePackage.settingsSchema)) {
          // 隐藏项（含级联隐藏）不提交，服务端部分合并保留其原值
          if (vis[item.key] === false) continue
          if (item.type === 'boolean') {
            newSettings[item.key] = formData.get(item.key) === 'on'
          } else if (item.type === 'multiselect') {
            // 从 formData 收集选中的 multiselect 选项
            const selected: string[] = []
            for (const option of item.options ?? []) {
              if (formData.get(`${item.key}__${option.value}`) === 'on') {
                selected.push(option.value)
              }
            }
            newSettings[item.key] = selected
          } else if (item.type === 'list') {
            // 从 formData 收集 list 条目：${key}[i].field
            const fields = item.itemFields ?? []
            const re = new RegExp(`^${item.key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\[(\\d+)\\]\\.(.+)$`)
            const buckets: Array<Record<string, string>> = []
            for (const [fname, fvalue] of formData.entries()) {
              const m = String(fname).match(re)
              if (!m) continue
              const idx = Number(m[1])
              if (!buckets[idx]) buckets[idx] = {}
              buckets[idx][m[2]] = String(fvalue)
            }
            const entries: Array<Record<string, string>> = []
            for (const b of buckets) {
              if (!b) continue
              const row: Record<string, string> = {}
              for (const f of fields) row[f.key] = b[f.key] ?? ''
              entries.push(row)
            }
            newSettings[item.key] = entries
          } else if (item.type === 'range' || item.type === 'number') {
            newSettings[item.key] = Number(formData.get(item.key) ?? item.default ?? 0)
          } else {
            newSettings[item.key] = String(formData.get(item.key) ?? item.default ?? '')
          }
        }
        // calloutCustomCss 也一起保存
        const calloutVal = themeSettingsState.calloutCustomCss
        if (typeof calloutVal === 'string' && calloutVal.trim()) {
          newSettings.calloutCustomCss = calloutVal
        }

        const response = await fetch(`/api/admin/themes/${activeThemePackage.slug}/settings`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ settings: newSettings }),
        })
        const data = await response.json()
        if (!response.ok) throw new Error(data.error?.message ?? '主题设置保存失败。')

        // 保留隐藏项的现场值：保存时隐藏项不提交（服务端按原值合并），
        // 客户端也需沿用其此前的 live 值，否则会被 schema 默认值覆盖、再次展开时显示默认值
        setThemeSettingsState((prev) => ({ ...prev, ...newSettings }))
        setLiveValues((prev) => buildLiveValues(activeThemePackage.settingsSchema, { ...prev, ...newSettings }))
        
        router.refresh()
      } catch (error) {
        toast.error(error instanceof Error ? error.message : '主题设置保存失败。')
      }
    })
  }

  function handleImportFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    setPendingImportFile(file)
    setImportSettingsMode('preserve')
  }

  function startInstall() {
    setImportMode('install')
    setUpdateTarget(null)
    fileInputRef.current?.click()
  }

  function applyUpdateCheck(slug: string, check: UpdateCheck | null) {
    setUpdateChecks((previous) => {
      const next = { ...previous, [slug]: check }
      try { window.sessionStorage.setItem(UPDATE_CHECK_STORAGE_KEY, JSON.stringify(next)) } catch { /* 忽略存储失败 */ }
      return next
    })
  }

  /** 按 theme.yaml 的 updateUrl 检查新版本（只读）。 */
  function checkUpdate(theme: ThemePackageSummary) {
    if (!theme.updateUrl || checkingSlug) return
    setCheckingSlug(theme.slug)
    setUpdateChecks((previous) => ({ ...previous, [theme.slug]: null }))

    startTransition(async () => {
      try {
        const response = await fetch(`/api/admin/themes/${encodeURIComponent(theme.slug)}/update-check`)
        const data = (await response.json()) as { check?: UpdateCheck | null; error?: { message?: string } }
        if (!response.ok) throw new Error(data.error?.message ?? '检查更新失败。')
        applyUpdateCheck(theme.slug, data.check ?? null)
        if (data.check?.error) toast.error(data.check.error)
      } catch (error) {
        toast.error(error instanceof Error ? error.message : '检查更新失败。')
      } finally {
        setCheckingSlug(null)
      }
    })
  }

  // 进入主题页自动发现新版本（只检查不安装）：先用 sessionStorage 里的上次结果即时显示，
  // 再在后台对声明了 updateUrl 的主题并行复查；服务端对同一清单有 10 分钟缓存，不会频繁外联。
  useEffect(() => {
    try {
      const stored = window.sessionStorage.getItem(UPDATE_CHECK_STORAGE_KEY)
      if (stored) setUpdateChecks(JSON.parse(stored) as Record<string, UpdateCheck | null>)
    } catch { /* 忽略 */ }

    const targets = themes.filter((theme) => theme.updateUrl)
    if (targets.length === 0) return

    startTransition(async () => {
      const results = await Promise.all(targets.map(async (theme) => {
        try {
          const response = await fetch(`/api/admin/themes/${encodeURIComponent(theme.slug)}/update-check`)
          const data = (await response.json()) as { check?: UpdateCheck | null }
          return [theme.slug, response.ok ? data.check ?? null : null] as const
        } catch {
          return [theme.slug, null] as const
        }
      }))
      setUpdateChecks((previous) => {
        const next = { ...previous }
        for (const [slug, check] of results) next[slug] = check
        try { window.sessionStorage.setItem(UPDATE_CHECK_STORAGE_KEY, JSON.stringify(next)) } catch { /* 忽略存储失败 */ }
        return next
      })
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 仅在主题列表首次加载时自动检查
  }, [themes.map((theme) => `${theme.slug}@${theme.version}`).join(',')])

  /** 打开在线更新确认弹窗；实际安装在 confirmOnlineUpdate 中执行。 */
  function performUpdate(theme: ThemePackageSummary, check: UpdateCheck) {
    if (!check.latest || updatingSlug) return
    setOnlineUpdateTarget({ theme, check })
  }

  function confirmOnlineUpdate() {
    const target = onlineUpdateTarget
    if (!target || updatingSlug) return
    const { theme } = target
    setOnlineUpdateTarget(null)
    setUpdatingSlug(theme.slug)
    startTransition(async () => {
      try {
        const response = await fetch(`/api/admin/themes/${encodeURIComponent(theme.slug)}/update`, { method: 'POST' })
        const data = (await response.json()) as { theme?: { version: string; warnings?: string[] }; error?: { message?: string } }
        if (!response.ok || !data.theme) throw new Error(data.error?.message ?? '更新失败。')
        setThemes((previous) => previous.map((item) => item.slug === theme.slug ? { ...item, version: data.theme!.version } : item))
        applyUpdateCheck(theme.slug, null)
        toast.success(`已更新到 v${data.theme.version}。`)
        for (const warning of data.theme.warnings ?? []) toast.error(warning)
        router.refresh()
      } catch (error) {
        toast.error(error instanceof Error ? error.message : '更新失败。')
      } finally {
        setUpdatingSlug(null)
      }
    })
  }

  function startUpdate(theme: ThemePackageSummary) {
    setImportMode('update')
    setUpdateTarget(theme)
    fileInputRef.current?.click()
  }

  function confirmImport() {
    const file = pendingImportFile
    if (!file) return
    const mode = importMode
    const target = updateTarget
    setPendingImportFile(null)
    setImportSettingsMode('preserve')
    setUpdateTarget(null)
    startTransition(async () => {
      try {
        const formData = new FormData()
        formData.append('file', file)
        formData.append('settingsMode', importSettingsMode)
        formData.append('mode', mode)
        const response = await fetch('/api/admin/themes', { method: 'POST', body: formData })
        const data = (await response.json()) as ApiResponse

        if (!response.ok || !data.theme) {
          throw new Error(data.error?.message ?? '主题包导入失败。')
        }

        const refreshed = await fetch('/api/admin/themes')
        const refreshedData = (await refreshed.json()) as { themes?: ThemePackageSummary[] }
        if (refreshedData.themes) setThemes(refreshedData.themes)
        const warningText = data.warnings?.length ? `（${data.warnings.join('；')}）` : ''
        const settingsText = data.settingsApplied ? '，已应用包内设置' : ''
        const actionText = mode === 'update' ? `已更新主题包 ${data.theme}` : `已导入主题包 ${data.theme}`
        toast.success(`${actionText}${settingsText}${warningText}。`)
        if (fileInputRef.current) fileInputRef.current.value = ''
        router.refresh()
      } catch (error) {
        toast.error(error instanceof Error ? error.message : '主题包导入失败。')
      }
    })
  }

  function exportTheme(theme: ThemePackageSummary, includeSettings: boolean) {
    setExportTarget(null)
    const query = includeSettings ? '?includeSettings=true' : ''
    window.location.href = `/api/admin/themes/${encodeURIComponent(theme.slug)}${query}`
  }

  function deleteTheme(theme: ThemePackageSummary) {
    if (!window.confirm(`确认删除主题包 ${theme.name} 吗？`)) return

    startTransition(async () => {
      
      try {
        const response = await fetch(`/api/admin/themes/${encodeURIComponent(theme.slug)}`, { method: 'DELETE' })
        const data = response.status === 204 ? null : (await response.json()) as ApiResponse
        if (!response.ok) throw new Error(data?.error?.message ?? '主题包删除失败。')
        setThemes((previous) => previous.filter((item) => item.slug !== theme.slug))
        toast.success(`已删除主题包 ${theme.name}。`)
        router.refresh()
      } catch (error) {
        toast.error(error instanceof Error ? error.message : '主题包删除失败。')
      }
    })
  }

  return (
    <div className="space-y-7">
      <Card padding="lg">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><h2 className="font-semibold">主题包库</h2><p className="mt-1 text-sm text-neutral-500">导入、预览、启用、导出和卸载第三方主题包。主题必须包含 theme.yaml、模板、部件和资源目录。</p></div>
          <button type="button" disabled={isPending} onClick={startInstall} className="rounded-md border border-neutral-300 px-4 py-2 text-sm font-medium transition-colors hover:bg-neutral-100 disabled:opacity-60 dark:border-neutral-700 dark:hover:bg-neutral-800"><i className="fa-solid fa-upload mr-2 text-xs" />导入主题包</button>
          <input ref={fileInputRef} type="file" accept=".zip,application/zip" className="hidden" onChange={handleImportFile} />
        </div>
        <div className="mt-6 grid gap-4 md:grid-cols-3">
          {themes.map((theme) => (
            <article
              key={theme.slug}
              onClick={(event) => switchThemeByCardClick(event, theme)}
              title={theme.slug === activeTheme ? '当前主题' : '点击切换到该主题'}
              className={`rounded-lg border p-4 transition-colors ${theme.slug === activeTheme ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/30' : 'cursor-pointer border-neutral-200 hover:border-neutral-400 dark:border-neutral-800 dark:hover:border-neutral-600'}`}
            >
              <div className="h-2 rounded-t bg-linear-to-r from-accent via-accent-hover to-accent-subtle" />
              <div className="mt-4 flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-base font-semibold">{theme.name}</h3>
                  <p className="mt-1 text-xs text-neutral-500">{theme.author ?? '未知作者'}</p>
                  <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-neutral-500">
                    <span className={`rounded-full border px-2 py-0.5 font-medium ${updateChecks[theme.slug]?.hasUpdate ? 'border-amber-300 bg-amber-50 text-amber-700 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-300' : 'border-green-300 bg-green-50 text-green-700 dark:border-green-700 dark:bg-green-950/40 dark:text-green-300'}`}>v{theme.version}</span>
                    {updateChecks[theme.slug]?.hasUpdate && (
                      <span className="rounded-full border border-blue-300 bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-700 dark:border-blue-700 dark:bg-blue-950/40 dark:text-blue-300">New v{updateChecks[theme.slug]!.latest}</span>
                    )}
                    {updateChecks[theme.slug]?.hasUpdate && updateChecks[theme.slug]?.changelog && (
                      <a href={updateChecks[theme.slug]!.changelog} target="_blank" rel="noopener noreferrer" className="text-xs text-blue-600 hover:underline dark:text-blue-300">更新说明</a>
                    )}
                  </p>
                </div>
                <div className="grid grid-cols-2 justify-end gap-2 text-xs">
                    {theme.slug !== 'seanblog-default' &&
                    <>
                      {theme.updateUrl && (updateChecks[theme.slug]?.hasUpdate
                        ? <button type="button" disabled={isPending || !!updatingSlug} onClick={() => performUpdate(theme, updateChecks[theme.slug]!)} className="rounded bg-blue-600 px-2 py-1 text-white disabled:opacity-60 dark:bg-blue-500">{updatingSlug === theme.slug ? '更新中…' : '在线更新'}</button>
                        : <button type="button" disabled={isPending || !!checkingSlug} onClick={() => checkUpdate(theme)} className="rounded border border-neutral-300 px-2 py-1 dark:border-neutral-700">{checkingSlug === theme.slug ? '检查中…' : '检查更新'}</button>)}
                      <button type="button" disabled={isPending} onClick={() => startUpdate(theme)} className="rounded border border-neutral-300 px-2 py-1 dark:border-neutral-700" title="上传新版主题包覆盖当前版本">上传更新</button>
                      <button type="button" onClick={() => { setIncludeSettingsOnExport(false); setExportTarget(theme) }} className="rounded border border-neutral-300 px-2 py-1 dark:border-neutral-700">导出</button>
                    </>}
                    {theme.slug !== 'seanblog-default' &&
                      <button type="button" disabled={isPending || theme.slug === activeTheme} onClick={() => deleteTheme(theme)} className="rounded border border-red-200 px-2 py-1 text-red-600 disabled:opacity-50 dark:border-red-900/60">卸载</button>
                    }
                  </div>
              </div>
              {theme.description && <p className="mt-3 text-xs leading-5 text-neutral-500">{theme.description}</p>}
            </article>
          ))}
        </div>
      </Card>

      {activeThemePackage && (
        <Card padding="lg">
          <div className="sticky top-0 z-20 -mx-6 -mt-6 rounded-t-lg bg-white px-6 pb-5 pt-6 dark:bg-neutral-950">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h2 className="text-lg font-semibold">{activeThemePackage.name} 设置</h2>
                <p className="mt-1 text-sm text-neutral-500">主题变量和提示框样式，随主题切换。</p>
              </div>
              {Object.keys(activeThemePackage.settingsSchema).length > 0 && (
                <button type="submit" form="theme-settings-form" disabled={isPending} className="rounded-md bg-neutral-950 px-4 py-2 text-sm font-medium text-white disabled:opacity-60 dark:bg-neutral-100 dark:text-neutral-950">{isPending ? '保存中…' : '保存主题设置'}</button>
              )}
            </div>
          </div>
          {Object.keys(activeThemePackage.settingsSchema).length > 0 && (
            <form id="theme-settings-form" action={saveThemeSettings}>
              {Object.entries(activeThemePackage.settingsSchema).map(([groupName, group]) => {
                const row = (item: ThemeSettingSchemaItem) => (
                  <SettingRow key={item.key} item={item} value={themeSettingValue(liveValues, item)} onChange={updateValue} />
                )
                const itemRowsClass = 'divide-y divide-neutral-200 border-l border-neutral-200 pl-6 dark:divide-neutral-800 dark:border-neutral-800'
                if (Array.isArray(group)) {
                  const items = group.filter((item) => visibilityMap[item.key] !== false)
                  if (!items.length) return null
                  return (
                    <div key={groupName} className="mb-8">
                      <h3 className="mb-4 border-b border-neutral-200 pb-2 text-base font-semibold text-neutral-900 dark:border-neutral-800 dark:text-neutral-100">{groupName}</h3>
                      <div className={itemRowsClass}>{items.map(row)}</div>
                    </div>
                  )
                }
                // 2 层分组：组 → 子组 → 项
                const subs = Object.entries(group)
                  .map(([subName, items]) => [subName, items.filter((item) => visibilityMap[item.key] !== false)] as const)
                  .filter(([, items]) => items.length > 0)
                if (!subs.length) return null
                return (
                  <div key={groupName} className="mb-8">
                    <h3 className="mb-4 border-b border-neutral-200 pb-2 text-base font-semibold text-neutral-900 dark:border-neutral-800 dark:text-neutral-100">{groupName}</h3>
                    <div className="space-y-4">
                      {subs.map(([subName, items]) => {
                        const expanded = expandedSubs[subName] !== false
                        return (
                          <div key={subName}>
                            <button
                              type="button"
                              onClick={() => toggleSub(subName)}
                              className="flex w-full items-center gap-2 text-left text-sm font-semibold text-neutral-600 transition-colors hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100"
                            >
                              {expanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                              <span>{subName}</span>
                            </button>
                            <div className={expanded ? 'mt-3' : 'hidden'}>
                              <div className={itemRowsClass}>{items.map(row)}</div>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )
              })}
            </form>
          )}
          {Object.keys(activeThemePackage.settingsSchema).length > 0 && <hr className="my-6 border-neutral-200 dark:border-neutral-800" />}
          <CalloutCssEditor
            initialValue={(() => {
              const v = themeSettingsState.calloutCustomCss
              const s = typeof v === 'string' ? v : ''
              return s.trim() ? s : (calloutPreset || DEFAULT_CALLOUT_CSS)
            })()}
            presetValue={calloutPreset || DEFAULT_CALLOUT_CSS}
            onSave={saveCalloutCss}
            onReset={() => saveCalloutCss(calloutPreset || DEFAULT_CALLOUT_CSS)}
          />
        </Card>
      )}

      {exportTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-labelledby="export-theme-title">
          <div className="w-full max-w-md rounded-xl border border-neutral-200 bg-white p-6 shadow-xl dark:border-neutral-800 dark:bg-neutral-950">
            <h2 id="export-theme-title" className="text-lg font-semibold">导出 {exportTarget.name}</h2>
            <p className="mt-2 text-sm leading-6 text-neutral-500">选择是否将当前主题的全量有效设置一并导出。</p>
            <div className="mt-5 space-y-3">
              <label className="flex cursor-pointer gap-3 rounded-md border border-neutral-200 p-3 dark:border-neutral-800">
                <input type="radio" name="export-settings-mode" checked={!includeSettingsOnExport} onChange={() => setIncludeSettingsOnExport(false)} />
                <span><strong className="block text-sm font-medium">仅导出主题文件</strong><span className="mt-1 block text-xs text-neutral-500">适合发布和分享主题，不包含站点个性化设置。</span></span>
              </label>
              <label className="flex cursor-pointer gap-3 rounded-md border border-neutral-200 p-3 dark:border-neutral-800">
                <input type="radio" name="export-settings-mode" checked={includeSettingsOnExport} onChange={() => setIncludeSettingsOnExport(true)} />
                <span><strong className="block text-sm font-medium">主题文件 + 全量设置</strong><span className="mt-1 block text-xs text-neutral-500">适合备份和迁移，包含当前生效的完整设置快照。</span></span>
              </label>
            </div>
            <div className="mt-6 flex justify-end gap-2">
              <button type="button" onClick={() => setExportTarget(null)} className="rounded-md border border-neutral-300 px-4 py-2 text-sm font-medium dark:border-neutral-700">取消</button>
              <button type="button" onClick={() => exportTheme(exportTarget, includeSettingsOnExport)} className="rounded-md bg-neutral-950 px-4 py-2 text-sm font-medium text-white dark:bg-neutral-100 dark:text-neutral-950">开始导出</button>
            </div>
          </div>
        </div>
      )}
      {onlineUpdateTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-labelledby="online-update-title">
          <div className="w-full max-w-md rounded-xl border border-neutral-200 bg-white p-6 shadow-xl dark:border-neutral-800 dark:bg-neutral-950">
            <h2 id="online-update-title" className="text-lg font-semibold">在线更新 {onlineUpdateTarget.theme.name}</h2>
            <p className="mt-2 text-sm text-neutral-500">
              版本：
              <span className="rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 font-mono text-xs font-medium text-amber-700 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-300">v{onlineUpdateTarget.theme.version}</span>
              <i className="fa-solid fa-arrow-right mx-2 text-xs text-neutral-400" aria-hidden="true" />
              <span className="rounded-full border border-blue-300 bg-blue-50 px-2 py-0.5 font-mono text-xs font-medium text-blue-700 dark:border-blue-700 dark:bg-blue-950/40 dark:text-blue-300">v{onlineUpdateTarget.check.latest}</span>
            </p>
            <p className="mt-3 text-sm leading-6 text-neutral-500">将从主题声明的更新源下载新版主题包，校验完整性后覆盖当前版本。后台已保存的主题个性化设置会保留。</p>
            {onlineUpdateTarget.check.changelog && (
              <a href={onlineUpdateTarget.check.changelog} target="_blank" rel="noopener noreferrer" className="mt-3 inline-block text-sm text-blue-600 hover:underline dark:text-blue-300">查看更新说明 <i className="fa-solid fa-arrow-up-right-from-square ml-1 text-[0.625rem]" aria-hidden="true" /></a>
            )}
            <div className="mt-6 flex justify-end gap-2">
              <button type="button" onClick={() => setOnlineUpdateTarget(null)} className="rounded-md border border-neutral-300 px-4 py-2 text-sm font-medium dark:border-neutral-700">取消</button>
              <button type="button" disabled={isPending} onClick={confirmOnlineUpdate} className="rounded-md bg-neutral-950 px-4 py-2 text-sm font-medium text-white disabled:opacity-60 dark:bg-neutral-100 dark:text-neutral-950">{isPending ? '更新中…' : '开始更新'}</button>
            </div>
          </div>
        </div>
      )}
      {pendingImportFile && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-labelledby="import-theme-title">
          <div className="w-full max-w-md rounded-xl border border-neutral-200 bg-white p-6 shadow-xl dark:border-neutral-800 dark:bg-neutral-950">
            <h2 id="import-theme-title" className="text-lg font-semibold">{importMode === 'update' ? `更新主题包 ${updateTarget?.name ?? ''}` : '导入主题包'}</h2>
            <p className="mt-2 truncate text-sm text-neutral-500">文件：{pendingImportFile.name}</p>
            <p className="mt-2 text-sm leading-6 text-neutral-500">
              {importMode === 'update'
                ? '将覆盖当前同 slug 主题的文件。当前主题自定义设置默认保留；若包内含 theme-settings.json，可按下方选择处理。'
                : '若主题包包含 theme-settings.json，请选择设置处理方式。'}
            </p>
            <div className="mt-5 space-y-3">
              <label className="flex cursor-pointer gap-3 rounded-md border border-neutral-200 p-3 dark:border-neutral-800">
                <input type="radio" name="import-settings-mode" value="ignore" checked={importSettingsMode === 'ignore'} onChange={() => setImportSettingsMode('ignore')} />
                <span><strong className="block text-sm font-medium">仅导入主题文件</strong><span className="mt-1 block text-xs text-neutral-500">忽略包内设置，{importMode === 'update' ? '保留当前主题配置。' : '使用当前配置或主题默认值。'}</span></span>
              </label>
              <label className="flex cursor-pointer gap-3 rounded-md border border-neutral-200 p-3 dark:border-neutral-800">
                <input type="radio" name="import-settings-mode" value="preserve" checked={importSettingsMode === 'preserve'} onChange={() => setImportSettingsMode('preserve')} />
                <span><strong className="block text-sm font-medium">无当前配置时导入（推荐）</strong><span className="mt-1 block text-xs text-neutral-500">已有当前配置则保留；没有配置才恢复包内设置。</span></span>
              </label>
              <label className="flex cursor-pointer gap-3 rounded-md border border-red-200 p-3 dark:border-red-900/60">
                <input type="radio" name="import-settings-mode" value="restore" checked={importSettingsMode === 'restore'} onChange={() => setImportSettingsMode('restore')} />
                <span><strong className="block text-sm font-medium">恢复并覆盖当前配置</strong><span className="mt-1 block text-xs text-red-600 dark:text-red-400">会覆盖当前主题的用户设置，包括自定义 CSS。</span></span>
              </label>
            </div>
            <div className="mt-6 flex justify-end gap-2">
              <button type="button" onClick={() => { setPendingImportFile(null); if (fileInputRef.current) fileInputRef.current.value = '' }} className="rounded-md border border-neutral-300 px-4 py-2 text-sm font-medium dark:border-neutral-700">取消</button>
              <button type="button" disabled={isPending} onClick={confirmImport} className="rounded-md bg-neutral-950 px-4 py-2 text-sm font-medium text-white disabled:opacity-60 dark:bg-neutral-100 dark:text-neutral-950">{isPending ? (importMode === 'update' ? '更新中…' : '导入中…') : (importMode === 'update' ? '开始更新' : '开始导入')}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function SettingRow({ item, value, onChange }: { item: ThemeSettingSchemaItem; value: unknown; onChange: (key: string, value: unknown) => void }) {
  return (
    <div className="flex flex-col gap-3 py-4 sm:flex-row sm:items-start sm:gap-6">
      <div className="sm:w-48 sm:shrink-0">
        <label className="text-sm font-medium text-neutral-900 dark:text-neutral-100">{item.label}</label>
        {item.description && (
          <p className="mt-1 text-xs leading-5 text-neutral-500">{item.description}</p>
        )}
      </div>
      <div className="flex-1">
        <SettingControl item={item} value={value} onChange={(v) => onChange(item.key, v)} />
      </div>
    </div>
  )
}

function SettingControl({ item, value, onChange }: { item: ThemeSettingSchemaItem; value: unknown; onChange: (value: unknown) => void }) {
  if (item.type === 'boolean') return <Switch name={item.key} checked={value === true} onChange={onChange} label={item.key} />
  if (item.type === 'color') return <ColorPicker name={item.key} value={String(value)} onChange={onChange} />
  if (item.type === 'multiselect') return <MultiselectField item={item} value={value} onChange={onChange} />
  if (item.type === 'list') return <ListField item={item} value={value} onChange={onChange} />
  if (item.type === 'range') return <RangeSlider item={item} value={Number(value)} onChange={onChange} />
  if (item.type === 'textarea') return <TextareaField name={item.key} value={String(value)} onChange={onChange} />
  if (item.type === 'select') {
    if (item.options && item.options.length <= 4) {
      return <RadioGroup name={item.key} options={item.options} value={String(value)} onChange={onChange} />
    }
    return <SelectDropdown name={item.key} options={item.options ?? []} value={String(value)} onChange={onChange} />
  }
  return (
    <input
      name={item.key}
      type={item.type === 'number' ? 'number' : 'text'}
      defaultValue={String(value)}
      onChange={(e) => onChange(item.type === 'number' ? Number(e.target.value) : e.target.value)}
      className="h-10 w-full max-w-sm rounded-md border border-neutral-300 bg-white px-3 text-sm dark:border-neutral-700 dark:bg-neutral-900"
    />
  )
}

function RangeSlider({ item, value, onChange }: { item: ThemeSettingSchemaItem; value: number; onChange: (value: number) => void }) {
  const min = item.min ?? 0
  const max = item.max ?? 100
  const step = item.step ?? 1
  return (
    <div className="flex items-center gap-3">
      <input
        name={item.key}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-2 max-w-sm flex-1 cursor-pointer appearance-none rounded-full bg-neutral-200 dark:bg-neutral-700"
      />
      <span className="w-14 shrink-0 text-right text-sm tabular-nums text-neutral-600 dark:text-neutral-400">{value}</span>
    </div>
  )
}

function TextareaField({ name, value, onChange }: { name: string; value: string; onChange: (value: string) => void }) {
  return (
    <textarea
      name={name}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      rows={4}
      className="w-full max-w-sm rounded-md border border-neutral-300 bg-white px-3 py-2 font-mono text-xs dark:border-neutral-700 dark:bg-neutral-900"
    />
  )
}

function RadioGroup({ name, options, value, onChange }: { name: string; options: Array<{ label: string; value: string }>; value: string; onChange: (value: string) => void }) {
  return (
    <div className="inline-flex flex-wrap gap-1 rounded-lg border border-neutral-200 p-1 dark:border-neutral-800">
      {options.map((option) => (
        <label key={option.value} className={`cursor-pointer rounded-md px-3 py-1.5 text-xs font-medium transition-all duration-200 ${option.value === value ? 'bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-950' : 'text-neutral-600 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-800'}`} onClick={(e) => { e.preventDefault(); onChange(option.value) }}>
          <input type="radio" name={name} value={option.value} checked={option.value === value} onChange={() => {}} className="sr-only" />
          {option.label}
        </label>
      ))}
    </div>
  )
}

function SelectDropdown({ name, options, value, onChange }: { name: string; options: Array<{ label: string; value: string }>; value: string; onChange: (value: string) => void }) {
  return (
    <select name={name} value={value} onChange={(e) => onChange(e.target.value)} className="h-10 max-w-sm rounded-md border border-neutral-300 bg-white px-3 text-sm dark:border-neutral-700 dark:bg-neutral-900">
      {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
    </select>
  )
}

function ColorPicker({ name, value, onChange }: { name: string; value: string; onChange: (value: string) => void }) {
  const presets = [
    '#cf829e', '#b76e79', '#e4a6a0', '#c96f4a', '#d4a373', '#e0b04b',
    '#9cb380', '#7f9c8a', '#5fa8a0', '#5e9fd4', '#5e72e4', '#8e65c9',
    '#b48ead', '#8898aa', '#64748b', '#334155',
  ]
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <input name={name} type="color" value={value} onChange={(e) => onChange(e.target.value)} className="h-10 w-16 cursor-pointer rounded-md border border-neutral-300 dark:border-neutral-700" />
        <input type="text" value={value} readOnly className="h-10 w-24 rounded-md border border-neutral-300 bg-white px-3 text-sm font-mono dark:border-neutral-700 dark:bg-neutral-900" />
      </div>
      <div className="flex flex-wrap gap-2">
        {presets.map((c) => (
          <button key={c} type="button" className={`h-7 w-7 rounded-full border-2 transition-all duration-200 hover:scale-110 ${value === c ? 'border-blue-500' : 'border-transparent'}`} style={{ backgroundColor: c }} onClick={() => onChange(c)} />
        ))}
      </div>
    </div>
  )
}

function MultiselectField({ item, value, onChange }: { item: ThemeSettingSchemaItem; value: unknown; onChange: (value: string[]) => void }) {
  const selected = Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : []
  return (
    <div className="flex flex-wrap gap-2">
      {item.options?.map((option) => {
        const isSelected = selected.includes(option.value)
        return (
          <label key={option.value} className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-all duration-200 ${isSelected ? 'border-blue-500 bg-blue-50 text-blue-700 dark:border-blue-400 dark:bg-blue-950/30 dark:text-blue-300' : 'border-neutral-300 text-neutral-600 hover:bg-neutral-100 dark:border-neutral-700 dark:text-neutral-400 dark:hover:bg-neutral-800'}`} onClick={(e) => { e.preventDefault(); onChange(selected.includes(option.value) ? selected.filter(v => v !== option.value) : [...selected, option.value]) }}>
            <input type="checkbox" name={`${item.key}__${option.value}`} checked={isSelected} onChange={() => {}} className="sr-only" />
            {option.label}
          </label>
        )
      })}
    </div>
  )
}

function ListField({ item, value, onChange }: { item: ThemeSettingSchemaItem; value: unknown; onChange: (value: Array<Record<string, string>>) => void }) {
  const fields = item.itemFields ?? []
  const [entries, setEntries] = useState<Array<Record<string, string>>>(
    Array.isArray(value)
      ? value.filter((v): v is Record<string, string> => typeof v === 'object' && v !== null)
          .map((v) => {
            const e: Record<string, string> = {}
            for (const f of fields) e[f.key] = typeof (v as any)[f.key] === 'string' ? (v as any)[f.key] : ''
            return e
          })
      : []
  )

  function commit(next: Array<Record<string, string>>) {
    setEntries(next)
    onChange(next)
  }

  function addRow() {
    const blank: Record<string, string> = {}
    for (const f of fields) blank[f.key] = ''
    commit([...entries, blank])
  }

  function removeRow(index: number) {
    commit(entries.filter((_, i) => i !== index))
  }

  function updateField(index: number, fieldKey: string, fieldValue: string) {
    const next = entries.map((entry, i) => i === index ? { ...entry, [fieldKey]: fieldValue } : entry)
    commit(next)
  }

  return (
    <div className="space-y-2">
      {entries.map((entry, index) => (
        <div key={index} className="flex flex-wrap items-center gap-2">
          {fields.map((field) =>
            field.type === 'select' ? (
              <select
                key={field.key}
                name={`${item.key}[${index}].${field.key}`}
                value={entry[field.key] ?? field.options?.[0]?.value ?? ''}
                onChange={(e) => updateField(index, field.key, e.target.value)}
                className="h-9 rounded-md border border-neutral-300 bg-white px-2 text-xs dark:border-neutral-700 dark:bg-neutral-900"
              >
                {field.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            ) : (
              <input
                key={field.key}
                name={`${item.key}[${index}].${field.key}`}
                type={field.type === 'number' ? 'number' : field.type === 'color' ? 'color' : 'text'}
                defaultValue={entry[field.key] ?? ''}
                placeholder={field.label}
                onChange={(e) => updateField(index, field.key, e.target.value)}
                className="h-9 rounded-md border border-neutral-300 bg-white px-2 text-xs dark:border-neutral-700 dark:bg-neutral-900"
              />
            )
          )}
          <button type="button" onClick={() => removeRow(index)} className="h-9 rounded-md border border-red-200 px-2 text-xs text-red-600 dark:border-red-900/60">删除</button>
        </div>
      ))}
      <div className="flex items-center gap-3">
        <button type="button" onClick={addRow} className="rounded-md border border-neutral-300 px-3 py-1 text-xs font-medium text-neutral-700 hover:bg-neutral-100 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-800">+ 添加一行</button>
        <span className="text-xs text-neutral-400">共 {entries.length} 条</span>
      </div>
    </div>
  )
}
