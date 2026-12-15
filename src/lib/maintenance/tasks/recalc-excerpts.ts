import { listArticlesForMaintenance, recalculateArticleExcerpt } from '@/lib/services/article-service'
import type { TaskDefinition } from '../types'

/** 按当前摘要规则重算所有「自动生成」的摘要；手动撰写过的摘要保持不变。 */
export const recalcExcerptsTask: TaskDefinition = {
  key: 'recalculate-article-excerpts',
  name: '重算文章摘要',
  description: '按当前摘要规则（去掉 Markdown 标记后取正文前 200 字）重新生成所有自动摘要。在编辑器里手动填写过摘要的文章会被识别并保留，不会被覆盖；不会改动文章的更新时间。',
  tags: ['内容', '升级'],
  sinceVersion: '0.7.8',
  estimatedDuration: '每篇不到 1 秒',
  caution: '会覆盖所有未手动修改过的摘要，首页卡片与 SEO 描述随之变化。',
  async run(ctx) {
    const articles = await listArticlesForMaintenance()
    await ctx.progress(0, articles.length, '开始重算')
    let regenerated = 0
    let kept = 0
    let failed = 0
    for (const [index, article] of articles.entries()) {
      try {
        const result = await recalculateArticleExcerpt(article)
        if (result.action === 'regenerated') {
          regenerated++
          ctx.log.debug(`已重算「${article.title}」`, { id: article.id, slug: article.slug, length: result.generated.length, preview: result.generated.slice(0, 60) })
        } else {
          kept++
          ctx.log.debug(`保留手动摘要「${article.title}」`, { id: article.id, slug: article.slug })
        }
      } catch (error) {
        failed++
        ctx.log.error(`重算失败「${article.title}」`, { id: article.id, slug: article.slug, error: error instanceof Error ? error.message : String(error) })
      }
      ctx.setStats({ regenerated, kept, failed })
      if ((index + 1) % 20 === 0 || index === articles.length - 1) await ctx.progress(index + 1, articles.length, '重算摘要')
    }
    return { summary: `共 ${articles.length} 篇，重算 ${regenerated} 篇，保留手动摘要 ${kept} 篇${failed ? `，失败 ${failed} 篇` : ''}` }
  },
}
