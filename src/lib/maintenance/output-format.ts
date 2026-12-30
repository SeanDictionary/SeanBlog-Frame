/**
 * 任务运行输出的统一规范。
 *
 * 所有写入运行记录的输出（install.sh、回退流程、维护任务）都按同一格式落库，
 * 任务详情页用一个通用组件渲染，不针对具体任务做适配。
 *
 * 原始文本流（脚本的标准输出 / 标准错误）按行转换，约定行首标记：
 *   `==> `  步骤标题        kind = step   level = info
 *   `!  `   警告            kind = text   level = warn
 *   `!! `   错误（通常中止） kind = text   level = error
 *   `[updater] <mode> finished with exit code <n> ...`  最终结果  kind = result
 *   只含 `=` 的行            分隔线        kind = divider
 *   其余                    普通文本      kind = text   level = info
 * 没有标记的存量记录按普通文本显示。
 */

import type { TaskLogEntry, TaskLogLevel } from './types'

export type TaskLogKind = 'step' | 'text' | 'divider' | 'result'

export type TaskOutputEntry = TaskLogEntry & { kind?: TaskLogKind }

const STEP_PREFIX = '==> '
const WARN_PREFIX = '!  '
const ERROR_PREFIX = '!! '
const RESULT_PATTERN = /^\[updater\] (upgrade|rollback) finished with exit code (\d+)/
const ANSI_PATTERN =   /\u001b\[[0-9;]*[A-Za-z]/g

/** 把原始文本流按行转换成运行记录条目。text 可能以不完整的行结尾，由调用方用 remainder 续接。 */
export function parseTaskOutput(text: string, now = new Date()): { entries: TaskOutputEntry[]; remainder: string } {
  const lines = text.split('\n')
  const remainder = lines.pop() ?? ''
  const entries: TaskOutputEntry[] = lines.map((raw) => {
    const line = raw.replace(/\r$/, '').replace(ANSI_PATTERN, '')
    const base = { t: now.toISOString() }
    if (!line.trim()) return { ...base, level: 'info' as TaskLogLevel, kind: 'text' as const, m: '' }
    if (line.startsWith(STEP_PREFIX)) return { ...base, level: 'info', kind: 'step', m: line.slice(STEP_PREFIX.length) }
    if (line.startsWith(ERROR_PREFIX)) return { ...base, level: 'error', kind: 'text', m: line.slice(ERROR_PREFIX.length) }
    if (line.startsWith(WARN_PREFIX)) return { ...base, level: 'warn', kind: 'text', m: line.slice(WARN_PREFIX.length) }
    const result = RESULT_PATTERN.exec(line)
    if (result) return { ...base, level: Number(result[2]) === 0 ? 'info' : 'error', kind: 'result', m: line }
    if (/^=+$/.test(line.trim())) return { ...base, level: 'info', kind: 'divider', m: '' }
    return { ...base, level: 'info', kind: 'text', m: line }
  })
  return { entries, remainder }
}
