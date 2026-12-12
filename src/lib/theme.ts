import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { inflateRawSync } from 'node:zlib'
import { load as yamlLoad, dump as yamlDump } from 'js-yaml'
import Handlebars from 'handlebars'

import { badRequest, conflict, notFound } from '@/lib/api/errors'
import { assertThemeName, DEFAULT_THEME_NAME, validateThemeCss } from '@/lib/validations/theme'
import { THEME_SETTINGS_FILENAME, type ThemeSettingsImportMode, type ThemeSettingsSnapshot } from '@/lib/theme/settings-snapshot'

export const THEME_ENGINE = 'seanblog-theme'
export const THEME_ENGINE_VERSION = 2

const themesRoot = path.join(process.cwd(), 'themes')
const themeManifestFilename = 'theme.yaml'
const themeCssFallbackPath = 'assets/theme.css'
const maxThemePackageBytes = 2 * 1024 * 1024
const maxThemeFileCount = 200
const maxThemeUncompressedBytes = 20 * 1024 * 1024
const maxThemeFileBytes = 2 * 1024 * 1024

export type ThemeSettingSchemaItem = {
  key: string
  label: string
  description?: string
  type: 'text' | 'color' | 'number' | 'boolean' | 'select' | 'list' | 'multiselect' | 'range' | 'textarea'
  default?: string | number | boolean | Array<string | Record<string, string>>
  cssVariable?: string
  options?: Array<{ label: string; value: string }>
  itemFields?: Array<{ key: string; label: string; type: 'text' | 'color' | 'number' | 'boolean' | 'select'; options?: Array<{ label: string; value: string }> }>
  /** range 专用：最小/最大/步长 */
  min?: number
  max?: number
  step?: number
  /** 后台表单显隐条件表达式（FormKit 风格 if）。引用其他设置 key，求值为假则该项不渲染、不参与保存。 */
  if?: string
}

/** 设置分组：1 层为项数组，2 层为「子组名 → 项数组」。两者可混用。 */
export type SettingsGroup = ThemeSettingSchemaItem[] | Record<string, ThemeSettingSchemaItem[]>

export type SettingsSchema = Record<string, SettingsGroup>

// flattenSchemaItems 实现位于 ./schema-utils（客户端安全），此处重导出供服务端使用
export { flattenSchemaItems } from './theme/schema-utils'

export type ThemePackageManifest = {
  slug: string
  name: string
  version: string
  /** 更新清单地址（https），供后台「检查更新 / 更新主题」使用；缺省则不提供更新入口。 */
  updateUrl?: string
  author?: string
  description?: string
  engine: typeof THEME_ENGINE
  engineVersion: number
  previewImage?: string
  assets?: {
    css?: string
  }
  parts?: Record<string, ThemePart>
  settingsSchema?: SettingsSchema
  settingsVersion?: number
  base?: string
}

export type ThemeTemplate = {
  template?: string
  layout?: string
  slots?: string[]
}

export type ThemePart = {
  blocks?: string[]
}

export type ThemePackageSummary = {
  slug: string
  name: string
  version: string
  updateUrl?: string
  author?: string
  description?: string
  previewImage?: string
  settingsSchema: SettingsSchema
}

type ZipEntry = {
  path: string
  content: Buffer
}

function getThemeDirectory(themeName: string) {
  return path.join(themesRoot, assertThemeName(themeName))
}

function getThemeManifestPath(themeName: string) {
  return path.join(getThemeDirectory(themeName), themeManifestFilename)
}

function resolveThemePath(themeName: string, relativePath: string) {
  const directory = getThemeDirectory(themeName)
  const normalized = relativePath.replaceAll('\\', '/')

  if (normalized.startsWith('/') || normalized.includes('..')) {
    throw badRequest('Theme package contains an unsafe path.', 'INVALID_THEME_PACKAGE')
  }

  const absolutePath = path.resolve(directory, ...normalized.split('/'))
  if (absolutePath !== directory && !absolutePath.startsWith(`${directory}${path.sep}`)) {
    throw badRequest('Theme package path escapes its directory.', 'INVALID_THEME_PACKAGE')
  }

  return absolutePath
}

function assertString(value: unknown, field: string) {
  if (typeof value !== 'string' || !value.trim()) {
    throw badRequest(`Theme manifest field ${field} is required.`, 'INVALID_THEME_MANIFEST')
  }

  return value
}

