import { computed, inject, Injectable, signal } from '@angular/core'
import { BlogService } from './blog.service'
import { NovelService } from './novel.service'
import { LocalDemoService } from './local-demo.service'
import { searchNovelsList, sourceChapterNumber } from '../../shared/novels'
import { formatMomentDate } from '../../shared/moments'

interface ChapterIndex {
  file: string
  titles: string[]
}
export interface SearchHit {
  kind: '小说' | '章节' | '碎碎念'
  title: string
  detail: string
  route: (string | number)[]
  fragment?: string
}

@Injectable({ providedIn: 'root' })
export class SiteSearch {
  private blog = inject(BlogService)
  private novels = inject(NovelService)
  private demo = inject(LocalDemoService)
  private titles = signal(new Map<string, string[]>())
  private ready = -1
  private sequence = 0
  readonly notice = signal('')
  private moments = computed(() => {
    this.demo.version()
    try {
      return this.blog.getMoments()
    } catch {
      return []
    }
  })
  async load() {
    const version = this.demo.version()
    if (this.ready === version) return
    this.ready = version
    const seq = ++this.sequence
    this.notice.set('正在查找章节…')
    this.titles.set(new Map())
    try {
      const rows: ChapterIndex[] = JSON.parse(
        await this.blog.fetchText('content/novels/search.json'),
      )
      const index = new Map(rows.map((row) => [row.file, row.titles]))
      if (this.demo.active())
        for (const b of this.novels.novels()) {
          if (this.demo.getNovelToc(b.slug) || b.format === 'original') {
            const toc = await this.novels.getToc(b.slug)
            index.set(
              b.file,
              toc.chapters.map((c) =>
                [c.volume, c.title].filter(Boolean).join(' · '),
              ),
            )
          }
        }
      if (seq !== this.sequence) return
      this.titles.set(index)
      this.notice.set('')
    } catch {
      if (seq !== this.sequence) return
      this.ready = -1
      this.notice.set('章节目录暂不可用，其他结果仍可查看')
    }
  }
  find(query: string): SearchHit[] {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
    if (!words.length) return []
    const matches = (text: string) =>
      words.every((w) => text.toLowerCase().includes(w))
    const books = this.novels.novels()
    const hits: SearchHit[] = searchNovelsList(books, query).map((b) => ({
      kind: '小说',
      title: b.title,
      detail: [b.author, b.status, b.chapterCount + ' 章']
        .filter(Boolean)
        .join(' · '),
      route: ['/novels', b.slug],
    }))
    for (const item of this.moments())
      if (matches(item.text))
        hits.push({
          kind: '碎碎念',
          title: item.text,
          detail: formatMomentDate(item.date),
          route: ['/moments'],
          fragment: 'moment-' + item.id,
        })
    for (const book of books) {
      this.titles()
        .get(book.file)
        ?.forEach((title, i) => {
          if (
            matches(book.title + ' ' + title) &&
            words.some((word) => title.toLowerCase().includes(word))
          )
            hits.push({
              kind: '章节',
              title,
              detail: book.title + ' · 第 ' + (i + 1) + ' 章',
              route: [
                '/novels',
                book.slug,
                'chapter',
                sourceChapterNumber(book, i),
              ],
            })
        })
    }
    return hits
  }
}
