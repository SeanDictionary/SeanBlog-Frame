'use client'

import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'

import { useAdminToast } from '@/components/admin/admin-toast-provider'
import { Card } from '@/components/ui/card'
import { REDIRECT_RULES_SETTING_KEY, formatRedirectRulesError, redirectRulesSchema } from '@/lib/redirect-rules'
import { Switch } from '@/components/ui/switch'
import { DEFAULT_TITLE_TEMPLATE, MAX_TITLE_TEMPLATE_LENGTH, TITLE_TEMPLATE_SETTING_KEY } from '@/lib/seo-title'

type Setting = {
  id: string
  key: string
  value: unknown
}

type SettingsManagerProps = {
  initialSettings: Setting[]
}

type ApiResponse = {
  error?: { message?: string }
  setting?: Setting
  settings?: Setting[]
}

type SettingUpdate = {
  key: string
  value: unknown
}

type AnalyticsConfig = {
  key: string
  label: string
  detail: string
  defaultValue: boolean
}

const ANALYTICS_CONFIGS: AnalyticsConfig[] = [
  { key: 'analyticsEnabled', label: '启用访问统计', detail: '记录匿名访问事件和匿名访客标识。', defaultValue: true },
  { key: 'analyticsCollectIp', label: '采集 IP 地址', detail: '默认关闭，开启后写入访问事件。', defaultValue: false },
  { key: 'analyticsCollectUserAgent', label: '采集 User-Agent', detail: '默认关闭，开启后可分析浏览器和系统。', defaultValue: false },
  { key: 'analyticsCollectReferrer', label: '采集来源 URL', detail: '默认关闭，开启后记录 referrer。', defaultValue: false },
  { key: 'analyticsCollectFingerprint', label: '采集浏览器指纹摘要', detail: '默认关闭，仅保存摘要字段。', defaultValue: false },
  { key: 'analyticsCollectHardware', label: '采集硬件信息摘要', detail: '默认关闭，仅保存摘要字段。', defaultValue: false },
]

const OPERATION_LOG_RETENTION_SETTING_KEY = 'operationLogRetentionDays'
const DEFAULT_OPERATION_LOG_RETENTION_DAYS = 365
const MAX_OPERATION_LOG_RETENTION_DAYS = 3650

const REDIRECT_RULES_PLACEHOLDER = `[
  { "from": "/2023/01/hello-world", "to": "/articles/hello-world", "note": "WordPress 旧链接" },
  { "from": "/tag/*", "to": "/tags/$1", "note": "通配符：* 匹配一段路径，$1 引用" },
  { "from": "/old-about", "to": "https://example.com/about", "enabled": false }
]`

const EXCLUDED_SETTING_KEYS = new Set([
  'activeTheme',
  'siteName',
  'siteDescription',
  'siteUrl',
  'siteIcon',
  TITLE_TEMPLATE_SETTING_KEY,
  'articleCommentsMode',
  'commentModerationRules',
  OPERATION_LOG_RETENTION_SETTING_KEY,
  ...ANALYTICS_CONFIGS.map((item) => item.key),
])

function stringifyValue(value: unknown) {
  return typeof value === 'string' ? value : JSON.stringify(value, null, 2)
}

function getSettingValue(settings: Setting[], key: string) {
  return settings.find((setting) => setting.key === key)?.value
}

function getBooleanSetting(settings: Setting[], key: string, fallback: boolean) {
  const value = getSettingValue(settings, key)
  return typeof value === 'boolean' ? value : fallback
}

function mergeSettings(previous: Setting[], nextSettings: Setting[]) {
  const nextByKey = new Map(nextSettings.map((setting) => [setting.key, setting]))
  const merged = previous.map((setting) => nextByKey.get(setting.key) ?? setting)
  const existingKeys = new Set(previous.map((setting) => setting.key))

  return [...merged, ...nextSettings.filter((setting) => !existingKeys.has(setting.key))]
}

function buildAnalyticsSettings(settings: Setting[]) {
  return Object.fromEntries(ANALYTICS_CONFIGS.map((item) => [item.key, getBooleanSetting(settings, item.key, item.defaultValue)])) as Record<string, boolean>
}


