import { NextResponse } from 'next/server'

import { auth } from '@/lib/auth'
import { resolveRedirect } from '@/lib/redirect-rules'
import { getRedirectRules } from '@/lib/services/redirect-service'

export default auth(async (request) => {
  const { pathname, search } = request.nextUrl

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
