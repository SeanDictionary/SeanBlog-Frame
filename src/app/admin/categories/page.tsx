import type { Metadata } from 'next'

import { AdminPageHeader } from '@/components/ui/page-header'
import { TaxonomyManager } from '@/components/admin/taxonomy-manager'
import { listCategories } from '@/lib/services/category-service'
export const metadata: Metadata = {
  title: '分类管理',
}


export default async function AdminCategoriesPage() {
  const categories = await listCategories()

  return (
    <div className="mx-auto max-w-7xl">
      <AdminPageHeader title="分类管理" breadcrumb="分类标签" />
      <TaxonomyManager type="categories" initialItems={categories} />
    </div>
  )
}
