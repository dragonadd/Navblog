import type { OriginalNovelChapter } from '../../shared/types'

export type Manuscript = Pick<
  OriginalNovelChapter,
  'title' | 'markdown' | 'volume'
> & { id?: string; base?: string; before?: string }
export interface Draft extends Manuscript {
  key: string
  saved: number
}
export interface Recycled {
  chapter: OriginalNovelChapter
  position: number
  saved: number
}
export const noteNames = ['大纲', '人物', '世界观', '灵感'] as const
export type NoteName = (typeof noteNames)[number]
export interface DeskData {
  drafts: Draft[]
  history: Draft[]
  trash: Recycled[]
  notes: Partial<Record<NoteName, string>>
}

export const emptyDesk = (): DeskData => ({
  drafts: [],
  history: [],
  trash: [],
  notes: {},
})

/** 直接编辑 Markdown 时可能忘记更新日期。只比较内容与发布时间，不把重排当作改稿。 */
export function draftBase(chapter?: OriginalNovelChapter) {
  if (!chapter) return undefined
  return JSON.stringify([
    chapter.publishedAt,
    chapter.updatedAt,
    chapter.title,
    chapter.volume || '',
    chapter.markdown,
  ])
}

/** 本机写作资料只在同一仓库、分支、模式、书稿路径内共享。写入前比对已读取的内容。 */
export class WritingDesk {
  private snapshot: string | null = null
  private storageKey: string
  constructor(
    scope: string[],
    private storage: Storage,
  ) {
    this.storageKey = 'navblog:desk:v1:' + JSON.stringify(scope)
  }
  read(): DeskData {
    const raw = this.storage.getItem(this.storageKey)
    const data: DeskData = raw === null ? emptyDesk() : JSON.parse(raw)
    if (
      !data ||
      ![data.drafts, data.history, data.trash].every(Array.isArray) ||
      !data.notes
    )
      throw new Error('本机写作资料损坏')
    this.snapshot = raw
    return data
  }
  write(data: DeskData) {
    if (this.storage.getItem(this.storageKey) !== this.snapshot)
      throw new Error('其他窗口修改了本机资料，请先导出当前内容再刷新')
    const raw = JSON.stringify(data)
    this.storage.setItem(this.storageKey, raw)
    this.snapshot = raw
    return data
  }
}

export function keepDraft(
  data: DeskData,
  draft: Draft,
  manual: boolean,
): DeskData {
  const previous = data.drafts.find((d) => d.key === draft.key)
  const history = data.history.filter((d) => d.key === draft.key)
  if (
    previous &&
    (manual || !history.length || draft.saved - history[0].saved >= 120000) &&
    (previous.title !== draft.title ||
      previous.markdown !== draft.markdown ||
      previous.volume !== draft.volume)
  )
    history.unshift({ ...previous, base: undefined })
  return {
    ...data,
    drafts: [draft, ...data.drafts.filter((d) => d.key !== draft.key)],
    history: [
      ...history.slice(0, 5),
      ...data.history.filter((d) => d.key !== draft.key),
    ].slice(0, 30),
  }
}
