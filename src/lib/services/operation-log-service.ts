import type { OperationActorType, Prisma } from '@prisma/client'

import { ApiError } from '@/lib/api/errors'
import { ZodError } from 'zod'
import { extractIp } from '@/lib/api/rate-limit'
import { isDatabaseError, getDatabaseErrorCode } from '@/lib/database-errors'
import { getPrisma } from '@/lib/prisma'
import { pageMeta, paginate } from '@/lib/services/shared'
import type { OperationLogQuery } from '@/lib/validations/cms'

type OperationActor = {
  id?: string | null
  name?: string | null
  type?: OperationActorType
}

type OperationMetadata = Prisma.InputJsonObject

type RequestDetailsPolicy = 'admin' | 'security' | 'none'

type OperationLogInput = {
  actor?: OperationActor | null
  module: string
  action: string
  targetType?: string | null
  targetId?: string | null
  summary: string
  result?: 'SUCCESS' | 'FAILURE'
  error?: unknown
  /** 显式错误码；缺省时从 error 解析 */
  errorCode?: string | null
  metadata?: OperationMetadata | null
  request?: Request
  requestDetails?: RequestDetailsPolicy
}

type LoggedOperationInput<T> = Omit<OperationLogInput, 'summary' | 'targetId' | 'metadata' | 'result' | 'error'> & {
  summary: string | ((result: T) => string)
  targetId?: string | null | ((result: T) => string | null)
  metadata?: OperationMetadata | null | ((result: T) => OperationMetadata | null)
  failureSummary?: string
  failureMetadata?: OperationMetadata | null
}

function resolveOperationValue<T, V>(value: V | ((result: T) => V) | undefined, result: T) {
  return typeof value === 'function' ? (value as (result: T) => V)(result) : value
}

export function adminLogActor(session: { user?: { id?: string | null; name?: string | null } } | null): OperationActor {
  return {
    id: session?.user?.id ?? null,
    name: session?.user?.name ?? null,
    type: 'admin',
  }
}

function shouldRecordRequestDetails(policy: RequestDetailsPolicy | undefined) {
  return policy === 'admin' || policy === 'security'
}

const MAX_ERROR_MESSAGE_LENGTH = 2000
const MAX_METADATA_BYTES = 8192
const MAX_METADATA_ARRAY_ITEMS = 100

const sensitiveMetadataKeys = new Set([
  'password',
  'secret',
  'accesskey',
  'accesstoken',
  'refreshtoken',
  'authorization',
  'cookie',
  'email',
  'useragent',
  'ip',
  'ipaddress',
  'content',
  'body',
  'token',
])

// 用子串匹配而非精确匹配，覆盖 camelCase / 拼接键名（如 adminToken、userPassword、apiKey）
const sensitiveMetadataSubstrings = [
  'password',
  'secret',
  'token',
  'authorization',
  'cookie',
  'apikey',
  'accesskey',
  'refreshtoken',
  'credential',
  'privatekey',
  'email',
]

function isSensitiveKey(key: string) {
  const lowered = key.toLowerCase()
  if (sensitiveMetadataKeys.has(lowered)) return true
  return sensitiveMetadataSubstrings.some((substr) => lowered.includes(substr))
}

function clampArray<T>(array: T[]) {
  return array.length > MAX_METADATA_ARRAY_ITEMS ? { truncated: true as const, items: array.slice(0, MAX_METADATA_ARRAY_ITEMS), total: array.length } : { truncated: false as const, items: array }
}

function sanitizeMetadataEntry(value: unknown): unknown {
  if (value === null || value === undefined) return null
  if (Array.isArray(value)) {
    const { truncated, items, total } = clampArray(value)
    const sanitized = items.map(sanitizeMetadataEntry)
    return truncated ? { __truncated: true, total, sample: sanitized } : sanitized
  }

  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
    const result: Record<string, unknown> = {}

    for (const [key, rawValue] of entries) {
      if (isSensitiveKey(key)) {
        result[key] = '[redacted]'
        continue
      }

      result[key] = sanitizeMetadataEntry(rawValue)
    }

    return result
  }

  if (typeof value === 'string' && value.length > 200) {
    return `${value.slice(0, 200)}…`
  }

  return value
}

function sanitizeMetadata(metadata: OperationMetadata | null | undefined) {
  if (!metadata) return null
  const sanitized = sanitizeMetadataEntry(metadata) as Prisma.InputJsonObject
  const serialized = JSON.stringify(sanitized)

  if (serialized.length <= MAX_METADATA_BYTES) return sanitized

  return { __truncated: true, keys: Object.keys(sanitized), bytes: serialized.length } as unknown as Prisma.InputJsonObject
}

function normalizeError(error: unknown) {
  if (!error) return { errorCode: null, errorMessage: null }

  if (error instanceof ApiError) {
    return { errorCode: error.code, errorMessage: truncate(error.message) }
  }

  if (isDatabaseError(error)) {
    return { errorCode: getDatabaseErrorCode(error), errorMessage: 'Database operation failed.' }
  }

  if (error instanceof Error) {
    return { errorCode: error.name || 'ERROR', errorMessage: truncate(error.message) }
  }

  return { errorCode: 'UNKNOWN_ERROR', errorMessage: truncate(String(error)) }
}

