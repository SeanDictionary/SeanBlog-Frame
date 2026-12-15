import { listArticlesForMaintenance, rerenderArticleContent } from '@/lib/services/article-service'
import type { TaskDefinition } from '../types'

/** 用当前渲染管线重新生成所有文章的正文 HTML 与全文检索内容。 */
export const rerenderContentTask: TaskDefinition = {
  key: 'rerender-article-content',
  name: '重渲染文章正文',
  description: '用当前版本的 Markdown 渲染管线重新生成全部文章的正文 HTML 与搜索索引。渲染规则升级（如公式、代码高亮、图片懒加载）后运行一次即可生效；不会改动文章的更新时间与发布时间。',
  tags: ['内容', '升级'],
  sinceVersion: '0.7.4',
  estimatedDuration: '每篇约 1–2 秒',
  caution: '将覆盖所有文章已渲染的正文缓存（contentHtml），正文源文件与元数据不受影响。',
  async run(ctx) {
    const articles = await listArticlesForMaintenance()
    await ctx.progress(0, articles.length, '开始重渲染')
    let success = 0
    let failed = 0
    for (const [index, article] of articles.entries()) {
      const started = Date.now()
      try {
        const result = await rerenderArticleContent(article)
        success++
        ctx.setStats({ success, failed })
        ctx.log.debug(`已渲染「${article.title}」`, { id: article.id, slug: article.slug, htmlLength: result.contentLength, searchLength: result.searchLength, ms: Date.now() - started })
      } catch (error) {
        failed++
        ctx.setStats({ success, failed })
        ctx.log.error(`渲染失败「${article.title}」`, { id: article.id, slug: article.slug, error: error instanceof Error ? error.message : String(error) })
      }
      if ((index + 1) % 10 === 0 || index === articles.length - 1) await ctx.progress(index + 1, articles.length, '重渲染')
    }
    return { summary: `共 ${articles.length} 篇，成功 ${success} 篇${failed ? `，失败 ${failed} 篇` : ''}` }
  },
}
