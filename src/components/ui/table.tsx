import type { ReactNode, TdHTMLAttributes, ThHTMLAttributes } from 'react'

/**
 * 后台表格基础样式。用法：
 * <Table><THead><tr><Th>列</Th></tr></THead><tbody><tr><Td>…</Td></tr></tbody></Table>
 * 空数据用 <TableEmpty colSpan={n}>暂无数据</TableEmpty>。
 */
export function Table({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <table className={`w-full text-left text-sm ${className}`}>{children}</table>
}

export function THead({ children }: { children: ReactNode }) {
  return <thead className="border-b border-neutral-200 bg-neutral-50 text-xs text-neutral-500 dark:border-neutral-800 dark:bg-neutral-900">{children}</thead>
}

export function Th({ className = '', ...rest }: ThHTMLAttributes<HTMLTableCellElement>) {
  return <th className={`px-4 py-3 text-left font-medium ${className}`} {...rest} />
}

export function Td({ className = '', ...rest }: TdHTMLAttributes<HTMLTableCellElement>) {
  return <td className={`px-4 py-3 align-top ${className}`} {...rest} />
}

export function TableEmpty({ colSpan, children }: { colSpan: number; children: ReactNode }) {
  return (
    <tr><td colSpan={colSpan} className="px-4 py-10 text-center text-neutral-500">{children}</td></tr>
  )
}

/** 表格外框：横向滚动 + 圆角边框 + 分隔线 */
export function TableFrame({ children }: { children: ReactNode }) {
  return <div className="overflow-x-auto rounded-lg border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-950">{children}</div>
}