function assertRecord(value: unknown, field: string) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw badRequest(`Theme manifest field ${field} must be an object.`, 'INVALID_THEME_MANIFEST')
  }

  return value as Record<string, unknown>
}

function validateSettingsSchema(value: unknown): SettingsSchema {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}

  const groups = value as Record<string, unknown>
  const result: SettingsSchema = {}

  for (const [groupName, groupValue] of Object.entries(groups)) {
    if (Array.isArray(groupValue)) {
      // 1 层分组：组 → 项数组
      result[groupName] = validateItems(groupValue)
      continue
    }
    if (groupValue && typeof groupValue === 'object') {
      // 2 层分组：组 → 子组名 → 项数组
      const sub: Record<string, ThemeSettingSchemaItem[]> = {}
      for (const [subName, subValue] of Object.entries(groupValue as Record<string, unknown>)) {
        if (Array.isArray(subValue)) sub[subName] = validateItems(subValue)
      }
      result[groupName] = sub
    }
  }

  return result
}

function validateItems(items: unknown[]): ThemeSettingSchemaItem[] {
  return items.map((item) => {
    const record = assertRecord(item, 'settingsSchema item')
      const type = record.type

      if (!['text', 'color', 'number', 'boolean', 'select', 'list', 'multiselect', 'range', 'textarea'].includes(String(type))) {
        throw badRequest('Theme settings schema contains an unsupported field type.', 'INVALID_THEME_MANIFEST')
      }

      return {
        key: assertString(record.key, 'settingsSchema.key'),
        label: assertString(record.label, 'settingsSchema.label'),
        description: typeof record.description === 'string' ? record.description : undefined,
        if: typeof record.if === 'string' && record.if.trim() ? record.if.trim() : undefined,
        type: type as ThemeSettingSchemaItem['type'],
        default: typeof record.default === 'string' || typeof record.default === 'number' || typeof record.default === 'boolean'
          ? record.default
          : Array.isArray(record.default)
            ? record.default.filter((v: unknown): v is string | Record<string, string> => typeof v === 'string' || (v !== null && typeof v === 'object' && !Array.isArray(v)))
            : undefined,
        cssVariable: typeof record.cssVariable === 'string' ? record.cssVariable : undefined,
        min: typeof record.min === 'number' ? record.min : undefined,
        max: typeof record.max === 'number' ? record.max : undefined,
        step: typeof record.step === 'number' ? record.step : undefined,
        options: Array.isArray(record.options)
          ? record.options.map((option) => {
              const optionRecord = assertRecord(option, 'settingsSchema option')
              return {
                label: assertString(optionRecord.label, 'settingsSchema.options.label'),
                value: assertString(optionRecord.value, 'settingsSchema.options.value'),
              }
            })
          : undefined,
        itemFields: Array.isArray(record.itemFields)
          ? record.itemFields.map((field) => {
              const fieldRecord = assertRecord(field, 'settingsSchema itemField')
              return {
                key: assertString(fieldRecord.key, 'settingsSchema.itemField.key'),
                label: assertString(fieldRecord.label, 'settingsSchema.itemField.label'),
                type: ['text', 'color', 'number', 'boolean', 'select'].includes(String(fieldRecord.type))
                  ? fieldRecord.type as 'text' | 'color' | 'number' | 'boolean' | 'select'
                  : 'text',
                options: Array.isArray(fieldRecord.options)
                  ? fieldRecord.options.map((option) => {
                      const optionRecord = assertRecord(option, 'settingsSchema itemField option')
                      return {
                        label: assertString(optionRecord.label, 'settingsSchema.itemField.options.label'),
                        value: assertString(optionRecord.value, 'settingsSchema.itemField.options.value'),
                      }
                    })
                  : undefined,
              }
            })
          : undefined,
      }
    })
}

