// 小说书库数据结构、规范化、章节切分与本地进度纯函数（构建脚本与浏览器共用）
import { slugify } from './frontmatter'
import type {
  NovelChapterContent,
  NovelChunk,
  NovelFormat,
  NovelFileFormat,
  NovelIndexEntry,
  NovelMeta,
  NovelTocChapter,
} from './types'

export const NOVEL_FORMATS = ['txt', 'epub', 'mobi', 'original'] as const
export const MAX_NOVEL_FILE_BYTES = 25 * 1024 * 1024
export const NOVEL_CHUNK_CHAPTERS = 40
export const NOVEL_CHUNK_SOFT_BYTES = 240 * 1024
export const NOVEL_FALLBACK_CHAPTER_CHARS = 5000

export const NOVEL_PROGRESS_KEY = 'navblog:novels:progress:v1'
export const NOVEL_READER_SETTINGS_KEY = 'navblog:novels:reader:v1'

export type NovelReadingStatus = 'unread' | 'reading' | 'finished'

export interface NovelProgressRecord {
  skippedPreviewCount?: number
  chapterId?: string
  chapterCount?: number
  bookFile?: string
  slug: string
  chapterIndex: number
  chapterTitle: string
  scrollRatio: number
  updatedAt: string
  status: NovelReadingStatus
}

export type NovelReaderTheme =
  'light' | 'parchment' | 'green' | 'gray' | 'night'
export type NovelReaderFont = 'sans' | 'serif' | 'kai'

export interface NovelReaderSettings {
  theme: NovelReaderTheme
  font: NovelReaderFont
  fontSize: number
  lineHeight: number
  paragraphGap: number
  maxWidth: number
}

export const DEFAULT_READER_SETTINGS: NovelReaderSettings = {
  theme: 'parchment',
  font: 'serif',
  fontSize: 18,
  lineHeight: 1.85,
  paragraphGap: 16,
  maxWidth: 800,
}

export const READER_THEMES: readonly {
  id: NovelReaderTheme
  label: string
  bg: string
  surface: string
  text: string
  muted: string
  border: string
  dark: boolean
}[] = [
  {
    id: 'light',
    label: '默认白',
    bg: '#f7f7f7',
    surface: '#ffffff',
    text: '#222222',
    muted: '#6b7280',
    border: '#e5e7eb',
    dark: false,
  },
  {
    id: 'parchment',
    label: '羊皮纸',
    bg: '#f4ecd8',
    surface: '#fbf6e9',
    text: '#3b2e1e',
    muted: '#7a6952',
    border: '#e2d5b7',
    dark: false,
  },
  {
    id: 'green',
    label: '护眼绿',
    bg: '#dcebd9',
    surface: '#eaf3e8',
    text: '#223322',
    muted: '#557055',
    border: '#c2d9be',
    dark: false,
  },
  {
    id: 'gray',
    label: '柔和灰',
    bg: '#e5e7eb',
    surface: '#f1f3f5',
    text: '#262b33',
    muted: '#646d7a',
    border: '#d1d5db',
    dark: false,
  },
  {
    id: 'night',
    label: '纯黑夜',
    bg: '#0c0d10',
    surface: '#15181e',
    text: '#c8cdd6',
    muted: '#7e8694',
    border: '#262b36',
    dark: true,
  },
]

export const READER_FONTS: readonly {
  id: NovelReaderFont
  label: string
  sample: string
  stack: string
}[] = [
  {
    id: 'sans',
    label: '系统黑体',
    sample: '黑体',
    stack:
      "-apple-system, BlinkMacSystemFont, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', 'Noto Sans CJK SC', 'Source Han Sans SC', sans-serif",
  },
  {
    id: 'serif',
    label: '衬线宋体',
    sample: '宋体',
    stack:
      "'Songti SC', 'STSong', 'SimSun', 'NSimSun', 'Noto Serif CJK SC', 'Source Han Serif SC', Georgia, serif",
  },
  {
    id: 'kai',
    label: '楷体',
    sample: '楷体',
    stack:
      "'Kaiti SC', 'STKaiti', 'KaiTi', 'BiauKai', 'AR PL UKai CN', 'Noto Serif CJK SC', Georgia, serif",
  },
]

