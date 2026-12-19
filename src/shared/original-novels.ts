import { Marked } from 'marked'
import { buildNovelChunks, htmlToParagraphs } from './novels'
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
  return { id, title, markdown: body, publishedAt, updatedAt }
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
      paragraphs: htmlToParagraphs(renderNovelMarkdown(chapter.markdown)),
      markdown: chapter.markdown,
    })),
  )
  const meta: NovelMeta = {
    ...entry,
    words: totalWords,
    chapterCount: tocChapters.length,
    chunkCount: chunks.length,
  }
  return { meta, toc: { meta, chapters: tocChapters }, chunks, source }
}
