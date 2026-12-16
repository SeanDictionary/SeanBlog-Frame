type Entry = { value: unknown; expiresAt: number }

export type TtlCacheOptions = {
  /** 缓存有效时长（毫秒） */
  ttlMs: number
  /** 加载失败（返回 null）时是否也缓存；默认不缓存，下次请求立即重试 */
  cacheFailure?: boolean
  /** 用于日志 / 调试的名字 */
  name?: string
}

/**
 * 服务端按 key 的 TTL 内存缓存，用于"固定查询外部资源"（GitHub API、更新清单等）：
 *   const cache = createTtlCache<string>({ ttlMs: 5 * 60_000 })
 *   const value = await cache.get(key, () => fetchSomething(key))   // 命中缓存则不调用 loader
 *   await cache.get(key, loader, { force: true })                    // 强制刷新
 * loader 返回 null 视为失败。进程重启后缓存清空。
 * 值必须可被当前进程持有（仅内存，不序列化）。
 */
export function createTtlCache(options: TtlCacheOptions) {
  const entries = new Map<string, Entry>()
  const cacheFailure = options.cacheFailure ?? false

  async function get<R>(key: string, loader: () => Promise<R>, loadOptions: { force?: boolean } = {}): Promise<R> {
    const now = Date.now()
    if (!loadOptions.force) {
      const hit = entries.get(key)
      if (hit && hit.expiresAt > now) return hit.value as R
    }

    const value = await loader()
    if (value !== null || cacheFailure) {
      entries.set(key, { value: value as unknown, expiresAt: now + options.ttlMs })
    } else {
      entries.delete(key)
    }
    return value
  }

  function invalidate(key?: string) {
    if (key === undefined) entries.clear()
    else entries.delete(key)
  }

  return { get, invalidate }
}