function validateManifest(raw: unknown, expectedSlug?: string): ThemePackageManifest {
  const manifest = assertRecord(raw, 'manifest')
  const slug = assertThemeName(assertString(manifest.slug, 'slug'))

  if (expectedSlug && slug !== expectedSlug) {
    throw badRequest('Theme manifest slug must match the theme directory name.', 'INVALID_THEME_MANIFEST')
  }

  const assets = manifest.assets === undefined ? undefined : assertRecord(manifest.assets, 'assets')
  const engineVersion = Number(manifest.engineVersion)

  if (!Number.isInteger(engineVersion) || engineVersion < 1) {
    throw badRequest('Theme manifest engineVersion must be a positive integer.', 'INVALID_THEME_MANIFEST')
  }

  return {
    slug,
    name: assertString(manifest.name, 'name'),
    version: assertString(manifest.version, 'version'),
    updateUrl: manifest.updateUrl === undefined ? undefined : (() => {
      const value = assertString(manifest.updateUrl, 'updateUrl')
      let url: URL
      try { url = new URL(value) } catch { throw badRequest('Theme manifest updateUrl must be an absolute https URL.', 'INVALID_THEME_MANIFEST') }
      if (url.protocol !== 'https:') throw badRequest('Theme manifest updateUrl must use https.', 'INVALID_THEME_MANIFEST')
      return url.toString()
    })(),
    // author 既可为字符串，也可为 { name, url } 对象（见 theme-development.md §4）
    author: typeof manifest.author === 'string'
      ? manifest.author
      : manifest.author && typeof manifest.author === 'object' && typeof (manifest.author as Record<string, unknown>).name === 'string'
        ? (manifest.author as { name: string }).name
        : undefined,
    description: typeof manifest.description === 'string' ? manifest.description : undefined,
    engine: manifest.engine === THEME_ENGINE ? THEME_ENGINE : (() => { throw badRequest('Theme engine is not supported.', 'UNSUPPORTED_THEME_ENGINE') })(),
    engineVersion,
    previewImage: typeof manifest.previewImage === 'string' ? manifest.previewImage : undefined,
    assets: assets ? { css: typeof assets.css === 'string' ? assets.css : undefined } : undefined,
    parts: manifest.parts && typeof manifest.parts === 'object' && !Array.isArray(manifest.parts)
      ? Object.fromEntries(
          Object.entries(manifest.parts)
            .filter(([, v]) => v && typeof v === 'object' && !Array.isArray(v))
            .map(([k, v]) => {
              const rawBlocks = (v as Record<string, unknown>).blocks
              return [k, {
                blocks: Array.isArray(rawBlocks)
                  ? rawBlocks.filter((b: unknown): b is string => typeof b === 'string')
                  : [],
              }]
            })
        )
      : undefined,
    settingsSchema: validateSettingsSchema(manifest.settingsSchema),
    settingsVersion: manifest.settingsVersion === undefined
      ? undefined
      : (() => {
          const value = Number(manifest.settingsVersion)
          if (!Number.isInteger(value) || value < 1) {
            throw badRequest('Theme manifest settingsVersion must be a positive integer.', 'INVALID_THEME_MANIFEST')
          }
          return value
        })(),
    base: typeof manifest.base === 'string' ? manifest.base : undefined,
  }
}

async function readYamlFile(filePath: string) {
  try {
    return yamlLoad(await readFile(filePath, 'utf8')) as unknown
  } catch {
    throw badRequest('Theme package contains invalid YAML.', 'INVALID_THEME_PACKAGE')
  }
}

async function walkThemeFiles(themeName: string, directory = getThemeDirectory(themeName), prefix = ''): Promise<ZipEntry[]> {
  const entries = await readdir(directory, { withFileTypes: true })
  const files: ZipEntry[] = []

  for (const entry of entries) {
    // 跳过编译产物目录，不进导出包
    if (entry.isDirectory() && entry.name === '.build') continue

    const fullPath = path.join(directory, entry.name)
    const relativePath = prefix ? `${prefix}/${entry.name}` : entry.name

    if (entry.isDirectory()) {
      files.push(...await walkThemeFiles(themeName, fullPath, relativePath))
      continue
    }

    if (entry.isFile()) {
      files.push({ path: relativePath, content: await readFile(fullPath) })
    }
  }

  return files
}

function findEndOfCentralDirectory(buffer: Buffer) {
  for (let index = buffer.length - 22; index >= 0; index -= 1) {
    if (buffer.readUInt32LE(index) === 0x06054b50) return index
  }

  throw badRequest('Theme package is not a valid zip file.', 'INVALID_THEME_PACKAGE')
}

