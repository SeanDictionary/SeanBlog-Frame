import { createHash, randomUUID } from 'node:crypto'
import { readFile, rm } from 'node:fs/promises'
import path from 'node:path'

import { ArticleStatus, Prisma } from '@prisma/client'
import { revalidateTag } from 'next/cache'

import { badRequest, conflict, notFound } from '@/lib/api/errors'
import {
  deleteArticleContent,
  deleteArticleRevisionMarkdown,
  getArticleContentPath,
  readArticleMarkdown,
  replaceArticleMarkdown,
  writeArticleMarkdown,
  writeArticleMarkdownAtPath,
  writeArticleRevisionMarkdown,
} from '@/lib/content/article-content'
import { fromPrismaArticleCommentsMode, isArticleCommentsMode, toPrismaArticleCommentsMode } from '@/lib/comment-settings'
import { createExcerpt, markdownToHtml } from '@/lib/content/markdown'
import { articleUrls } from '@/lib/search-engine-push'
import { notifySearchEngines } from '@/lib/services/search-engine-push-service'
import { getSiteUrl } from '@/lib/services/setting-service'
import { resolveSlug } from '@/lib/content/slug'
import { createZip, readZip } from '@/lib/content/zip'
import { UPLOADS_DIR, resolveUploadPathFromUrl, writeUniqueFile } from '@/lib/media/storage'
import { getPublicArticleWhere } from '@/lib/services/article-visibility'
import { getPrisma } from '@/lib/prisma'
import { parseSearchTerms, textIncludesAllSearchTerms } from '@/lib/search'
import {
  adminArticleDetailSelect,
  adminArticleSearchSelect,
  adminArticleSummarySelect,
  pageMeta,
  paginate,
  publicArticleDetailSelect,
  publicArticleSearchSelect,
  publicArticleSummarySelect,
  serializeArticleTags,
} from '@/lib/services/shared'
import type { AdminArticleSort, ArticleBulkActionInput, ArticleImportInput, ArticleInput, ArticleUpdateInput, PublicArticleSort } from '@/lib/validations/cms'

type PrismaExecutor = ReturnType<typeof getPrisma> | Prisma.TransactionClient
type ArticleContentSource = {
  contentPath: string | null
  contentMarkdown: string | null
}

type ArticleWithTags<T> = T & {
  tags: Array<{ tag: { id: string; name: string; slug: string; description: string | null } }>
}

type PublicArticleSummaryRecord = Prisma.ArticleGetPayload<{ select: typeof publicArticleSummarySelect }>
export type PublicArticleListItem = Omit<PublicArticleSummaryRecord, keyof ArticleContentSource | 'tags'> & {
  tags: Array<{ id: string; name: string; slug: string; description: string | null }>
}
/** 文章详情（含正文源与渲染结果）的公开结构，供模板 ctx 类型引用 */
export type PublicArticleDetail = Awaited<ReturnType<typeof getPublicArticleBySlug>>
export type PublicArticleNavigation = Awaited<ReturnType<typeof getPublicArticleNavigation>>

export type PaginatedPublicArticles = {
  items: PublicArticleListItem[]
  meta: ReturnType<typeof pageMeta>
}

