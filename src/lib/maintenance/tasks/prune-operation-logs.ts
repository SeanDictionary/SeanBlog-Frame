import { getPrisma } from '@/lib/prisma'
import { getSiteSettingsMapSafe } from '@/lib/services/setting-service'
import type { TaskDefinition } from '../types'

const DEFAULT_RETENTION_DAYS = 365
const MAX_RETENTION_DAYS = 3650
const RETENTION_SETTING_KEY = 'operationLogRetentionDays'

/** 按后台设置的保留天数清理过期的操作日志（与 `npm run logs:prune` 相同逻辑）。 */
export const pruneOperationLogsTask: TaskDefinition = {
  key: 'prune-operation-logs',
  name: '清理过期操作日志',
  description: '删除早于「访问统计与隐私 → 操作日志保留天数」（默认 365 天）的操作日志。可随时运行，也建议定期运行。',
  tags: ['清理'],
  estimatedDuration: '数秒',
  caution: '被删除的操作日志无法恢复；删除后可在本次运行的详情里查看删除数量。',
  async run(ctx) {
    const settings = await getSiteSettingsMapSafe()
    const parsed = Number(settings[RETENTION_SETTING_KEY])
    const retentionDays = Number.isFinite(parsed) && parsed >= 1 ? Math.min(MAX_RETENTION_DAYS, Math.round(parsed)) : DEFAULT_RETENTION_DAYS
    const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000)
    ctx.log.info(`保留天数 ${retentionDays}，删除 ${cutoff.toISOString()} 之前的日志`)

    const prisma = getPrisma()
    let deleted = 0
    // 分批删除，避免单条语句锁表过久
    for (;;) {
      const batch = await prisma.operationLog.findMany({ where: { createdAt: { lt: cutoff } }, select: { id: true }, take: 1000 })
      if (batch.length === 0) break
      const result = await prisma.operationLog.deleteMany({ where: { id: { in: batch.map((item) => item.id) } } })
      deleted += result.count
      ctx.setStats({ deleted })
      ctx.log.debug(`本批删除 ${result.count} 条`, { total: deleted })
    }
    const remaining = await prisma.operationLog.count()
    return { summary: `删除 ${deleted} 条过期日志，剩余 ${remaining} 条` }
  },
}
