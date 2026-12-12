/**
 * 主题更新：按 theme.yaml 的 updateUrl 拉取更新清单、比对版本、下载并校验安装包。
 * 实际安装复用 installThemePackageFromZip（保留个性化设置、清模板缓存）。
 */

import { createHash } from 'node:crypto'

import { badRequest } from '@/lib/api/errors'
import { compareSemver } from '@/lib/theme'

export const MAX_THEME_PACKAGE_BYTES = 20 * 1024 * 1024
const MANIFEST_CACHE_TTL_MS = 10 * 60 * 1000
const FETCH_TIMEOUT_MS = 10_000

export type ThemeUpdateManifest = {
  slug: string
  version: string
  zip: string
  sha256: string
  changelog?: string
  publishedAt?: string
}

export type ThemeUpdateCheck = {
  current: string
  latest: string | null
  hasUpdate: boolean
  changelog?: string
  checkedAt: string
  error?: string
}

const manifestCache = new Map<string, { value: ThemeUpdateManifest | null; expiresAt: number }>()

function assertHttpsUrl(value: unknown, label: string) {
  if (typeof value !== 'string' || !value.trim()) throw badRequest(`Theme update manifest ${label} is missing.`, 'INVALID_UPDATE_MANIFEST')
  let url: URL
  try { url = new URL(value) } catch { throw badRequest(`Theme update manifest ${label} is not a valid URL.`, 'INVALID_UPDATE_MANIFEST') }
  if (url.protocol !== 'https:') throw badRequest(`Theme update manifest ${label} must use https.`, 'INVALID_UPDATE_MANIFEST')
  return url.toString()
}

function parseManifest(raw: unknown): ThemeUpdateManifest {
  if (!raw || typeof raw !== 'object') throw badRequest('Theme update manifest is invalid.', 'INVALID_UPDATE_MANIFEST')
  const m = raw as Record<string, unknown>
  return {
    slug: typeof m.slug === 'string' ? m.slug : '',
    version: typeof m.version === 'string' ? m.version : '',
    zip: assertHttpsUrl(m.zip, 'zip'),
    sha256: typeof m.sha256 === 'string' && /^[0-9a-f]{64}$/i.test(m.sha256) ? m.sha256.toLowerCase() : (() => { throw badRequest('Theme update manifest sha256 is invalid.', 'INVALID_UPDATE_MANIFEST') })(),
    changelog: typeof m.changelog === 'string' ? m.changelog : undefined,
    publishedAt: typeof m.publishedAt === 'string' ? m.publishedAt : undefined,
  }
}

async function fetchWithTimeout(url: string, accept: string): Promise<Response> {
  return fetch(url, { headers: { accept, 'user-agent': 'SeanBlog-Frame-ThemeUpdater' }, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS), cache: 'no-store' })
}

/** 拉取更新清单。useCache=false 时强制刷新（执行更新前使用）。失败返回 null。 */
export async function fetchThemeUpdateManifest(updateUrl: string, options: { useCache?: boolean } = {}): Promise<ThemeUpdateManifest | null> {
  const now = Date.now()
  if (options.useCache !== false) {
    const cached = manifestCache.get(updateUrl)
    if (cached && cached.expiresAt > now) return cached.value
  }

  let value: ThemeUpdateManifest | null = null
  try {
    const response = await fetchWithTimeout(updateUrl, 'application/json')
    if (response.ok) value = parseManifest(await response.json())
  } catch {
    value = null
  }
  manifestCache.set(updateUrl, { value, expiresAt: now + MANIFEST_CACHE_TTL_MS })
  return value
}

export async function checkThemeUpdate(input: { currentVersion: string; updateUrl: string }): Promise<ThemeUpdateCheck> {
  const checkedAt = new Date().toISOString()
  const manifest = await fetchThemeUpdateManifest(input.updateUrl)
  if (!manifest) return { current: input.currentVersion, latest: null, hasUpdate: false, checkedAt, error: '无法获取更新信息，请稍后重试。' }
  return {
    current: input.currentVersion,
    latest: manifest.version,
    hasUpdate: compareSemver(manifest.version, input.currentVersion) > 0,
    changelog: manifest.changelog,
    checkedAt,
  }
}

/** 下载更新包并校验：大小上限、sha256、包内 slug 与清单一致。 */
export async function downloadThemeUpdate(manifest: ThemeUpdateManifest, expectedSlug: string): Promise<{ file: File; bytes: number }> {
  if (manifest.slug !== expectedSlug) throw badRequest('Update manifest slug does not match this theme.', 'UPDATE_SLUG_MISMATCH')

  let response: Response
  try {
    response = await fetchWithTimeout(manifest.zip, 'application/zip')
  } catch {
    throw badRequest('Failed to download the theme package.', 'UPDATE_DOWNLOAD_FAILED')
  }
  if (!response.ok) throw badRequest('Failed to download the theme package.', 'UPDATE_DOWNLOAD_FAILED')

  const bytes = Buffer.from(await response.arrayBuffer())
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_THEME_PACKAGE_BYTES) {
    throw badRequest('Theme package is empty or exceeds the size limit.', 'UPDATE_PACKAGE_INVALID')
  }
  const digest = createHash('sha256').update(bytes).digest('hex')
  if (digest !== manifest.sha256) throw badRequest('Theme package checksum mismatch.', 'UPDATE_CHECKSUM_MISMATCH')

  const file = new File([bytes], `${manifest.slug}-${manifest.version}.zip`, { type: 'application/zip' })
  return { file, bytes: bytes.byteLength }
}