export function isNovelFormat(value: string): value is NovelFormat {
  return (NOVEL_FORMATS as readonly string[]).includes(value.toLowerCase())
}

export function novelFormatFromFile(fileName: string): NovelFileFormat | null {
  const m = /\.([^.]+)$/.exec(fileName.trim())
  if (!m) return null
  const ext = m[1].toLowerCase()
  return ext === 'txt' || ext === 'epub' || ext === 'mobi' ? ext : null
}

export function novelFormatLabel(format: NovelFormat): string {
  return format === 'original' ? '原创' : format.toUpperCase()
}

export function isOriginalNovelFileName(file: string): boolean {
  return (
    !!file &&
    !/[/\\\u0000-\u001f\u007f]/.test(file) &&
    /\.novel\.json$/i.test(file)
  )
}

/** 只允许一本书的一层目录，不能把索引当作任意仓库路径使用。 */
export function isChapterDirectory(file: string): boolean {
  const parts = file.split('/')
  return (
    parts.length === 2 &&
    parts[1] === 'chapters' &&
    /^[\p{L}\p{N}_-][\p{L}\p{N}\p{M}_ -]*$/u.test(parts[0]) &&
    !parts[0].endsWith(' ') &&
    !/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(parts[0])
  )
}

export function chapterDirectory(slug: string): string {
  const file = `${slug}/chapters`
  if (!isChapterDirectory(file))
    throw new Error(
      '原创小说目录名无效，请使用汉字、字母、数字、短横线或下划线作为 Slug',
    )
  return file
}

/** 从文件名提取书名、作者与格式（支持「书名 - 作者.txt」与「《书名》作者：xxx.txt」） */
export function parseNovelFilename(fileName: string): {
  title: string
  author: string
  format: NovelFormat | null
} {
  const base = fileName.replace(/^.*[\\/]/, '').trim()
  const format = novelFormatFromFile(base)
  const stem = format ? base.slice(0, -(format.length + 1)).trim() : base

  const bracket =
    /^《(.+?)》\s*(?:(?:作者\s*[:：]|by\s+|[-–—]\s*)\s*(.+))?$/i.exec(stem)
  if (bracket) {
    return {
      title: bracket[1].trim() || stem,
      author: (bracket[2] || '').trim(),
      format,
    }
  }

  const dash = /^(.+?)\s+[-–—]\s+(.+)$/.exec(stem)
  if (dash) {
    return {
      title: dash[1].trim() || stem,
      author: dash[2].trim(),
      format,
    }
  }

  const authorTag = /^(.+?)\s+作者\s*[:：]\s*(.+)$/.exec(stem)
  if (authorTag) {
    return {
      title: authorTag[1].trim() || stem,
      author: authorTag[2].trim(),
      format,
    }
  }

  return { title: stem || base, author: '', format }
}

export function isValidNovelSlug(slug: string): boolean {
  return (
    typeof slug === 'string' &&
    !!slug &&
    slug !== '.' &&
    slug !== '..' &&
    !/[/\\\u0000-\u001f\u007f]/.test(slug)
  )
}

export function isValidNovelFileName(file: string): boolean {
  return (
    typeof file === 'string' &&
    !!file &&
    file !== '.' &&
    file !== '..' &&
    !/[/\\\u0000-\u001f\u007f]/.test(file) &&
    novelFormatFromFile(file) !== null
  )
}

export function makeNovelSlug(input: string, existing?: Set<string>): string {
  let base = slugify(input)
  if (!base) base = 'novel'
  if (!existing || !existing.has(base)) return base
  let n = 2
  while (existing.has(`${base}-${n}`)) n++
  return `${base}-${n}`
}

