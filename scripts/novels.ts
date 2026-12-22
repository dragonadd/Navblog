// 构建阶段小说扫描、多格式解析（TXT / EPUB / MOBI）与分片打包
import { createHash, randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import iconv from 'iconv-lite'
import { buildOriginalNovel, parseOriginalNovel } from '../src/shared/original-novels'
import { readMarkdownChapters } from './novel-chapters'
import { initEpubFile } from '@lingo-reader/epub-parser'
import { initKf8File, initMobiFile } from '@lingo-reader/mobi-parser'
import type { EBookParser, TocItem } from '@lingo-reader/shared'
import {
  buildNovelChunks,
  cleanParagraph,
  decodeHtmlEntities,
  dedupeChapterHeading,
  extractHtmlHeading,
  htmlToParagraphs,
  isChapterDirectory,
  makeNovelSlug,
  novelFormatFromFile,
  parseNovelFilename,
  parseNovelIndex,
  sortNovels,
  splitParagraphsByLength,
  splitTxtToChapters,
  type RawChapter,
} from '../src/shared/novels'
import type {
  NovelChunk,
  NovelFormat,
  NovelIndexEntry,
  NovelMeta,
  NovelToc,
  OriginalNovelSource,
} from '../src/shared/types'

export interface ParsedEbookResult {
  skippedPreviewCount?: number
  title: string
  author: string
  description: string
  tags: string[]
  chapters: RawChapter[]
}

export interface BuiltNovel {
  meta: NovelMeta
  toc: NovelToc
  chunks: NovelChunk[]
  source?: OriginalNovelSource
}

/** 自动检测 TXT 编码（UTF-8 / UTF-16LE / UTF-16BE / GBK / GB18030）并转为 UTF-8 字符串 */
export function decodeTxtBuffer(buf: Buffer): {
  text: string
  encoding: string
} {
  if (buf.length === 0) return { text: '', encoding: 'utf-8' }

  // 1. BOM 检测
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    return {
      text: new TextDecoder('utf-8').decode(buf.subarray(3)),
      encoding: 'utf-8-bom',
    }
  }
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    return {
      text: iconv.decode(buf.subarray(2), 'utf16-le'),
      encoding: 'utf-16le',
    }
  }
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    return {
      text: iconv.decode(buf.subarray(2), 'utf16-be'),
      encoding: 'utf-16be',
    }
  }

  // 2. 无 BOM 的 UTF-16 启发式检测
  const sampleLen = Math.min(buf.length, 4096)
  if (sampleLen >= 4) {
    let evenZeros = 0
    let oddZeros = 0
    const pairs = Math.floor(sampleLen / 2)
    for (let i = 0; i < pairs * 2; i += 2) {
      if (buf[i] === 0) evenZeros++
      if (buf[i + 1] === 0) oddZeros++
    }
    if (oddZeros / pairs > 0.2 && evenZeros / pairs < 0.05) {
      return { text: iconv.decode(buf, 'utf16-le'), encoding: 'utf-16le' }
    }
    if (evenZeros / pairs > 0.2 && oddZeros / pairs < 0.05) {
      return { text: iconv.decode(buf, 'utf16-be'), encoding: 'utf-16be' }
    }
  }

  // 3. 严格 UTF-8 校验：合法 UTF-8 中文可直接解码，GBK/GB18030 几乎必然抛错
  try {
    const utf8 = new TextDecoder('utf-8', { fatal: true }).decode(buf)
    return { text: utf8, encoding: 'utf-8' }
  } catch {
    // 4. 回退 GB18030（兼容 GBK / GB2312）
    const gb = iconv.decode(buf, 'gb18030')
    const utf8Loose = new TextDecoder('utf-8', { fatal: false }).decode(buf)
    const countBad = (s: string) => (s.match(/\uFFFD/g) || []).length
    if (countBad(utf8Loose) < countBad(gb)) {
      return { text: utf8Loose, encoding: 'utf-8' }
    }
    return { text: gb, encoding: 'gb18030' }
  }
}

