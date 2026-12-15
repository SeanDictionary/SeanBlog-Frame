import { NextResponse } from 'next/server'
import { ZodError } from 'zod'

import { recordPreflightFailure } from '@/lib/services/operation-log-service'

import { ApiError } from '@/lib/api/errors'
import { getDatabaseErrorCode, isDatabaseError } from '@/lib/database-errors'

export function json(data: unknown, init?: ResponseInit) {
  return NextResponse.json(data, init)
}

export function created(data: unknown) {
  return json(data, { status: 201 })
}

export function noContent() {
  return new NextResponse(null, { status: 204 })
}

export type ApiErrorContext = { request: Request; module: string; action: string; targetType?: string; targetId?: string | null }

/**
 * 统一错误响应。传入 context 时，把未进入业务逻辑的失败（参数校验、未登录、同源校验、
 * 限流等）写入操作日志；已由 recordOperation 记录过的错误不会重复记录。
 */
export async function handleApiError(error: unknown, context?: ApiErrorContext) {
  if (context) await recordPreflightFailure(error, context)
  if (error instanceof ApiError) {
    return json(
      {
        error: {
          code: error.code,
          message: error.message,
        },
      },
      { status: error.status },
    )
  }

  if (error instanceof ZodError) {
    return json(
      {
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Request validation failed.',
          issues: error.issues,
        },
      },
      { status: 400 },
    )
  }

  if (isDatabaseError(error)) {
    console.error(error)

    return json(
      {
        error: {
          code: getDatabaseErrorCode(error),
          message: 'Database is unavailable. Check the PostgreSQL container and DATABASE_URL.',
        },
      },
      { status: 503 },
    )
  }

  console.error(error)

  return json(
    {
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Internal server error.',
      },
    },
    { status: 500 },
  )
}

export async function parseJson(request: Request) {
  try {
    return await request.json()
  } catch {
    throw new ApiError('Request body must be valid JSON.', 400, 'INVALID_JSON')
  }
}
