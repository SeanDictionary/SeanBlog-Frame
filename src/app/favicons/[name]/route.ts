import { readFile } from 'node:fs/promises'

import { NextResponse } from 'next/server'

import { contentTypeForFavicon, faviconFilePath, type FaviconFile } from '@/lib/favicon'

/**
 * 提供由 siteIcon 派生的图标文件（storage/favicons/，固定文件名、覆盖写入）。
 * URL 带 ?v=<版本>（见 src/lib/favicon.ts），因此可以长期强缓存。
 * 根路径 /favicon.ico 始终由 public/ 的默认图标提供，这里是 <link> 指向的派生版本。
 */
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const CACHE_CONTROL = 'public, max-age=31536000, immutable'

type RouteContext = { params: Promise<{ name: string }> }

export async function GET(_request: Request, context: RouteContext) {
  const { name } = await context.params
  const absPath = faviconFilePath(name)
  if (!absPath) return new NextResponse('Not Found', { status: 404, headers: { 'Content-Type': 'text/plain' } })

  let bytes: Buffer
  try {
    bytes = await readFile(absPath)
  } catch {
    return new NextResponse('Not Found', { status: 404, headers: { 'Content-Type': 'text/plain' } })
  }

  return new NextResponse(new Uint8Array(bytes), {
    headers: {
      'Content-Type': contentTypeForFavicon(name as FaviconFile),
      'Cache-Control': CACHE_CONTROL,
      'Content-Length': String(bytes.length),
    },
  })
}