function cleanPlainMetadata(value: unknown): string {
  if (value && typeof value === 'object' && '_' in (value as Record<string, unknown>)) {
    value = (value as Record<string, unknown>)['_']
  }
  if (typeof value !== 'string') return ''
  return cleanParagraph(
    decodeHtmlEntities(value.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')),
  )
}

interface FlatTocAnchor {
  label: string
  spineId: string
  selector: string
}

function flattenToc(
  items: TocItem[] | undefined,
  book: EBookParser,
  out: FlatTocAnchor[] = [],
  parentPrefix = '',
): FlatTocAnchor[] {
  if (!Array.isArray(items)) return out
  for (const item of items) {
    const label = cleanPlainMetadata(item?.label || '')
    const fullLabel =
      parentPrefix && label && !label.startsWith(parentPrefix)
        ? `${parentPrefix} · ${label}`
        : label || parentPrefix
    if (item?.href) {
      try {
        const resolved = book.resolveHref(item.href)
        if (resolved?.id) {
          out.push({
            label: label || fullLabel,
            spineId: String(resolved.id),
            selector: resolved.selector || '',
          })
        }
      } catch {
        // 忽略无法解析的目录项，后续仍会按 spine 保底提取
      }
    }
    if (Array.isArray(item?.children) && item.children.length) {
      flattenToc(
        item.children,
        book,
        out,
        item.href ? '' : label || parentPrefix,
      )
    }
  }
  return out
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** 在单份 HTML 内部按目录锚点 selector 切分出多个子章节 */
function splitHtmlByAnchors(
  html: string,
  anchors: FlatTocAnchor[],
): RawChapter[] | null {
  if (anchors.length < 2) return null
  const positions: { label: string; pos: number }[] = []

  for (const anchor of anchors) {
    if (!anchor.selector) continue
    let attr = 'id'
    let val = ''
    const attrMatch = /^\[([\w:-]+)=["']([^"']+)["']\]$/.exec(
      anchor.selector.trim(),
    )
    if (attrMatch) {
      attr = attrMatch[1]
      val = attrMatch[2]
    } else if (anchor.selector.startsWith('#')) {
      val = anchor.selector.slice(1)
    }
    if (!val) continue

    const re = new RegExp(
      `<[^>]+\\b(?:${escapeRegExp(attr)}|name)\\s*=\\s*["']${escapeRegExp(val)}["'][^>]*>`,
      'i',
    )
    const m = re.exec(html)
    if (m && m.index >= 0) {
      positions.push({ label: anchor.label, pos: m.index })
    }
  }

  // 去重并按位置排序
  positions.sort((a, b) => a.pos - b.pos)
  const deduped: { label: string; pos: number }[] = []
  for (const item of positions) {
    if (!deduped.length || deduped[deduped.length - 1].pos !== item.pos) {
      deduped.push(item)
    }
  }
  if (deduped.length < 2) return null

  const chapters: RawChapter[] = []
  // 锚点前的有效前言正文
  if (deduped[0].pos > 0) {
    const preParas = htmlToParagraphs(html.slice(0, deduped[0].pos))
    const preLen = preParas.reduce((sum, p) => sum + p.length, 0)
    if (preLen >= 30) {
      chapters.push({
        title: extractHtmlHeading(html.slice(0, deduped[0].pos)) || '前言',
        paragraphs: preParas,
      })
    }
  }

  for (let i = 0; i < deduped.length; i++) {
    const start = deduped[i].pos
    const end = i + 1 < deduped.length ? deduped[i + 1].pos : html.length
    const slice = html.slice(start, end)
    const paragraphs = htmlToParagraphs(slice)
    if (!paragraphs.length) continue
    chapters.push({
      title: deduped[i].label || extractHtmlHeading(slice) || `第 ${chapters.length + 1} 章`,
      paragraphs,
    })
  }
  return chapters.length ? chapters : null
}

async function extractChaptersFromParser(
  book: EBookParser,
): Promise<RawChapter[]> {
  const spine = book.getSpine() || []
  const flatToc = flattenToc(book.getToc() || [], book)
  const tocBySpine = new Map<string, FlatTocAnchor[]>()
  for (const entry of flatToc) {
    const list = tocBySpine.get(entry.spineId) || []
    list.push(entry)
    tocBySpine.set(entry.spineId, list)
  }

  const chapters: RawChapter[] = []
  for (const item of spine) {
    const spineRecord = item as unknown as {
      id: string
      href?: string
      properties?: string
    }
    const props = String(spineRecord.properties || '')
      .split(/\s+/)
      .filter(Boolean)
    // 跳过 EPUB 3 标准导航目录页（nav.xhtml），避免将目录链接列表误解析为正文
    if (props.includes('nav')) continue

    const spineId = String(item.id)
    let loaded
    try {
      loaded = await book.loadChapter(spineId)
    } catch {
      continue
    }
    const html = loaded?.html || ''
    if (!html.trim()) continue

    // 二次兜底：若页面本身仅是 doc-toc 导航页（大量链接且几乎无正文段落），也跳过
    if (
      /<nav\b[^>]*(?:epub:type\s*=\s*["']toc["']|role\s*=\s*["']doc-toc["'])/i.test(
        html,
      ) &&
      !/<p\b[^>]*>[^<]{40,}/i.test(html)
    ) {
      continue
    }

    const anchors = tocBySpine.get(spineId) || []
    if (anchors.length >= 2) {
      const split = splitHtmlByAnchors(html, anchors)
      if (split && split.length) {
        chapters.push(...split)
        continue
      }
    }

    const paragraphs = htmlToParagraphs(html)
    if (!paragraphs.length) continue

    const totalChars = paragraphs.reduce((sum, p) => sum + p.length, 0)
    const tocLabel = anchors[0]?.label || ''
    const heading = extractHtmlHeading(html)

    // 如果单个 spine 文件非常长且没有多锚点目录，尝试按中文章节标题二次切分
    if (totalChars > 15_000 && anchors.length <= 1) {
      const textSplit = splitTxtToChapters(paragraphs.join('\n'))
      if (textSplit.length >= 2) {
        chapters.push(...textSplit)
        continue
      }
    }

    chapters.push({
      title: tocLabel || heading || `第 ${chapters.length + 1} 章`,
      paragraphs,
    })
  }

  // 如果整本书只有一个超长章节（无目录无分节），按字数兜底分章防止单章渲染卡顿
  if (chapters.length === 1) {
    const only = chapters[0]
    const totalChars = only.paragraphs.reduce((sum, p) => sum + p.length, 0)
    if (totalChars > 20_000) {
      const fallback = splitTxtToChapters(only.paragraphs.join('\n'))
      if (fallback.length >= 2) return fallback
      return splitParagraphsByLength(only.paragraphs)
    }
  }

  return chapters
}

/** 预检 MOBI 二进制头并识别普通 MOBI / 双格式 KF8 */
export function inspectMobiBinary(
  buf: Buffer,
  fileName: string,
): 'mobi' | 'kf8' {
  if (buf.length < 86) {
    throw new Error(
      `无法解析小说文件「${fileName}」：文件体积过小或已损坏。建议转换为无加密的 EPUB 后再上传。`,
    )
  }

  const head4 = buf.subarray(0, 4).toString('latin1')
  const head8 = buf.subarray(0, 8).toString('latin1')
  if (head4 === 'CONT' || head8.includes('DRMION')) {
    throw new Error(
      `无法解析小说文件「${fileName}」：检测到 Kindle KFX 封装或 DRMION 加密。请先解除 DRM 并使用 Calibre 转换为标准 EPUB 后再上传。`,
    )
  }

  const numRecords = buf.readUInt16BE(76)
  if (numRecords < 1 || 78 + numRecords * 8 > buf.length) {
    throw new Error(
      `无法解析小说文件「${fileName}」：不是有效的 PalmDB / MOBI 电子书文件。建议转换为 EPUB 后再上传。`,
    )
  }

  const recordStartAt = (index: number) => buf.readUInt32BE(78 + index * 8)
  const checkMobiRecord = (recordStart: number, description: string) => {
    if (recordStart + 20 > buf.length) {
      throw new Error(
        `无法解析小说文件「${fileName}」：${description} PalmDOC 头部偏移异常，文件可能已损坏。建议转换为 EPUB 后再上传。`,
      )
    }
    const encryption = buf.readUInt16BE(recordStart + 12)
    if (encryption !== 0) {
      throw new Error(
        `小说文件「${fileName}」受 DRM 加密保护（encryption=${encryption}），无法直接解析。请先解除 DRM 或转换为无加密的 EPUB 后再上传。`,
      )
    }
    const magic = buf.subarray(recordStart + 16, recordStart + 20).toString('ascii')
    if (magic !== 'MOBI') {
      throw new Error(
        `无法解析小说文件「${fileName}」：${description}缺少 MOBI 头部标识（可能为非标准封装或纯 PalmDOC）。建议转换为 EPUB 后再上传。`,
      )
    }
  }

  checkMobiRecord(recordStartAt(0), '')

  for (let i = 1; i < numRecords; i++) {
    const recStart = recordStartAt(i)
    if (recStart + 8 > buf.length) continue
    const recMagic = buf.subarray(recStart, recStart + 8).toString('ascii')
    if (recMagic !== 'BOUNDARY') continue

    const kf8Index = i + 1
    if (kf8Index >= numRecords) {
      throw new Error(
        `无法解析小说文件「${fileName}」：KF8 分区缺少 MOBI 记录，文件可能已损坏。`,
      )
    }
    checkMobiRecord(recordStartAt(kf8Index), 'KF8 分区')
    return 'kf8'
  }

  return 'mobi'
}

/** 解析 TXT 小说 */
export function parseTxtBuffer(
  buf: Buffer,
  fileName: string,
): ParsedEbookResult {
  const { text } = decodeTxtBuffer(buf)
  const fromName = parseNovelFilename(fileName)
  const chapters = splitTxtToChapters(text)
  if (!chapters.length) {
    throw new Error(`小说文件「${fileName}」正文为空，无法入库。`)
  }
  const firstSnippet = chapters[0].paragraphs.slice(0, 2).join(' ')
  const description =
    firstSnippet.length > 140
      ? firstSnippet.slice(0, 140).trim() + '…'
      : firstSnippet
  return {
    title: fromName.title,
    author: fromName.author,
    description,
    tags: [],
    chapters,
  }
}

/** 有些 EPUB 会在卷首倒序附上最新章节。只识别首尾连续镜像的完整副本。 */
export function mirroredPreviewCount(chapters: RawChapter[]): number {
  let count = 0
  const titles = new Set<string>()
  while ((count + 1) * 2 < chapters.length) {
    const first = chapters[count], last = chapters[chapters.length - 1 - count]
    if (!first.title || first.title !== last.title || !first.paragraphs.length ||
        first.paragraphs.length !== last.paragraphs.length ||
        !first.paragraphs.every((p,i) => p === last.paragraphs[i])) break
    titles.add(first.title)
    count++
  }
  return titles.size >= 3 ? count : 0
}

/** 解析 EPUB 小说（临时资源仅写入系统临时目录并立即清理，绝不写入仓库） */
export async function parseEpubBuffer(
  buf: Buffer,
  fileName: string,
): Promise<ParsedEbookResult> {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'navblog-epub-'))
  let book: Awaited<ReturnType<typeof initEpubFile>> | null = null
  try {
    book = await initEpubFile(new Uint8Array(buf), tmpDir)
    const meta = book.getMetadata()
    const fromName = parseNovelFilename(fileName)
    const raw = await extractChaptersFromParser(book)
    const skippedPreviewCount = mirroredPreviewCount(raw)
    const chapters = raw.slice(skippedPreviewCount)
    if (!chapters.length) {
      throw new Error(
        `EPUB 文件「${fileName}」未能提取到任何文本章节（可能为纯扫描图片或带 DRM 加密）。`,
      )
    }
    const title = cleanPlainMetadata(meta?.title) || fromName.title
    const author =
      (meta?.creator || [])
        .map((c) => cleanPlainMetadata(c?.contributor))
        .filter(Boolean)
        .join(' / ') || fromName.author
    const description =
      cleanPlainMetadata(meta?.description) ||
      (() => {
        const bodyParas = dedupeChapterHeading(
          chapters[0].title,
          chapters[0].paragraphs,
        )
        const snippet = bodyParas.slice(0, 2).join(' ')
        return snippet.length > 140 ? snippet.slice(0, 140).trim() + '…' : snippet
      })()
    const tags = (meta?.subject || [])
      .map((s) => cleanPlainMetadata(s?.subject))
      .filter(Boolean)
      .slice(0, 5)
    return {
      title,
      author,
      description,
      tags,
      chapters,
      ...(skippedPreviewCount ? { skippedPreviewCount } : {}),
    }
  } catch (err: any) {
    if (String(err?.message || '').includes(fileName)) throw err
    throw new Error(
      `无法解析 EPUB 文件「${fileName}」：${err?.message || err}。请确认文件无 DRM 加密且为有效 EPUB 格式。`,
    )
  } finally {
    try {
      book?.destroy()
    } catch {
      /* ignore */
    }
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    } catch {
      // Windows may briefly retain extracted EPUB resource handles after parser.destroy().
    }
  }
}

