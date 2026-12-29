import { tooManyRequests } from '@/lib/api/errors'
import { handleApiError, json, parseJson } from '@/lib/api/response'
import { checkAnalyticsRateLimit, extractIp, getClientRateLimitIdentifier } from '@/lib/api/rate-limit'
import { recordVisitLeave } from '@/lib/services/analytics-service'
import { recordOperationLog } from '@/lib/services/operation-log-service'
import { analyticsLeaveSchema } from '@/lib/validations/cms'

/** 访客离开页面时补报停留时长（由统计脚本在 pagehide 时用 keepalive 请求发送）。 */
export async function POST(request: Request) {
  try {
    const body = await parseJson(request)
    const input = analyticsLeaveSchema.parse(body)

    const identifier = getClientRateLimitIdentifier(request, input.visitorId)
    if (!checkAnalyticsRateLimit(identifier)) {
      throw tooManyRequests('Too many analytics events.')
    }

    try {
      const result = await recordVisitLeave(input, {
        ipAddress: extractIp(request),
        userAgent: request.headers.get('user-agent'),
        siteHost: request.headers.get('host'),
      })
      return json(result)
    } catch (error) {
      await recordOperationLog({
        actor: { type: 'visitor' },
        module: 'analytics',
        action: 'track-event',
        targetType: 'analytics-event',
        summary: '记录访问离开事件失败',
        result: 'FAILURE',
        error,
        metadata: { path: input.path },
      })
      throw error
    }
  } catch (error) {
    return handleApiError(error)
  }
}
