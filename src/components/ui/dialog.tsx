'use client'

import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

import { Button } from '@/components/ui/button'

type DialogProps = {
  title: ReactNode
  /** 标题下方的说明文字 */
  description?: ReactNode
  onClose: () => void
  children?: ReactNode
  /** 底部操作区（按钮） */
  footer?: ReactNode
  /**
   * 布局：default 为「标题栏 / 正文 / 页脚」三段式（表单、详情、长内容）；
   * compact 为紧凑的单块布局（标题 + 一句说明 + 右下角按钮），用于确认框等短提示。
   */
  layout?: 'default' | 'compact'
  /** compact 布局下标题左侧的图标 */
  icon?: ReactNode
  /**
   * default 布局的正文区样式。默认为可滚动加内边距；需要内容铺满正文（如图片预览）时
   * 传入自定义类，会整体替换默认的「撑满剩余高度、可滚动、带内边距」样式。
   */
  bodyClassName?: string
  /** 最大宽度，默认 2xl */
  maxWidth?: 'sm' | 'md' | 'lg' | 'xl' | '2xl' | '3xl'
  /** 是否显示右上角关闭按钮，默认显示 */
  showClose?: boolean
}

const MAX_WIDTHS = { sm: 'max-w-sm', md: 'max-w-md', lg: 'max-w-lg', xl: 'max-w-xl', '2xl': 'max-w-2xl', '3xl': 'max-w-3xl' } as const

/**
 * 后台通用弹窗：遮罩、Esc 关闭、点击遮罩关闭、打开时聚焦关闭按钮、锁定页面滚动。
 * 内容区可滚动；页脚放操作按钮。所有后台弹窗（含确认框）统一使用本组件。
 */
export function Dialog({ title, description, onClose, children, footer, maxWidth = '2xl', showClose = true, layout = 'default', icon, bodyClassName }: DialogProps) {
  const titleId = useId()
  const descriptionId = useId()
  const closeRef = useRef<HTMLButtonElement | null>(null)

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose()
    }
    // 锁定页面滚动；用 padding 补偿滚动条消失的宽度，避免布局横向抖动
    const previousOverflow = document.body.style.overflow
    const previousPaddingRight = document.body.style.paddingRight
    const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth
    document.body.style.overflow = 'hidden'
    if (scrollbarWidth > 0) document.body.style.paddingRight = `${scrollbarWidth}px`
    window.addEventListener('keydown', handleKeyDown)
    closeRef.current?.focus()
    return () => {
      document.body.style.overflow = previousOverflow
      document.body.style.paddingRight = previousPaddingRight
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [onClose])

  // 通过 portal 挂到 body：不受父级层叠上下文（sticky 头部、侧边栏等）影响，始终位于页面最上层
  return createPortal(
    <div
      className="fixed inset-0 z-[100] grid place-items-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onClick={onClose}
    >
      <div
        className={`flex max-h-[85vh] w-full flex-col rounded-lg border border-neutral-200 bg-white shadow-xl dark:border-neutral-800 dark:bg-neutral-950 ${MAX_WIDTHS[maxWidth]}`}
        onClick={(event) => event.stopPropagation()}
      >
        {layout === 'compact' ? (
          <div className="relative overflow-y-auto p-6">
            <div className="flex gap-3 pr-6">
              {icon && <div className="mt-0.5 shrink-0 text-xl leading-none">{icon}</div>}
              <div className="min-w-0">
                <h2 id={titleId} className="text-base font-semibold text-neutral-950 dark:text-neutral-50">{title}</h2>
                {description && <p id={descriptionId} className="mt-1.5 text-sm leading-6 text-neutral-600 dark:text-neutral-400">{description}</p>}
              </div>
            </div>
            {children}
            {footer && <div className="mt-6 flex flex-wrap items-center justify-end gap-2">{footer}</div>}
            {showClose && (
              <Button ref={closeRef} variant="outline" size="xs" onClick={onClose} aria-label="关闭" title="关闭" className="absolute right-3 top-3 h-7 w-7 p-0 text-neutral-500 dark:text-neutral-400">
                <i className="fa-solid fa-xmark" aria-hidden="true" />
              </Button>
            )}
          </div>
        ) : (
        <>
        <div className="flex items-start justify-between gap-4 border-b border-neutral-200 px-6 py-4 dark:border-neutral-800">
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="text-lg font-semibold tracking-tight">{title}</h2>
            {description && <p id={descriptionId} className="mt-1 text-sm leading-6 text-neutral-500">{description}</p>}
          </div>
          {showClose && <Button ref={closeRef} variant="dark" size="sm" onClick={onClose}>关闭</Button>}
        </div>
        {children && <div className={bodyClassName ? `text-sm ${bodyClassName}` : 'min-h-0 flex-1 overflow-y-auto px-6 py-4 text-sm'}>{children}</div>}
        {footer && <div className="flex flex-wrap items-center justify-end gap-2 border-t border-neutral-200 px-6 py-4 dark:border-neutral-800">{footer}</div>}
        </>
        )}
      </div>
    </div>,
    document.body,
  )
}