function parseZip(buffer: Buffer): ZipEntry[] {
  if (buffer.byteLength > maxThemePackageBytes) {
    throw badRequest('Theme package must not exceed 2 MB.', 'THEME_PACKAGE_TOO_LARGE')
  }

  const eocd = findEndOfCentralDirectory(buffer)
  const entryCount = buffer.readUInt16LE(eocd + 10)
  const centralDirectoryOffset = buffer.readUInt32LE(eocd + 16)
  const rawEntries: ZipEntry[] = []
  let offset = centralDirectoryOffset

  if (entryCount > maxThemeFileCount) {
    throw badRequest('Theme package contains too many files.', 'INVALID_THEME_PACKAGE')
  }

  for (let index = 0; index < entryCount; index += 1) {
    if (buffer.readUInt32LE(offset) !== 0x02014b50) {
      throw badRequest('Theme package central directory is invalid.', 'INVALID_THEME_PACKAGE')
    }

    const compressionMethod = buffer.readUInt16LE(offset + 10)
    const compressedSize = buffer.readUInt32LE(offset + 20)
    const fileNameLength = buffer.readUInt16LE(offset + 28)
    const extraLength = buffer.readUInt16LE(offset + 30)
    const commentLength = buffer.readUInt16LE(offset + 32)
    const localHeaderOffset = buffer.readUInt32LE(offset + 42)
    const filePath = buffer.subarray(offset + 46, offset + 46 + fileNameLength).toString('utf8').replaceAll('\\', '/')

    offset += 46 + fileNameLength + extraLength + commentLength

    if (!filePath || filePath.endsWith('/')) continue
    if (filePath.startsWith('/') || filePath.includes('..')) {
      throw badRequest('Theme package contains an unsafe file path.', 'INVALID_THEME_PACKAGE')
    }

    if (buffer.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
      throw badRequest('Theme package local header is invalid.', 'INVALID_THEME_PACKAGE')
    }

    const localFileNameLength = buffer.readUInt16LE(localHeaderOffset + 26)
    const localExtraLength = buffer.readUInt16LE(localHeaderOffset + 28)
    const dataStart = localHeaderOffset + 30 + localFileNameLength + localExtraLength
    const compressed = buffer.subarray(dataStart, dataStart + compressedSize)
    let content: Buffer

    if (compressionMethod === 0) {
      content = compressed
    } else if (compressionMethod === 8) {
      content = inflateRawSync(compressed)
    } else {
      throw badRequest('Theme package uses an unsupported compression method.', 'INVALID_THEME_PACKAGE')
    }

    // 压缩炸弹防护：校验解压后体积（单文件与累计）
    if (content.length > maxThemeFileBytes) {
      throw badRequest('Theme package contains a file that is too large.', 'INVALID_THEME_PACKAGE')
    }

    rawEntries.push({ path: filePath, content })
  }

  const totalUncompressed = rawEntries.reduce((sum, entry) => sum + entry.content.length, 0)
  if (totalUncompressed > maxThemeUncompressedBytes) {
    throw badRequest('Theme package expands to too much data.', 'INVALID_THEME_PACKAGE')
  }

  // 支持 ZIP 内文件带外层目录（如 "cardinal/theme.yaml"）：
  // 如果没有任何文件在根目录，但所有文件共享同一个前缀目录，则剥离该前缀。
  const hasRootFile = rawEntries.some((entry) => !entry.path.includes('/'))
  if (!hasRootFile) {
    const dirNames = new Set(
      rawEntries.map((entry) => {
        const slashIndex = entry.path.indexOf('/')
        return slashIndex === -1 ? '' : entry.path.slice(0, slashIndex)
      }),
    )
    dirNames.delete('')
    if (dirNames.size === 1) {
      const prefix = `${[...dirNames][0]}/`
      return rawEntries
        .filter((entry) => entry.path.startsWith(prefix))
        .map((entry) => ({ ...entry, path: entry.path.slice(prefix.length) }))
    }
  }

  return rawEntries
}

function crc32(buffer: Buffer) {
  let crc = 0xffffffff

  for (const byte of buffer) {
    crc ^= byte
    for (let index = 0; index < 8; index += 1) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1))
    }
  }

  return (crc ^ 0xffffffff) >>> 0
}

