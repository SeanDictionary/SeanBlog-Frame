/**
 * 开关（Switch）。受控组件，随表单提交时通过隐藏域携带 `name`（选中为 "on"，否则为空）。
 */
export function Switch({ name, checked, onChange, label, disabled }: {
  name?: string
  checked: boolean
  onChange: (value: boolean) => void
  label: string
  disabled?: boolean
}) {
  return (
    <label
      className={`inline-flex items-center ${disabled ? 'opacity-50' : 'cursor-pointer'}`}
      onClick={(event) => {
        event.preventDefault()
        if (!disabled) onChange(!checked)
      }}
    >
      {name && <input name={name} type="hidden" value={checked ? 'on' : ''} />}
      <input type="checkbox" checked={checked} onChange={() => {}} disabled={disabled} aria-label={label} className="sr-only" />
      <span className={`flex h-6 w-11 items-center rounded-full p-0.5 transition-all duration-200 ${checked ? 'bg-blue-600 dark:bg-blue-500' : 'bg-neutral-300 dark:bg-neutral-700'}`}>
        <span className={`h-5 w-5 rounded-full bg-white shadow transition-all duration-200 ${checked ? 'translate-x-5' : 'translate-x-0'}`} />
      </span>
    </label>
  )
}