function buildOperationLogRetentionDays(settings: Setting[]) {
  const value = getSettingValue(settings, OPERATION_LOG_RETENTION_SETTING_KEY)
  const number = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(number) ? Math.min(MAX_OPERATION_LOG_RETENTION_DAYS, Math.max(1, Math.round(number))) : DEFAULT_OPERATION_LOG_RETENTION_DAYS
}

function buildIpinfoToken(settings: Setting[]) {
  const value = getSettingValue(settings, 'ipinfoToken')
  return typeof value === 'string' ? value : typeof value === 'number' ? String(value) : ''
}

export function SettingsManager({ initialSettings }: SettingsManagerProps) {
  const router = useRouter()
  const [settings, setSettings] = useState(initialSettings)
  const [analyticsSettings, setAnalyticsSettings] = useState(() => buildAnalyticsSettings(initialSettings))
  const [operationLogRetentionDays, setOperationLogRetentionDays] = useState(() => buildOperationLogRetentionDays(initialSettings))
  const [ipinfoToken, setIpinfoToken] = useState(() => buildIpinfoToken(initialSettings))
  const [redirectRulesError, setRedirectRulesError] = useState<string | null>(null)
  const [showFooterRss, setShowFooterRss] = useState(() => getBooleanSetting(initialSettings, 'publicFooterShowRss', true))
  const toast = useAdminToast()
  const [isPending, startTransition] = useTransition()

  async function persistSetting(key: string, value: unknown) {
    const response = await fetch(`/api/admin/settings/${encodeURIComponent(key)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ value }),
    })
    const data = (await response.json()) as ApiResponse

    if (!response.ok || !data.setting) {
      throw new Error(data.error?.message ?? '保存失败。')
    }

    return data.setting
  }

  async function persistSettings(scope: 'analytics' | 'public-layout' | 'theme-settings' | 'site-info', updates: SettingUpdate[]) {
    const response = await fetch('/api/admin/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scope, updates }),
    })
    const data = (await response.json()) as ApiResponse

    if (!response.ok || !data.settings) {
      throw new Error(data.error?.message ?? '保存失败。')
    }

    return data.settings
  }

  function save(key: string, rawValue: string, label?: string) {
    startTransition(async () => {
      let value: unknown = rawValue

      try {
        value = JSON.parse(rawValue)
      } catch {
        // Plain strings are valid setting values.
      }

      try {
        const setting = await persistSetting(key, value)
        setSettings((previous) => mergeSettings(previous, [setting]))
        toast.success(label ? `${label}已保存。` : '设置已保存。')
        router.refresh()
      } catch (error) {
        toast.error(error instanceof Error ? error.message : '保存失败。')
      }
    })
  }

  function saveMany(updates: SettingUpdate[], successMessage: string) {
    startTransition(async () => {
      try {
        const savedSettings = await Promise.all(updates.map((update) => persistSetting(update.key, update.value)))
        setSettings((previous) => mergeSettings(previous, savedSettings))
        toast.success(successMessage)
        router.refresh()
      } catch (error) {
        toast.error(error instanceof Error ? error.message : '保存失败。')
      }
    })
  }

  function saveAnalyticsSettings(updates: SettingUpdate[]) {
    startTransition(async () => {
      try {
        const savedSettings = await persistSettings('analytics', updates)
        setSettings((previous) => mergeSettings(previous, savedSettings))
        toast.success('访问统计设置已保存。')
        router.refresh()
      } catch (error) {
        toast.error(error instanceof Error ? error.message : '访问统计设置保存失败。')
      }
    })
  }

  function saveSiteInfo(updates: SettingUpdate[]) {
    startTransition(async () => {
      try {
        const savedSettings = await persistSettings('site-info', updates)
        setSettings((previous) => mergeSettings(previous, savedSettings))
        toast.success('站点信息已保存。')
        router.refresh()
      } catch (error) {
        toast.error(error instanceof Error ? error.message : '站点信息保存失败。')
      }
    })
  }

  function saveRedirectRules(rawValue: string) {
    setRedirectRulesError(null)

    let value: unknown
    try {
      value = JSON.parse(rawValue)
    } catch (error) {
      setRedirectRulesError(`JSON 格式无效：${error instanceof Error ? error.message : '解析失败'}`)
      return
    }

    const parsed = redirectRulesSchema.safeParse(value)
    if (!parsed.success) {
      setRedirectRulesError(formatRedirectRulesError(parsed.error))
      return
    }

    startTransition(async () => {
      try {
        const setting = await persistSetting(REDIRECT_RULES_SETTING_KEY, parsed.data)
        setSettings((previous) => mergeSettings(previous, [setting]))
        toast.success(`已保存 ${parsed.data.length} 条跳转规则，最多约 30 秒后生效。`)
        router.refresh()
      } catch (error) {
        setRedirectRulesError(error instanceof Error ? error.message : '保存失败。')
      }
    })
  }

  return (
    <div className="space-y-7">
      <Card padding="lg">
        <form id="site-info-form" action={(formData) => {
          saveSiteInfo(
            ['siteName', 'siteDescription', 'siteUrl', 'siteIcon', TITLE_TEMPLATE_SETTING_KEY].map((key) => ({ key, value: String(formData.get(key) ?? '') }))
          )
        }} className="grid gap-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="font-semibold">站点信息</h2>
              <p className="mt-1 text-sm text-neutral-500">主题包、Header、页脚和组件外观请到“个性化”页面管理。</p>
            </div>
            <button type="submit" disabled={isPending} className="rounded-md bg-neutral-950 px-4 py-2 text-sm font-medium text-white disabled:opacity-50 dark:bg-neutral-100 dark:text-neutral-950">保存</button>
          </div>
          <div className="grid gap-4">
            {['siteName', 'siteDescription', 'siteUrl', 'siteIcon', TITLE_TEMPLATE_SETTING_KEY].map((key) => {
              const setting = settings.find((item) => item.key === key)
              const currentValue = setting ? stringifyValue(setting.value) : ''
              const displayValue = !currentValue
                ? key === 'siteName'
                  ? 'SeanBlog'
                  : key === 'siteDescription'
                    ? 'Personal blog powered by SeanBlog Frame.'
                    : key === 'siteUrl'
                      ? 'http://localhost:3000'
                      : key === TITLE_TEMPLATE_SETTING_KEY
                        ? DEFAULT_TITLE_TEMPLATE
                        : ''
                : currentValue

              return (
                <div key={key} className="grid gap-1.5">
                  <label className="text-sm font-medium">{key}</label>
                  <input
                    name={key}
                    defaultValue={displayValue}
                    maxLength={key === TITLE_TEMPLATE_SETTING_KEY ? MAX_TITLE_TEMPLATE_LENGTH : undefined}
                    className="h-10 rounded-md border border-neutral-300 bg-white px-3 text-sm outline-none dark:border-neutral-700 dark:bg-neutral-900"
                  />
                  <p className="text-xs text-neutral-500">
                    {key === 'siteName' && '用于前台显示、SEO 标题和 RSS feed'}
                    {key === 'siteDescription' && '用于 SEO meta description 和 RSS feed'}
                    {key === 'siteUrl' && '用于 Sitemap、RSS 和文章绝对链接，生产环境务必正确配置'}
                    {key === 'siteIcon' && '站点图标（favicon）图片地址。填站内 /uploads/ 图片时会自动生成 48 / 96 / 192 三档正方形图标（等比缩放、透明补边、不裁剪），供浏览器标签、Apple 触摸图标与搜索引擎使用；填外链则原样使用。留空使用框架默认图标。'}
                    {key === TITLE_TEMPLATE_SETTING_KEY && `前台页面 <title> 模板，占位符 {title}（页面标题）、{category}（文章分类名）、{site}（站点名称）；为空的占位符会连同相邻分隔符一起移除。文章填写了 SEO 标题时不走此模板。留空恢复默认 ${DEFAULT_TITLE_TEMPLATE}`}
                  </p>
                </div>
              )
            })}
          </div>
        </form>
      </Card>

      <Card padding="lg">
        <form action={(formData) => {
          const next = Object.fromEntries(ANALYTICS_CONFIGS.map((item) => [item.key, formData.get(item.key) === 'on'])) as Record<string, boolean>
          const nextOperationLogRetentionDays = Math.min(MAX_OPERATION_LOG_RETENTION_DAYS, Math.max(1, Number(formData.get(OPERATION_LOG_RETENTION_SETTING_KEY) ?? DEFAULT_OPERATION_LOG_RETENTION_DAYS)))
          const nextIpinfoToken = String(formData.get('ipinfoToken') ?? '').trim()
          setAnalyticsSettings(next)
          setOperationLogRetentionDays(nextOperationLogRetentionDays)
          setIpinfoToken(nextIpinfoToken)
          saveAnalyticsSettings([
            ...ANALYTICS_CONFIGS.map((item) => ({ key: item.key, value: next[item.key] })),
            { key: OPERATION_LOG_RETENTION_SETTING_KEY, value: nextOperationLogRetentionDays },
            { key: 'ipinfoToken', value: nextIpinfoToken },
          ])
        }}>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="font-semibold">访问统计与隐私</h2>
              <p className="mt-1 text-sm text-neutral-500">默认只采集匿名访问事件和匿名访客标识。IP、UA、浏览器指纹、硬件信息、来源 URL 默认不收集，需单独开启。</p>
            </div>
            <button disabled={isPending} className="rounded-md bg-neutral-950 px-4 py-2 text-sm font-medium text-white disabled:opacity-50 dark:bg-neutral-100 dark:text-neutral-950">保存统计设置</button>
          </div>
          <div className="mt-5 grid gap-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="grid gap-1.5 rounded-md border border-neutral-200 p-4 text-sm dark:border-neutral-800">
                <span className="font-medium">操作日志保留天数</span>
                <span className="text-xs text-neutral-500">默认 365 天。超过该天数的操作日志会被定期清理脚本删除；运行 <code className="font-mono">npm run logs:prune</code> 手动清理。</span>
                <input name="operationLogRetentionDays" type="number" min="1" max={MAX_OPERATION_LOG_RETENTION_DAYS} value={operationLogRetentionDays} onChange={(event) => setOperationLogRetentionDays(Number(event.target.value))} className="mt-2 h-10 rounded-md border border-neutral-300 bg-white px-3 dark:border-neutral-700 dark:bg-neutral-900" />
              </label>
              <label className="grid gap-1.5 rounded-md border border-neutral-200 p-4 text-sm dark:border-neutral-800">
                <span className="font-medium">ipinfo.io 访问令牌（可选）</span>
                <span className="text-xs text-neutral-500">地区按访问 IP 通过 https://api.ipinfo.io/lite/ 查询。留空则不调用接口，地区留空。在 https://ipinfo.io 注册免费账号获取 token。</span>
                <input name="ipinfoToken" type="password" value={ipinfoToken} onChange={(event) => setIpinfoToken(event.target.value)} autoComplete="off" className="mt-2 h-10 rounded-md border border-neutral-300 bg-white px-3 font-mono text-sm dark:border-neutral-700 dark:bg-neutral-900" />
              </label>
            </div>
            <div className="flex flex-wrap gap-2">
              {ANALYTICS_CONFIGS.map((item) => (
                <label key={item.key} className={`cursor-pointer rounded-full border px-4 py-2 text-sm font-medium transition-all duration-200 ${
                  analyticsSettings[item.key]
                    ? 'border-neutral-900 bg-neutral-900 text-white dark:border-neutral-100 dark:bg-neutral-100 dark:text-neutral-950'
                    : 'border-neutral-300 text-neutral-600 hover:border-neutral-400 dark:border-neutral-700 dark:text-neutral-400 dark:hover:border-neutral-600'
                }`}>
                  <input
                    name={item.key}
                    type="checkbox"
                    checked={analyticsSettings[item.key]}
                    onChange={(event) => setAnalyticsSettings((previous) => ({ ...previous, [item.key]: event.target.checked }))}
                    className="sr-only"
                  />
                  {item.label}
                </label>
              ))}
            </div>
            <div className="space-y-2">
              {ANALYTICS_CONFIGS.map((item) => (
                <div key={item.key} className="flex items-start gap-2 text-xs text-neutral-500">
                  <span className={`mt-0.5 h-1.5 w-1.5 shrink-0 rounded-full ${analyticsSettings[item.key] ? 'bg-neutral-900 dark:bg-neutral-100' : 'bg-neutral-300 dark:bg-neutral-700'}`} />
                  <span><span className="font-medium text-neutral-700 dark:text-neutral-300">{item.label}</span>：{item.detail}</span>
                </div>
              ))}
            </div>
          </div>
        </form>
      </Card>


      <Card padding="lg">
        <form action={(formData) => {
          saveMany([
            { key: 'publicFooterText', value: String(formData.get('publicFooterText') ?? '') },
            { key: 'publicFooterShowRss', value: formData.get('publicFooterShowRss') === 'on' },
          ], '页脚已保存。')
        }}>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="font-semibold">页脚</h2>
              <p className="mt-1 text-sm text-neutral-500">支持 HTML，将直接渲染到前台页脚区域。</p>
            </div>
            <button type="submit" disabled={isPending} className="rounded-md bg-neutral-950 px-4 py-2 text-sm font-medium text-white disabled:opacity-50 dark:bg-neutral-100 dark:text-neutral-950">保存</button>
          </div>
          <div className="mt-5 grid gap-4">
            <label className="grid gap-1.5 text-sm">页脚内容（HTML）<textarea name="publicFooterText" defaultValue={stringifyValue(settings.find((s) => s.key === 'publicFooterText')?.value) ?? ''} rows={4} placeholder='<p>© 2024 SeanBlog. All rights reserved.</p>' className="rounded-md border border-neutral-300 bg-white p-3 font-mono text-xs outline-none dark:border-neutral-700 dark:bg-neutral-900" /></label>
            <label className="inline-flex items-center gap-3 text-sm font-medium">
              <Switch name="publicFooterShowRss" checked={showFooterRss} onChange={setShowFooterRss} label="显示 RSS 入口" />
              显示 RSS 入口
            </label>
          </div>
        </form>
      </Card>

      <Card padding="lg">
        <form action={(formData) => saveRedirectRules(String(formData.get('redirectRules') ?? ''))}>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="font-semibold">URL 跳转（301）</h2>
              <p className="mt-1 text-sm text-neutral-500">为旧地址配置永久跳转，常用于迁移后保留搜索引擎收录的外链。请求进入路由前即匹配，仅对 GET / HEAD 生效。</p>
            </div>
            <button type="submit" disabled={isPending} className="rounded-md bg-neutral-950 px-4 py-2 text-sm font-medium text-white disabled:opacity-50 dark:bg-neutral-100 dark:text-neutral-950">保存跳转规则</button>
          </div>
          <div className="mt-5 grid gap-4">
            <label className="grid gap-1.5 text-sm">
              跳转规则（JSON 数组）
              <textarea
                name="redirectRules"
                defaultValue={stringifyValue(settings.find((s) => s.key === REDIRECT_RULES_SETTING_KEY)?.value) ?? ''}
                rows={10}
                placeholder={REDIRECT_RULES_PLACEHOLDER}
                spellCheck={false}
                className="rounded-md border border-neutral-300 bg-white p-3 font-mono text-xs leading-5 outline-none focus:border-blue-600 dark:border-neutral-700 dark:bg-neutral-900 dark:focus:border-blue-400"
              />
            </label>
            <div className="text-xs leading-5 text-neutral-500">
              <p>每条规则：<code className="font-mono">from</code> 旧路径（以 / 开头，不含域名和 ?；忽略末尾斜杠和百分号编码，中文可直接填写；可用单独占一段的 <code className="font-mono">*</code> 通配）；<code className="font-mono">to</code> 新地址（站内路径或完整 http(s) 地址，通配规则里用 <code className="font-mono">$1</code>、<code className="font-mono">$2</code> 引用捕获的段，原始 query 会自动透传）；<code className="font-mono">enabled</code> 可选，默认 true；<code className="font-mono">note</code> 可选备注。精确匹配优先于通配符规则。</p>
              <p className="mt-1">同一旧路径只能出现一次；<code className="font-mono">/admin</code>、<code className="font-mono">/api</code>、<code className="font-mono">/uploads</code> 下的路径不能作为旧路径。保存后最多约 30 秒生效。</p>
            </div>
            {redirectRulesError && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{redirectRulesError}</p>}
          </div>
        </form>
      </Card>

    </div>
  )
}
