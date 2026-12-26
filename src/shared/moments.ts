import { Marked } from 'marked'
import { normalizeAnnouncementLink } from './announcement'
import type { Moment } from './types'

export const MOMENT_TEXT_LIMIT = 5000

function escapeHtml(text: string) {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function momentUrl(href: string) {
  try {
    const link = normalizeAnnouncementLink(href)
    // 由页面的 <base href> 解析站内链接，兼容子目录部署。
    return escapeHtml(link.startsWith('/') ? '.' + link : link)
  } catch {
    return ''
  }
}

const markdown = new Marked({
  gfm: true,
  breaks: true,
  // 原始 HTML 和普通文字一样处理，避免 HTML 块吞掉随后的换行和 Markdown。
  tokenizer: { html: () => undefined, tag: () => undefined },
  renderer: {
    link({ href, title, tokens }) {
      const text = this.parser.parseInline(tokens)
      const url = momentUrl(href)
      if (!url) return text
      const target = /^https?:/i.test(url)
        ? ' target="_blank" rel="noopener noreferrer"'
        : ''
      const tip = title ? ` title="${escapeHtml(title)}"` : ''
      return `<a href="${url}"${tip}${target}>${text}</a>`
    },
    image({ href, title, text }) {
      const url = momentUrl(href)
      if (!url) return escapeHtml(text)
      const tip = title ? ` title="${escapeHtml(title)}"` : ''
      return `<img src="${url}" alt="${escapeHtml(text)}"${tip} loading="lazy" />`
    },
    space({ raw }) {
      // 相邻块本身会换行，只补回原文中的空行。
      return '<br>'.repeat(Math.max(0, raw.split('\n').length - 2))
    },
    listitem(item) {
      if (!item.task) return false
      // 用只读符号保留勾选状态，Angular 会移除 innerHTML 中的表单控件。
      const body = this.parser.parse(item.tokens, item.loose)
      return `<li class="moment-task">${item.checked ? '☑' : '☐'} ${body}</li>`
    },
  },
})

export function renderMomentMarkdown(text: string): string {
  return markdown.parse(text, { async: false })
}

function isoDate(value: unknown): string {
  if (typeof value !== 'string')
    throw new Error('动态时间必须是带时区的 ISO 日期')
  const match =
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?(?:Z|([+-])(\d{2}):(\d{2}))$/.exec(
      value,
    )
  if (!match) throw new Error('动态时间必须是带时区的 ISO 日期')
  const [, y, m, d, h, min, sec, , offsetH, offsetM] = match
  if (
    +y < 1000 ||
    +m < 1 ||
    +m > 12 ||
    +d < 1 ||
    +d > new Date(Date.UTC(+y, +m, 0)).getUTCDate() ||
    +h > 23 ||
    +min > 59 ||
    +sec > 59 ||
    +(offsetH || 0) > 23 ||
    +(offsetM || 0) > 59
  )
    throw new Error('动态时间无效')
  const time = new Date(value)
  if (!Number.isFinite(time.getTime())) throw new Error('动态时间无效')
  return time.toISOString()
}

export function normalizeMoment(value: unknown): Moment {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('动态必须是对象')
  const item = value as Record<string, unknown>
  if (typeof item.id !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(item.id))
    throw new Error('动态 ID 无效')
  if (typeof item.text !== 'string') throw new Error('动态正文必须是文本')
  const text = item.text.replace(/\r\n?/g, '\n').trim()
  if (!text || Array.from(text).length > MOMENT_TEXT_LIMIT)
    throw new Error(`动态正文需要 1–${MOMENT_TEXT_LIMIT} 个字符`)
  return {
    id: item.id,
    date: isoDate(item.date),
    text,
    ...(item.updated === undefined ? {} : { updated: isoDate(item.updated) }),
  }
}

export function parseMoments(source: string): Moment[] {
  let data: unknown
  try {
    data = JSON.parse(source)
  } catch {
    throw new Error('动态 JSON 格式错误，已停止操作')
  }
  if (!Array.isArray(data) || data.length > 10000)
    throw new Error('动态数据必须是数组，最多 10000 条')
  const items = data.map(normalizeMoment)
  if (new Set(items.map((m) => m.id)).size !== items.length)
    throw new Error('动态 ID 重复，已停止操作')
  return items.sort(
    (a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id),
  )
}

export function formatMomentDate(value: string): string {
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(value))
}

export function momentDateInput(value: string): string {
  const d = new Date(value),
    pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}