export async function parseNovelBuffer(
  buf: Buffer,
  fileName: string,
): Promise<{ format: NovelFormat; parsed: ParsedEbookResult }> {
  const format = novelFormatFromFile(fileName)
  if (!format) {
    throw new Error(
      `不支持的小说文件格式「${fileName}」，目前仅支持 TXT / EPUB / MOBI。`,
    )
  }
  if (format === 'txt') {
    return { format, parsed: parseTxtBuffer(buf, fileName) }
  }
  if (format === 'epub') {
    return { format, parsed: await parseEpubBuffer(buf, fileName) }
  }
  if (format === 'mobi') {
    return { format, parsed: await parseMobiBuffer(buf, fileName) }
  }
  throw new Error(`暂不支持的小说文件格式「${fileName}」。`)
}

export async function parseMobiBuffer(
  buf: Buffer,
  fileName: string,
): Promise<ParsedEbookResult> {
  const parserKind = inspectMobiBinary(buf, fileName)
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'navblog-mobi-'))
  let book: EBookParser | null = null
  try {
    book =
      parserKind === 'kf8'
        ? await initKf8File(new Uint8Array(buf), tmpDir)
        : await initMobiFile(new Uint8Array(buf), tmpDir)
    const meta = book.getMetadata()
    const fromName = parseNovelFilename(fileName)
    const chapters = await extractChaptersFromParser(book)
    if (!chapters.length) {
      throw new Error(`MOBI 文件「${fileName}」未提取到正文；建议转换为无加密的 EPUB 后再上传。`)
    }
    const description = cleanPlainMetadata(meta?.description) || chapters[0].paragraphs.slice(0, 2).join(' ').slice(0, 140)
    const tags = (meta?.subject || []).map((s) => cleanPlainMetadata(s?.subject)).filter(Boolean).slice(0, 5)
    return {
      title: cleanPlainMetadata(meta?.title) || fromName.title,
      author: (meta?.creator || []).map((c) => cleanPlainMetadata(c?.contributor)).filter(Boolean).join(' / ') || fromName.author,
      description,
      tags,
      chapters,
    }
  } catch (err: any) {
    if (String(err?.message || '').includes(fileName)) throw err
    throw new Error(`无法解析 MOBI 文件「${fileName}」：${err?.message || err}。请确认文件无 DRM；无法解析时建议转换为 EPUB。`)
  } finally {
    try { book?.destroy() } catch { /* ignore */ }
    try { fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) } catch { /* Windows may retain temporary handles briefly */ }
  }
}

