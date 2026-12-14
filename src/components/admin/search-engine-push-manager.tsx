'use client'

import { useState, useTransition } from 'react'

import { useAdminToast } from '@/components/admin/admin-toast-provider'
import { Switch } from '@/components/ui/switch'
import { Card } from '@/components/ui/card'
import {
  BAIDU_PUSH_ENABLED_KEY,
  BAIDU_PUSH_TOKEN_KEY,
  BAIDU_CHANNEL_KEY,
  BAIDU_MANUAL_PUSH_DEFAULT,
  generateIndexNowKey,
  INDEXNOW_ENABLED_KEY,
  INDEXNOW_KEY_SETTING,
  type PushEngine,
  type PushResult,
  type SearchEnginePushSettings,
} from '@/lib/search-engine-push'

type Props = {
  initial: SearchEnginePushSettings
  siteUrl: string
}

type PushResponse = { urls?: number; results?: PushResult[]; error?: { message?: string } }

const consoleLinks = [
  { name: 'Bing Webmaster', href: 'https://www.bing.com/webmasters/home' },
  { name: '百度搜索资源平台', href: 'https://ziyuan.baidu.com/site/index' },
  { name: 'Google Search Console', href: 'https://search.google.com/search-console' },
  { name: '360 站长平台', href: 'https://zhanzhang.so.com/' },
  { name: '头条站长平台', href: 'https://zhanzhang.toutiao.com/' },
]

