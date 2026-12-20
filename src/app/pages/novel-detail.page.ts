import {
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
} from '@angular/core'
import { FormsModule } from '@angular/forms'
import { RouterLink } from '@angular/router'
import { BlogService } from '../services/blog.service'
import { NovelService } from '../services/novel.service'
import { NovelCoverComponent } from '../components/novel-cover.component'
import {
  computeOverallProgress,
  sourceChapterNumber,
  formatWordCount,
  novelFormatLabel,
} from '../../shared/novels'
import type { NovelToc, NovelTocChapter } from '../../shared/types'

const PAGE_BUCKET_SIZE = 100

@Component({
  selector: 'app-novel-detail-page',
  imports: [RouterLink, FormsModule, NovelCoverComponent],
  template: `
    @if (meta(); as book) {
      <div class="flex flex-col gap-5">
        <!-- 面包屑 -->
        <nav class="fuwari-muted flex items-center gap-2 text-xs">
          <a routerLink="/novels" class="hover:text-[var(--fuwari-primary)]">
            <i class="fas fa-book-open mr-1"></i>书库
          </a>
          <span>/</span>
          <span class="truncate text-[var(--fuwari-text)]">{{
            book.title
          }}</span>
        </nav>

        <!-- 书籍详情卡 -->
        <section class="fuwari-card p-5 md:p-7">
          <div class="flex flex-col gap-4 sm:flex-row">
            <div class="mx-auto w-28 shrink-0 sm:mx-0 sm:w-44 md:w-48">
              <app-novel-cover
                [title]="book.title"
                [author]="book.author"
                [format]="book.format"
                [cover]="book.cover"
                [seed]="book.slug"
                size="lg"
              />
            </div>

            <div class="flex min-w-0 flex-1 flex-col">
              <div class="flex flex-wrap items-center gap-2">
                <h1 class="text-2xl font-bold md:text-3xl">{{ book.title }}</h1>
                <span
                  class="rounded-md bg-[var(--fuwari-primary-soft)] px-2 py-0.5 text-xs font-bold text-[var(--fuwari-primary)] uppercase"
                >
                  {{ formatLabel(book.format) }}
                </span>
                @if (book.status) {
                  <span class="fuwari-chip text-xs">{{ book.status }}</span>
                }
                @if (book.hidden) {
                  <span class="fuwari-chip !px-2 !py-0.5 text-xs">隐藏</span>
                }
              </div>

              <div class="fuwari-meta mt-3">
                <span class="fuwari-meta-item">
                  <span class="fuwari-meta-icon"
                    ><i class="fas fa-user-pen"></i
                  ></span>
                  {{ book.author || '佚名' }}
                </span>
                @if (book.category) {
                  <span class="fuwari-meta-item">
                    <span class="fuwari-meta-icon"
                      ><i class="far fa-folder-open"></i
                    ></span>
                    {{ book.category }}
                  </span>
                }
                <span class="fuwari-meta-item">
                  <span class="fuwari-meta-icon"
                    ><i class="far fa-file-alt"></i
                  ></span>
                  {{ formatWords(book.words) }}
                </span>
                <span class="fuwari-meta-item">
                  <span class="fuwari-meta-icon"
                    ><i class="fas fa-list-ol"></i
                  ></span>
                  共 {{ book.chapterCount }} 章
                </span>
              </div>

              @if (book.tags.length) {
                <div class="mt-3 flex flex-wrap gap-1.5">
                  @for (tag of book.tags; track tag) {
                    <span class="fuwari-chip !py-0.5 text-xs">#{{ tag }}</span>
                  }
                </div>
              }

              @if (book.description) {
                <p
                  class="fuwari-muted mt-4 text-sm leading-7 whitespace-pre-line"
                >
                  {{ book.description }}
                </p>
              } @else {
                <p class="fuwari-muted mt-4 text-sm italic">暂无简介</p>
              }

              <!-- 操作按钮区 -->
              <div class="mt-6 flex flex-wrap items-center gap-3 pt-1">
                @if (book.chapterCount === 0) {
                  <p class="fuwari-muted text-sm">作者正在创作，暂无章节。</p>
                } @else if (progress(); as p) {
                  <a
                    [routerLink]="['/novels', book.slug, 'read']"
                    class="fuwari-btn solid !px-5 !py-2.5"
                  >
                    <i class="fas fa-book-reader"></i>
                    继续阅读 · 第 {{ p.chapterIndex + 1 }} 章（{{
                      progressPercent()
                    }}%）
                  </a>
                  <a
                    [routerLink]="[
                      '/novels',
                      book.slug,
                      'chapter',
                      sourceNumber(book, 0),
                    ]"
                    [state]="{ fromTop: true }"
                    class="fuwari-btn !py-2.5"
                  >
                    <i class="fas fa-redo"></i>从头开始
                  </a>
                  <button class="fuwari-btn !py-2.5" (click)="clearProgress()">
                    清除记录
                  </button>
                  @if (novelService.addedChapters(book.slug); as count) {
                    <span class="fuwari-chip">新增 {{ count }} 章</span>
                  }
                } @else {
                  <a
                    [routerLink]="[
                      '/novels',
                      book.slug,
                      'chapter',
                      sourceNumber(book, 0),
                    ]"
                    class="fuwari-btn solid !px-6 !py-2.5"
                  >
                    <i class="fas fa-book-open"></i>开始阅读
                  </a>
                }
                <a routerLink="/novels" class="fuwari-btn !py-2.5">
                  <i class="fas fa-arrow-left"></i>返回书库
                </a>
              </div>
            </div>
          </div>
        </section>

        <!-- 完整章节目录 -->
        <section class="fuwari-card p-5 md:p-6">
          <div class="flex flex-wrap items-center gap-3">
            <h2 class="fuwari-section-title !text-base">
              章节目录
              <span class="fuwari-muted text-xs font-normal">
                共 {{ chapters().length }} 章
              </span>
            </h2>
            @if (chapters().length > 1) {
              <div class="ml-auto flex flex-wrap items-center gap-2">
                <div class="relative w-48 sm:w-60">
                  <i
                    class="fas fa-search fuwari-muted pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-xs"
                  ></i>
                  <input
                    class="fuwari-input !py-1.5 !pl-8 !text-xs"
                    type="search"
                    [ngModel]="tocQuery()"
                    (ngModelChange)="tocQuery.set($event)"
                    placeholder="搜索章节名…"
                    aria-label="搜索章节"
                  />
                </div>
                <button
                  type="button"
                  class="fuwari-btn !px-3 !py-1.5 !text-xs"
                  (click)="toggleOrder()"
                  [title]="descending() ? '切换为正序' : '切换为倒序'"
                >
                  <i
                    [class]="
                      descending()
                        ? 'fas fa-sort-amount-up'
                        : 'fas fa-sort-amount-down'
                    "
                  ></i>
                  {{ descending() ? '倒序' : '正序' }}
                </button>
                @if (progress() && buckets().length > 1) {
                  <button
                    type="button"
                    class="fuwari-btn !px-3 !py-1.5 !text-xs"
                    (click)="jumpToCurrentBucket()"
                  >
                    <i class="fas fa-location-crosshairs"></i>定位当前章
                  </button>
                }
              </div>
            }
          </div>

          @if (loading()) {
            <div class="fuwari-muted py-12 text-center text-sm">
              <i class="fas fa-spinner fa-spin mr-2"></i>正在加载目录…
            </div>
          } @else if (error()) {
            <div class="py-10 text-center text-sm text-red-500">
              目录加载失败：{{ error() }}
            </div>
          } @else {
            <!-- 长篇小说 100 章分段选择条（搜索时自动搜索全部章节） -->
            @if (!tocQuery().trim() && buckets().length > 1) {
              <div class="mt-4 flex flex-wrap items-center gap-1.5">
                @for (b of buckets(); track b.index) {
                  <button
                    type="button"
                    class="fuwari-chip cursor-pointer !px-2.5 !py-1 !text-xs"
                    [class.active]="!showAll() && activeBucket() === b.index"
                    (click)="selectBucket(b.index)"
                  >
                    {{ b.label }}
                  </button>
                }
                <button
                  type="button"
                  class="fuwari-chip cursor-pointer !px-2.5 !py-1 !text-xs"
                  [class.active]="showAll()"
                  (click)="showAll.set(!showAll())"
                >
                  {{ showAll() ? '分页显示' : '展开全部' }}
                </button>
              </div>
            }

            <div
              class="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3"
            >
              @for (ch of displayedChapters(); track ch.index) {
                <a
                  [routerLink]="[
                    '/novels',
                    book.slug,
                    'chapter',
                    sourceNumber(book, ch.index),
                  ]"
                  class="flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-sm transition"
                  [class.border-[var(--fuwari-primary)]]="
                    isCurrentChapter(ch.index)
                  "
                  [class.bg-[var(--fuwari-primary-soft)]]="
                    isCurrentChapter(ch.index)
                  "
                  [class.text-[var(--fuwari-primary)]]="
                    isCurrentChapter(ch.index)
                  "
                  [class.font-semibold]="isCurrentChapter(ch.index)"
                  [class.border-[var(--fuwari-border)]]="
                    !isCurrentChapter(ch.index)
                  "
                  [class.hover:border-[var(--fuwari-primary)]]="
                    !isCurrentChapter(ch.index)
                  "
                  [class.hover:bg-[var(--fuwari-bg-soft)]]="
                    !isCurrentChapter(ch.index)
                  "
                >
                  <span class="min-w-0 truncate">
                    @if (ch.volume) {
                      <span class="fuwari-muted">{{ ch.volume }} · </span>
                    }
                    {{ ch.title }}
                  </span>
                  <span class="shrink-0 text-[11px] opacity-75">
                    @if (isCurrentChapter(ch.index)) {
                      <i class="fas fa-bookmark mr-1"></i>上次读到
                    } @else {
                      {{ ch.words }}字
                    }
                  </span>
                </a>
              } @empty {
                <div
                  class="fuwari-muted col-span-full py-10 text-center text-sm"
                >
                  {{
                    book.chapterCount === 0
                      ? '作者正在创作，暂无章节。'
                      : '没有找到匹配的章节'
                  }}
                </div>
              }
            </div>
          }
        </section>
      </div>
    } @else {
      <div class="fuwari-card p-12 text-center">
        <i class="fas fa-book-dead fuwari-muted mb-3 text-3xl opacity-40"></i>
        <h1 class="text-xl font-bold">未找到该小说</h1>
        <p class="fuwari-muted mt-2 text-sm">
          这本书可能已被删除或尚未完成构建。
        </p>
        <a routerLink="/novels" class="fuwari-btn solid mt-4 !text-xs">
          返回书库
        </a>
      </div>
    }
  `,
})
export class NovelDetailPage {
  private blog = inject(BlogService)
  readonly novelService = inject(NovelService)
  clearProgress() {
    if (confirm('清除这本书在本机的阅读记录？'))
      this.novelService.clearProgress(this.slug())
  }

