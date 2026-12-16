'use client'

import { useEffect, useRef, useState } from 'react'

export type UpdateCheckState<T> = {
  data: T | null
  checking: boolean
  /** 最近一次检查失败（网络 / 限流等），与“没有新版本”区分 */
  error: boolean
  checkedAt: string | null
}

export type UpdateCheckOptions = {
  /** 检查接口地址 */
  url: string
  /** sessionStorage 键，用于刷新页面后先显示上次结果；为空则不持久化 */
  storageKey?: string
  /** 依赖变化时重新检查（如主题版本变化） */
  deps?: unknown[]
}

function readStored<T>(storageKey?: string): UpdateCheckState<T> {
  if (!storageKey || typeof window === 'undefined') return { data: null, checking: false, error: false, checkedAt: null }
  try {
    const raw = window.sessionStorage.getItem(storageKey)
    return raw ? (JSON.parse(raw) as UpdateCheckState<T>) : { data: null, checking: false, error: false, checkedAt: null }
  } catch {
    return { data: null, checking: false, error: false, checkedAt: null }
  }
}

function writeStored<T>(storageKey: string | undefined, state: UpdateCheckState<T>) {
  if (!storageKey) return
  try { window.sessionStorage.setItem(storageKey, JSON.stringify({ ...state, checking: false })) } catch { /* 存储不可用时忽略 */ }
}

/**
 * "固定查询 + 缓存维持"的客户端统一实现（框架版本检查、主题更新检查共用）：
 * - 进入页面自动检查一次；deps 变化时重新检查
 * - 先用 sessionStorage 中的上次结果即时显示（避免刷新后空白 / 闪烁），再后台复查
 * - 失败标记 error（而不是当作“没有新版本”），失败结果不写入存储
 * - 暴露 refresh() 供手动检查；同一时刻只允许一个进行中的请求
 * 服务端的 TTL 缓存由 createTtlCache 负责，本 hook 每次挂载都会发一次请求。
 */
export function useUpdateCheck<T>(options: UpdateCheckOptions): UpdateCheckState<T> & { refresh: () => Promise<void> } {
  const { url, storageKey } = options
  const deps = options.deps ? JSON.stringify(options.deps) : ''
  const [state, setState] = useState<UpdateCheckState<T>>(() => readStored<T>(storageKey))
  const inFlight = useRef(false)
  const depsRef = useRef(deps)
  depsRef.current = deps

  async function run() {
    if (inFlight.current) return
    inFlight.current = true
    setState((previous) => ({ ...previous, checking: true, error: false }))
    try {
      const response = await fetch(url, { headers: { 'same-origin': '1' }, cache: 'no-store' })
      if (!response.ok) throw new Error(`update check responded ${response.status}`)
      const data = (await response.json()) as T
      const next: UpdateCheckState<T> = { data, checking: false, error: false, checkedAt: new Date().toISOString() }
      writeStored(storageKey, next)
      setState(next)
    } catch {
      setState((previous) => ({ ...previous, checking: false, error: true }))
    } finally {
      inFlight.current = false
    }
  }

  useEffect(() => { void run() }, [url, deps])

  return { ...state, refresh: run }
}

/**
 * 非组件场景（需要同时检查多项、或由事件触发）使用的单次查询：
 * 成功写入 sessionStorage，失败返回 null 且不覆盖已有结果。与 useUpdateCheck 共用同一存储格式。
 */
export async function requestUpdateCheck<T>(url: string, storageKey?: string, key?: string): Promise<T | null> {
  try {
    const response = await fetch(url, { headers: { 'same-origin': '1' }, cache: 'no-store' })
    if (!response.ok) return null
    const data = (await response.json()) as T
    if (storageKey) {
      try {
        const raw = window.sessionStorage.getItem(storageKey)
        const previous = raw ? (JSON.parse(raw) as Record<string, unknown>) : {}
        window.sessionStorage.setItem(storageKey, JSON.stringify({ ...previous, ...(key ? { [key]: data } : { data }) }))
      } catch { /* 存储不可用时忽略 */ }
    }
    return data
  } catch {
    return null
  }
}

/** 读取 requestUpdateCheck 写入的某一项结果 */
export function readStoredUpdateCheck<T>(storageKey: string, key: string): T | null {
  try {
    const raw = window.sessionStorage.getItem(storageKey)
    const parsed = raw ? (JSON.parse(raw) as Record<string, unknown>) : {}
    return (parsed[key] as T | undefined) ?? null
  } catch {
    return null
  }
}
