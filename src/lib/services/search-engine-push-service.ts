/**
 * 搜索引擎收录推送的服务端实现（IndexNow / 百度），带操作日志。设置定义见 lib/search-engine-push.ts。
 */

import { recordOperationLog } from '@/lib/services/operation-log-service'
import { getSiteUrl, listSettings } from '@/lib/services/setting-service'
import { type BaiduPushChannel, type PushEngine, type PushResult, readSearchEnginePushSettings } from '@/lib/search-engine-push'

const INDEXNOW_ENDPOINT = 'https://api.indexnow.org/indexnow'
const BAIDU_ENDPOINT = 'http://data.zz.baidu.com/urls'
const PUSH_TIMEOUT_MS = 10_000

async function postWithTimeout(url: string, init: RequestInit) {
  return fetch(url, { ...init, signal: AbortSignal.timeout(PUSH_TIMEOUT_MS), cache: 'no-store' })
}

export async function pushIndexNow(urls: string[], config: { key: string; siteUrl: string }): Promise<PushResult> {
  const host = new URL(config.siteUrl).host
  // key 文件按 IndexNow 默认位置托管在站点根目录 /<key>.txt，无需传 keyLocation
  // （实测部分搜索引擎对非根目录 keyLocation 校验返回 422）。
  try {
    const response = await postWithTimeout(INDEXNOW_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ host, key: config.key, urlList: urls }),
    })
    // 200 / 202 均为已接收；202 表示 key 尚待验证
    const ok = response.status === 200 || response.status === 202
    // 失败时把接口返回的 errorCode / message 原文记入日志，便于排查
    let reason = ''
    if (!ok) {
      try {
        const data = (await response.json()) as { errorCode?: string; message?: string }
        reason = [data.errorCode, data.message].filter(Boolean).join('：')
      } catch {
        reason = (await response.text().catch(() => '')).slice(0, 200)
      }
    }
    return { engine: 'indexnow', ok, status: response.status, submitted: urls.length, detail: ok ? (response.status === 202 ? '已接收，key 待验证' : '已接收') : `HTTP ${response.status}${reason ? ` ${reason}` : ''}` }
  } catch (error) {
    return { engine: 'indexnow', ok: false, status: null, submitted: urls.length, detail: error instanceof Error ? error.message : '请求失败' }
  }
}

export async function pushBaidu(urls: string[], config: { token: string; siteUrl: string; channel: BaiduPushChannel }): Promise<PushResult> {
  const site = new URL(config.siteUrl).host
  const type = config.channel === 'rapid' ? '&type=daily' : ''
  try {
    const response = await postWithTimeout(`${BAIDU_ENDPOINT}?site=${encodeURIComponent(site)}&token=${encodeURIComponent(config.token)}${type}`, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      body: urls.join('\n'),
    })
    const text = await response.text()
    if (!response.ok) return { engine: 'baidu', ok: false, status: response.status, submitted: urls.length, detail: `HTTP ${response.status} ${text.slice(0, 80)}` }
    // 成功：{ success: n, remain: n, not_valid? }；配额不足等：{ error: 400/401/..., message }
    const data = JSON.parse(text) as { success?: number; remain?: number; error?: number; message?: string; not_valid?: unknown[] }
    if (typeof data.error === 'number') return { engine: 'baidu', ok: false, status: response.status, submitted: 0, detail: `${data.error} ${data.message ?? ''}`.trim() }
    return { engine: 'baidu', ok: true, status: response.status, submitted: data.success ?? urls.length, detail: `成功 ${data.success ?? urls.length}，剩余配额 ${data.remain ?? '?'}` }
  } catch (error) {
    return { engine: 'baidu', ok: false, status: null, submitted: urls.length, detail: error instanceof Error ? error.message : '请求失败' }
  }
}

/** 按设置向已启用的引擎推送 URL，并写入操作日志。不抛错。 */
export async function notifySearchEngines(input: { urls: string[]; reason: string; engines?: PushEngine[] }): Promise<PushResult[]> {
  const urls = [...new Set(input.urls.map((u) => u.trim()).filter(Boolean))]
  if (urls.length === 0) return []

  // 直接读库而非缓存：推送通常紧随设置保存 / 文章保存，需拿到最新值
  const config = readSearchEnginePushSettings(Object.fromEntries((await listSettings().catch(() => [])).map((s) => [s.key, s.value])))
  const siteUrl = await getSiteUrl()
  const engines = input.engines ?? (['indexnow', 'baidu'] as PushEngine[])
  const results: PushResult[] = []

  for (const engine of engines) {
    let result: PushResult
    if (engine === 'indexnow') {
      if (!config.indexNowEnabled) continue
      result = await pushIndexNow(urls, { key: config.indexNowKey, siteUrl })
    } else {
      if (!config.baiduPushEnabled) continue
      result = await pushBaidu(urls, { token: config.baiduPushToken, siteUrl, channel: config.baiduChannel })
    }
    results.push(result)
    await recordOperationLog({
      actor: { type: 'system' },
      module: 'seo',
      action: 'search-engine-push',
      targetType: 'search-engine',
      targetId: engine,
      summary: `推送 ${urls.length} 个 URL 到 ${engine === 'indexnow' ? 'IndexNow（Bing 等）' : config.baiduChannel === 'rapid' ? '百度快速抓取' : '百度普通收录'}：${result.detail}`,
      result: result.ok ? 'SUCCESS' : 'FAILURE',
      error: result.ok ? undefined : new Error(result.detail),
      metadata: { engine, reason: input.reason, urls, status: result.status },
    })
  }

  return results
}

