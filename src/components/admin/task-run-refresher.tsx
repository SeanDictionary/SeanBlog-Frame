'use client'

import { useRouter } from 'next/navigation'
import { useEffect } from 'react'

/** 运行中详情页：每 5 秒刷新服务端数据，状态不再是运行中时停止。 */
export function TaskRunRefresher({ runId, status }: { runId: string; status: string }) {
  const router = useRouter()
  useEffect(() => {
    if (status !== 'running') return
    const timer = setInterval(() => router.refresh(), 5000)
    return () => clearInterval(timer)
  }, [router, status])
  return <span className="text-xs text-neutral-500">运行中，每 5 秒自动刷新</span>
}
