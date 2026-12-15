import { NextResponse } from 'next/server'

import { auth } from '@/lib/auth'
import { resolveRedirect } from '@/lib/redirect-rules'
import { getRedirectRules } from '@/lib/services/redirect-service'

export default auth(async (request) => {
  const { pathname, search } = request.nextUrl

  // 维护模式：启动脚本在数据库迁移失败时设置该标记，此时所有请求返回 503，
  // 避免用不可信的数据库结构对外服务；/api/health 仍由应用返回 migration-failed。
  if (process.env.SB_MIGRATION_FAILED && pathname !== '/api/health') {
    return new Response(
      '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><title>SeanBlog · 维护中</title></head><body style="font-family:system-ui;padding:3rem;max-width:40rem;margin:auto"><h1>站点正在维护</h1><p>数据库迁移失败，服务暂时不可用。请管理员查看 <code>docker compose logs app</code>，或执行 <code>ROLLBACK=1 bash install.sh</code> 回退到上一版本。</p></body></html>',
      { status: 503, headers: { 'content-type': 'text/html; charset=utf-8', 'retry-after': '300', 'cache-control': 'no-store' } },
    )
  }

  // 后台路径：要求登录，并统一打上 noindex。
  if (pathname === '/admin' || pathname.startsWith('/admin/')) {
    if (!request.auth?.user?.id) {
      const loginUrl = new URL('/login', request.url)
      const callbackUrl = `${pathname}${search}`
      loginUrl.searchParams.set('callbackUrl', callbackUrl)
      return NextResponse.redirect(loginUrl)
    }

    const response = NextResponse.next()
    response.headers.set('X-Robots-Tag', 'noindex, nofollow')
    return response
  }

  // 其余路径：命中 301 跳转规则（设置页 redirectRules）时直接跳转。
  // 仅处理 GET / HEAD，避免 POST 等请求被 301 改写成 GET 后转发。
  if (request.method === 'GET' || request.method === 'HEAD') {
    const rules = await getRedirectRules()
    const target = resolveRedirect(rules, pathname, search)
    if (target) {
      return NextResponse.redirect(new URL(target, request.url), 301)
    }
  }

  return NextResponse.next()
})

export const config = {
  // 后台全部路径 + 除 admin / api / uploads / 框架内部资源外的所有路径。
  matcher: ['/admin/:path*', '/((?!admin|api|uploads|_next).*)'],
}
