/**
 * 站点图标（favicon）派生：后台保存 `siteIcon` 时，用 sharp 把站内上传的图片
 * 等比缩放并居中放到正方形透明画布上（不裁剪），生成三档图标写入
 * `storage/favicons/`，文件名固定、新图直接覆盖旧图；缓存刷新靠
 * `?v=<源文件版本>`（源文件大小 + 修改时间，记录在站点设置 `faviconVersion`）。
 *
 * - `siteIcon` 为空：前台输出 `public/` 下的默认图标三件套
 * - `siteIcon` 是站内 `/uploads/...` 图片：输出派生图标
 * - `siteIcon` 是外链或派生失败：原样输出单个 <link rel="icon">（与旧行为一致）
 *
 * 派生文件由 `src/app/favicons/[name]/route.ts` 提供；`/favicon.ico` 根路径始终
 * 是 `public/` 的默认图标，供不解析 <link> 的爬虫兜底。
 */

import { mkdir, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'

import sharp from 'sharp'

import { UPLOADS_DIR, resolveUploadPathFromUrl } from '@/lib/media/storage'

export const FAVICON_VERSION_SETTING_KEY = 'faviconVersion'
export const SITE_ICON_SETTING_KEY = 'siteIcon'

/** 派生图标目录：与 uploads 同级，避免被 /uploads 路由以 immutable 缓存对外服务。 */
export const FAVICON_DIR = path.join(UPLOADS_DIR, '..', 'favicons')

const FAVICON_SIZES = [96, 192] as const
const ICO_SIZE = 48
const TRANSPARENT = { r: 0, g: 0, b: 0, alpha: 0 }

/** 允许通过路由读取的文件名白名单（固定文件名，覆盖写入）。 */
export const FAVICON_FILES = {
  ico: 'favicon.ico',
  png96: 'favicon-96x96.png',
  png192: 'favicon-192x192.png',
} as const

export type FaviconFile = (typeof FAVICON_FILES)[keyof typeof FAVICON_FILES]

/** 默认图标（public/ 静态文件）的 <link> 组。 */
export const DEFAULT_FAVICON_LINKS = [
  { rel: 'icon', href: '/favicon.ico', sizes: '48x48', type: null },
  { rel: 'icon', href: '/favicon-96x96.png', sizes: '96x96', type: 'image/png' },
  { rel: 'apple-touch-icon', href: '/favicon-192x192.png', sizes: null, type: null },
] as const

function isFaviconFile(name: string): name is FaviconFile {
  return Object.values(FAVICON_FILES).includes(name as FaviconFile)
}

export function contentTypeForFavicon(name: FaviconFile) {
  return name.endsWith('.ico') ? 'image/x-icon' : 'image/png'
}

export function faviconFilePath(name: string): string | null {
  if (!isFaviconFile(name)) return null
  return path.join(FAVICON_DIR, name)
}

/** 等比缩放到 size×size 画布，不裁剪，空余部分透明。 */
async function renderSquarePng(source: string, size: number): Promise<Buffer> {
  return sharp(source)
    .resize(size, size, { fit: 'contain', background: TRANSPARENT })
    .png()
    .toBuffer()
}

/**
 * 把单张 PNG 包进 ICO 容器（Windows Vista 起支持 ICO 内嵌 PNG）。
 * 结构：6 字节 ICONDIR + 16 字节 ICONDIRENTRY + PNG 数据。
 */
export function wrapPngInIco(png: Buffer, size: number): Buffer {
  const header = Buffer.alloc(22)
  header.writeUInt16LE(0, 0) // reserved
  header.writeUInt16LE(1, 2) // type: icon
  header.writeUInt16LE(1, 4) // count
  header.writeUInt8(size >= 256 ? 0 : size, 6) // width
  header.writeUInt8(size >= 256 ? 0 : size, 7) // height
  header.writeUInt8(0, 8) // palette
  header.writeUInt8(0, 9) // reserved
  header.writeUInt16LE(1, 10) // planes
  header.writeUInt16LE(32, 12) // bit depth
  header.writeUInt32LE(png.length, 14) // bytes
  header.writeUInt32LE(22, 18) // offset
  return Buffer.concat([header, png])
}

/**
 * 由 siteIcon 生成三档图标。仅处理站内 /uploads/ 图片；其它情况返回 null。
 * 成功后返回版本号，调用方负责写入 `faviconVersion` 设置。
 * 任一步失败都抛错，不改动已有派生文件以外的状态。
 */
export async function generateFaviconVariants(iconUrl: unknown): Promise<{ version: string } | null> {
  if (typeof iconUrl !== 'string' || !iconUrl.trim()) return null
  const source = resolveUploadPathFromUrl(iconUrl.trim())
  if (!source) return null

  const info = await stat(source)
  await mkdir(FAVICON_DIR, { recursive: true })

  const png48 = await renderSquarePng(source, ICO_SIZE)
  await Promise.all([
    writeFile(path.join(FAVICON_DIR, FAVICON_FILES.ico), wrapPngInIco(png48, ICO_SIZE)),
    ...FAVICON_SIZES.map(async (size) => {
      const png = await renderSquarePng(source, size)
      const name = size === 96 ? FAVICON_FILES.png96 : FAVICON_FILES.png192
      await writeFile(path.join(FAVICON_DIR, name), png)
    }),
  ])

  return { version: `${info.size}-${Math.round(info.mtimeMs)}` }
}

type FaviconLink = { rel: string; href: string; sizes: string | null; type: string | null }

function esc(s: string) {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string))
}

function toLinkTag(link: FaviconLink) {
  const attrs = [`rel="${link.rel}"`, `href="${esc(link.href)}"`]
  if (link.type) attrs.push(`type="${link.type}"`)
  if (link.sizes) attrs.push(`sizes="${link.sizes}"`)
  return `<link ${attrs.join(' ')}>`
}

/**
 * 生成前台 <head> 的图标标签组。
 * 派生图标 URL 带 ?v=版本，源图更换后版本变化，浏览器与搜索引擎缓存随之刷新。
 */
export function buildFaviconLinks(icon: unknown, version: unknown): string {
  const iconUrl = typeof icon === 'string' && icon.trim() ? icon.trim() : ''

  if (!iconUrl) {
    return DEFAULT_FAVICON_LINKS.map((link) => toLinkTag(link)).join('\n')
  }

  if (typeof version === 'string' && version.trim()) {
    const v = encodeURIComponent(version.trim())
    const links: FaviconLink[] = [
      { rel: 'icon', href: `/favicons/${FAVICON_FILES.ico}?v=${v}`, sizes: '48x48', type: 'image/x-icon' },
      { rel: 'icon', href: `/favicons/${FAVICON_FILES.png96}?v=${v}`, sizes: '96x96', type: 'image/png' },
      { rel: 'apple-touch-icon', href: `/favicons/${FAVICON_FILES.png192}?v=${v}`, sizes: null, type: null },
    ]
    return links.map(toLinkTag).join('\n')
  }

  // 外链或尚未派生成功：保持旧行为
  return toLinkTag({ rel: 'icon', href: iconUrl, sizes: null, type: null })
}