type ConfirmDialogProps = {
  open: boolean
  title: ReactNode
  message?: ReactNode
  confirmLabel?: string
  /** 危险操作：确认按钮红色 */
  danger?: boolean
  /** 需要二次确认（第一步说明 → 第二步再次确认） */
  requireReconfirm?: boolean
  onConfirm: () => void
  onClose: () => void
}

/**
 * 确认框，替代浏览器原生 window.confirm。
 * requireReconfirm 时先展示说明，点「继续」后进入第二步「再次确认」才可执行。
 */
export function ConfirmDialog({ open, title, message, confirmLabel = '确认', danger = false, requireReconfirm = false, onConfirm, onClose }: ConfirmDialogProps) {
  const [step, setStep] = useState(1)
  if (!open) return null
  const finalStep = !requireReconfirm || step === 2

  return (
    <Dialog
      layout="compact"
      maxWidth="sm"
      icon={danger ? <i className="fa-solid fa-triangle-exclamation text-red-600 dark:text-red-400" aria-hidden="true" /> : undefined}
      title={finalStep && requireReconfirm ? `再次确认：${title}` : title}
      description={finalStep && requireReconfirm ? undefined : message}
      onClose={() => { onClose(); setStep(1) }}
      footer={(
        <>
          <Button variant="outline" onClick={() => { onClose(); setStep(1) }}>取消</Button>
          {finalStep
            ? <Button variant={danger ? 'danger' : 'dark'} onClick={() => { onConfirm(); setStep(1) }}>{requireReconfirm ? `确定${confirmLabel}` : confirmLabel}</Button>
            : <Button variant="dark" onClick={() => setStep(2)}>继续</Button>}
        </>
      )}
    >
      {message && (finalStep && requireReconfirm
        ? <p className="mt-3 text-sm leading-6 text-neutral-600 dark:text-neutral-400">操作将立即执行且不可撤销，确定继续吗？{message}</p>
        : null)}
    </Dialog>
  )
}

type ConfirmRequest = { title: ReactNode; message?: ReactNode; confirmLabel?: string; danger?: boolean; requireReconfirm?: boolean }

/**
 * 命令式确认框：`const [dialog, confirm] = useConfirm()`，在事件处理函数中
 * `if (!(await confirm({ title, message, danger: true }))) return`，并把 `dialog` 渲染在组件末尾。
 * 用于替代 window.confirm。
 */
export function useConfirm(): [ReactNode, (request: ConfirmRequest) => Promise<boolean>] {
  const [state, setState] = useState<(ConfirmRequest & { resolve: (ok: boolean) => void }) | null>(null)

  const confirm = (request: ConfirmRequest) => new Promise<boolean>((resolve) => setState({ ...request, resolve }))
  const close = (ok: boolean) => {
    setState((previous) => {
      previous?.resolve(ok)
      return null
    })
  }

  const dialog = state ? (
    <ConfirmDialog
      open
      title={state.title}
      message={state.message}
      confirmLabel={state.confirmLabel}
      danger={state.danger}
      requireReconfirm={state.requireReconfirm}
      onConfirm={() => close(true)}
      onClose={() => close(false)}
    />
  ) : null

  return [dialog, confirm]
}