  readonly slug = input.required<string>()
  readonly formatWords = formatWordCount
  readonly sourceNumber = sourceChapterNumber
  readonly formatLabel = novelFormatLabel

  readonly toc = signal<NovelToc | null>(null)
  readonly loading = signal(false)
  readonly error = signal('')
  readonly descending = signal(false)
  readonly tocQuery = signal('')
  readonly activeBucket = signal(0)
  readonly showAll = signal(false)

  readonly meta = computed(() => this.novelService.findNovel(this.slug()))
  readonly progress = computed(() => this.novelService.getProgress(this.slug()))
  readonly progressPercent = computed(() => {
    const book = this.meta()
    const p = this.progress()
    if (!book || !p) return 0
    return computeOverallProgress(
      p.chapterIndex,
      book.chapterCount,
      p.scrollRatio,
    )
  })

  readonly chapters = computed<NovelTocChapter[]>(
    () => this.toc()?.chapters || [],
  )

  readonly orderedChapters = computed(() => {
    const list = this.chapters()
    return this.descending() ? [...list].reverse() : list
  })

  readonly buckets = computed(() => {
    const list = this.orderedChapters()
    if (list.length <= PAGE_BUCKET_SIZE * 2) return []
    const total = Math.ceil(list.length / PAGE_BUCKET_SIZE)
    return Array.from({ length: total }, (_, idx) => {
      const first = list[idx * PAGE_BUCKET_SIZE]
      const last =
        list[Math.min(list.length - 1, (idx + 1) * PAGE_BUCKET_SIZE - 1)]
      return {
        index: idx,
        label: `${first.index + 1}-${last.index + 1}章`,
      }
    })
  })