/** 读取 data/novels.json（不存在时返回空数组） */
export function readNovelIndexFile(indexPath: string): NovelIndexEntry[] {
  if (!fs.existsSync(indexPath)) return []
  return parseNovelIndex(fs.readFileSync(indexPath, 'utf8'))
}

type PackedEbook = Omit<ParsedEbookResult, 'chapters'> &
  ReturnType<typeof buildNovelChunks> & { format: NovelFormat }

/** 缓存与站点配置、文件时间解耦，原稿、文件名或解析代码变化时重建。 */
async function packEbook(
  buf: Buffer,
  fileName: string,
  cacheDir?: string,
): Promise<PackedEbook> {
  let dest = ''
  if (cacheDir) {
    const hash = createHash('sha256')
      .update(buf)
      .update('\0' + fileName + '\0')
    for (const input of [
      './novels.ts',
      '../src/shared/novels.ts',
      '../pnpm-lock.yaml',
    ])
      hash.update(
        fs.readFileSync(fileURLToPath(new URL(input, import.meta.url))),
      )
    dest = path.join(cacheDir, hash.digest('hex') + '.json')
    if (fs.existsSync(dest))
      try {
        const cached: PackedEbook = JSON.parse(fs.readFileSync(dest, 'utf8'))
        if (
          cached.format === novelFormatFromFile(fileName) &&
          cached.chunks?.length &&
          cached.tocChapters?.length &&
          cached.totalWords > 0
        )
          return cached
      } catch {
        /* 缓存损坏时从原文件还原 */
      }
  }
  const {
    format,
    parsed: { chapters, ...meta },
  } = await parseNovelBuffer(buf, fileName)
  const packed = { format, ...meta, ...buildNovelChunks(chapters) }
  if (dest && cacheDir) {
    const tmp = dest + '.' + randomUUID() + '.tmp'
    try {
      fs.mkdirSync(cacheDir, { recursive: true })
      fs.writeFileSync(tmp, JSON.stringify(packed))
      fs.renameSync(tmp, dest)
    } catch {
      console.warn('书籍缓存未能写入，继续构建')
      try {
        fs.rmSync(tmp, { force: true })
      } catch {}
    }
  }
  return packed
}