/** 生成搜索文本：标题 + 摘要 + 纯文本正文（去 Markdown 符号） */
function buildSearchText(title: string, excerpt: string, markdown: string): string {
  // 简单去 Markdown 符号：代码块、标题、列表、链接、图片、粗体/斜体
  const plainText = markdown
    .replace(/```[\s\S]*?```/g, ' ') // 代码块
    .replace(/`[^`]+`/g, ' ') // 行内代码
    .replace(/#{1,6}\s/g, ' ') // 标题
    .replace(/\*{1,3}([^*]+)\*{1,3}/g, '$1') // 粗体/斜体
    .replace(/_{1,3}([^_]+)_{1,3}/g, '$1') // 下划线粗体/斜体
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1') // 链接
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1') // 图片
    .replace(/[-*+]\s/g, ' ') // 列表
    .replace(/\d+\.\s/g, ' ') // 有序列表
    .replace(/>\s/g, ' ') // 引用
    .replace(/\n+/g, ' ') // 换行
    .replace(/\s+/g, ' ')
    .trim()

  return [title, excerpt, plainText].filter(Boolean).join(' ')
}

function buildArticleData(input: ArticleInput | ArticleUpdateInput, options: { generateSlugFromTitle?: boolean } = {}) {
  const data: Prisma.ArticleUncheckedUpdateInput = {}

  if (input.title !== undefined) {
    data.title = input.title
  }

  if (input.slug !== undefined) {
    data.slug = resolveSlug({ slug: input.slug })
  } else if (options.generateSlugFromTitle && input.title !== undefined) {
    data.slug = resolveSlug({ title: input.title })
  }

  // 摘要为空 → 由正文自动生成并标记 excerptAuto；填写了摘要 → 视为手动撰写，不再自动重算
  if (input.excerpt === undefined || input.excerpt === null || (typeof input.excerpt === 'string' && !input.excerpt.trim())) {
    if (input.contentMarkdown !== undefined) {
      data.excerpt = createExcerpt(input.contentMarkdown, 200)
      data.excerptAuto = true
    }
  } else {
    data.excerpt = input.excerpt
    data.excerptAuto = false
  }

  if (input.coverImage !== undefined) {
    data.coverImage = input.coverImage
  }

  if (input.status !== undefined) {
    data.status = input.status

    if (input.status === ArticleStatus.PUBLISHED) {
      data.publishedAt = input.publishedAt ?? new Date()
    }

    if (input.status !== ArticleStatus.PUBLISHED) {
      data.publishedAt = input.publishedAt ?? null
    }
  }

  if (input.commentsMode !== undefined) {
    data.commentsMode = toPrismaArticleCommentsMode(input.commentsMode)
  }

  if (input.publishedAt !== undefined && input.status === undefined) {
    data.publishedAt = input.publishedAt
  }

  if (input.metaTitle !== undefined) {
    data.metaTitle = input.metaTitle
  }

  if (input.metaDescription !== undefined) {
    data.metaDescription = input.metaDescription
  }

  if (input.metaKeywords !== undefined) {
    data.metaKeywords = input.metaKeywords
  }

  if (input.isPinned !== undefined) {
    data.isPinned = input.isPinned
  }

  if (input.isPage !== undefined) {
    data.isPage = input.isPage
  }

  if (input.categoryId !== undefined) {
    data.categoryId = input.categoryId
  }

  return data
}

async function readMarkdownFromStorage(article: ArticleContentSource) {
  if (article.contentPath) {
    try {
      return await readArticleMarkdown(article.contentPath)
    } catch (error) {
      if (article.contentMarkdown === null) {
        throw error
      }
    }
  }

  if (article.contentMarkdown !== null) {
    return article.contentMarkdown
  }

  throw badRequest('Article content is unavailable.')
}

function withoutContentSource<
  T extends ArticleContentSource & { tags: Array<{ tag: { id: string; name: string; slug: string; description: string | null } }> }
>(article: T): Omit<T, keyof ArticleContentSource | 'tags'> & { tags: Array<{ id: string; name: string; slug: string; description: string | null }> } {
  const { contentPath: _contentPath, contentMarkdown: _contentMarkdown, tags, ...rest } = article

  return {
    ...rest,
    tags: tags.map((item) => item.tag),
  }
}

async function withPublicArticleListExcerpt(article: PublicArticleSummaryRecord): Promise<PublicArticleListItem> {
  const serialized = withoutContentSource(article)

  if (serialized.excerpt) {
    return serialized
  }

  return {
    ...serialized,
    excerpt: createExcerpt(await readMarkdownFromStorage(article), 200),
  }
}

async function getPublicArticleRecord(slug: string) {
  return getPrisma().article.findFirst({
    where: {
      slug,
      ...getPublicArticleWhere(),
    },
    select: publicArticleDetailSelect,
  })
}

async function getAdminArticleRecord(id: string) {
  return getPrisma().article.findUnique({
    where: { id },
    select: adminArticleDetailSelect,
  })
}

async function withPublicArticleContent(article: NonNullable<Awaited<ReturnType<typeof getPublicArticleRecord>>>) {
  // 优先用已渲染的 contentHtml（保存时生成），避免每请求重渲染 Shiki
  if (article.contentHtml) {
    return {
      ...withoutContentSource(article),
      contentHtml: article.contentHtml,
    }
  }
  // 回退：旧文章无 contentHtml 时实时渲染（迁移后此分支可移除）
  const markdown = await readMarkdownFromStorage(article)
  return {
    ...withoutContentSource(article),
    contentHtml: await markdownToHtml(markdown),
  }
}

async function withAdminArticleContent(article: NonNullable<Awaited<ReturnType<typeof getAdminArticleRecord>>>) {
  const markdown = await readMarkdownFromStorage(article)

  return {
    ...withoutContentSource(article),
    contentMarkdown: markdown,
    contentHtml: await markdownToHtml(markdown),
  }
}

async function createRevision(articleId: string, title: string, markdown: string, changeNote?: string | null) {
  const prisma = getPrisma()
  const latest = await prisma.articleRevision.findFirst({
    where: { articleId },
    orderBy: { version: 'desc' },
    select: { version: true },
  })
  const revision = await prisma.articleRevision.create({
    data: {
      articleId,
      title,
      contentPath: null,
      version: (latest?.version ?? 0) + 1,
      changeNote,
    },
  })

  let revisionContentPath: string | null = null

  try {
    revisionContentPath = await writeArticleRevisionMarkdown(articleId, revision.id, markdown)

    return await prisma.articleRevision.update({
      where: { id: revision.id },
      data: { contentPath: revisionContentPath },
    })
  } catch (error) {
    if (revisionContentPath) {
      await deleteArticleRevisionMarkdown(revisionContentPath).catch(() => undefined)
    }

    await prisma.articleRevision.delete({ where: { id: revision.id } }).catch(() => undefined)
    throw error
  }
}

async function deleteRevisionContent(revision: { id: string; contentPath: string | null }) {
  if (revision.contentPath) {
    await deleteArticleRevisionMarkdown(revision.contentPath).catch(() => undefined)
  }

  await getPrisma().articleRevision.delete({ where: { id: revision.id } }).catch(() => undefined)
}

async function syncArticleTags(articleId: string, tagIds: string[], client: PrismaExecutor = getPrisma()) {
  const uniqueTagIds = [...new Set(tagIds)]

  const existing = await client.articleTag.findMany({
    where: { articleId },
    select: { tagId: true },
  })
  const existingTagIds = new Set(existing.map((row) => row.tagId))
  const desiredTagIds = new Set(uniqueTagIds)

  const toRemove = [...existingTagIds].filter((tagId) => !desiredTagIds.has(tagId))
  const toAdd = uniqueTagIds.filter((tagId) => !existingTagIds.has(tagId))

  if (toRemove.length) {
    await client.articleTag.deleteMany({
      where: { articleId, tagId: { in: [...toRemove] } },
    })
  }

  if (toAdd.length) {
    await client.articleTag.createMany({
      data: toAdd.map((tagId) => ({ articleId, tagId })),
    })
  }
}

const SEARCH_CANDIDATE_LIMIT = 200
const ARTICLE_EXPORT_LIMIT = 100
const ARTICLE_ARCHIVE_MAX_BYTES = 25 * 1024 * 1024
const ARTICLE_ARCHIVE_MAX_UNCOMPRESSED_BYTES = 80 * 1024 * 1024
const ARTICLE_ARCHIVE_MAX_FILE_BYTES = 10 * 1024 * 1024
const ARTICLE_ARCHIVE_MAX_ENTRIES = 800
const ARTICLE_ARCHIVE_MAX_ARTICLES = 100
const ARTICLE_ARCHIVE_MEDIA_ROOT = path.join(UPLOADS_DIR, 'article-imports')
const localMediaPattern = /!\[([^\]]*)\]\((\/uploads\/media\/[^)\s]+|\/uploads\/article-imports\/[^)\s]+)\)/g
const importedArticleMediaPattern = /!\[([^\]]*)\]\((image\/article\/[^)\s]+)\)/g
const supportedMediaTypes: Record<string, string> = {
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
}

type ArticleArchiveMetadata = {
  id?: string
  title: string
  slug: string
  excerpt?: string | null
  coverImage?: string | null
  status?: ArticleStatus
  commentsMode?: unknown
  metaTitle?: string | null
  metaDescription?: string | null
  metaKeywords?: string | null
  isPinned?: boolean
  isPage?: boolean
  publishedAt?: string | null
  updatedAt?: string | null
  category?: { name: string; slug: string; description?: string | null } | null
  tags?: Array<{ name: string; slug: string; description?: string | null }>
}

type ParsedArticleArchive = {
  root: string
  metadataPath: string
  markdownPath: string
  metadata: ArticleArchiveMetadata
  markdown: string
  files: Map<string, Buffer>
}

type ImportedMediaFile = {
  sourcePath: string
  filename: string
  mimeType: string
  data: Buffer
}

function getSafeArchiveRoot(slug: string) {
  const safeSlug = slug.replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '') || 'article'
  return safeSlug
}

function normalizeArchivePath(value: string) {
  return value.replaceAll('\\', '/').replace(/^\/+/, '')
}

function isIgnoredArchivePath(value: string) {
  const normalized = normalizeArchivePath(value)
  const segments = normalized.split('/').filter(Boolean)

  return segments.some((segment) => segment === '__MACOSX' || segment.startsWith('.'))
}

function getMimeTypeFromFilename(filename: string) {
  return supportedMediaTypes[path.extname(filename).toLowerCase()]
}

function getLocalPublicFilePath(url: string) {
  return resolveUploadPathFromUrl(url)
}

function getUniqueArchiveMediaPath(basePath: string, usedPaths: Set<string>) {
  const normalized = normalizeArchivePath(basePath)
  const extension = path.posix.extname(normalized)
  const basename = normalized.slice(0, normalized.length - extension.length)
  let candidate = normalized
  let index = 2

  while (usedPaths.has(candidate)) {
    candidate = `${basename}-${index}${extension}`
    index += 1
  }

  usedPaths.add(candidate)
  return candidate
}

function normalizeOptionalString(value: unknown) {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function parseArchiveMetadata(value: unknown, metadataPath: string): ArticleArchiveMetadata {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw badRequest(`${metadataPath} must be a JSON object.`, 'INVALID_ARTICLE_METADATA')
  }

  const record = value as Record<string, unknown>
  const title = normalizeOptionalString(record.title)
  const slug = normalizeOptionalString(record.slug)

  if (!title || !slug) {
    throw badRequest(`${metadataPath} must include title and slug.`, 'INVALID_ARTICLE_METADATA')
  }

  const status = record.status === 'PUBLISHED' || record.status === 'ARCHIVED' || record.status === 'DRAFT'
    ? record.status
    : ArticleStatus.DRAFT
  const category = record.category && typeof record.category === 'object' && !Array.isArray(record.category)
    ? record.category as Record<string, unknown>
    : null
  const tags = Array.isArray(record.tags) ? record.tags : []

  return {
    id: normalizeOptionalString(record.id) ?? undefined,
    title,
    slug,
    excerpt: normalizeOptionalString(record.excerpt),
    coverImage: normalizeOptionalString(record.coverImage),
    status,
    commentsMode: record.commentsMode,
    metaTitle: normalizeOptionalString(record.metaTitle),
    metaDescription: normalizeOptionalString(record.metaDescription),
    metaKeywords: normalizeOptionalString(record.metaKeywords),
    isPinned: record.isPinned === true,
    isPage: record.isPage === true,
    publishedAt: normalizeOptionalString(record.publishedAt),
    updatedAt: normalizeOptionalString(record.updatedAt),
    category: category
      ? {
          name: normalizeOptionalString(category.name) ?? '',
          slug: normalizeOptionalString(category.slug) ?? '',
          description: normalizeOptionalString(category.description),
        }
      : null,
    tags: tags.flatMap((tag) => {
      if (!tag || typeof tag !== 'object' || Array.isArray(tag)) return []
      const tagRecord = tag as Record<string, unknown>
      const name = normalizeOptionalString(tagRecord.name)
      const tagSlug = normalizeOptionalString(tagRecord.slug)
      const description = normalizeOptionalString(tagRecord.description)
      return name && tagSlug ? [{ name, slug: tagSlug, description }] : []
    }),
  }
}

function parseArticleArchives(zipBuffer: Buffer) {
  const entries = readZip(zipBuffer, {
    maxEntries: ARTICLE_ARCHIVE_MAX_ENTRIES,
    maxCompressedBytes: ARTICLE_ARCHIVE_MAX_BYTES,
    maxUncompressedBytes: ARTICLE_ARCHIVE_MAX_UNCOMPRESSED_BYTES,
    maxFileBytes: ARTICLE_ARCHIVE_MAX_FILE_BYTES,
  }).filter((entry) => !entry.directory && !isIgnoredArchivePath(entry.path))
  const files = new Map(entries.map((entry) => [entry.path, entry.data]))
  const metadataPaths = entries.map((entry) => entry.path).filter((entryPath) => entryPath.endsWith('article.json'))

  if (!metadataPaths.length) {
    throw badRequest('ZIP archive must contain article.json.', 'MISSING_ARTICLE_JSON')
  }

  if (metadataPaths.length > ARTICLE_ARCHIVE_MAX_ARTICLES) {
    throw badRequest('ZIP archive contains too many articles.', 'TOO_MANY_ARTICLES')
  }

  return metadataPaths.map((metadataPath) => {
    const root = metadataPaths.length === 1 && metadataPath === 'article.json'
      ? ''
      : metadataPath.slice(0, -'article.json'.length).replace(/\/$/, '')
    const markdownPath = root ? `${root}/article.md` : 'article.md'
    const markdownData = files.get(markdownPath)
    const metadataData = files.get(metadataPath)

    if (!metadataData) {
      throw badRequest(`${metadataPath} is missing.`, 'MISSING_ARTICLE_JSON')
    }

    if (!markdownData) {
      throw badRequest(`${markdownPath} is missing.`, 'MISSING_ARTICLE_MARKDOWN')
    }

    let parsed: unknown
    try {
      parsed = JSON.parse(metadataData.toString('utf8'))
    } catch {
      throw badRequest(`${metadataPath} is not valid JSON.`, 'INVALID_ARTICLE_METADATA')
    }

    const prefix = root ? `${root}/` : ''
    const articleFiles = new Map<string, Buffer>()

    for (const [entryPath, data] of files.entries()) {
      if (entryPath.startsWith(prefix)) {
        articleFiles.set(entryPath.slice(prefix.length), data)
      }
    }

    return {
      root,
      metadataPath,
      markdownPath,
      metadata: parseArchiveMetadata(parsed, metadataPath),
      markdown: markdownData.toString('utf8'),
      files: articleFiles,
    }
  })
}

async function findOrCreateCategory(metadata: ArticleArchiveMetadata['category'], client: PrismaExecutor) {
  if (!metadata?.name || !metadata.slug) return null

  const slug = resolveSlug({ slug: metadata.slug })
  const existing = await client.category.findFirst({
    where: { OR: [{ slug }, { name: metadata.name }] },
    select: { id: true },
  })
  if (existing) return existing.id

  const created = await client.category.create({
    data: {
      name: metadata.name,
      slug,
      description: metadata.description ?? null,
    },
    select: { id: true },
  })

  return created.id
}

async function findOrCreateTags(tags: NonNullable<ArticleArchiveMetadata['tags']>, client: PrismaExecutor) {
  const tagIds: string[] = []

  for (const tag of tags) {
    const slug = resolveSlug({ slug: tag.slug })
    const existing = await client.tag.findFirst({
      where: { OR: [{ slug }, { name: tag.name }] },
      select: { id: true },
    })

    if (existing) {
      tagIds.push(existing.id)
      continue
    }

    const created = await client.tag.create({ data: { name: tag.name, slug, description: tag.description ?? null }, select: { id: true } })
    tagIds.push(created.id)
  }

  return tagIds
}

async function writeImportedMedia(file: ImportedMediaFile, articleSlug: string, client: PrismaExecutor) {
  const extension = path.extname(file.filename).toLowerCase()
  const digest = createHash('sha1').update(file.data).digest('hex').slice(0, 10)
  const desiredFilename = `${Date.now()}-${randomUUID()}-${digest}${extension}`
  const dirRel = path.posix.join('article-imports', articleSlug)
  const { filename: storedFilename } = await writeUniqueFile(dirRel, desiredFilename, file.data)
  const key = `${dirRel}/${storedFilename}`
  const url = `/uploads/${key}`
  await client.media.create({
    data: {
      filename: file.filename,
      key,
      url,
      size: file.data.length,
      mimeType: file.mimeType,
    },
  })

  return url
}

function collectReferencedImportMedia(markdown: string) {
  const referenced = new Set<string>()

  for (const match of markdown.matchAll(importedArticleMediaPattern)) {
    referenced.add(match[2])
  }

  return referenced
}

function collectArticleImportMedia(archive: ParsedArticleArchive) {
  const mediaFiles: ImportedMediaFile[] = []

  for (const [entryPath, data] of archive.files.entries()) {
    if (!entryPath.startsWith('image/article/')) continue
    const filename = path.posix.basename(entryPath)
    const mimeType = getMimeTypeFromFilename(filename)

    if (!mimeType) {
      throw badRequest(`${archive.root || 'article'} contains unsupported media file: ${entryPath}`, 'UNSUPPORTED_MEDIA_TYPE')
    }

    mediaFiles.push({ sourcePath: entryPath, filename, mimeType, data })
  }

  return mediaFiles
}

function findArchiveCoverFile(archive: ParsedArticleArchive): ImportedMediaFile | null {
  const coverFiles = [...archive.files.entries()]
    .filter(([entryPath]) => entryPath.startsWith('image/cover.'))
    .map(([entryPath, data]) => {
      const filename = path.posix.basename(entryPath)
      const mimeType = getMimeTypeFromFilename(filename)

      if (!mimeType) {
        throw badRequest(`${archive.metadata.slug} contains unsupported cover image type: ${entryPath}`, 'UNSUPPORTED_MEDIA_TYPE')
      }

      return { sourcePath: entryPath, filename, mimeType, data }
    })

  if (coverFiles.length > 1) {
    throw badRequest(`${archive.metadata.slug} contains multiple cover images.`, 'DUPLICATE_COVER_IMAGE')
  }

  return coverFiles[0] ?? null
}

function buildArchiveImportInput(metadata: ArticleArchiveMetadata, markdown: string, categoryId: string | null, tagIds: string[], coverImage: string | null): ArticleInput {
  const commentsMode = isArticleCommentsMode(metadata.commentsMode) ? metadata.commentsMode : 'enabled'

  return {
    id: metadata.id ?? undefined,
    title: metadata.title,
    slug: metadata.slug,
    excerpt: metadata.excerpt ?? null,
    contentMarkdown: markdown,
    coverImage,
    status: metadata.status ?? ArticleStatus.DRAFT,
    commentsMode,
    metaTitle: metadata.metaTitle ?? null,
    metaDescription: metadata.metaDescription ?? null,
    metaKeywords: metadata.metaKeywords ?? null,
    isPinned: metadata.isPinned ?? false,
    isPage: metadata.isPage ?? false,
    categoryId,
    tagIds,
    publishedAt: metadata.publishedAt ? new Date(metadata.publishedAt) : null,
    updatedAt: metadata.updatedAt ? new Date(metadata.updatedAt) : undefined,
  }
}

async function createArticleInTransaction(input: ArticleInput, client: Prisma.TransactionClient, createdArticleIds?: string[]) {
  const data = buildArticleData(input, { generateSlugFromTitle: true })
  const article = await client.article.create({
    data: {
      ...data,
      ...(input.id ? { id: input.id } : {}),
      ...(input.updatedAt ? { updatedAt: input.updatedAt } : {}),
    } as Prisma.ArticleUncheckedCreateInput,
  })
  createdArticleIds?.push(article.id)

  await syncArticleTags(article.id, input.tagIds, client)

  const contentPath = getArticleContentPath(article.id)
  await writeArticleMarkdownAtPath(contentPath, input.contentMarkdown)
  // 与 createArticle / updateArticle 一致：预渲染 contentHtml 并生成 searchText，
  // 否则导入的文章 contentHtml 为 NULL（每请求实时 Shiki 渲染 ~800ms）、
  // searchText 为 NULL（搜索基于该列 ILIKE，搜不到）。
  const contentHtml = await markdownToHtml(input.contentMarkdown)
  const searchText = buildSearchText(article.title, input.excerpt ?? '', input.contentMarkdown)
  await client.article.update({ where: { id: article.id }, data: { contentPath, contentHtml: contentHtml, searchText, ...(input.updatedAt ? { updatedAt: input.updatedAt } : {}) } })

  const revision = await client.articleRevision.create({
    data: {
      articleId: article.id,
      title: article.title,
      contentPath: null,
      version: 1,
      changeNote: input.changeNote ?? 'Imported article',
    },
  })
  const revisionContentPath = await writeArticleRevisionMarkdown(article.id, revision.id, input.contentMarkdown)
  await client.articleRevision.update({ where: { id: revision.id }, data: { contentPath: revisionContentPath } })

  return article
}

async function importArchiveArticle(archive: ParsedArticleArchive, client: Prisma.TransactionClient, createdArticleIds?: string[]) {
  const slug = resolveSlug({ slug: archive.metadata.slug })
  const coverFile = findArchiveCoverFile(archive)
  const hasExternalCover = Boolean(archive.metadata.coverImage)

  if (coverFile && hasExternalCover) {
    throw badRequest(`${archive.metadata.slug} cannot include both image/cover.jpg and coverImage URL.`, 'DUPLICATE_COVER_IMAGE')
  }

  const mediaFiles = collectArticleImportMedia(archive)
  const referencedMedia = collectReferencedImportMedia(archive.markdown)
  const availableMediaPaths = new Set(mediaFiles.map((file) => file.sourcePath))

  for (const mediaPath of referencedMedia) {
    if (!availableMediaPaths.has(mediaPath)) {
      throw badRequest(`${archive.metadata.slug} references missing media file ${mediaPath}.`, 'MISSING_MEDIA_FILE')
    }
  }

  const categoryId = await findOrCreateCategory(archive.metadata.category, client)
  const tagIds = await findOrCreateTags(archive.metadata.tags ?? [], client)
  const mediaUrlBySourcePath = new Map<string, string>()

  for (const mediaFile of mediaFiles) {
    mediaUrlBySourcePath.set(mediaFile.sourcePath, await writeImportedMedia(mediaFile, slug, client))
  }

  const coverImage = coverFile
    ? await writeImportedMedia(coverFile, slug, client)
    : archive.metadata.coverImage ?? null
  const markdown = archive.markdown.replace(importedArticleMediaPattern, (match, alt: string, mediaPath: string) => {
    const url = mediaUrlBySourcePath.get(mediaPath)
    return url ? `![${alt}](${url})` : match
  })
  const input = buildArchiveImportInput({ ...archive.metadata, slug }, markdown, categoryId, tagIds, coverImage)
  const article = await createArticleInTransaction(input, client, createdArticleIds)

  return { id: article.id, title: article.title, slug: article.slug }
}

async function collectArticleExportEntries(article: Awaited<ReturnType<typeof getAdminArticleById>>, root: string) {
  const entries: Array<{ path: string; data: Buffer }> = []
  const usedMediaPaths = new Set<string>()
  let coverImage = article.coverImage
  let markdown = article.contentMarkdown

  if (article.coverImage) {
    const coverPath = getLocalPublicFilePath(article.coverImage)

    if (coverPath) {
      const extension = path.extname(coverPath).toLowerCase() || '.jpg'
      const archiveCoverPath = `image/cover${extension}`
      entries.push({ path: `${root}/${archiveCoverPath}`, data: await readFile(coverPath) })
      coverImage = null
    }
  }

  const replacements = new Map<string, string>()
  const matches = [...markdown.matchAll(localMediaPattern)]

  for (const match of matches) {
    const sourceUrl = match[2]
    if (replacements.has(sourceUrl)) continue

    const absolutePath = getLocalPublicFilePath(sourceUrl)
    if (!absolutePath) continue

    try {
      const filename = path.basename(absolutePath)
      const archivePath = getUniqueArchiveMediaPath(`image/article/${filename}`, usedMediaPaths)
      entries.push({ path: `${root}/${archivePath}`, data: await readFile(absolutePath) })
      replacements.set(sourceUrl, archivePath)
    } catch {
      throw badRequest(`${article.slug} references a local media file that cannot be read: ${sourceUrl}`, 'MEDIA_EXPORT_FAILED')
    }
  }

  markdown = markdown.replace(localMediaPattern, (match, alt: string, sourceUrl: string) => {
    const replacement = replacements.get(sourceUrl)
    return replacement ? `![${alt}](${replacement})` : match
  })

  const metadata = {
    id: article.id,
    title: article.title,
    slug: article.slug,
    excerpt: article.excerpt,
    coverImage,
    status: article.status,
    commentsMode: fromPrismaArticleCommentsMode(article.commentsMode),
    metaTitle: article.metaTitle,
    metaDescription: article.metaDescription,
    metaKeywords: article.metaKeywords,
    isPinned: article.isPinned,
    isPage: article.isPage,
    publishedAt: article.publishedAt?.toISOString() ?? null,
    updatedAt: article.updatedAt?.toISOString() ?? null,
    category: article.category
      ? {
          name: article.category.name,
          slug: article.category.slug,
        }
      : null,
    tags: article.tags.map((tag) => ({ name: tag.name, slug: tag.slug, description: tag.description ?? null })),
  }

  return [
    { path: `${root}/article.json`, data: Buffer.from(JSON.stringify(metadata, null, 2), 'utf8') },
    { path: `${root}/article.md`, data: Buffer.from(markdown, 'utf8') },
    ...entries,
  ]
}

function getPublicArticleOrderBy(sort: Exclude<PublicArticleSort, 'commentCount'>): Prisma.ArticleOrderByWithRelationInput[] {
  if (sort === 'updatedAt') {
    return [{ updatedAt: 'desc' }, { publishedAt: 'desc' }]
  }

  if (sort === 'viewCount') {
    return [{ viewCount: 'desc' }, { publishedAt: 'desc' }]
  }

  return [{ isPinned: 'desc' }, { publishedAt: 'desc' }]
}

function getAdminArticleOrderBy(sort: AdminArticleSort, order: 'asc' | 'desc'): Prisma.ArticleOrderByWithRelationInput[] {
  if (sort === 'title') {
    return [{ title: order }, { updatedAt: 'desc' }]
  }

  return [{ [sort]: order }, { updatedAt: 'desc' }]
}

async function articleMatchesQuery(
  article: ArticleContentSource & {
    title: string
    excerpt: string | null
    category?: { name: string; slug: string } | null
    tags?: Array<{ tag?: { name: string; slug: string }; name?: string; slug?: string }>
  },
  searchTerms: string[],
) {
  const tagText = article.tags
    ?.map((item) => {
      const tag = item.tag ?? item
      return `${tag.name ?? ''} ${tag.slug ?? ''}`
    })
    .join(' ') ?? ''
  const searchableMetadata = [
    article.title,
    article.excerpt,
    article.category?.name,
    article.category?.slug,
    tagText,
  ].filter(Boolean).join(' ')

  if (textIncludesAllSearchTerms(searchableMetadata, searchTerms)) {
    return true
  }

  return textIncludesAllSearchTerms(await readMarkdownFromStorage(article), searchTerms)
}

export async function listPublicArticles(input: { page: number; pageSize: number; category?: string; tag?: string; sort?: PublicArticleSort; hidePages?: boolean }): Promise<PaginatedPublicArticles> {
  const prisma = getPrisma()
  const sort = input.sort ?? 'publishedAt'
  const where: Prisma.ArticleWhereInput = {
    ...getPublicArticleWhere(),
    ...(input.hidePages ? { isPage: false } : {}),
    ...(input.category
      ? {
          category: {
            slug: input.category,
          },
        }
      : {}),
    ...(input.tag
      ? {
          tags: {
            some: {
              tag: {
                slug: input.tag,
              },
            },
          },
        }
      : {}),
  }

  if (sort === 'commentCount') {
    const [allItems, total] = await Promise.all([
      prisma.article.findMany({
        where,
        select: publicArticleSummarySelect,
      }),
      prisma.article.count({ where }),
    ])
    const sortedItems = [...allItems].sort((left, right) => {
      const commentDifference = right._count.comments - left._count.comments

      if (commentDifference !== 0) {
        return commentDifference
      }

      return (right.publishedAt?.getTime() ?? 0) - (left.publishedAt?.getTime() ?? 0)
    })
    const start = (input.page - 1) * input.pageSize
    const serializedItems = await Promise.all(sortedItems.slice(start, start + input.pageSize).map(withPublicArticleListExcerpt))

    return {
      items: serializedItems,
      meta: pageMeta(total, input.page, input.pageSize),
    }
  }

  const [items, total] = await Promise.all([
    prisma.article.findMany({
      where,
      ...paginate(input.page, input.pageSize),
      orderBy: getPublicArticleOrderBy(sort),
      select: publicArticleSummarySelect,
    }),
    prisma.article.count({ where }),
  ])

  const serializedItems = await Promise.all(items.map(withPublicArticleListExcerpt))

  return {
    items: serializedItems,
    meta: pageMeta(total, input.page, input.pageSize),
  }
}

export async function listAdminArticles(input: {
  page: number
  pageSize: number
  status?: ArticleStatus
  category?: string
  tag?: string
  q?: string
  sort?: AdminArticleSort
  order?: 'asc' | 'desc'
}) {
  const prisma = getPrisma()
  const sort = input.sort ?? 'updatedAt'
  const order = input.order ?? 'desc'
  const where: Prisma.ArticleWhereInput = {
    ...(input.status ? { status: input.status } : {}),
    ...(input.category ? { category: { slug: input.category } } : {}),
    ...(input.tag ? { tags: { some: { tag: { slug: input.tag } } } } : {}),
  }

  if (!input.q) {
    const [items, total] = await Promise.all([
      prisma.article.findMany({
        where,
        ...paginate(input.page, input.pageSize),
        orderBy: getAdminArticleOrderBy(sort, order),
        select: adminArticleSummarySelect,
      }),
      prisma.article.count({ where }),
    ])

    return {
      items: items.map(serializeArticleTags),
      meta: pageMeta(total, input.page, input.pageSize),
    }
  }

  // 用 searchText 列做 ILIKE 模糊匹配
  const searchTerms = parseSearchTerms(input.q)
  const searchWhere: Prisma.ArticleWhereInput = {
    ...where,
    ...(searchTerms.length > 0
      ? {
          OR: searchTerms.map((term) => ({
            searchText: { contains: term, mode: 'insensitive' } as Prisma.StringFilter,
          })),
        }
      : {}),
  }

  const [items, total] = await Promise.all([
    prisma.article.findMany({
      where: searchWhere,
      ...paginate(input.page, input.pageSize),
      orderBy: getAdminArticleOrderBy(sort, order),
      select: adminArticleSummarySelect,
    }),
    prisma.article.count({ where: searchWhere }),
  ])

  return {
    items: items.map(serializeArticleTags),
    meta: pageMeta(total, input.page, input.pageSize),
  }
}

function bulkStatusData(action: ArticleBulkActionInput['action']): Prisma.ArticleUncheckedUpdateInput | null {
  if (action === 'publish') {
    return { status: ArticleStatus.PUBLISHED, publishedAt: new Date() }
  }

  if (action === 'draft') {
    return { status: ArticleStatus.DRAFT, publishedAt: null }
  }

  if (action === 'archive') {
    return { status: ArticleStatus.ARCHIVED, publishedAt: null }
  }

  return null
}

export async function bulkUpdateArticles(input: ArticleBulkActionInput) {
  if (input.action === 'delete') {
    const articles = await getPrisma().article.findMany({
      where: { id: { in: input.ids } },
      select: { id: true, contentPath: true },
    })

    await getPrisma().article.deleteMany({ where: { id: { in: input.ids } } })
    await Promise.all(articles.map((article) => (article.contentPath ? deleteArticleContent(article.contentPath).catch(() => undefined) : undefined)))

    return { count: articles.length }
  }

  const data = bulkStatusData(input.action)
  if (!data) throw badRequest('Unsupported bulk article action.')

  // 批量改状态属于管理操作而非内容变化：用原生 SQL 绕过 @updatedAt，保留文章更新时间
  const idList = input.ids as string[]
  const result = await getPrisma().$executeRaw`
    UPDATE "Article"
    SET "status" = ${data.status!}::"ArticleStatus", "publishedAt" = ${data.publishedAt ?? null}
    WHERE "id" IN (${Prisma.join(idList)})
  `

  return { count: result }
}

export async function exportAdminArticles(input: {
  ids: string[]
}) {
  const uniqueIds = [...new Set(input.ids)]

  if (!uniqueIds.length) {
    throw badRequest('Select at least one article to export.', 'NO_ARTICLES_SELECTED')
  }

  if (uniqueIds.length > ARTICLE_EXPORT_LIMIT) {
    throw badRequest(`You can export up to ${ARTICLE_EXPORT_LIMIT} articles at a time.`, 'TOO_MANY_ARTICLES')
  }

  const records = await getPrisma().article.findMany({
    where: { id: { in: uniqueIds } },
    select: { id: true },
  })
  const existingIds = new Set(records.map((article) => article.id))
  const missingIds = uniqueIds.filter((id) => !existingIds.has(id))

  if (missingIds.length) {
    throw notFound(`Selected articles were not found: ${missingIds.join(', ')}`)
  }

  const articles = await Promise.all(uniqueIds.map((id) => getAdminArticleById(id)))
  const entries = (
    await Promise.all(
      articles.map((article) => collectArticleExportEntries(article, uniqueIds.length === 1 ? '' : getSafeArchiveRoot(article.slug))),
    )
  ).flat()
  const filename = uniqueIds.length === 1 ? `${getSafeArchiveRoot(articles[0].slug)}.zip` : 'articles.zip'

  return {
    filename,
    buffer: createZip(entries),
    count: articles.length,
  }
}

export async function importAdminArticles(input: ArticleImportInput) {
  const slugs = input.articles.map((article) => resolveSlug({ slug: article.slug }))

  if (new Set(slugs).size !== slugs.length) {
    throw conflict('Import contains duplicate article slugs.')
  }

  const existing = await getPrisma().article.findMany({
    where: { slug: { in: slugs } },
    select: { slug: true },
  })

  if (existing.length) {
    throw conflict(`Article slug already exists: ${existing.map((article) => article.slug).join(', ')}`)
  }

  // 检查 ID 重复，跳过重复的
  const articlesToImport = []
  const skippedIds: string[] = []
  
  if (input.articles.some(a => a.id)) {
    const ids = input.articles.filter(a => a.id).map(a => a.id!)
    const existingIds = await getPrisma().article.findMany({
      where: { id: { in: ids } },
      select: { id: true },
    })
    const existingIdSet = new Set(existingIds.map(a => a.id))
    
    for (const articleInput of input.articles) {
      if (articleInput.id && existingIdSet.has(articleInput.id)) {
        skippedIds.push(articleInput.id)
      } else {
        articlesToImport.push(articleInput)
      }
    }
  } else {
    articlesToImport.push(...input.articles)
  }

  const articles = []

  try {
    for (const articleInput of articlesToImport) {
      articles.push(await createArticle(articleInput))
    }
  } catch (error) {
    // 部分文章已创建（含正文文件），回滚已建项避免孤儿
    await Promise.all(articles.map((article) => deleteArticle(article.id).catch(() => undefined)))
    throw error
  }

  return { count: articles.length, articles, skippedIds }
}

export async function importAdminArticlesArchive(buffer: Buffer) {
  const archives = parseArticleArchives(buffer)
  const slugs = archives.map((archive) => resolveSlug({ slug: archive.metadata.slug }))

  if (new Set(slugs).size !== slugs.length) {
    throw conflict('Import contains duplicate article slugs.')
  }

  const existing = await getPrisma().article.findMany({ where: { slug: { in: slugs } }, select: { slug: true } })

  if (existing.length) {
    throw conflict(`Article slug already exists: ${existing.map((article) => article.slug).join(', ')}`)
  }

  // 检查 ID 重复，跳过重复的
  const archivesToImport: ParsedArticleArchive[] = []
  const skippedIds: string[] = []
  
  const ids = archives.filter(a => a.metadata.id).map(a => a.metadata.id!)
  if (ids.length > 0) {
    const existingIds = await getPrisma().article.findMany({
      where: { id: { in: ids } },
      select: { id: true },
    })
    const existingIdSet = new Set(existingIds.map(a => a.id))
    
    for (const archive of archives) {
      if (archive.metadata.id && existingIdSet.has(archive.metadata.id)) {
        skippedIds.push(archive.metadata.id)
      } else {
        archivesToImport.push(archive)
      }
    }
  } else {
    archivesToImport.push(...archives)
  }

  const createdArticleIds: string[] = []

  try {
    const articles = await getPrisma().$transaction(async (tx) => {
      const imported = []

      for (const archive of archivesToImport) {
        imported.push(await importArchiveArticle(archive, tx, createdArticleIds))
      }

      return imported
    })

    return { count: articles.length, articles, skippedIds }
  } catch (error) {
    await Promise.all([
      ...slugs.map((slug) => rm(path.join(ARTICLE_ARCHIVE_MEDIA_ROOT, slug), { recursive: true, force: true }).catch(() => undefined)),
      ...createdArticleIds.map((id) => deleteArticleContent(getArticleContentPath(id)).catch(() => undefined)),
    ])
    throw error
  }
}

/**
 * 原地回填文章的 contentHtml / searchText。
 *
 * 0.5.0 之前导入的文章这两列为 NULL（导入路径未回填），导致搜索（基于 searchText 列
 * ILIKE）搜不到、文章页（contentHtml 缺省时）每请求实时 Shiki 渲染。升级后跑一次
 * 本函数即可在不删文章、不丢评论/修订/访问记录的前提下补齐。幂等：默认只处理仍有
 * NULL 的行；`force: true` 时全量重渲染（用于 buildSearchText 逻辑变更后重建索引）。
 */
export async function backfillArticleSearchContent(options: { force?: boolean; limit?: number } = {}) {
  const prisma = getPrisma()
  const where: Prisma.ArticleWhereInput = options.force
    ? {}
    : { OR: [{ searchText: null }, { contentHtml: null }] }

  const articles = await prisma.article.findMany({
    where,
    select: {
      id: true,
      title: true,
      excerpt: true,
      contentPath: true,
      contentMarkdown: true,
      searchText: true,
      contentHtml: true,
    },
    take: options.limit,
    orderBy: { createdAt: 'asc' },
  })

  let processed = 0
  let skipped = 0
  const errors: Array<{ id: string; title: string; reason: string }> = []

  for (const article of articles) {
    if (!options.force && article.searchText != null && article.contentHtml != null) {
      skipped++
      continue
    }
    try {
      await rerenderArticleContent(article)
      processed++
    } catch (error) {
      errors.push({
        id: article.id,
        title: article.title,
        reason: error instanceof Error ? error.message : String(error),
      })
    }
  }

  return {
    processed,
    skipped,
    errored: errors.length,
    total: articles.length,
    errors: errors.slice(0, 20),
  }
}

export async function getPublicArticleNavigation(slug: string, order: 'publishedAt' | 'updatedAt' = 'publishedAt') {
  const prisma = getPrisma()
  const where = getPublicArticleWhere()

  // 获取当前文章的排序字段值
  const current = await prisma.article.findFirst({
    where: { slug, ...where },
    select: { id: true, title: true, publishedAt: true, updatedAt: true },
  })

  if (!current) {
    throw notFound('Article not found.')
  }

  const orderField = order === 'updatedAt' ? 'updatedAt' : 'publishedAt'
  const orderValue = current[orderField]

  // previous（列表中前一篇）= 排序字段值更大（更新）的文章
  const previous = await prisma.article.findFirst({
    where: {
      ...where,
      [orderField]: { gt: orderValue },
    },
    orderBy: [{ [orderField]: 'asc' }, { title: 'asc' }],
    select: { title: true, slug: true },
  })

  // next（列表中后一篇）= 排序字段值更小（更旧）的文章
  const next = await prisma.article.findFirst({
    where: {
      ...where,
      [orderField]: { lt: orderValue },
    },
    orderBy: [{ [orderField]: 'desc' }, { title: 'desc' }],
    select: { title: true, slug: true },
  })

  return { previous, next }
}

export async function getPublicArticleBySlug(slug: string) {
  const article = await getPublicArticleRecord(slug)

  if (!article) {
    throw notFound('Article not found.')
  }

  return withPublicArticleContent(article)
}

export async function getAdminArticleById(id: string) {
  const article = await getAdminArticleRecord(id)

  if (!article) {
    throw notFound('Article not found.')
  }

  return withAdminArticleContent(article)
}

export async function getAdminArticleRevision(articleId: string, revisionId: string) {
  const revision = await getPrisma().articleRevision.findFirst({
    where: {
      id: revisionId,
      articleId,
    },
    select: {
      id: true,
      articleId: true,
      title: true,
      version: true,
      changeNote: true,
      contentPath: true,
      contentMarkdown: true,
      createdAt: true,
    },
  })

  if (!revision) {
    throw notFound('Article revision not found.')
  }

  const contentMarkdown = await readMarkdownFromStorage(revision)

  return {
    id: revision.id,
    articleId: revision.articleId,
    title: revision.title,
    version: revision.version,
    changeNote: revision.changeNote,
    createdAt: revision.createdAt,
    contentMarkdown,
    contentHtml: await markdownToHtml(contentMarkdown),
  }
}

export async function createArticle(input: ArticleInput) {
  const prisma = getPrisma()
  const data = buildArticleData(input, { generateSlugFromTitle: true })
  let articleId: string | null = null
  let contentPath: string | null = null

  try {
    const article = await prisma.$transaction(async (tx) => {
      const created = await tx.article.create({
        data: {
          ...data,
          ...(input.id ? { id: input.id } : {}),
          ...(input.updatedAt ? { updatedAt: input.updatedAt } : {}),
        } as Prisma.ArticleUncheckedCreateInput,
      })

      await syncArticleTags(created.id, input.tagIds, tx)

      return created
    })
    articleId = article.id
    contentPath = await writeArticleMarkdown(article.id, input.contentMarkdown)

    // 渲染 contentHtml 并生成 searchText（用于搜索）
    const contentHtml = await markdownToHtml(input.contentMarkdown)
    const searchText = buildSearchText(article.title, input.excerpt ?? '', input.contentMarkdown)

    await prisma.article.update({
      where: { id: article.id },
      data: { contentPath, contentHtml: contentHtml, searchText },
    })
    await createRevision(article.id, article.title, input.contentMarkdown, input.changeNote ?? 'Initial version')

    // 失效侧边栏缓存
    revalidateTag('sidebar', 'default')

    const result = await getAdminArticleById(article.id)
    notifySearchEnginesForArticle(result, 'create')
    return result
  } catch (error) {
    if (articleId) {
      await prisma.article.delete({ where: { id: articleId } }).catch(() => undefined)
    }

    if (contentPath) {
      await deleteArticleContent(contentPath).catch(() => undefined)
    }

    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw conflict('Article slug already exists.')
    }

    throw error
  }
}

export async function updateArticle(id: string, input: ArticleUpdateInput) {
  const prisma = getPrisma()
  const existing = await prisma.article.findUnique({
    where: { id },
    select: {
      id: true,
      title: true,
      contentPath: true,
      contentMarkdown: true,
      updatedAt: true,
    },
  })

  if (!existing) {
    throw notFound('Article not found.')
  }

  const data = buildArticleData(input)
  const contentChanged = input.contentMarkdown !== undefined
  // 更新时间只反映内容变化（正文或标题）；仅改 SEO / 分类标签 / 状态等元数据时保留原值
  const titleChanged = input.title !== undefined && input.title !== existing.title
  const contentTouched = contentChanged || titleChanged
  const previousMarkdown = contentChanged ? await readMarkdownFromStorage(existing) : ''
  const markdown = input.contentMarkdown ?? previousMarkdown
  let contentPath: string | null = null
  let revision: { id: string; contentPath: string | null } | null = null
  let contentHtml: string | null = null
  let searchText: string | null = null

  try {
    if (contentChanged) {
      contentPath = await replaceArticleMarkdown(existing.contentPath ?? getArticleContentPath(id), markdown)
      revision = await createRevision(id, input.title ?? existing.title, markdown, input.changeNote)
      // 渲染 contentHtml 并生成 searchText
      contentHtml = await markdownToHtml(markdown)
      searchText = buildSearchText(input.title ?? existing.title, input.excerpt ?? '', markdown)
    }

    await prisma.$transaction(async (tx) => {
      await tx.article.update({
        where: { id },
        data: {
          ...data,
          // 显式写回旧值可覆盖 Prisma 的 @updatedAt 自动刷新
          ...(contentTouched ? {} : { updatedAt: existing.updatedAt }),
          ...(contentPath ? { contentPath } : {}),
          ...(contentHtml ? { contentHtml: contentHtml } : {}),
          ...(searchText ? { searchText } : {}),
        },
      })

      if (input.tagIds !== undefined) {
        await syncArticleTags(id, input.tagIds, tx)
      }
    })

    // 失效侧边栏缓存
    revalidateTag('sidebar', 'default')

    const result = await getAdminArticleById(id)
    notifySearchEnginesForArticle(result, 'update')
    return result
  } catch (error) {
    if (revision) {
      await deleteRevisionContent(revision)
    }

    if (contentChanged && contentPath) {
      if (existing.contentPath) {
        await replaceArticleMarkdown(existing.contentPath, previousMarkdown).catch(() => undefined)
      } else {
        await deleteArticleContent(contentPath).catch(() => undefined)
      }
    }

    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === 'P2025') {
        throw notFound('Article not found.')
      }

      if (error.code === 'P2002') {
        throw conflict('Article slug already exists.')
      }
    }

    throw error
  }
}

export async function deleteArticle(id: string) {
  const prisma = getPrisma()

  try {
    const article = await prisma.article.delete({
      where: { id },
      select: { contentPath: true },
    })

    if (article.contentPath) {
      await deleteArticleContent(article.contentPath).catch((error) => {
        console.error(`Unable to remove content files for article ${id}.`, error)
      })
    }

    // 失效侧边栏缓存
    revalidateTag('sidebar', 'default')
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
      throw notFound('Article not found.')
    }

    throw error
  }
}

export async function publishArticle(id: string) {
  return updateArticle(id, {
    status: ArticleStatus.PUBLISHED,
    publishedAt: new Date(),
    changeNote: 'Published article',
  })
}

export async function archiveArticle(id: string) {
  return updateArticle(id, {
    status: ArticleStatus.ARCHIVED,
    changeNote: 'Archived article',
  })
}

// 懒回填已发布文章的 searchText：若存在 NULL 行，现算并写库（raw SQL，不触发
// Prisma 的 @updatedAt，故不改动文章的更新时间）。保证搜索结果不依赖回填状态——
// searchText 只是缓存，缓存冷时在搜索路径上即时补齐，只发生一次（补完即纯快路径）；
// 之后新建 / 编辑 / 导入都已在各自写入路径同步生成该列，不会再产生 NULL。
async function ensureSearchIndexWarmed() {
  const prisma = getPrisma()
  const nullWhere: Prisma.ArticleWhereInput = { ...getPublicArticleWhere(), searchText: null }
  if ((await prisma.article.count({ where: nullWhere })) === 0) return 0

  const rows = await prisma.article.findMany({
    where: nullWhere,
    select: { id: true, title: true, excerpt: true, contentPath: true, contentMarkdown: true },
  })

  let filled = 0
  for (const row of rows) {
    try {
      const markdown = await readMarkdownFromStorage(row)
      const text = buildSearchText(row.title, row.excerpt ?? '', markdown)
      await prisma.$executeRaw`UPDATE "Article" SET "searchText" = ${text} WHERE "id" = ${row.id}`
      filled++
    } catch {
      // 单行失败不阻断搜索，跳过该行（下次搜索会重试）
    }
  }
  return filled
}

export async function searchArticles(input: { q: string; page: number; pageSize: number }) {
  const prisma = getPrisma()
  // 懒回填：让搜索结果不依赖索引是否已预热（缓存冷时即时补齐，失败则降级为仅查列）
  await ensureSearchIndexWarmed().catch(() => undefined)
  const searchTerms = parseSearchTerms(input.q)
  // 用 searchText 列做 ILIKE 模糊匹配，避免每请求读盘
  const where: Prisma.ArticleWhereInput = {
    ...getPublicArticleWhere(),
    ...(searchTerms.length > 0
      ? {
          OR: searchTerms.map((term) => ({
            searchText: { contains: term, mode: 'insensitive' } as Prisma.StringFilter,
          })),
        }
      : {}),
  }

  const [items, total] = await Promise.all([
    prisma.article.findMany({
      where,
      ...paginate(input.page, input.pageSize),
      orderBy: { publishedAt: 'desc' },
      select: publicArticleSummarySelect,
    }),
    prisma.article.count({ where }),
  ])

  const serializedItems = await Promise.all(items.map(withPublicArticleListExcerpt))

  return {
    items: serializedItems,
    meta: pageMeta(total, input.page, input.pageSize),
  }
}

/** 已发布文章在创建 / 更新后向搜索引擎推送（IndexNow / 百度），失败不影响保存。 */
function notifySearchEnginesForArticle(article: { status?: string; slug?: string } | null | undefined, reason: string) {
  if (!article || article.status !== ArticleStatus.PUBLISHED || !article.slug) return
  const slug: string = article.slug
  void (async () => {
    try {
      notifySearchEngines({ urls: articleUrls([slug], await getSiteUrl()), reason })
    } catch {
      // 推送为尽力而为，任何异常都不影响文章保存
    }
  })()
}

export type RerenderSource = {
  id: string
  title: string
  excerpt: string | null
  contentPath: string | null
  contentMarkdown: string | null
}

/**
 * 用文章 Markdown 重新渲染 contentHtml 并生成 searchText（原生 SQL 写入，不改动 updatedAt）。
 * 供回填接口与维护任务共用。返回渲染结果的基本信息。
 */
export async function rerenderArticleContent(article: RerenderSource) {
  const markdown = await readMarkdownFromStorage(article as Parameters<typeof readMarkdownFromStorage>[0])
  const contentHtml = await markdownToHtml(markdown)
  const searchText = buildSearchText(article.title, article.excerpt ?? '', markdown)
  // raw SQL 只写这两列：绕过 Prisma 的 @updatedAt，避免维护性操作改动文章更新时间
  await getPrisma().$executeRaw`UPDATE "Article" SET "contentHtml" = ${contentHtml}, "searchText" = ${searchText} WHERE "id" = ${article.id}`
  return { contentLength: contentHtml.length, searchLength: searchText.length }
}

/**
 * 重算自动摘要：摘要为空或与当前正文自动生成结果一致（即从未手动修改）的文章，
 * 按当前规则重新生成并标记 excerptAuto；手动撰写过的摘要原样保留并标记为非自动。
 * 原生 SQL 写入，不改动 updatedAt。
 */
export async function recalculateArticleExcerpt(article: RerenderSource & { excerptAuto: boolean }) {
  const markdown = await readMarkdownFromStorage(article as Parameters<typeof readMarkdownFromStorage>[0])
  const generated = createExcerpt(markdown, 200)
  const current = (article.excerpt ?? '').trim()
  const isManual = current !== '' && current !== generated && article.excerptAuto === false
  if (isManual) return { action: 'kept' as const, generated }
  await getPrisma().$executeRaw`UPDATE "Article" SET "excerpt" = ${generated}, "excerptAuto" = true WHERE "id" = ${article.id}`
  return { action: 'regenerated' as const, generated }
}

/** 维护任务用的文章清单（只含重渲染 / 重算摘要需要的字段）。 */
export async function listArticlesForMaintenance() {
  return getPrisma().article.findMany({
    select: { id: true, slug: true, title: true, excerpt: true, excerptAuto: true, contentPath: true, contentMarkdown: true },
    orderBy: { createdAt: 'asc' },
  })
}
