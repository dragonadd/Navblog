import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core'
import novelsJson from '../../generated/novels.json'
import { BlogService } from './blog.service'
import { LocalDemoService } from './local-demo.service'
import {
  buildOriginalNovel,
  parseChapterFiles,
  parseOriginalNovel,
  stringifyOriginalNovelChapter,
  type MarkdownChapter,
} from '../../shared/original-novels'
import {
  DEFAULT_READER_SETTINGS,
  computeOverallProgress,
  readingIndex,
  NOVEL_PROGRESS_KEY,
  NOVEL_READER_SETTINGS_KEY,
  isChapterDirectory,
  normalizeNovelIndexEntry,
  normalizeProgressMap,
  normalizeReaderSettings,
  parseNovelIndex,
  sortNovels,
  type NovelProgressRecord,
  type NovelReaderSettings,
  type NovelReadingStatus,
} from '../../shared/novels'
import type {
  NovelChapterContent,
  NovelChunk,
  NovelFormat,
  NovelMeta,
  NovelIndexEntry,
  NovelToc,
} from '../../shared/types'

export interface RecentNovelItem {
  novel: NovelMeta
  progress: NovelProgressRecord
  percent: number
}

@Injectable({ providedIn: 'root' })
export class NovelService {
  private blog = inject(BlogService)
  private demo = inject(LocalDemoService)
  private destroyRef = inject(DestroyRef)

  private readonly builtNovels: NovelMeta[] = (novelsJson as NovelMeta[]) || []
  private readonly tocCache = new Map<string, Promise<NovelToc>>()
  private readonly chunkCache = new Map<string, Promise<NovelChunk>>()

  /** 旧演示索引可能早于当前构建。按文件识别改名，只有明确删除的书才不再补入。 */
  mergeDemoIndex(entries: NovelIndexEntry[]): NovelIndexEntry[] {
    if (!this.demo.active()) return entries
    const slugs = new Set(entries.map((entry) => entry.slug))
    const byFile = new Map(entries.map((entry, i) => [entry.file, i]))
    const merged = [...entries]
    for (const book of this.builtNovels) {
      if (byFile.has(book.file)) continue
      const path = `data/novels/${book.file}`
      if (this.demo.read(path) === null) continue
      if (isChapterDirectory(book.file)) {
        if (this.demo.read(`${path}/.gitkeep`) === null) continue
        // 迁移前保存过的演示索引可能仍指向旧文件。已有本地原稿时优先保留它。
        const legacy = book.file.replace(/\/chapters$/, '.novel.json')
        const copy = this.demo.read(`data/novels/${legacy}`)
        if (copy === null) continue
        const old = byFile.get(legacy)
        if (old !== undefined) {
          if (copy === undefined)
            merged[old] = { ...entries[old], file: book.file }
          continue
        }
      }
      if (!slugs.has(book.slug)) merged.push(normalizeNovelIndexEntry(book))
    }
    return merged
  }

  /** 全部小说（含隐藏；在本地演示模式下自动与浏览器副本合并） */
  readonly allNovels = computed<NovelMeta[]>(() => {
    this.demo.version?.()
    if (!this.demo.active?.()) return this.builtNovels
    const raw = this.demo.read('data/novels.json')
    const builtByFile = new Map(this.builtNovels.map((n) => [n.file, n]))
    let entries: NovelIndexEntry[] = []
    try {
      if (typeof raw === 'string') entries = parseNovelIndex(raw)
    } catch {
      // 演示索引损坏时仍可浏览已构建的书籍。
    }
    return sortNovels(
      this.mergeDemoIndex(entries).map((entry) => {
        const prev = builtByFile.get(entry.file)
        let preview: NovelMeta | undefined
        try {
          preview =
            this.originalDemoPreview(entry)?.meta ||
            this.demo.getNovelToc?.(entry.slug)?.meta
        } catch {
          // 单本演示原稿损坏时不影响其他书籍，打开章节时再提示具体错误。
        }
        return {
          ...entry,
          ...(preview?.updatedAt ? { updatedAt: preview.updatedAt } : {}),
          chapterIds: preview?.chapterIds ?? prev?.chapterIds,
          skippedPreviewCount: preview
            ? preview.skippedPreviewCount
            : prev?.skippedPreviewCount,
          latestChapter: preview ? preview.latestChapter : prev?.latestChapter,
          words: preview?.words ?? prev?.words ?? 0,
          chapterCount: preview?.chapterCount ?? prev?.chapterCount ?? 0,
          chunkCount: preview?.chunkCount ?? prev?.chunkCount ?? 0,
        }
      }),
    )
  })

