/**
 * 搜索引擎收录推送：
 * - IndexNow（Bing / Yandex / Naver / Seznam / Yep 共享）：POST JSON 到 api.indexnow.org，
 *   需在站点提供 key 文件（/indexnow/<key>.txt，见 app/indexnow/[key]/route.ts）。
 * - 百度普通收录 API：POST 纯文本 URL 列表到 data.zz.baidu.com，配额很小（约 10 条/天），
 *   只推送新发布 / 更新的文章，返回 { remain, success }。
 * 两者均为“尽力而为”：失败只记录日志，不影响文章保存。
 */

/** 本文件为 client-safe 的设置定义与纯函数；实际推送在 lib/services/search-engine-push-service.ts。 */

export const INDEXNOW_ENABLED_KEY = 'indexNowEnabled'
export const INDEXNOW_KEY_SETTING = 'indexNowKey'
export const BAIDU_PUSH_ENABLED_KEY = 'baiduPushEnabled'
export const BAIDU_PUSH_TOKEN_KEY = 'baiduPushToken'
/** 百度推送渠道：normal = 普通收录，rapid = 快速抓取（需权益；接口同为 data.zz.baidu.com/urls，附加 type=daily）。 */
export const BAIDU_CHANNEL_KEY = 'baiduPushChannel'
export type BaiduPushChannel = 'normal' | 'rapid'
export const BAIDU_MANUAL_PUSH_DEFAULT = 10

export const INDEXNOW_KEY_PATTERN = /^[a-f0-9]{32}$/
export const BAIDU_TOKEN_PATTERN = /^[A-Za-z0-9]{8,64}$/
const INDEXNOW_ENDPOINT = 'https://api.indexnow.org/indexnow'
const BAIDU_ENDPOINT = 'http://data.zz.baidu.com/urls'
const PUSH_TIMEOUT_MS = 10_000

export type PushEngine = 'indexnow' | 'baidu'
export type PushResult = { engine: PushEngine; ok: boolean; status: number | null; submitted: number; detail: string }

export type SearchEnginePushSettings = {
  indexNowEnabled: boolean
  indexNowKey: string
  baiduPushEnabled: boolean
  baiduPushToken: string
  baiduChannel: BaiduPushChannel
}

export function readSearchEnginePushSettings(settings: Record<string, unknown>): SearchEnginePushSettings {
  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
  return {
    indexNowEnabled: settings[INDEXNOW_ENABLED_KEY] === true && INDEXNOW_KEY_PATTERN.test(str(settings[INDEXNOW_KEY_SETTING])),
    indexNowKey: str(settings[INDEXNOW_KEY_SETTING]),
    baiduPushEnabled: settings[BAIDU_PUSH_ENABLED_KEY] === true && BAIDU_TOKEN_PATTERN.test(str(settings[BAIDU_PUSH_TOKEN_KEY])),
    baiduPushToken: str(settings[BAIDU_PUSH_TOKEN_KEY]),
    baiduChannel: settings[BAIDU_CHANNEL_KEY] === 'rapid' ? 'rapid' : 'normal',
  }
}

export function generateIndexNowKey() {
  return Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join('')
}

export function articleUrls(slugs: string[], siteUrl: string) {
  return slugs.map((slug) => `${siteUrl}/articles/${encodeURIComponent(slug)}`)
}
