import { publicErrorResponse, renderThemePage } from '@/lib/theme/render-service'
import { buildPostCtx } from '@/lib/theme/template-context'

export const revalidate = 300

export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  try {
    const ctx = await buildPostCtx(slug)
    const html = await renderThemePage({ pageKey: 'post', ctx })
    return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } })
  } catch (error) {
    return publicErrorResponse(error)
  }
}