  /** 前台书库可见小说（排除 hidden） */
  readonly novels = computed(() => this.allNovels().filter((n) => !n.hidden))
  private readonly bySlug = computed(
    () => new Map(this.allNovels().map((b) => [b.slug, b])),
  )
  private readonly byFile = computed(
    () =>
      new Map(
        Object.values(this.progressMap())
          .filter((p) => p.bookFile)
          .map((p) => [p.bookFile, p]),
      ),
  )

  readonly categories = computed(() => {
    const counts = new Map<string, number>()
    for (const n of this.novels()) {
      if (n.category) counts.set(n.category, (counts.get(n.category) || 0) + 1)
    }
    return [...counts.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort(
        (a, b) =>
          b.count - a.count || a.name.localeCompare(b.name, 'zh-Hans-CN'),
      )
  })

  readonly formats = computed(() => {
    const counts = new Map<NovelFormat, number>()
    for (const n of this.novels()) {
      counts.set(n.format, (counts.get(n.format) || 0) + 1)
    }
    return (['txt', 'epub', 'mobi', 'original'] as const)
      .filter((f) => counts.has(f))
      .map((format) => ({ format, count: counts.get(format)! }))
  })

  readonly progressMap = signal<Record<string, NovelProgressRecord>>(
    this.readProgressFromStorage(),
  )

  readonly readerSettings = signal<NovelReaderSettings>(
    this.readSettingsFromStorage(),
  )

  /** 当前设备最近阅读记录（用于书库顶部「继续阅读」区） */
  readonly recentNovels = computed<RecentNovelItem[]>(() => {
    const list: RecentNovelItem[] = []
    for (const novel of this.novels()) {
      const rec = this.getProgress(novel.slug)
      if (!rec || !novel.chapterCount) continue
      const percent = computeOverallProgress(
        rec.chapterIndex,
        novel.chapterCount,
        rec.scrollRatio,
      )
      list.push({ novel, progress: rec, percent })
    }
    return list.sort((a, b) =>
      b.progress.updatedAt.localeCompare(a.progress.updatedAt),
    )
  })

  constructor() {
    if (
      typeof window !== 'undefined' &&
      typeof window.addEventListener === 'function'
    ) {
      const onStorage = (ev: StorageEvent) => {
        if (ev.key === NOVEL_PROGRESS_KEY || ev.key === null) {
          this.progressMap.set(this.readProgressFromStorage())
        }
        if (ev.key === NOVEL_READER_SETTINGS_KEY || ev.key === null) {
          this.readerSettings.set(this.readSettingsFromStorage())
        }
      }
      window.addEventListener('storage', onStorage)
      this.destroyRef.onDestroy(() =>
        window.removeEventListener('storage', onStorage),
      )
    }
  }

  findNovel(slug: string): NovelMeta | undefined {
    return this.bySlug().get(slug)
  }

  getProgress(slug: string): NovelProgressRecord | null {
    const book = this.findNovel(slug)
    const map = this.progressMap()
    let record = Object.hasOwn(map, slug) ? map[slug] : undefined
    if (book && (!record || (record.bookFile && record.bookFile !== book.file)))
      record = this.byFile().get(book.file)
    if (!record || !book) return record ?? null
    const index =
      record.chapterId && book.chapterIds
        ? book.chapterIds.indexOf(record.chapterId)
        : book.skippedPreviewCount && !record.skippedPreviewCount
          ? readingIndex(book, record.chapterIndex)
          : record.chapterIndex
    const chapterIndex = Math.min(
      Math.max(0, book.chapterCount - 1),
      index < 0 ? record.chapterIndex : index,
    )
    const missing = index < 0 || index !== chapterIndex
    const added =
      record.chapterCount !== undefined &&
      record.chapterCount < book.chapterCount
    const incomplete = missing || chapterIndex + 1 < book.chapterCount || added
    return {
      ...record,
      slug,
      chapterIndex,
      scrollRatio: missing ? 0 : record.scrollRatio,
      status:
        record.status === 'finished' && incomplete ? 'reading' : record.status,
    }
  }

  getReadingStatus(slug: string): NovelReadingStatus {
    return this.getProgress(slug)?.status ?? 'unread'
  }

  addedChapters(slug: string) {
    const record = this.getProgress(slug)
    if (!record) return 0
    const count =
      record.chapterCount ??
      (this.progressMap()[slug]?.status === 'finished'
        ? record.chapterIndex + 1
        : undefined)
    return count
      ? Math.max(0, (this.findNovel(slug)?.chapterCount || 0) - count)
      : 0
  }

  saveProgress(
    slug: string,
    chapterIndex: number,
    chapterTitle: string,
    scrollRatio: number,
    chapterCount: number,
    chapterId?: string,
  ): void {
    const clampedIndex = Math.max(
      0,
      Math.min(Math.max(0, chapterCount - 1), Math.floor(chapterIndex)),
    )
    const clampedRatio = Math.max(0, Math.min(1, Number(scrollRatio) || 0))
    const isFinished =
      chapterCount > 0 &&
      clampedIndex >= chapterCount - 1 &&
      clampedRatio >= 0.88
    const record: NovelProgressRecord = {
      slug,
      chapterIndex: clampedIndex,
      chapterId,
      chapterCount,
      bookFile: this.findNovel(slug)?.file,
      skippedPreviewCount: this.findNovel(slug)?.skippedPreviewCount,
      chapterTitle: chapterTitle || `第 ${clampedIndex + 1} 章`,
      scrollRatio: Number(clampedRatio.toFixed(4)),
      updatedAt: new Date().toISOString(),
      status: isFinished ? 'finished' : 'reading',
    }
    const next = { ...this.progressMap(), [slug]: record }
    if (record.bookFile)
      for (const [key, item] of Object.entries(next))
        if (key !== slug && item.bookFile === record.bookFile) delete next[key]
    this.progressMap.set(next)
    this.writeProgressToStorage(next)
  }

  clearProgress(slug: string): void {
    const cur = this.progressMap()
    const file = this.findNovel(slug)?.file
    const next = { ...cur }
    for (const [key, item] of Object.entries(cur))
      if (
        (key === slug && !item.bookFile) ||
        (file && item.bookFile === file) ||
        (!file && key === slug)
      )
        delete next[key]
    this.progressMap.set(next)
    this.writeProgressToStorage(next)
  }

  updateReaderSettings(patch: Partial<NovelReaderSettings>): void {
    const next = normalizeReaderSettings({
      ...this.readerSettings(),
      ...patch,
    })
    this.readerSettings.set(next)
    try {
      localStorage.setItem(NOVEL_READER_SETTINGS_KEY, JSON.stringify(next))
    } catch {
      /* ignore storage blocked */
    }
  }

  resetReaderSettings(): void {
    this.updateReaderSettings(DEFAULT_READER_SETTINGS)
  }

  clearContentCache(): void {
    this.tocCache.clear()
    this.chunkCache.clear()
  }

  /** 仅后台打开章节管理时加载，供仓库版本比对或本地演示使用。 */
  async builtChapterFiles(directory: string) {
    const book = this.builtNovels.find((n) => n.file === directory)
    if (!book || !isChapterDirectory(directory)) return undefined
    const source = await this.fetchJson<{
      chapters: (MarkdownChapter & { sha?: string })[]
    }>(`content/novels/${encodeURIComponent(book.slug)}/source.json`)
    return source.chapters.map((chapter) => ({
      name: chapter.file,
      sha: chapter.sha,
      content: stringifyOriginalNovelChapter(chapter, chapter.order),
    }))
  }

  /** 仅在本地修改过书籍标识时，已有静态文件仍以原标识定位。 */
  private builtSlug(slug: string, meta?: NovelIndexEntry): string {
    if (!meta) return slug
    return (
      this.builtNovels.find((book) => book.file === meta.file)?.slug || slug
    )
  }

  private originalDemoPreview(meta?: NovelIndexEntry) {
    if (!this.demo.active() || meta?.format !== 'original') return undefined
    if (isChapterDirectory(meta.file)) {
      const prefix = `data/novels/${meta.file}/`
      const files = Object.entries(this.demo.listPrefix(prefix)).flatMap(
        ([path, content]) =>
          typeof content === 'string' && /\.md$/i.test(path)
            ? [{ name: path.slice(prefix.length), content }]
            : [],
      )
      if (!files.length && this.demo.read(prefix + '.gitkeep') == null)
        return undefined
      return buildOriginalNovel(meta, {
        version: 1,
        chapters: parseChapterFiles(files),
      })
    }
    const source = this.demo.read(`data/novels/${meta.file}`)
    if (typeof source === 'string')
      return buildOriginalNovel(meta, parseOriginalNovel(source))
    return undefined
  }

  async getToc(slug: string): Promise<NovelToc> {
    const meta = this.demo.active() ? this.findNovel(slug) : undefined
    const original = this.originalDemoPreview(meta)
    if (original) return original.toc
    const demoToc = this.demo.getNovelToc?.(slug)
    if (demoToc) return meta ? { ...demoToc, meta } : demoToc

    const key = this.builtSlug(slug, meta)
    if (!this.tocCache.has(key)) {
      const promise = this.fetchJson<NovelToc>(
        `content/novels/${encodeURIComponent(key)}/toc.json`,
      ).catch((err) => {
        this.tocCache.delete(key)
        throw err
      })
      this.tocCache.set(key, promise)
    }
    const toc = await this.tocCache.get(key)!
    return meta ? { ...toc, meta } : toc
  }

  async getChunk(slug: string, chunkFile: string): Promise<NovelChunk> {
    const meta = this.demo.active() ? this.findNovel(slug) : undefined
    const original = this.originalDemoPreview(meta)
    if (original) {
      const chunk = original.chunks.find(
        (item) =>
          `chunk-${String(item.chunkIndex).padStart(3, '0')}.json` ===
          chunkFile,
      )
      if (!chunk) throw new Error('未找到原创章节分片')
      return chunk
    }
    const demoChunk = this.demo.getNovelChunk?.(slug, chunkFile)
    if (demoChunk) return demoChunk

    const sourceSlug = this.builtSlug(slug, meta)
    const key = `${sourceSlug}/${chunkFile}`
    if (!this.chunkCache.has(key)) {
      const promise = this.fetchJson<NovelChunk>(
        `content/novels/${encodeURIComponent(sourceSlug)}/${encodeURIComponent(chunkFile)}`,
      ).catch((err) => {
        this.chunkCache.delete(key)
        throw err
      })
      this.chunkCache.set(key, promise)
    }
    return this.chunkCache.get(key)!
  }

  async getChapter(
    slug: string,
    chapterIndex: number,
  ): Promise<{ toc: NovelToc; chapter: NovelChapterContent }> {
    const toc = await this.getToc(slug)
    if (!toc.chapters.length) throw new Error('该书籍没有可阅读的章节')
    const safeIdx = Math.max(
      0,
      Math.min(toc.chapters.length - 1, Math.floor(chapterIndex)),
    )
    const entry = toc.chapters[safeIdx]
    const chunk = await this.getChunk(slug, entry.chunk)
    const chapter =
      chunk.chapters[entry.offset] ||
      chunk.chapters.find((c) => c.index === entry.index)
    if (!chapter) throw new Error('未能读取对应章节正文')
    return { toc, chapter }
  }

  /** 静默预加载下一章所属分片，实现翻章秒开 */
  preloadNextChapter(slug: string, toc: NovelToc, currentIndex: number): void {
    const next = toc.chapters[currentIndex + 1]
    if (!next) return
    void this.getChunk(slug, next.chunk).catch(() => {})
  }

  private async fetchJson<T>(relativePath: string): Promise<T> {
    const res = await fetch(this.blog.url(relativePath), { cache: 'no-cache' })
    if (!res.ok) throw new Error(`${res.status} ${res.statusText}`)
    const text = await res.text()
    if (/^\s*<!doctype html/i.test(text)) throw new Error('404 资源不存在')
    return JSON.parse(text) as T
  }

  private readProgressFromStorage(): Record<string, NovelProgressRecord> {
    try {
      const raw = localStorage.getItem(NOVEL_PROGRESS_KEY)
      return raw ? normalizeProgressMap(JSON.parse(raw)) : {}
    } catch {
      return {}
    }
  }

  private writeProgressToStorage(map: Record<string, NovelProgressRecord>) {
    try {
      localStorage.setItem(NOVEL_PROGRESS_KEY, JSON.stringify(map))
    } catch {
      /* ignore quota / privacy mode */
    }
  }

  private readSettingsFromStorage(): NovelReaderSettings {
    try {
      const raw = localStorage.getItem(NOVEL_READER_SETTINGS_KEY)
      return raw
        ? normalizeReaderSettings(JSON.parse(raw))
        : { ...DEFAULT_READER_SETTINGS }
    } catch {
      return { ...DEFAULT_READER_SETTINGS }
    }
  }
}
