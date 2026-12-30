/**
 * 维护任务：随框架版本发布的内容迁移 / 维护脚本，由管理员在后台「任务」页手动运行。
 * 每次运行的完整输出保存在 MaintenanceTaskRun，平台操作日志只记启动与结果。
 */

export type TaskLogLevel = 'debug' | 'info' | 'warn' | 'error'

export type TaskLogEntry = {
  /** ISO 时间 */
  t: string
  level: TaskLogLevel
  /** 日志内容 */
  m: string
  /** 附加数据（已序列化截断） */
  d?: string
  /**
   * 展示类型（见 output-format.ts 的统一规范）：step 步骤标题、text 普通行、
   * divider 分隔线、result 最终结果。缺省按 text 显示（存量记录、维护任务日志）。
   */
  kind?: 'step' | 'text' | 'divider' | 'result'
}

export type TaskRunStatus = 'running' | 'success' | 'failed' | 'interrupted'

export type TaskContext = {
  runId: string
  /** 当前运行的框架版本 */
  appVersion: string
  /** 逐条写入运行记录的日志；data 会被 JSON 序列化后截断 */
  log: {
    debug: (message: string, data?: unknown) => void
    info: (message: string, data?: unknown) => void
    warn: (message: string, data?: unknown) => void
    error: (message: string, data?: unknown) => void
  }
  /** 进度：写入一条 info 日志并更新统计字段 progress */
  progress: (current: number, total: number, label?: string) => void
  /** 更新统计信息（任意可序列化对象，运行结束整体保存） */
  setStats: (stats: Record<string, unknown>) => void
  /** 读取当前统计，便于任务在过程中累加 */
  getStats: () => Record<string, unknown>
}

export type TaskDefinition = {
  /** 唯一键，写入运行记录，发布后不要修改 */
  key: string
  name: string
  description: string
  /** 分类标签，用于列表筛选与分组，如「内容」「SEO」「清理」 */
  tags: string[]
  /**
   * 升级任务：自该框架版本起需要运行一次内容迁移（如 0.7.4）。
   * 列表页据此提示“升级到该版本后需运行”，直到有一次成功运行的 appVersion ≥ 该版本。
   */
  sinceVersion?: string
  /** 运行耗时提示（粗略），仅展示 */
  estimatedDuration?: string
  /** 确认弹窗里的补充说明，例如影响范围 */
  caution?: string
  run: (ctx: TaskContext) => Promise<{ summary: string }>
}

export type TaskRunRecord = {
  id: string
  taskKey: string
  taskName: string
  trigger: string
  status: TaskRunStatus
  appVersion: string
  actorId: string | null
  actorName: string | null
  startedAt: Date
  finishedAt: Date | null
  durationMs: number | null
  summary: string | null
  error: string | null
  stats: unknown
  logCount: number
}
