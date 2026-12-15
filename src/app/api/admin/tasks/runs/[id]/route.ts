import { handleApiError, json } from '@/lib/api/response'
import { requireAdmin } from '@/lib/auth.utils'
import { getRun } from '@/lib/maintenance/service'

/** 单次运行的完整记录（含逐条日志）。 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireAdmin()
    const { id } = await params
    return json({ run: await getRun(id) })
  } catch (error) {
    return handleApiError(error)
  }
}
