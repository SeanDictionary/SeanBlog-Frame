import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react'

export type ButtonVariant = 'primary' | 'dark' | 'outline' | 'danger' | 'danger-outline'
export type ButtonSize = 'xs' | 'sm' | 'md'

const VARIANTS: Record<ButtonVariant, string> = {
  primary: 'bg-accent text-white hover:bg-accent-hover',
  dark: 'bg-neutral-950 text-white hover:bg-neutral-800 dark:bg-neutral-100 dark:text-neutral-950 dark:hover:bg-neutral-200',
  outline: 'border border-neutral-300 hover:bg-neutral-50 dark:border-neutral-700 dark:hover:bg-neutral-900',
  danger: 'bg-red-600 text-white hover:bg-red-700',
  'danger-outline': 'border border-red-200 text-red-600 hover:bg-red-50 dark:border-red-900/60 dark:text-red-400 dark:hover:bg-red-950/30',
}

const SIZES: Record<ButtonSize, string> = {
  xs: 'px-2 py-1 text-xs',
  sm: 'px-3 py-1.5 text-xs',
  md: 'px-4 py-2 text-sm',
}

type BaseProps = {
  variant?: ButtonVariant
  size?: ButtonSize
  children: ReactNode
  /** 追加的 class；disabled:opacity-50 已内置 */
  className?: string
}

export type ButtonProps = BaseProps & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'className' | 'children'>

/**
 * 后台统一按钮。全站按钮一律使用本组件，不再手写按钮样式。
 * - dark：页面主要操作（保存、运行、确认）
 * - outline：次要操作（取消、筛选、上传更新）
 * - danger / danger-outline：删除、彻底删除等破坏性操作
 * - primary：面向读者的前台强调色按钮（后台一般不用）
 */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button({ variant = 'outline', size = 'md', children, className = '', type = 'button', ...rest }, ref) {
  return (
    <button
      ref={ref}
      type={type}
      className={`inline-flex items-center justify-center gap-2 rounded-md font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${VARIANTS[variant]} ${SIZES[size]} ${className}`}
      {...rest}
    >
      {children}
    </button>
  )
})

export function LinkButton({ href, variant = 'outline', size = 'md', children, className = '', target, rel }: BaseProps & { href: string; target?: string; rel?: string }) {
  return (
    <a href={href} target={target} rel={rel} className={`inline-flex items-center justify-center gap-2 rounded-md font-medium transition-colors ${VARIANTS[variant]} ${SIZES[size]} ${className}`}>
      {children}
    </a>
  )
}
