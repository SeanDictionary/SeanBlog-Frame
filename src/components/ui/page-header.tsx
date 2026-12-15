import type { ReactNode } from 'react'

type AdminPageHeaderProps = {
  /** 一级标题 */
  title: string
  /** 标题上方的小字路径，如「后台管理 / 任务」 */
  breadcrumb?: ReactNode
  /** 标题下方的说明 */
  description?: ReactNode
  /** 右侧操作区（按钮等） */
  actions?: ReactNode
}

/** 后台页面统一头部：小字路径 + 一级标题 + 说明，右侧可放操作。 */
export function AdminPageHeader({ title, breadcrumb, description, actions }: AdminPageHeaderProps) {
  return (
    <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {breadcrumb && <p className="mb-2 text-sm text-neutral-500">{breadcrumb}</p>}
        <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
        {description && <div className="mt-3 max-w-3xl text-sm leading-6 text-neutral-500">{description}</div>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  )
}
