import type { Metadata } from 'next'

import { AdminPageHeader } from '@/components/ui/page-header'
import Link from 'next/link'

import { TaskList, type TaskItem } from '@/components/admin/task-list'
import { listTasks } from '@/lib/maintenance/service'
export const metadata: Metadata = { title: '任务列表' }

export const dynamic = 'force-dynamic'

export default async function AdminTasksPage() {
  const items = await listTasks()
  const tasks: TaskItem[] = items as TaskItem[]
  const needsRun = tasks.filter((task) => task.needsRun).length

  return (
    <div className="mx-auto max-w-7xl">
      <AdminPageHeader title="任务列表" breadcrumb="后台管理 / 任务" description={(
        <>
          随框架版本发布的内容迁移与维护任务。升级后带「需运行」标记的任务请执行一次；每次运行的完整输出都在
          <Link href="/admin/tasks/runs" className="mx-1 text-blue-600 hover:underline dark:text-blue-300">任务历史</Link>
          中可追溯。{needsRun > 0 && <span className="ml-1 font-medium text-amber-700 dark:text-amber-300">当前有 {needsRun} 个任务待运行。</span>}
        </>
      )} />
      <TaskList tasks={tasks} />
    </div>
  )
}
