import type { Metadata } from 'next'
import { SettingsManager } from '@/components/admin/settings-manager'
import { listSettings } from '@/lib/services/setting-service'
import { readSearchEnginePushSettings } from '@/lib/search-engine-push'
import { SearchEnginePushManager } from '@/components/admin/search-engine-push-manager'
export const metadata: Metadata = {
  title: '设置',
}


export default async function AdminSettingsPage() {
  const settings = await listSettings()
  const pushSettings = readSearchEnginePushSettings(Object.fromEntries(settings.map((setting) => [setting.key, setting.value])))

  return (
    <div className="mx-auto max-w-7xl">
      <header className="mb-8"><p className="mb-2 text-sm text-neutral-500">系统管理</p><h1 className="text-3xl font-semibold tracking-tight">设置</h1></header>
      <SettingsManager initialSettings={settings} />
      <div className="mt-7">
        <SearchEnginePushManager initial={pushSettings} siteUrl={(settings.find((setting) => setting.key === 'siteUrl')?.value as string) || 'http://localhost:3000'} />
      </div>
    </div>
  )
}
