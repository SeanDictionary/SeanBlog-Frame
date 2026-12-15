import type { Metadata } from 'next'

import { AdminPageHeader } from '@/components/ui/page-header'
import { TaxonomyManager } from '@/components/admin/taxonomy-manager'
import { listTags } from '@/lib/services/tag-service'
export const metadata: Metadata = {
  title: '标签管理',
}


export default async function AdminTagsPage() {
  const tags = await listTags()

  return (
    <div className="mx-auto max-w-7xl">
      <AdminPageHeader title="标签管理" breadcrumb="分类标签" />
      <TaxonomyManager type="tags" initialItems={tags} />
    </div>
  )
}