/** 封面图仅允许可选的外部 HTTP(S) URL，禁止上传仓库内图片或 data:/javascript: */
export function normalizeNovelCoverUrl(value: unknown): string {
  if (value == null) return ''
  if (typeof value !== 'string') throw new Error('封面图链接必须是文本')
  const trimmed = value.trim()
  if (!trimmed) return ''
  if (/[\u0000-\u001f\u007f\\]/.test(trimmed))
    throw new Error('封面图链接不能包含控制字符或反斜线')
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    throw new Error('封面图链接请填写完整的 http:// 或 https:// 外链 URL')
  }
  if (
    !['http:', 'https:'].includes(parsed.protocol) ||
    parsed.username ||
    parsed.password
  )
    throw new Error(
      '封面图链接仅支持 http:// 或 https:// 外链且不能包含登录凭据',
    )
  return parsed.href
}

function toTags(value: unknown): string[] {
  if (Array.isArray(value)) {
    return [
      ...new Set(
        value
          .map((item) => (typeof item === 'string' ? item.trim() : ''))
          .filter(Boolean),
      ),
    ]
  }
  if (typeof value === 'string') {
    return [
      ...new Set(
        value
          .split(/[,，]/)
          .map((item) => item.trim())
          .filter(Boolean),
      ),
    ]
  }
  return []
}

export function normalizeNovelIndexEntry(raw: unknown): NovelIndexEntry {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    throw new Error('小说索引条目必须是对象')
  const item = raw as Record<string, unknown>
  const slug = String(item['slug'] ?? '').trim()
  if (!isValidNovelSlug(slug))
    throw new Error(`小说 slug 无效：${slug || '(空)'}`)
  const file = String(item['file'] ?? '').trim()
  const original = item['format'] === 'original'
  if (
    original
      ? !isOriginalNovelFileName(file) && !isChapterDirectory(file)
      : !isValidNovelFileName(file)
  )
    throw new Error(`小说文件名无效或格式不支持：${file || '(空)'}`)
  const inferred = original ? 'original' : novelFormatFromFile(file)!
  const rawFormat = String(item['format'] ?? inferred)
    .trim()
    .toLowerCase()
  const format: NovelFormat = original
    ? 'original'
    : isNovelFormat(rawFormat) && rawFormat !== 'original'
      ? rawFormat
      : inferred
  const title =
    String(item['title'] ?? '').trim() || parseNovelFilename(file).title
  if (original && !String(item['title'] ?? '').trim())
    throw new Error('请填写原创小说书名')
  const author = String(item['author'] ?? '').trim()
  const category = String(item['category'] ?? '').trim()
  const description = String(item['description'] ?? '').trim()
  const cover = normalizeNovelCoverUrl(item['cover'])
  const tags = toTags(item['tags'])
  if (item['hidden'] !== undefined && typeof item['hidden'] !== 'boolean')
    throw new Error('小说 hidden 字段必须是布尔值')

  const entry: NovelIndexEntry = {
    slug,
    file,
    format,
    title,
    tags,
  }
  if (
    original &&
    (item['status'] === '连载中' ||
      item['status'] === '已完结' ||
      item['status'] === '暂停更新')
  )
    entry.status = item['status']
  if (author) entry.author = author
  if (category) entry.category = category
  if (description) entry.description = description
  if (cover) entry.cover = cover
  if (item['hidden'] === true) entry.hidden = true
  const addedAt = String(item['addedAt'] ?? '').trim()
  const updatedAt = String(item['updatedAt'] ?? '').trim()
  if (addedAt) entry.addedAt = addedAt
  if (updatedAt) entry.updatedAt = updatedAt
  return entry
}