function createZip(entries: ZipEntry[]) {
  const localParts: Buffer[] = []
  const centralParts: Buffer[] = []
  let offset = 0

  for (const entry of entries) {
    const name = Buffer.from(entry.path, 'utf8')
    const content = Buffer.isBuffer(entry.content) ? entry.content : Buffer.from(entry.content)
    const crc = crc32(content)
    const localHeader = Buffer.alloc(30)
    localHeader.writeUInt32LE(0x04034b50, 0)
    localHeader.writeUInt16LE(20, 4)
    localHeader.writeUInt16LE(0, 6)
    localHeader.writeUInt16LE(0, 8)
    localHeader.writeUInt32LE(crc, 14)
    localHeader.writeUInt32LE(content.length, 18)
    localHeader.writeUInt32LE(content.length, 22)
    localHeader.writeUInt16LE(name.length, 26)
    localHeader.writeUInt16LE(0, 28)

    localParts.push(localHeader, name, content)

    const centralHeader = Buffer.alloc(46)
    centralHeader.writeUInt32LE(0x02014b50, 0)
    centralHeader.writeUInt16LE(20, 4)
    centralHeader.writeUInt16LE(20, 6)
    centralHeader.writeUInt16LE(0, 8)
    centralHeader.writeUInt16LE(0, 10)
    centralHeader.writeUInt32LE(crc, 16)
    centralHeader.writeUInt32LE(content.length, 20)
    centralHeader.writeUInt32LE(content.length, 24)
    centralHeader.writeUInt16LE(name.length, 28)
    centralHeader.writeUInt16LE(0, 30)
    centralHeader.writeUInt16LE(0, 32)
    centralHeader.writeUInt32LE(offset, 42)
    centralParts.push(centralHeader, name)

    offset += localHeader.length + name.length + content.length
  }

  const centralDirectory = Buffer.concat(centralParts)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(entries.length, 8)
  eocd.writeUInt16LE(entries.length, 10)
  eocd.writeUInt32LE(centralDirectory.length, 12)
  eocd.writeUInt32LE(offset, 16)

  return Buffer.concat([...localParts, centralDirectory, eocd])
}

export function normalizeThemeName(value: unknown) {
  return typeof value === 'string' && value !== 'default' ? assertThemeName(value) : DEFAULT_THEME_NAME
}

/** 简单语义化版本比较；无法解析时返回 0。 */
export function compareSemver(left: string, right: string) {
  const parse = (value: string) => value.split('.').map((part) => Number.parseInt(part, 10)).filter((n) => Number.isFinite(n))
  const leftParts = parse(left)
  const rightParts = parse(right)
  if (!leftParts.length || !rightParts.length) return 0
  const length = Math.max(leftParts.length, rightParts.length)
  for (let index = 0; index < length; index += 1) {
    const l = leftParts[index] ?? 0
    const r = rightParts[index] ?? 0
    if (l !== r) return l - r
  }
  return 0
}

function validateTemplate(raw: unknown): ThemeTemplate {
  const record = assertRecord(raw, 'template')

  return {
    template: typeof record.template === 'string' ? record.template : undefined,
    layout: typeof record.layout === 'string' ? record.layout : undefined,
    slots: Array.isArray(record.slots) ? record.slots.filter((slot): slot is string => typeof slot === 'string') : [],
  }
}

function validatePart(raw: unknown): ThemePart {
  const record = assertRecord(raw, 'part')

  return {
    blocks: Array.isArray(record.blocks) ? record.blocks.filter((block): block is string => typeof block === 'string') : [],
  }
}

export async function readThemeManifest(themeName: string) {
  const slug = normalizeThemeName(themeName)
  const manifest = validateManifest(await readYamlFile(getThemeManifestPath(slug)), slug)

  if (manifest.engineVersion > THEME_ENGINE_VERSION) {
    throw badRequest('Theme package requires a newer theme engine.', 'UNSUPPORTED_THEME_VERSION')
  }

  return manifest
}

export async function themeExists(themeName: string) {
  try {
    const manifestFile = await stat(getThemeManifestPath(normalizeThemeName(themeName)))
    return manifestFile.isFile() && manifestFile.size > 0
  } catch {
    return false
  }
}

export async function listThemes(): Promise<ThemePackageSummary[]> {
  try {
    const entries = await readdir(themesRoot, { withFileTypes: true })
    const themes = await Promise.all(
      entries
        .filter((entry) => (entry.isDirectory() || entry.isSymbolicLink()) && /^[a-z0-9][a-z0-9_-]{0,63}$/.test(entry.name))
        .map(async (entry) => {
          try {
            const manifest = await readThemeManifest(entry.name)
            const summary: ThemePackageSummary = {
              slug: manifest.slug,
              name: manifest.name,
              version: manifest.version,
              updateUrl: manifest.updateUrl,
              author: manifest.author,
              description: manifest.description,
              previewImage: manifest.previewImage,
              settingsSchema: manifest.settingsSchema ?? {},
            }
            return summary
          } catch {
            return null
          }
        }),
    )

    return themes.filter((theme): theme is ThemePackageSummary => theme !== null).sort((left, right) => left.name.localeCompare(right.name, 'zh-CN'))
  } catch {
    return []
  }
}

