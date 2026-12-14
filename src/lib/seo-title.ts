/**
 * 页面 <title> 模板：存于站点设置 `titleTemplate`，默认 `{title} | {site}`。
 *
 * 占位符：
 * - {title}：页面主标题（文章标题 / 分类名 / 标签名 / 「分类」「标签」/ 「搜索：xxx」）
 * - {category}：文章所属分类名；分类页 / 标签页为该分类 / 标签名；无分类或其它页面为空
 * - {site}：站点名称（siteName）
 *
 * 值为空的占位符会连同其相邻的分隔文本一起移除，例如模板
 * `{title} | {category} | {site}` 在文章没有分类时输出 `标题 | 站名`。
 */

export const TITLE_TEMPLATE_SETTING_KEY = 'titleTemplate'
export const DEFAULT_TITLE_TEMPLATE = '{title} | {site}'
export const MAX_TITLE_TEMPLATE_LENGTH = 200

const PLACEHOLDER_PATTERN = /(\{(?:title|category|site)\})/g

export type TitleVars = {
  title: string
  category?: string | null
  site: string
}

/** 解析后台设置值为模板；未配置或为空时回退默认模板。 */
export function resolveTitleTemplate(value: unknown): string {
  return typeof value === 'string' && value.trim() ? value.trim() : DEFAULT_TITLE_TEMPLATE
}

export function renderPageTitle(template: unknown, vars: TitleVars): string {
  const source = resolveTitleTemplate(template)
  const values: Record<string, string> = {
    title: vars.title ?? '',
    category: vars.category ?? '',
    site: vars.site ?? '',
  }

  // 按占位符切分：[字面量, 占位符, 字面量, 占位符, ..., 字面量]
  const parts = source.split(PLACEHOLDER_PATTERN)
  const output: string[] = []
  // 当前占位符之前的字面量（通常是分隔符）；每处理完一个占位符就重置
  let pendingLiteral = ''
  // 上一个占位符是否为空：为空时其后紧跟的字面量替换而非追加到 pendingLiteral，
  // 这样 A | {空} | B 只保留一个分隔符，且不会把开头的分隔符透出去
  let previousEmpty = false

  for (const part of parts) {
    const name = part.match(/^\{(title|category|site)\}$/)?.[1]
    if (!name) {
      pendingLiteral = part
      continue
    }
    const value = values[name]
    if (value) {
      // 字面量：前面已有输出时保留；处于开头时仅在上一个占位符非空（即不是被丢弃的分隔符）时保留
      if (output.length || !previousEmpty) output.push(pendingLiteral)
      output.push(value)
      previousEmpty = false
    } else {
      // 占位符为空：不输出，标记后让下一个字面量覆盖当前分隔符
      previousEmpty = true
    }
    pendingLiteral = ''
  }
  // 没有任何占位符生效时退回原始字面量（模板本身不含占位符的情况）
  if (!output.length) return pendingLiteral.trim()
  // 末尾字面量只在前面确有输出时保留
  output.push(pendingLiteral)

  return output.join('').trim()
}

/** 翻页页码后缀：第 2 页起追加「| 第 N 页」，避免列表页各页标题重复。 */
export function withPageNumber(title: string, page: number): string {
  return page > 1 ? `${title} | 第 ${page} 页` : title
}