export function parseNovelIndex(source: string): NovelIndexEntry[] {
  if (!source.trim()) return []
  let data: unknown
  try {
    data = JSON.parse(source)
  } catch {
    throw new Error('小说索引 data/novels.json 不是合法的 JSON')
  }
  if (!Array.isArray(data))
    throw new Error('小说索引 data/novels.json 必须是数组')
  const entries = data.map((item) => normalizeNovelIndexEntry(item))
  const slugs = new Set<string>()
  const files = new Set<string>()
  for (const entry of entries) {
    if (slugs.has(entry.slug))
      throw new Error(`小说索引存在重复的 slug：${entry.slug}`)
    const key = isChapterDirectory(entry.file)
      ? entry.file.normalize().toLowerCase()
      : entry.file
    if (files.has(key))
      throw new Error(`小说索引存在重复的文件映射：${entry.file}`)
    slugs.add(entry.slug)
    files.add(key)
  }
  return sortNovels(entries)
}

export function sortNovels<
  T extends { addedAt?: string; updatedAt?: string; title: string },
>(list: T[]): T[] {
  return [...list].sort((a, b) => {
    const timeA = a.updatedAt || a.addedAt || ''
    const timeB = b.updatedAt || b.addedAt || ''
    if (timeA !== timeB) return timeB.localeCompare(timeA)
    return a.title.localeCompare(b.title, 'zh-Hans-CN')
  })
}

/** 统计纯文本字数（中日韩按字计，西文按词计） */
export function countPlainWords(text: string): number {
  const cjk =
    text.match(/[\u3400-\u9fff\uf900-\ufaff\u3040-\u30ff\uac00-\ud7af]/g)
      ?.length || 0
  const latin = text
    .replace(/[\u3400-\u9fff\uf900-\ufaff\u3040-\u30ff\uac00-\ud7af]/g, ' ')
    .split(/\s+/)
    .filter((w) => /[A-Za-z0-9]/.test(w)).length
  return cjk + latin
}

export function formatWordCount(words: number): string {
  if (!Number.isFinite(words) || words <= 0) return '0 字'
  if (words >= 10_000) return `${(words / 10_000).toFixed(1)} 万字`
  return `${words.toLocaleString('zh-CN')} 字`
}

export function cleanParagraph(line: string): string {
  return line
    .replace(/[\u00a0\u3000\t]+/g, ' ')
    .replace(/ {3,}/g, ' ')
    .trim()
}

const CHAPTER_HEADING_PATTERNS = [
  /^(?:正文\s*)?第\s*[0-9零一二三四五六七八九十百千万两〇○]+\s*[章节回卷部集篇幕话折](?:$|[\s:：\-—·.、】【()（）].*)/,
  /^(?:序章|序言|序幕|楔子|引子|引言|前言|终章|尾声|后记|完本感言|作者感言|卷终|作品相关)(?:$|[\s:：\-—·.、0-9零一二三四五六七八九十].*)/,
  /^(?:番外|外传|特别篇)(?:$|[\s:：\-—·.、0-9零一二三四五六七八九十篇之].*)/,
  /^卷\s*[0-9零一二三四五六七八九十百千万两〇○]+(?:$|[\s:：\-—·.、].*)/,
  /^(?:Chapter|CHAPTER|Part|PART|Prologue|PROLOGUE|Epilogue|EPILOGUE)\b(?:\s+[0-9IVXivx]+)?(?:$|[\s:：\-—.].*)/,
]