function rewriteThemeCssUrls(themeSlug: string, cssPath: string, css: string) {
  const cssDirectory = path.posix.dirname(cssPath.replaceAll('\\', '/'))

  return css.replace(/url\((['"]?)([^'")]+)\1\)/g, (_match, _quote: string, rawUrl: string) => {
    const value = rawUrl.trim()

    if (/^(https?:|data:|javascript:|\/)/i.test(value) || value.includes('..')) {
      throw badRequest('Theme CSS may only reference relative package assets.', 'INVALID_THEME_CSS')
    }

    const assetPath = path.posix.normalize(path.posix.join(cssDirectory, value))
    return `url("/api/themes/${themeSlug}/asset?path=${assetPath}")`
  })
}

export async function readThemeTemplate(_themeName: string, _templateKey: string): Promise<ThemeTemplate | null> {
  return null
}

export async function readThemePart(themeName: string, partKey: string) {
  try {
    const manifest = await readThemeManifest(themeName)
    return manifest.parts?.[partKey] ?? null
  } catch {
    return null
  }
}

export async function readThemeCss(themeName: string) {
  try {
    const manifest = await readThemeManifest(themeName)
    const cssPath = manifest.assets?.css ?? themeCssFallbackPath
    const css = await readFile(resolveThemePath(manifest.slug, cssPath), 'utf8')
    return rewriteThemeCssUrls(manifest.slug, cssPath, validateThemeCss(css))
  } catch (error) {
    console.error(`[theme] CSS 加载/校验失败 (${themeName}):`, error instanceof Error ? error.message : error)
    return null
  }
}

export async function readThemeAsset(themeName: string, assetPath: string) {
  const name = normalizeThemeName(themeName)
  return readFile(resolveThemePath(name, assetPath))
}

export type ThemeInstallMode = 'install' | 'update'

export async function installThemePackageFromZip(file: File, settingsMode: ThemeSettingsImportMode = 'preserve', mode: ThemeInstallMode = 'install'): Promise<{ slug: string; manifest: ThemePackageManifest; settingsSnapshot?: ThemeSettingsSnapshot; warnings: string[] }> {
  const entries = parseZip(Buffer.from(await file.arrayBuffer()))
  const manifestEntry = entries.find((entry) => entry.path === themeManifestFilename)

  if (!manifestEntry) {
    throw badRequest('Theme package must include theme.yaml at its root.', 'INVALID_THEME_PACKAGE')
  }

  let manifest: ThemePackageManifest

  try {
    manifest = validateManifest(yamlLoad(manifestEntry.content.toString('utf8')) as unknown)
  } catch (error) {
    if (error instanceof Error && error.name === 'ApiError') throw error
    throw badRequest('Theme package contains an invalid theme.yaml manifest.', 'INVALID_THEME_MANIFEST')
  }

  const settingsEntry = entries.find((entry) => entry.path === THEME_SETTINGS_FILENAME)
  let settingsSnapshot: ThemeSettingsSnapshot | undefined
  if (settingsEntry && settingsMode !== 'ignore') {
    let rawSnapshot: unknown
    try {
      rawSnapshot = JSON.parse(settingsEntry.content.toString('utf8'))
    } catch {
      throw badRequest('Theme settings snapshot contains invalid JSON.', 'INVALID_THEME_SETTINGS')
    }
    settingsSnapshot = (await import('./theme/settings-snapshot')).parseThemeSettingsSnapshot(rawSnapshot, manifest.slug)
  }
  const files = entries.filter((entry) => entry.path !== themeManifestFilename && entry.path !== THEME_SETTINGS_FILENAME)

  // Handlebars 模板语法预校验（fail-fast）
  await validateTemplatesSyntax(files)

  const warnings: string[] = []
  // update 模式：若新旧版本号可比较且新版本低于旧版本，给出降级提示
  if (mode === 'update') {
    try {
      const previous = await readThemeManifest(manifest.slug)
      if (compareSemver(manifest.version, previous.version) < 0) {
        warnings.push(`主题版本从 ${previous.version} 降级到 ${manifest.version}。`)
      }
    } catch {
      // 旧版本读取失败（可能不存在）则忽略
    }
  }

  const slug = await installThemePackageFromManifest(manifest, files, mode)
  return { slug, manifest, settingsSnapshot, warnings }
}

export async function installThemePackageFromManifest(manifest: ThemePackageManifest, files: Array<{ path: string; content: string | Buffer }>, mode: ThemeInstallMode = 'install') {
  const slug = assertThemeName(manifest.slug)

  if (slug === DEFAULT_THEME_NAME) {
    throw conflict('The built-in default theme package cannot be overwritten.')
  }

  const exists = await themeExists(slug)

  if (mode === 'install' && exists) {
    throw conflict('A theme package with this slug already exists.')
  }

  validateManifest(manifest, slug)
  const directory = getThemeDirectory(slug)

  // update 模式覆盖已存在的主题：先备份旧目录，写失败时回滚，避免把旧版也丢掉。
  let backupDirectory: string | null = null
  if (mode === 'update' && exists) {
    backupDirectory = `${directory}.__backup_${Date.now()}`
    await rename(directory, backupDirectory)
  }

  await mkdir(directory, { recursive: true })

  try {
    await writeFile(path.join(directory, themeManifestFilename), yamlDump(manifest, { lineWidth: -1 }), 'utf8')

    for (const file of files) {
      const target = resolveThemePath(slug, file.path)
      await mkdir(path.dirname(target), { recursive: true })
      if (file.path.endsWith('.css')) {
        // 安装期仅用 rewriteThemeCssUrls/validateThemeCss 做校验；URL 重写留给运行时 readThemeCss。
        rewriteThemeCssUrls(slug, file.path, validateThemeCss(String(file.content)))
      }
      await writeFile(target, file.content)
    }
  } catch (error) {
    // 清理本次写入的半成品目录
    await rm(directory, { recursive: true, force: true }).catch(() => undefined)
    // update 模式：回滚到备份的旧版本，保留原主题可用
    if (backupDirectory) {
      try {
        await rename(backupDirectory, directory)
      } catch {
        // 备份恢复失败也无法做更多，保持抛出原始错误
      }
    }
    throw error
  }

  // 写入成功后删除备份（如有）
  if (backupDirectory) {
    await rm(backupDirectory, { recursive: true, force: true }).catch(() => undefined)
  }

  // 安装后清模板缓存（渲染时重新加载）
  const { clearTemplateCache } = await import('@/lib/theme/handlebars-engine')
  clearTemplateCache(slug)

  return slug
}

export async function exportThemePackage(themeName: string, extraEntries: ZipEntry[] = []) {
  const name = normalizeThemeName(themeName)
  if (!(await themeExists(name))) throw notFound('Theme package not found.')
  // 磁盘上的 theme-settings.json 永远不应被打进发布包；includeSettings=true 时改用 extraEntries 里的新鲜快照。
  const files = (await walkThemeFiles(name)).filter((entry) => entry.path !== THEME_SETTINGS_FILENAME)
  const reservedPaths = new Set(extraEntries.map((entry) => entry.path))
  return createZip([...files.filter((entry) => !reservedPaths.has(entry.path)), ...extraEntries])
}

export async function deleteTheme(themeName: string) {
  const name = normalizeThemeName(themeName)

  if (name === DEFAULT_THEME_NAME) {
    throw conflict('The default theme package cannot be deleted.')
  }

  if (!(await themeExists(name))) {
    throw notFound('Theme package not found.')
  }

  await rm(getThemeDirectory(name), { recursive: true, force: true })

  // 清除模板缓存
  const { clearTemplateCache } = await import('@/lib/theme/handlebars-engine')
  clearTemplateCache(name)
}

/** 安装期预校验所有 .hbs 模板语法 */
async function validateTemplatesSyntax(files: Array<{ path: string; content: string | Buffer }>) {
  const hbsFiles = files.filter((f) => f.path.endsWith('.hbs'))
  for (const f of hbsFiles) {
    const src = typeof f.content === 'string' ? f.content : f.content.toString('utf8')
    try {
      Handlebars.compile(src, { noEscape: true })
    } catch (error) {
      throw badRequest(`Theme template ${f.path} has invalid Handlebars syntax: ${error instanceof Error ? error.message : String(error)}`, 'INVALID_THEME_TEMPLATE')
    }
  }
}
