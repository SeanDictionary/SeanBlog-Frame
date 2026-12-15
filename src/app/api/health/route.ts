import packageJson from '@/../package.json'
import { NextResponse } from 'next/server'

import { maintenanceTasks } from '@/lib/maintenance/registry'

// 公开无鉴权：供 install.sh 在部署/升级时读取当前运行版本（registry 镜像与
// 源码构建均有效，版本来自打包进镜像的 package.json），以及升级后待运行的
// 升级任务数。仅暴露版本号与计数，非敏感。
export const dynamic = 'force-dynamic'

export async function GET() {
  // 迁移失败时启动脚本会设置该标记并以维护模式启动；此时数据库结构不可信，不再查询
  if (process.env.SB_MIGRATION_FAILED) {
    return NextResponse.json({ status: 'migration-failed', version: packageJson.version, pendingTasks: 0 }, { status: 503 })
  }

  let pendingTasks = 0
  try {
    const { getPrisma } = await import('@/lib/prisma')
    const prisma = getPrisma()
    const lastSuccess = await prisma.maintenanceTaskRun.findMany({
      where: { status: 'success' },
      select: { taskKey: true, appVersion: true },
    })
    const parse = (value: string) => value.replace(/^v/i, '').split(/[.+-]/)[0].split('.').map((p) => Number.parseInt(p, 10)).filter((n) => Number.isFinite(n))
    const atLeast = (run: string, target: string) => {
      const a = parse(run)
      const b = parse(target)
      for (let i = 0; i < Math.max(a.length, b.length); i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0)
      return true
    }
    pendingTasks = maintenanceTasks.filter((task) => task.sinceVersion && !lastSuccess.some((run) => run.taskKey === task.key && atLeast(run.appVersion, task.sinceVersion!))).length
  } catch {
    // 数据库不可用时只报告基础状态
  }

  return NextResponse.json({ status: 'ok', version: packageJson.version, pendingTasks })
}