function truncate(value: string) {
  return value.length > MAX_ERROR_MESSAGE_LENGTH ? `${value.slice(0, MAX_ERROR_MESSAGE_LENGTH)}…` : value
}

function safePath(request?: Request) {
  if (!request) return null

  try {
    return new URL(request.url).pathname
  } catch {
    return null
  }
}

function getCookieValue(request: Request | undefined, name: string) {
  if (!request) return null
  const cookieHeader = request.headers.get('cookie')
  if (!cookieHeader) return null
  const match = cookieHeader.match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`))
  return match ? decodeURIComponent(match[1]) : null
}

export async function recordOperationLog(input: OperationLogInput) {
  const parsed = normalizeError(input.error)
  const errorCode = input.errorCode ?? parsed.errorCode
  const { errorMessage } = parsed
  const recordRequest = shouldRecordRequestDetails(input.requestDetails)

  try {
    await getPrisma().operationLog.create({
      data: {
        actorId: input.actor?.id ?? null,
        actorName: input.actor?.name ?? null,
        actorType: input.actor?.type ?? (input.actor ? 'admin' : 'system'),
        module: input.module,
        action: input.action,
        targetType: input.targetType ?? null,
        targetId: input.targetId ?? null,
        summary: input.summary,
        result: input.result ?? (input.error ? 'FAILURE' : 'SUCCESS'),
        errorCode,
        errorMessage,
        metadata: sanitizeMetadata(input.metadata) ?? undefined,
        ipAddress: extractIp(input.request),
        userAgent: input.request?.headers.get('user-agent') ?? null,
        browserFingerprint: getCookieValue(input.request, 'sb-fp'),
        hardware: getCookieValue(input.request, 'sb-hw'),
        method: recordRequest ? input.request?.method ?? null : null,
        path: recordRequest ? safePath(input.request) : null,
      },
    })
  } catch (logError) {
    console.error('Failed to write operation log.', logError)
  }
}

/** 已由 recordOperation 记录过的错误对象，避免 handleApiError 重复记录。 */
const loggedErrors = new WeakSet<object>()

export function isOperationLogged(error: unknown) {
  return typeof error === 'object' && error !== null && loggedErrors.has(error)
}

/** 从 ZodError 提取可读的校验问题列表（路径 + 原因），供日志 metadata 使用。 */
function diffFailureMetadata(error: unknown): Prisma.InputJsonObject {
  if (!(error instanceof ZodError)) return {}
  return {
    validationIssues: error.issues.slice(0, 50).map((issue) => ({
      path: issue.path.join('.'),
      code: issue.code,
      message: issue.message.slice(0, 300),
    })),
  }
}

export type PreflightFailureContext = { request: Request; module: string; action: string; targetType?: string; targetId?: string | null }

/**
 * 记录“未进入业务逻辑”的失败：参数校验（400）、未登录（401）、同源校验（403）、
 * 资源不存在（404）、冲突（409）、限流（429）等在 recordOperation 之前抛出的错误。
 * 已由 recordOperation 记录过的错误不重复记录。
 */
export async function recordPreflightFailure(error: unknown, context: PreflightFailureContext) {
  if (isOperationLogged(error)) return
  if (!(error instanceof ApiError) && !(error instanceof ZodError) && !isDatabaseError(error)) return

  const status = error instanceof ApiError ? error.status : error instanceof ZodError ? 400 : 500
  const stage = status === 400 ? 'validation' : status === 401 ? 'auth' : status === 403 ? 'forbidden' : status === 404 ? 'not-found' : status === 409 ? 'conflict' : status === 429 ? 'rate-limited' : 'server'
  const message = error instanceof ApiError ? error.message : error instanceof ZodError ? 'Request validation failed.' : 'Database error.'
  await recordOperationLog({
    module: context.module,
    action: `${context.action}-rejected`,
    targetType: context.targetType ?? null,
    targetId: context.targetId ?? null,
    summary: `请求未通过（${stage}）：${context.module}.${context.action}${context.targetId ? ` ${context.targetId}` : ''}，${message}`,
    result: 'FAILURE',
    errorCode: error instanceof ApiError ? error.code : error instanceof ZodError ? 'VALIDATION_ERROR' : getDatabaseErrorCode(error),
    error,
    metadata: diffFailureMetadata(error),
    request: context.request,
    requestDetails: 'security',
  })
}

export async function recordOperation<T>(input: LoggedOperationInput<T>, operation: () => Promise<T>) {
  try {
    const result = await operation()
    await recordOperationLog({
      ...input,
      requestDetails: input.requestDetails ?? 'admin',
      targetId: resolveOperationValue(input.targetId, result) ?? null,
      summary: resolveOperationValue(input.summary, result) ?? `${input.module}.${input.action}`,
      metadata: resolveOperationValue(input.metadata, result) ?? null,
      result: 'SUCCESS',
    })

    return result
  } catch (error) {
    await recordOperationLog({
      ...input,
      requestDetails: input.requestDetails ?? 'admin',
      targetId: typeof input.targetId === 'string' ? input.targetId : null,
      summary: input.failureSummary ?? (typeof input.summary === 'string' ? input.summary : `${input.module}.${input.action} failed`),
      metadata: { ...(input.failureMetadata ?? {}), ...diffFailureMetadata(error) },
      result: 'FAILURE',
      error,
    })
    // 标记已记录：该错误重新抛出后到达 handleApiError 时不再重复记录
    if (typeof error === 'object' && error !== null) loggedErrors.add(error as object)
    throw error
  }
}

export async function listOperationLogs(query: OperationLogQuery) {
  const where: Prisma.OperationLogWhereInput = {
    ...(query.module ? { module: query.module } : {}),
    ...(query.result ? { result: query.result } : {}),
    ...(query.q ? {
      OR: [
        { summary: { contains: query.q, mode: 'insensitive' as const } },
        { action: { contains: query.q, mode: 'insensitive' as const } },
        { actorName: { contains: query.q, mode: 'insensitive' as const } },
        { targetId: { contains: query.q, mode: 'insensitive' as const } },
        { errorMessage: { contains: query.q, mode: 'insensitive' as const } },
      ],
    } : {}),
  }

  const [items, total] = await Promise.all([
    getPrisma().operationLog.findMany({
      where,
      ...paginate(query.page, query.pageSize),
      orderBy: { createdAt: 'desc' },
    }),
    getPrisma().operationLog.count({ where }),
  ])

  return {
    items,
    meta: pageMeta(total, query.page, query.pageSize),
  }
}

const csvFormulaPrefixes = new Set(['=', '+', '-', '@', '\t', '\r'])

function escapeCsv(value: unknown) {
  let text = value === null || value === undefined ? '' : String(value)

  if (text && csvFormulaPrefixes.has(text.charAt(0))) {
    text = `'${text}`
  }

  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

