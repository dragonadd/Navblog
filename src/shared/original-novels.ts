import { Marked } from 'marked'
import yaml from 'js-yaml'
import { buildNovelChunks, htmlToParagraphs } from './novels'
import { parseFrontMatter, slugify } from './frontmatter'
import type {
  NovelIndexEntry,
  NovelMeta,
  OriginalNovelChapter,
  OriginalNovelSource,
} from './types'

const escapeHtml = (text: string) =>
  text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
const safeUrl = (value: string) =>
  /^(https?:|mailto:|#)/i.test(value.trim()) ? value.trim() : ''
const markdown = new Marked({
  gfm: true,
  breaks: true,
  renderer: {
    html: (token) => escapeHtml(token.text),
    link(token) {
      const text = this.parser.parseInline(token.tokens)
      const href = safeUrl(token.href)
      return href
        ? `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${text}</a>`
        : text
    },
    image(token) {
      const src = safeUrl(token.href)
      return /^https?:/i.test(src)
        ? `<img src="${escapeHtml(src)}" alt="${escapeHtml(token.text)}" loading="lazy">`
        : escapeHtml(token.text)
    },
  },
})

/** 编辑预览和阅读页共用；HTML 标签按文本处理，模板仍使用 Angular 默认净化。 */
export function renderNovelMarkdown(source: string): string {
  return markdown.parse(source, { async: false }) as string
}

export function normalizeOriginalChapter(raw: unknown): OriginalNovelChapter {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    throw new Error('原创章节必须是对象')
  const chapter = raw as Record<string, unknown>
  const id = String(chapter['id'] ?? '')
  const title = String(chapter['title'] ?? '').trim()
  const body =
    typeof chapter['markdown'] === 'string'
      ? chapter['markdown'].replace(/\r\n?/g, '\n').trim()
      : ''
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,95}$/.test(id))
    throw new Error('章节 ID 无效')
  if (!title) throw new Error('请填写章节标题')
  if (!body || !htmlToParagraphs(renderNovelMarkdown(body)).length)
    throw new Error('请填写章节正文')
  const publishedAt = String(chapter['publishedAt'] ?? '')
  const updatedAt = String(chapter['updatedAt'] ?? '')
  if (
    !Number.isFinite(Date.parse(publishedAt)) ||
    !Number.isFinite(Date.parse(updatedAt))
  )
    throw new Error('章节发布时间无效')
  const volume =
    typeof chapter['volume'] === 'string' ? chapter['volume'].trim() : ''
  return {
    id,
    title,
    markdown: body,
    publishedAt,
    updatedAt,
    ...(volume ? { volume } : {}),
  }
}

export interface ChapterFile {
  name: string
  content: string
  sha?: string
}

export interface MarkdownChapter extends OriginalNovelChapter {
  file: string
  order: number
}

export function chapterFileName(order: number, title: string): string {
  const label = Array.from(slugify(title)).slice(0, 48).join('') || 'chapter'
  return `${String(order).padStart(3, '0')}-${label}.md`
}

/** 文件名在首次发布时确定。编辑标题、调整 order 都不重命名文件。 */
export function stringifyOriginalNovelChapter(
  chapter: OriginalNovelChapter,
  order: number,
): string {
  const frontMatter = yaml.dump(
    {
      id: chapter.id,
      order,
      ...(chapter.volume ? { volume: chapter.volume } : {}),
      title: chapter.title,
      publishedAt: chapter.publishedAt,
      updatedAt: chapter.updatedAt,
    },
    { lineWidth: -1, quotingType: '"', schema: yaml.CORE_SCHEMA },
  )
  return `---\n${frontMatter}---\n\n${chapter.markdown}\n`
}

export function isChapterFile(name: string): boolean {
  return /^[^./\\\u0000-\u001f<>:"|?*][^/\\\u0000-\u001f<>:"|?*]*\.md$/i.test(
    name,
  )
}

export function parseChapterFiles(files: ChapterFile[]): MarkdownChapter[] {
  const ids = new Set<string>()
  const orders = new Set<number>()
  const names = new Set<string>()
  return files
    .map(({ name, content }) => {
      try {
        const key = name.normalize().toLowerCase()
        if (!isChapterFile(name) || names.has(key))
          throw new Error('章节文件名无效或重复')
        const { data, body } = parseFrontMatter(content)
        const order = data['order']
        if (
          typeof order !== 'number' ||
          !Number.isSafeInteger(order) ||
          order < 1
        )
          throw new Error('章节 order 必须为正整数')
        if (orders.has(order)) throw new Error(`章节顺序重复（order ${order}）`)
        const chapter = normalizeOriginalChapter({ ...data, markdown: body })
        if (ids.has(chapter.id)) throw new Error('原创小说存在重复章节 ID')
        ids.add(chapter.id)
        names.add(key)
        orders.add(order)
        return { ...chapter, file: name, order }
      } catch (err) {
        throw new Error(`${name}：${err instanceof Error ? err.message : err}`)
      }
    })
    .sort((a, b) => a.order - b.order)
}

export function parseOriginalNovel(source: string): OriginalNovelSource {
  let value: unknown
  try {
    value = JSON.parse(source)
  } catch {
    throw new Error('原创小说内容不是合法 JSON')
  }
  const data = value as Partial<OriginalNovelSource> | null
  if (
    !data ||
    Array.isArray(data) ||
    data.version !== 1 ||
    !Array.isArray(data.chapters)
  )
    throw new Error('原创小说内容结构无效')
  const chapters = data.chapters.map(normalizeOriginalChapter)
  if (new Set(chapters.map((chapter) => chapter.id)).size !== chapters.length)
    throw new Error('原创小说存在重复章节 ID')
  return { version: 1, chapters }
}

export function buildOriginalNovel(
  entry: NovelIndexEntry,
  source: OriginalNovelSource,
) {
  const { tocChapters, chunks, totalWords } = buildNovelChunks(
    source.chapters.map((chapter) => ({
      title: chapter.title,
      id: chapter.id,
      volume: chapter.volume,
      paragraphs: htmlToParagraphs(renderNovelMarkdown(chapter.markdown)),
      markdown: chapter.markdown,
    })),
  )
  // 章节可单独提交，书库排序同时考虑资料与正文的更新时间。
  let updatedAt = entry.updatedAt
  for (const chapter of source.chapters) {
    if (!updatedAt || Date.parse(chapter.updatedAt) > Date.parse(updatedAt))
      updatedAt = chapter.updatedAt
  }
  const last = source.chapters.at(-1)
  const meta: NovelMeta = {
    chapterIds: tocChapters.map((c) => c.id!),
    ...(last
      ? {
          latestChapter: {
            index: tocChapters.length - 1,
            title: last.title,
            updatedAt: last.updatedAt,
          },
        }
      : {}),
    ...entry,
    ...(updatedAt ? { updatedAt } : {}),
    words: totalWords,
    chapterCount: tocChapters.length,
    chunkCount: chunks.length,
  }
  return { meta, toc: { meta, chapters: tocChapters }, chunks, source }
}