export function isChapterHeading(line: string): boolean {
  const s = cleanParagraph(line)
  if (!s || s.length > 60) return false
  // 排除以对话引号开头的长句误判
  if (/^[“"‘'「『（(]/.test(s)) return false
  // 排除以句末标点结尾的普通句子（如“第一章讲完了。”），但允许书名号或括号结尾
  if (/[。！？!?；;，,]$/.test(s) && s.length > 24) return false
  return CHAPTER_HEADING_PATTERNS.some((re) => re.test(s))
}

export interface RawChapter {
  id?: string
  volume?: string
  title: string
  paragraphs: string[]
  markdown?: string
}

/** 按固定字数对未分章文本做段落级兜底分章 */
export function splitParagraphsByLength(
  paragraphs: string[],
  maxChars = NOVEL_FALLBACK_CHAPTER_CHARS,
  titlePrefix = '第',
  titleSuffix = '节',
): RawChapter[] {
  const cleaned = paragraphs.map(cleanParagraph).filter(Boolean)
  if (!cleaned.length) return []
  const chapters: RawChapter[] = []
  let current: string[] = []
  let chars = 0

  const flush = () => {
    if (!current.length) return
    chapters.push({
      title: `${titlePrefix} ${chapters.length + 1} ${titleSuffix}`,
      paragraphs: current,
    })
    current = []
    chars = 0
  }

  for (const para of cleaned) {
    // 若单个段落本身超长，按句号/换行切分避免单段撑爆
    if (para.length > maxChars * 1.5) {
      let start = 0
      while (start < para.length) {
        let end = Math.min(start + maxChars, para.length)
        if (end < para.length) {
          const cut = Math.max(
            para.lastIndexOf('。', end),
            para.lastIndexOf('！', end),
            para.lastIndexOf('？', end),
            para.lastIndexOf('.', end),
          )
          if (cut > start + maxChars * 0.5) end = cut + 1
        }
        const piece = para.slice(start, end).trim()
        if (piece) {
          if (chars + piece.length > maxChars && current.length) flush()
          current.push(piece)
          chars += piece.length
        }
        start = end
      }
      continue
    }
    if (chars > 0 && chars + para.length > maxChars) flush()
    current.push(para)
    chars += para.length
  }
  flush()
  return chapters
}

/** 将纯文本按章节标题切分；若未识别到章节则按固定字数兜底分章 */
export function splitTxtToChapters(
  text: string,
  fallbackChars = NOVEL_FALLBACK_CHAPTER_CHARS,
): RawChapter[] {
  const normalized = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  const lines = normalized.split('\n')

  const rawChapters: RawChapter[] = []
  let preface: string[] = []
  let currentTitle: string | null = null
  let currentParas: string[] = []
  let matchedCount = 0

  const flushCurrent = () => {
    if (currentTitle !== null && currentParas.length) {
      rawChapters.push({ title: currentTitle, paragraphs: currentParas })
    }
    currentParas = []
  }

  for (const rawLine of lines) {
    const line = cleanParagraph(rawLine)
    if (!line) continue
    if (isChapterHeading(line)) {
      if (currentTitle === null) {
        // 检查前言是否包含实质正文
        const prefaceLen = preface.reduce((sum, p) => sum + p.length, 0)
        if (preface.length && prefaceLen >= 20) {
          rawChapters.push({ title: '前言', paragraphs: preface })
        }
        preface = []
      } else {
        flushCurrent()
      }
      currentTitle = line
      matchedCount++
      continue
    }
    if (currentTitle === null) preface.push(line)
    else currentParas.push(line)
  }
  flushCurrent()

  if (matchedCount === 0 || rawChapters.length === 0) {
    const allParas = lines.map(cleanParagraph).filter(Boolean)
    return splitParagraphsByLength(allParas, fallbackChars)
  }
  return rawChapters
}

const HTML_ENTITIES: Record<string, string> = {
  nbsp: ' ',
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  mdash: '—',
  ndash: '–',
  hellip: '…',
  ldquo: '“',
  rdquo: '”',
  lsquo: '‘',
  rsquo: '’',
  middot: '·',
  bull: '•',
  copy: '©',
  reg: '®',
  trade: '™',
  times: '×',
  divide: '÷',
  emsp: ' ',
  ensp: ' ',
  thinsp: ' ',
}

export function decodeHtmlEntities(input: string): string {
  return input.replace(
    /&(?:#x([0-9a-fA-F]+)|#(\d+)|([a-zA-Z]+));/g,
    (match, hex, dec, named) => {
      if (hex) {
        const cp = Number.parseInt(hex, 16)
        return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff
          ? String.fromCodePoint(cp)
          : match
      }
      if (dec) {
        const cp = Number.parseInt(dec, 10)
        return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff
          ? String.fromCodePoint(cp)
          : match
      }
      return HTML_ENTITIES[named] ?? HTML_ENTITIES[named.toLowerCase()] ?? match
    },
  )
}

/** 提取 XHTML/HTML 中的第一个标题文本 */
export function extractHtmlHeading(html: string): string {
  const m = /<h[1-4]\b[^>]*>([\s\S]*?)<\/h[1-4]>/i.exec(html)
  if (!m) return ''
  const text = cleanParagraph(decodeHtmlEntities(m[1].replace(/<[^>]+>/g, ' ')))
  return text.length <= 80 ? text : ''
}

/** 将 EPUB/MOBI 的 XHTML/HTML 清洗为规范纯文本段落数组 */
export function htmlToParagraphs(html: string): string[] {
  if (!html) return []
  const bodyMatch = /<body\b[^>]*>([\s\S]*?)<\/body>/i.exec(html)
  let s = bodyMatch ? bodyMatch[1] : html
  s = s
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(
      /<(script|style|head|title|noscript|svg|math|object|iframe)\b[^>]*>[\s\S]*?<\/\1>/gi,
      '',
    )
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<hr\b[^>]*\/?>/gi, '\n')
    .replace(
      /<\/?(?:p|div|h[1-6]|li|ul|ol|blockquote|pre|tr|td|th|section|article|header|footer|aside|dt|dd|figure|figcaption)\b[^>]*>/gi,
      '\n',
    )
    .replace(/<[^>]+>/g, '')

  s = decodeHtmlEntities(s).replace(/\r\n?/g, '\n')
  return s.split('\n').map(cleanParagraph).filter(Boolean)
}

/** 去除章节正文中与章节标题重复的首段 */
export function dedupeChapterHeading(
  title: string,
  paragraphs: string[],
): string[] {
  if (!paragraphs.length) return paragraphs
  const norm = (v: string) => v.replace(/[\s\u3000·:：\-—]/g, '').toLowerCase()
  if (norm(paragraphs[0]) === norm(title) && paragraphs.length > 1) {
    return paragraphs.slice(1)
  }
  return paragraphs
}

/** 将章节列表打包为 TOC 与分片（每片 30~50 章且控制单片字节数） */
export function buildNovelChunks(
  rawChapters: RawChapter[],
  maxChaptersPerChunk = NOVEL_CHUNK_CHAPTERS,
  softBytesPerChunk = NOVEL_CHUNK_SOFT_BYTES,
): {
  tocChapters: NovelTocChapter[]
  chunks: NovelChunk[]
  totalWords: number
} {
  const tocChapters: NovelTocChapter[] = []
  const chunks: NovelChunk[] = []
  let currentChapters: NovelChapterContent[] = []
  let currentBytes = 0
  let totalWords = 0

  const flushChunk = () => {
    if (!currentChapters.length) return
    const chunkIndex = chunks.length
    chunks.push({ chunkIndex, chapters: currentChapters })
    currentChapters = []
    currentBytes = 0
  }

  for (const raw of rawChapters) {
    const title = cleanParagraph(raw.title) || `第 ${tocChapters.length + 1} 章`
    const paragraphs = dedupeChapterHeading(
      title,
      raw.paragraphs.map(cleanParagraph).filter(Boolean),
    )
    if (!paragraphs.length) continue

    const words = countPlainWords(paragraphs.join('\n'))
    const chapterIndex = tocChapters.length
    const approxBytes =
      paragraphs.reduce((acc, p) => acc + p.length * 3 + 4, 64) +
      (raw.markdown?.length || 0) * 3

    if (
      currentChapters.length > 0 &&
      (currentChapters.length >= maxChaptersPerChunk ||
        currentBytes + approxBytes > softBytesPerChunk)
    ) {
      flushChunk()
    }

    const chunkIdx = chunks.length
    const chunkName = `chunk-${String(chunkIdx).padStart(3, '0')}.json`
    const offset = currentChapters.length
    currentChapters.push({
      index: chapterIndex,
      ...(raw.id ? { id: raw.id } : {}),
      ...(raw.volume ? { volume: raw.volume } : {}),
      title,
      words,
      paragraphs,
      ...(raw.markdown !== undefined ? { markdown: raw.markdown } : {}),
    })
    currentBytes += approxBytes
    totalWords += words

    tocChapters.push({
      index: chapterIndex,
      ...(raw.id ? { id: raw.id } : {}),
      ...(raw.volume ? { volume: raw.volume } : {}),
      title,
      words,
      chunk: chunkName,
      offset,
    })
  }
  flushChunk()

  return { tocChapters, chunks, totalWords }
}

/** 章节直链沿用导入时的原始序号。目录与阅读器只展示去重后的序号。 */
export function sourceChapterNumber(
  book: NovelMeta | undefined,
  index: number,
) {
  return index + 1 + (book?.skippedPreviewCount || 0)
}

export function readingIndex(book: NovelMeta | undefined, sourceIndex: number) {
  if (!book?.skippedPreviewCount) return sourceIndex
  return sourceIndex < book.skippedPreviewCount
    ? book.chapterCount - 1 - sourceIndex
    : sourceIndex - book.skippedPreviewCount
}

/** 计算整本书的阅读进度百分比 (0..100) */
export function computeOverallProgress(
  chapterIndex: number,
  chapterCount: number,
  scrollRatio = 0,
): number {
  if (chapterCount <= 0) return 0
  const idx = Math.max(0, Math.min(chapterCount - 1, Math.floor(chapterIndex)))
  const ratio = Math.max(0, Math.min(1, Number(scrollRatio) || 0))
  const raw = ((idx + ratio) / chapterCount) * 100
  if (raw > 0 && raw < 1) return Math.max(0.01, Number(raw.toFixed(2)))
  return Math.max(0, Math.min(raw < 100 ? 99 : 100, Math.round(raw)))
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export function normalizeReaderSettings(raw: unknown): NovelReaderSettings {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_READER_SETTINGS }
  }
  const r = raw as Record<string, unknown>
  const theme = READER_THEMES.some((t) => t.id === r['theme'])
    ? (r['theme'] as NovelReaderTheme)
    : DEFAULT_READER_SETTINGS.theme
  const font = READER_FONTS.some((f) => f.id === r['font'])
    ? (r['font'] as NovelReaderFont)
    : DEFAULT_READER_SETTINGS.font
  const num = (v: unknown, def: number, min: number, max: number, step = 1) => {
    const n = Number(v)
    if (!Number.isFinite(n)) return def
    return Math.round(clamp(n, min, max) / step) * step
  }
  return {
    theme,
    font,
    fontSize: num(r['fontSize'], DEFAULT_READER_SETTINGS.fontSize, 14, 28, 1),
    lineHeight: Number(
      num(
        r['lineHeight'],
        DEFAULT_READER_SETTINGS.lineHeight,
        1.4,
        2.4,
        0.05,
      ).toFixed(2),
    ),
    paragraphGap: num(
      r['paragraphGap'],
      DEFAULT_READER_SETTINGS.paragraphGap,
      8,
      36,
      2,
    ),
    maxWidth: num(
      r['maxWidth'],
      DEFAULT_READER_SETTINGS.maxWidth,
      600,
      1100,
      40,
    ),
  }
}

export function normalizeProgressRecord(
  raw: unknown,
  fallbackSlug?: string,
): NovelProgressRecord | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>
  const slug = String(r['slug'] ?? fallbackSlug ?? '').trim()
  if (!isValidNovelSlug(slug)) return null
  const chapterIndex = Number.isInteger(Number(r['chapterIndex']))
    ? Math.max(0, Number(r['chapterIndex']))
    : 0
  const chapterTitle = String(r['chapterTitle'] ?? '').trim()
  const scrollRatio = Number.isFinite(Number(r['scrollRatio']))
    ? clamp(Number(r['scrollRatio']), 0, 1)
    : 0
  const updatedAt =
    typeof r['updatedAt'] === 'string' && r['updatedAt'].trim()
      ? r['updatedAt'].trim()
      : new Date().toISOString()
  const rawStatus = r['status']
  const status: NovelReadingStatus =
    rawStatus === 'finished' ||
    rawStatus === 'reading' ||
    rawStatus === 'unread'
      ? rawStatus
      : 'reading'
  return {
    slug,
    chapterIndex,
    chapterTitle,
    scrollRatio,
    updatedAt,
    status,
    ...(typeof r['chapterId'] === 'string' && r['chapterId']
      ? { chapterId: r['chapterId'] }
      : {}),
    ...(typeof r['bookFile'] === 'string' && r['bookFile']
      ? { bookFile: r['bookFile'] }
      : {}),
    ...(Number.isSafeInteger(r['chapterCount']) && Number(r['chapterCount']) > 0
      ? { chapterCount: Number(r['chapterCount']) }
      : {}),
    ...(Number.isSafeInteger(r['skippedPreviewCount']) &&
    Number(r['skippedPreviewCount']) > 0
      ? { skippedPreviewCount: Number(r['skippedPreviewCount']) }
      : {}),
  }
}

