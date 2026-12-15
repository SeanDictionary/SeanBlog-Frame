import Link from 'next/link'
import type { Route } from 'next'
import type { ReactNode } from 'react'

/**
 * 后台列表页的筛选标签栏。「当前筛选」实心，其余描边；点击整页跳转（服务端筛选）。
 * 用法：<FilterBar><FilterChip href active>全部</FilterChip>…</FilterBar>
 */
export function FilterBar({ children, label, className = '' }: { children: ReactNode; label?: string; className?: string }) {
  return (
    <nav className={`flex flex-wrap items-center gap-2 text-sm ${className}`} aria-label={label ?? '筛选'}>
      {children}
    </nav>
  )
}

export function FilterChip({ href, active, children, title }: { href: Route; active: boolean; children: ReactNode; title?: string }) {
  return (
    <Link
      href={href}
      title={title}
      aria-current={active ? 'page' : undefined}
      className={`rounded-md border px-3 py-1.5 text-sm transition-colors ${
        active
          ? 'border-neutral-950 bg-neutral-950 text-white dark:border-neutral-100 dark:bg-neutral-100 dark:text-neutral-950'
          : 'border-neutral-300 text-neutral-600 hover:bg-neutral-100 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-800'
      }`}
    >
      {children}
    </Link>
  )
}