  readonly displayedChapters = computed(() => {
    const q = this.tocQuery().trim().toLowerCase()
    const list = this.orderedChapters()
    if (q) {
      return list.filter(
        (ch) =>
          [ch.volume, ch.title].join(' ').toLowerCase().includes(q) ||
          String(ch.index + 1).includes(q),
      )
    }
    if (this.showAll() || this.buckets().length <= 1) return list
    const start = this.activeBucket() * PAGE_BUCKET_SIZE
    return list.slice(start, start + PAGE_BUCKET_SIZE)
  })

  constructor() {
    effect(() => {
      const slug = this.slug()
      const book = this.meta()
      this.blog.setTitle(book ? `${book.title} - 书库` : '书库')
      this.toc.set(null)
      this.error.set('')
      this.tocQuery.set('')
      this.activeBucket.set(0)
      this.showAll.set(false)
      if (!book) return
      this.loadToc(slug)
    })
  }

  private async loadToc(slug: string) {
    this.loading.set(true)
    try {
      const toc = await this.novelService.getToc(slug)
      if (this.slug() !== slug) return
      this.toc.set(toc)
      // 自动定位到当前阅读章节所在的分段
      const p = this.novelService.getProgress(slug)
      if (p && toc.chapters.length > PAGE_BUCKET_SIZE * 2) {
        this.activeBucket.set(Math.floor(p.chapterIndex / PAGE_BUCKET_SIZE))
      }
    } catch (err: any) {
      if (this.slug() === slug) this.error.set(err?.message || String(err))
    } finally {
      if (this.slug() === slug) this.loading.set(false)
    }
  }

  isCurrentChapter(index: number): boolean {
    return this.progress()?.chapterIndex === index
  }

  toggleOrder() {
    this.descending.update((v) => !v)
    this.activeBucket.set(0)
  }

  selectBucket(idx: number) {
    this.showAll.set(false)
    this.activeBucket.set(idx)
  }

  jumpToCurrentBucket() {
    const p = this.progress()
    if (!p) return
    const pos = this.orderedChapters().findIndex(
      (c) => c.index === p.chapterIndex,
    )
    if (pos >= 0) {
      this.showAll.set(false)
      this.activeBucket.set(Math.floor(pos / PAGE_BUCKET_SIZE))
    }
  }
}