/** 搜索引擎收录推送设置：IndexNow（Bing 等）与百度普通收录，发布文章时自动推送，也可手动补推。 */
export function SearchEnginePushManager({ initial, siteUrl }: Props) {
  const [settings, setSettings] = useState(initial)
  const [isPending, startTransition] = useTransition()
  const [results, setResults] = useState<PushResult[] | null>(null)
  const [baiduLimit, setBaiduLimit] = useState(BAIDU_MANUAL_PUSH_DEFAULT)
  const toast = useAdminToast()

  async function persist(key: string, value: unknown) {
    const response = await fetch(`/api/admin/settings/${encodeURIComponent(key)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ value }),
    })
    const data = (await response.json()) as { error?: { message?: string } }
    if (!response.ok) throw new Error(data.error?.message ?? '保存失败。')
  }

  function save(next: SearchEnginePushSettings) {
    startTransition(async () => {
      try {
        await Promise.all([
          persist(INDEXNOW_ENABLED_KEY, next.indexNowEnabled),
          persist(INDEXNOW_KEY_SETTING, next.indexNowKey),
          persist(BAIDU_PUSH_ENABLED_KEY, next.baiduPushEnabled),
          persist(BAIDU_PUSH_TOKEN_KEY, next.baiduPushToken),
          persist(BAIDU_CHANNEL_KEY, next.baiduChannel),
        ])
        setSettings(next)
        toast.success('搜索引擎收录设置已保存。')
      } catch (error) {
        toast.error(error instanceof Error ? error.message : '保存失败。')
      }
    })
  }

  const engineLabel: Record<PushEngine, string> = { indexnow: 'IndexNow', baidu: '百度' }
  const enabledEngines: PushEngine[] = (['indexnow', 'baidu'] as PushEngine[]).filter((engine) => (engine === 'indexnow' ? settings.indexNowEnabled : settings.baiduPushEnabled))

  /** 手动推送：IndexNow 推首页 + 全部已发布文章，百度推首页 + 最近 baiduLimit 篇；engines 缺省为全部已启用的引擎。结果逐引擎以全局 toast 反馈。 */
  function pushNow(engines?: PushEngine[]) {
    startTransition(async () => {
      setResults(null)
      try {
        const response = await fetch('/api/admin/seo/push', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...(engines ? { engines } : {}), baiduLimit }),
        })
        const data = (await response.json()) as PushResponse
        if (!response.ok) throw new Error(data.error?.message ?? '推送失败。')
        const items = data.results ?? []
        setResults(items)
        for (const item of items) {
          const status = item.status !== null && !item.detail.includes('HTTP') ? `（HTTP ${item.status}）` : ''
      const text = `${engineLabel[item.engine]}：已提交 ${item.submitted} 个 URL，${item.detail}${status}`
          if (item.ok) toast.success(text)
          else toast.error(text)
        }
        if (items.length === 0) toast.info('没有已启用的引擎，请先开启并保存设置。')
      } catch (error) {
        toast.error(error instanceof Error ? error.message : '推送失败。')
      }
    })
  }

  const pushButton = 'rounded-md border border-neutral-300 px-4 py-2 text-sm font-medium disabled:opacity-50 dark:border-neutral-700'
  const enginePushButton = 'rounded-md border border-neutral-300 px-3 py-1 text-xs font-medium disabled:opacity-50 dark:border-neutral-700'
  const scopeNote = 'text-right text-xs leading-5 text-neutral-500'

  const keyFileUrl = settings.indexNowKey ? `${siteUrl}/indexnow/${settings.indexNowKey}.txt` : ''

  return (
    <Card padding="lg">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold">搜索引擎收录</h2>
          <p className="mt-1 text-sm text-neutral-500">文章发布或更新后自动推送给已启用的引擎；也可手动推送给全部或指定引擎。</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" disabled={isPending || enabledEngines.length === 0} onClick={() => pushNow()} className={pushButton} title="推送给所有已启用的引擎">全部推送</button>
          <button type="button" disabled={isPending} onClick={() => save({ ...settings, indexNowEnabled: settings.indexNowEnabled && !!settings.indexNowKey, baiduPushEnabled: settings.baiduPushEnabled && !!settings.baiduPushToken })} className="rounded-md bg-neutral-950 px-4 py-2 text-sm font-medium text-white disabled:opacity-60 dark:bg-neutral-100 dark:text-neutral-950">{isPending ? '保存中…' : '保存设置'}</button>
        </div>
      </div>

      <div className="mt-6 grid gap-6">
        <div className="grid gap-3 rounded-md border border-neutral-200 p-4 dark:border-neutral-800">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <Switch name="indexNowEnabled" checked={settings.indexNowEnabled} onChange={(value) => setSettings((previous) => ({ ...previous, indexNowEnabled: value }))} label="启用 IndexNow" />
              <span className="text-sm font-medium">IndexNow（Bing / Yandex / Naver 等）</span>
            </div>
            <div className="flex flex-col items-end gap-1.5">
              <button type="button" disabled={isPending || !settings.indexNowEnabled} onClick={() => pushNow(['indexnow'])} className={enginePushButton}>推送</button>
              <p className={scopeNote}>推送首页、全部已发布文章（IndexNow 无配额限制）</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={settings.indexNowKey}
              onChange={(event) => setSettings((previous) => ({ ...previous, indexNowKey: event.target.value.trim() }))}
              placeholder="32 位十六进制 key"
              spellCheck={false}
              className="h-10 w-full max-w-md rounded-md border border-neutral-300 bg-white px-3 font-mono text-sm outline-none dark:border-neutral-700 dark:bg-neutral-900"
            />
            <button type="button" onClick={() => setSettings((previous) => ({ ...previous, indexNowKey: generateIndexNowKey(), indexNowEnabled: true }))} className="h-10 rounded-md border border-neutral-300 px-3 text-sm dark:border-neutral-700">生成 key</button>
          </div>
          <p className="text-xs leading-5 text-neutral-500">
            key 文件地址：<code className="font-mono">{keyFileUrl || '（生成或填写 key 后显示）'}</code>。在 Bing Webmaster 中可通过该文件验证站点；保存后即可在 <a className="text-blue-600 hover:underline dark:text-blue-300" href="https://www.bing.com/webmasters/indexnow" target="_blank" rel="noopener noreferrer">IndexNow 页面</a>查看提交记录。
          </p>
        </div>

        <div className="grid gap-3 rounded-md border border-neutral-200 p-4 dark:border-neutral-800">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <Switch name="baiduPushEnabled" checked={settings.baiduPushEnabled} onChange={(value) => setSettings((previous) => ({ ...previous, baiduPushEnabled: value }))} label="启用百度推送" />
              <span className="text-sm font-medium">百度主动推送</span>
            </div>
            <div className="flex flex-col items-end gap-1.5">
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={1}
                  max={2000}
                  value={baiduLimit}
                  onChange={(event) => setBaiduLimit(Math.max(1, Math.min(2000, Number(event.target.value) || 1)))}
                  aria-label="百度推送最近文章数"
                  className="h-[26px] w-16 rounded-md border border-neutral-300 bg-white px-2 text-right text-xs dark:border-neutral-700 dark:bg-neutral-900"
                />
                <button type="button" disabled={isPending || !settings.baiduPushEnabled} onClick={() => pushNow(['baidu'])} className={enginePushButton}>推送</button>
              </div>
              <p className={scopeNote}>推送首页、最近指定篇数文章（左侧数字，百度配额以平台页面为准）</p>
            </div>
          </div>
          <div className="flex gap-1" role="tablist" aria-label="百度推送渠道">
            {([['normal', '普通收录'], ['rapid', '快速抓取']] as const).map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={settings.baiduChannel === value}
                onClick={() => setSettings((previous) => ({ ...previous, baiduChannel: value }))}
                className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${settings.baiduChannel === value ? 'bg-neutral-950 text-white dark:bg-neutral-100 dark:text-neutral-950' : 'border border-neutral-300 text-neutral-600 hover:bg-neutral-100 dark:border-neutral-700 dark:text-neutral-400 dark:hover:bg-neutral-800'}`}
              >
                {label}
              </button>
            ))}
            <a href="https://ziyuan.baidu.com/college/articleinfo?id=3549" target="_blank" rel="noopener noreferrer" className="self-center ml-1 text-xs text-blue-600 hover:underline dark:text-blue-300">快速抓取需权益，说明 ↗</a>
          </div>
          <input
            value={settings.baiduPushToken}
            onChange={(event) => setSettings((previous) => ({ ...previous, baiduPushToken: event.target.value.trim() }))}
            placeholder={`百度搜索资源平台 → ${settings.baiduChannel === 'rapid' ? '快速抓取' : '普通收录'} → API 提交 的 token`}
            spellCheck={false}
            autoComplete="off"
            className="h-10 w-full max-w-md rounded-md border border-neutral-300 bg-white px-3 font-mono text-sm outline-none dark:border-neutral-700 dark:bg-neutral-900"
          />
          <p className="text-xs leading-5 text-neutral-500">普通收录与快速抓取二选一，共用同一个 token；快速抓取需要站点拥有权益。两种渠道配额都由百度按站点分配（以平台页面为准），平台只在新发布 / 更新文章时推送。</p>
        </div>

        {results && (
          <div className="rounded-md bg-neutral-50 p-4 text-sm dark:bg-neutral-900">
            <p className="font-medium">最近一次推送结果</p>
            <ul className="mt-2 space-y-1">
              {results.length === 0 && <li className="text-neutral-500">没有已启用的引擎。</li>}
              {results.map((item) => (
                <li key={item.engine} className="flex flex-wrap gap-2">
                  <span className={item.ok ? 'text-green-700 dark:text-green-400' : 'text-red-600 dark:text-red-400'}>{item.ok ? '✓' : '✗'} {item.engine === 'indexnow' ? 'IndexNow' : '百度'}</span>
                  <span className="text-neutral-500">{item.detail}{item.status !== null && !item.detail.includes('HTTP') ? `（HTTP ${item.status}）` : ''}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="text-xs leading-5 text-neutral-500">
          <p>站点地图：<code className="font-mono">{siteUrl}/sitemap.xml</code>（其余搜索引擎请在各自站长平台提交 sitemap）</p>
          <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
            {consoleLinks.map((link) => <a key={link.href} href={link.href} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline dark:text-blue-300">{link.name} ↗</a>)}
          </p>
        </div>
      </div>
    </Card>
  )
}
