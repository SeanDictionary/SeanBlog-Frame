import { NextResponse } from 'next/server'

import { auth } from '@/lib/auth'

export default auth(async (request) => {
  const { pathname, search } = request.nextUrl

  // 后台路径：要求登录，并统一打上 noindex。
  if (pathname === '/admin' || pathname.startsWith('/admin/')) {
    if (!request.auth?.user?.id) {
      const loginUrl = new URL('/login', request.url)
      loginUrl.searchParams.set('callbackUrl', `${pathname}${search}`)
      return NextResponse.redirect(loginUrl)
    }

    const response = NextResponse.next()
    response.headers.set('X-Robots-Tag', 'noindex, nofollow')
    return response
  }

  return NextResponse.next()
})

export const config = {
  matcher: ['/admin/:path*'],
}
