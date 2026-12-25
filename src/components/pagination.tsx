import Link from 'next/link'
import type { Route } from 'next'
import type { ReactNode } from 'react'

type PaginationProps = {
  currentPage: number
  pageCount: number
  hrefForPage: (page: number) => Route
  /** 放在右侧的附加控件，例如「每页 N 条」选择器 */
  pageSizeControl?: ReactNode
  /** 追加到最外层 nav 的 class */
  className?: string
}

function getVisiblePages(currentPage: number, pageCount: number) {
  const pages = new Set([1, pageCount, currentPage - 1, currentPage, currentPage + 1])

  return [...pages]
    .filter((page) => page >= 1 && page <= pageCount)
    .sort((left, right) => left - right)
}

const pageLinkClass = (active: boolean) => `grid size-8 place-items-center rounded-sm text-sm transition-colors ${
  active
    ? 'bg-accent text-white'
    : 'text-text-secondary hover:bg-bg-secondary hover:text-text'
}`

/**
 * 列表页统一分页：上一页 / 页码 / 下一页，可选的每页数量控件位于右侧。
 * 只有在「多于一页且没有附加控件」时才不渲染；只有一页时仅显示附加控件。
 */
export function Pagination({ currentPage, pageCount, hrefForPage, pageSizeControl, className = '' }: PaginationProps) {
  if (pageCount <= 1 && !pageSizeControl) {
    return null
  }

  const pages = pageCount > 1 ? getVisiblePages(currentPage, pageCount) : []

  return (
    <nav className={`flex w-full flex-wrap items-center justify-between gap-3 text-sm ${className}`} aria-label="分页">
      <div className="flex items-center gap-1">
        {currentPage > 1 ? (
          <Link href={hrefForPage(currentPage - 1)} className="inline-flex items-center gap-2 text-text-secondary transition-colors hover:text-accent">
            <i className="fa-solid fa-arrow-left text-xs" aria-hidden="true" />
            上一页
          </Link>
        ) : pageCount > 1 ? (
          <span className="inline-flex items-center gap-2 text-text-tertiary" aria-disabled="true">
            <i className="fa-solid fa-arrow-left text-xs" aria-hidden="true" />
            上一页
          </span>
        ) : (
          <span className="text-neutral-500">共 1 页</span>
        )}

        {pages.length > 0 && (
          <div className="ml-4 flex items-center gap-1" aria-label={`第 ${currentPage} 页，共 ${pageCount} 页`}>
            {pages.map((page, index) => {
              const previous = pages[index - 1]
              const showGap = previous !== undefined && page - previous > 1

              return (
                <span key={page} className="contents">
                  {showGap && <span className="px-1 text-text-tertiary">…</span>}
                  <Link href={hrefForPage(page)} aria-current={page === currentPage ? 'page' : undefined} className={pageLinkClass(page === currentPage)}>
                    {page}
                  </Link>
                </span>
              )
            })}
          </div>
        )}
      </div>

      <div className="flex items-center gap-4">
        {pageSizeControl}
        {pageCount > 1 && (currentPage < pageCount ? (
          <Link href={hrefForPage(currentPage + 1)} className="inline-flex items-center gap-2 text-text-secondary transition-colors hover:text-accent">
            下一页
            <i className="fa-solid fa-arrow-right text-xs" aria-hidden="true" />
          </Link>
        ) : (
          <span className="inline-flex items-center gap-2 text-text-tertiary" aria-disabled="true">
            下一页
            <i className="fa-solid fa-arrow-right text-xs" aria-hidden="true" />
          </span>
        ))}
      </div>
    </nav>
  )
}