/** 扫描 data/novels/，合并 data/novels.json 元数据并生成分片结构 */
export async function buildAllNovels(
  novelsDir: string,
  indexPath: string,
  cacheDir?: string,
): Promise<BuiltNovel[]> {
  const indexEntries = readNovelIndexFile(indexPath)
  const byFile = new Map<string, NovelIndexEntry>(
    indexEntries.map((entry) => [entry.file, entry]),
  )

  const files = (fs.existsSync(novelsDir) ? fs
    .readdirSync(novelsDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && novelFormatFromFile(entry.name) !== null)
    .map((entry) => entry.name) : [])
    .sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'))

  const usedSlugs = new Set<string>(indexEntries.map((e) => e.slug))
  const results: BuiltNovel[] = []

  for (const entry of indexEntries.filter((item) => item.format === 'original')) {
    if (isChapterDirectory(entry.file)) {
      const chapters = readMarkdownChapters(novelsDir, entry.file)
      results.push(buildOriginalNovel(entry, { version: 1, chapters }))
      continue
    }
    const sourcePath = path.join(novelsDir, entry.file)
    if (!fs.existsSync(sourcePath)) throw new Error(`原创小说「${entry.title}」内容文件缺失：${entry.file}`)
    results.push(buildOriginalNovel(entry, parseOriginalNovel(fs.readFileSync(sourcePath, 'utf8'))))
  }

  for (const fileName of files) {
    const filePath = path.join(novelsDir, fileName)
    const stat = fs.statSync(filePath)
    const buf = fs.readFileSync(filePath)
    const parsed = await packEbook(buf, fileName, cacheDir)
    const { format } = parsed
    const override = byFile.get(fileName)

    const slug = override
      ? override.slug
      : makeNovelSlug(parsed.title || parseNovelFilename(fileName).title, usedSlugs)
    usedSlugs.add(slug)

    const { tocChapters, chunks, totalWords } = parsed
    if (!tocChapters.length) {
      throw new Error(`小说「${fileName}」清洗后未包含可读文本章节。`)
    }

    const fallbackDate = stat.mtime.toISOString()
    const meta: NovelMeta = {
      slug,
      file: fileName,
      format,
      title: override?.title || parsed.title,
      tags: override ? override.tags : parsed.tags,
      words: totalWords,
      chapterCount: tocChapters.length,
      ...(parsed.skippedPreviewCount
        ? { skippedPreviewCount: parsed.skippedPreviewCount }
        : {}),
      chunkCount: chunks.length,
      addedAt: override?.addedAt || fallbackDate,
    }
    const author = override?.author || parsed.author
    if (author) meta.author = author
    if (override?.category) meta.category = override.category
    const description = override?.description || parsed.description
    if (description) meta.description = description
    // 封面仅保留 data/novels.json 中用户填写的外链 URL；仓库直传默认无封面
    if (override?.cover) meta.cover = override.cover
    if (override?.hidden) meta.hidden = true
    if (override?.updatedAt) meta.updatedAt = override.updatedAt

    results.push({
      meta,
      toc: { meta, chapters: tocChapters },
      chunks,
    })
  }

  const sortedMetas = sortNovels(results.map((r) => r.meta))
  const map = new Map(results.map((r) => [r.meta.slug, r]))
  return sortedMetas.map((m) => map.get(m.slug)!)
}