export function normalizeProgressMap(
  raw: unknown,
): Record<string, NovelProgressRecord> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out: Record<string, NovelProgressRecord> = {}
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const rec = normalizeProgressRecord(value, key)
    if (rec) out[rec.slug] = rec
  }
  return out
}

/** 为无外链封面的小说生成沉稳典雅的排版书皮配色 */
const COVER_PALETTES = [
  {
    bg: 'linear-gradient(155deg, #2b3a4a 0%, #1a242f 100%)',
    accent: '#d8b46c',
    ink: '#f8f5ef',
    spine: '#131b24',
  },
  {
    bg: 'linear-gradient(155deg, #4b2e2b 0%, #2c1a18 100%)',
    accent: '#e2b887',
    ink: '#fbf6f0',
    spine: '#201110',
  },
  {
    bg: 'linear-gradient(155deg, #244038 0%, #152822 100%)',
    accent: '#c9d7a8',
    ink: '#f4f8f5',
    spine: '#0e1d18',
  },
  {
    bg: 'linear-gradient(155deg, #3b3355 0%, #221d35 100%)',
    accent: '#d9c5f0',
    ink: '#f7f5fb',
    spine: '#171326',
  },
  {
    bg: 'linear-gradient(155deg, #4a3f30 0%, #2c241b 100%)',
    accent: '#e6c78c',
    ink: '#fbf7ef',
    spine: '#1f1912',
  },
  {
    bg: 'linear-gradient(155deg, #263d4d 0%, #172734 100%)',
    accent: '#9cc8dc',
    ink: '#f3f8fb',
    spine: '#101d27',
  },
  {
    bg: 'linear-gradient(155deg, #4a2d3e 0%, #2b1824 100%)',
    accent: '#e7b5c9',
    ink: '#fbf5f8',
    spine: '#1e1019',
  },
  {
    bg: 'linear-gradient(155deg, #334330 0%, #1f2a1d 100%)',
    accent: '#d7cfa0',
    ink: '#f6f8f4',
    spine: '#161f15',
  },
]

export function novelCoverPalette(seed: string) {
  let hash = 0
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0
  }
  return COVER_PALETTES[hash % COVER_PALETTES.length]
}

export function searchNovelsList(
  novels: NovelMeta[],
  query: string,
): NovelMeta[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return novels
  return novels.filter((n) => {
    const haystack = [
      n.title,
      n.author,
      n.category,
      n.description,
      n.format,
      ...(n.tags || []),
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
    return words.every((w) => haystack.includes(w))
  })
}