const CSV_EXPORT_BATCH_SIZE = 1000

export async function exportOperationLogsCsv(query: OperationLogQuery) {
  const headers = ['createdAt', 'result', 'module', 'action', 'actorType', 'actorName', 'summary', 'targetType', 'targetId', 'errorCode', 'errorMessage', 'method', 'path', 'ipAddress', 'userAgent', 'browserFingerprint', 'hardware', 'metadata']
  const lines = [headers.join(',')]

  let page = 1
  let exhausted = false

  while (!exhausted) {
    const result = await listOperationLogs({ ...query, page, pageSize: CSV_EXPORT_BATCH_SIZE })

    for (const log of result.items) {
      const row = [
        log.createdAt.toISOString(),
        log.result,
        log.module,
        log.action,
        log.actorType,
        log.actorName ?? '',
        log.summary,
        log.targetType ?? '',
        log.targetId ?? '',
        log.errorCode ?? '',
        log.errorMessage ?? '',
        log.method ?? '',
        log.path ?? '',
        log.ipAddress ?? '',
        log.userAgent ?? '',
        log.browserFingerprint ?? '',
        log.hardware ?? '',
        log.metadata ? JSON.stringify(log.metadata) : '',
      ]

      lines.push(row.map(escapeCsv).join(','))
    }

    if (result.items.length < CSV_EXPORT_BATCH_SIZE || page >= Math.max(1, result.meta.pageCount)) {
      exhausted = true
    } else {
      page += 1
    }
  }

  return `﻿${lines.join('\n')}`
}

/**
 * 计算更新类操作的前后值差异，写入操作日志 metadata.changes。
 * - ignore 中的字段不比较；大文本（正文）只记录长度
 * - 字符串截断到 maxStringLength，避免撑爆 metadata
 * - 敏感字段（含 token / password / secret）只记录是否变化
 */
export function diffChanges(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  options: { ignore?: string[]; sensitive?: string[]; maxStringLength?: number } = {},
): Prisma.InputJsonObject {
  const ignore = new Set(options.ignore ?? [])
  const sensitive = options.sensitive ?? []
  const max = options.maxStringLength ?? 300
  const changes: Record<string, unknown> = {}
  const keys = new Set([...Object.keys(before), ...Object.keys(after)])
  for (const key of keys) {
    if (ignore.has(key)) continue
    const a = before[key]
    const b = after[key]
    if (a === b) continue
    if (typeof a === 'object' && a !== null && typeof b === 'object' && b !== null && JSON.stringify(a) === JSON.stringify(b)) continue
    if (sensitive.includes(key)) { changes[key] = { changed: true }; continue }
    const clip = (value: unknown) => {
      if (value === null || value === undefined) return value ?? null
      if (typeof value === 'string') return value.length > max ? `${value.slice(0, max)}…[${value.length} 字符]` : value
      const text = JSON.stringify(value)
      return text.length > max ? `${text.slice(0, max)}…` : JSON.parse(text)
    }
    changes[key] = { from: clip(a), to: clip(b) }
  }
  return changes as Prisma.InputJsonObject
}