/** 将构建后的小说分片与索引写入 src/generated/ */
export function writeBuiltNovels(
  built: BuiltNovel[],
  generatedDir: string,
): void {
  const outRoot = path.join(generatedDir, 'novels')
  fs.rmSync(outRoot, { recursive: true, force: true })
  fs.mkdirSync(outRoot, { recursive: true })

  fs.writeFileSync(
    path.join(outRoot, 'search.json'),
    JSON.stringify(
      built
        .filter((b) => !b.meta.hidden)
        .map((b) => ({
          file: b.meta.file,
          titles: b.toc.chapters.map((c) =>
            [c.volume, c.title].filter(Boolean).join(' · '),
          ),
        })),
    ),
  )
  for (const novel of built) {
    const bookDir = path.join(outRoot, novel.meta.slug)
    fs.mkdirSync(bookDir, { recursive: true })
    fs.writeFileSync(
      path.join(bookDir, 'toc.json'),
      JSON.stringify(novel.toc),
    )
    if (novel.source) fs.writeFileSync(path.join(bookDir, 'source.json'), JSON.stringify(novel.source))
    for (const chunk of novel.chunks) {
      const name = `chunk-${String(chunk.chunkIndex).padStart(3, '0')}.json`
      fs.writeFileSync(path.join(bookDir, name), JSON.stringify(chunk))
    }
  }

  fs.writeFileSync(
    path.join(generatedDir, 'novels.json'),
    JSON.stringify(
      built.map((b) => b.meta),
      null,
      2,
    ),
  )
}
