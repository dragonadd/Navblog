import { Component, computed, inject, signal } from '@angular/core'
import { FormsModule } from '@angular/forms'
import { RouterLink } from '@angular/router'
import { BlogService } from '../services/blog.service'
import { NovelService } from '../services/novel.service'
import { NovelCoverComponent } from '../components/novel-cover.component'
import {
  computeOverallProgress,
  formatWordCount,
  novelFormatLabel,
  searchNovelsList,
  type NovelReadingStatus,
} from '../../shared/novels'
import type { NovelFormat, NovelMeta } from '../../shared/types'

@Component({
  selector: 'app-novels-page',
  imports: [RouterLink, FormsModule, NovelCoverComponent],
  template: `
    <div class="flex flex-col gap-3 md:gap-4">
      <header class="flex flex-wrap items-baseline justify-between gap-2 px-1">
        <h1 class="text-xl font-bold md:text-3xl">个人书库</h1>
        <span class="fuwari-muted text-xs"
          >{{ novelService.novels().length }} 本 · {{ totalWordsText() }}</span
        >
      </header>

      <!-- 顶部「继续阅读」区 -->
      @if (recentList().length) {
        <section class="fuwari-card p-3 md:p-4" aria-label="继续阅读">
          <div class="mb-3 flex items-center justify-between gap-2">
            <h2 class="fuwari-section-title">继续阅读</h2>
            <span class="fuwari-muted text-xs">进度保存在本机</span>
          </div>
          <div class="flex snap-x gap-3 overflow-x-auto [scrollbar-width:thin]">
            @for (item of recentList(); track item.novel.slug) {
              <a
                [routerLink]="['/novels', item.novel.slug, 'read']"
                class="group flex w-[min(94%,310px)] shrink-0 snap-start items-center gap-3 rounded-2xl border border-[var(--fuwari-border)] bg-[var(--fuwari-bg-soft)] p-3 transition hover:border-[var(--fuwari-primary)] hover:shadow-sm"
              >
                <div class="w-12 shrink-0" aria-hidden="true">
                  <app-novel-cover
                    [title]="item.novel.title"
                    [author]="item.novel.author"
                    [format]="item.novel.format"
                    [cover]="item.novel.cover"
                    [seed]="item.novel.slug"
                    size="sm"
                    [showBadge]="false"
                  />
                </div>
                <div class="min-w-0 flex-1">
                  <div
                    class="truncate text-sm font-bold group-hover:text-[var(--fuwari-primary)]"
                  >
                    {{ item.novel.title }}
                  </div>
                  <div class="fuwari-muted mt-1 truncate text-xs">
                    上次读到第 {{ item.progress.chapterIndex + 1 }} 章 ·
                    {{ item.percent }}%
                  </div>
                  <div
                    class="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-black/10 dark:bg-white/10"
                  >
                    <div
                      class="h-full rounded-full bg-[var(--fuwari-primary)] transition-all"
                      [style.width.%]="item.percent"
                    ></div>
                  </div>
                </div>
                <span
                  class="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--fuwari-primary-soft)] text-xs text-[var(--fuwari-primary)] transition group-hover:bg-[var(--fuwari-primary)] group-hover:text-white"
                  aria-hidden="true"
                >
                  <i class="fas fa-play"></i>
                </span>
              </a>
            }
          </div>
        </section>
      }

      <!-- 筛选与搜索区 -->
      <section class="fuwari-card p-3 md:p-4" aria-label="筛选与搜索">
        <div class="flex flex-col gap-3">
          <div class="flex flex-wrap items-center gap-2">
            <div class="flex items-center gap-1 text-sm">
              @for (k of kinds; track k) {
                <button
                  class="fuwari-chip cursor-pointer"
                  [class.active]="kind() === k"
                  (click)="kind.set(k); selectedFormat.set('')"
                >
                  {{ k }}
                </button>
              }
            </div>
            <select
              class="fuwari-input ml-auto !w-auto !px-2 !py-1 !text-xs"
              aria-label="书库排序"
              [ngModel]="order()"
              (ngModelChange)="order.set($event)"
            >
              <option>最近更新</option>
              <option>最近阅读</option>
              <option>书名</option>
            </select>
          </div>
          <div class="flex gap-2">
            <div class="relative min-w-0 flex-1">
              <i
                class="fas fa-search fuwari-muted pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-xs"
              ></i>
              <input
                class="fuwari-input !pl-9"
                type="search"
                [ngModel]="keyword()"
                (ngModelChange)="keyword.set($event)"
                placeholder="搜索书名、作者、标签…"
                aria-label="搜索书库"
              />
            </div>

            <button
              class="fuwari-btn !px-3 !text-xs"
              [attr.aria-expanded]="expanded()"
              (click)="expanded.set(!expanded())"
            >
              <i class="fas fa-sliders"></i>筛选{{
                selectedFormat() ||
                selectedCategory() ||
                selectedStatus() !== 'all'
                  ? ' · 已选'
                  : ''
              }}
            </button>
          </div>
          @if (expanded()) {
            <div class="flex flex-col gap-2.5 text-xs">
              <!-- 分类筛选 -->
              @if (novelService.categories().length) {
                <div class="flex flex-wrap items-center gap-1.5">
                  <span class="fuwari-muted mr-1 font-semibold">分类</span>
                  <button
                    type="button"
                    class="fuwari-chip cursor-pointer"
                    [class.active]="selectedCategory() === ''"
                    (click)="selectedCategory.set('')"
                  >
                    全部
                  </button>
                  @for (cat of novelService.categories(); track cat.name) {
                    <button
                      type="button"
                      class="fuwari-chip cursor-pointer"
                      [class.active]="selectedCategory() === cat.name"
                      (click)="selectedCategory.set(cat.name)"
                    >
                      {{ cat.name }}<span class="count">{{ cat.count }}</span>
                    </button>
                  }
                </div>
              }

              <div class="flex flex-wrap items-center gap-x-5 gap-y-2">
                <!-- 格式筛选 -->
                <div class="flex flex-wrap items-center gap-1.5">
                  <span class="fuwari-muted mr-1 font-semibold">格式</span>
                  <button
                    type="button"
                    class="fuwari-chip cursor-pointer"
                    [class.active]="selectedFormat() === ''"
                    (click)="selectedFormat.set('')"
                  >
                    全部
                  </button>
                  @for (fmt of allFormats(); track fmt) {
                    <button
                      type="button"
                      class="fuwari-chip cursor-pointer uppercase"
                      [class.active]="selectedFormat() === fmt"
                      (click)="selectedFormat.set(fmt)"
                    >
                      {{ formatLabel(fmt) }}
                    </button>
                  }
                </div>

                <!-- 阅读状态筛选 -->
                <div class="flex flex-wrap items-center gap-1.5">
                  <span class="fuwari-muted mr-1 font-semibold">状态</span>
                  @for (st of statusOptions; track st.value) {
                    <button
                      type="button"
                      class="fuwari-chip cursor-pointer"
                      [class.active]="selectedStatus() === st.value"
                      (click)="selectedStatus.set(st.value)"
                    >
                      {{ st.label }}
                    </button>
                  }
                </div>
              </div>
            </div>
          }
        </div>
      </section>

      <!-- 书架卡片网格 -->
      @if (filteredNovels().length) {
        <section
          class="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5"
          aria-label="小说书架"
        >
          @for (book of filteredNovels(); track book.slug) {
            <article
              class="fuwari-card fuwari-card-hover group flex flex-col overflow-hidden p-3"
            >
              <a
                [routerLink]="['/novels', book.slug]"
                class="relative block"
                [attr.aria-label]="book.title"
              >
                <app-novel-cover
                  [title]="book.title"
                  [author]="book.author"
                  [format]="book.format"
                  [cover]="book.cover"
                  [seed]="book.slug"
                  size="md"
                />
              </a>

              <div class="mt-2.5 flex flex-1 flex-col">
                <a
                  [routerLink]="['/novels', book.slug]"
                  class="line-clamp-2 text-sm leading-snug font-bold group-hover:text-[var(--fuwari-primary)]"
                >
                  {{ book.title }}
                </a>
                <div class="fuwari-muted mt-1 truncate text-xs">
                  {{ book.author || '佚名' }}
                  @if (book.status) {
                    · {{ book.status }}
                  }
                </div>
                <div
                  class="mt-1 flex items-center justify-between text-xs font-semibold text-[var(--fuwari-primary-strong)]"
                >
                  @if (novelService.addedChapters(book.slug); as count) {
                    <span>新增 {{ count }} 章</span>
                  }
                  @if (bookProgress(book); as p) {
                    <a
                      class="hover:underline"
                      [routerLink]="['/novels', book.slug, 'read']"
                      >{{
                        p.status === 'finished'
                          ? '已读完'
                          : '续读 ' + p.percent + '%'
                      }}</a
                    >
                  }
                </div>
                <div
                  class="fuwari-muted mt-auto flex flex-wrap items-center justify-between gap-1 pt-2 text-[11px]"
                >
                  <span class="truncate">
                    {{ book.category || formatWords(book.words) }}
                  </span>
                  <span>{{ book.chapterCount }} 章</span>
                </div>
                @if (bookProgress(book); as p) {
                  <div
                    class="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-[var(--fuwari-border)]"
                    [title]="'已读 ' + p.percent + '%'"
                  >
                    <div
                      class="h-full rounded-full bg-[var(--fuwari-primary)]"
                      [style.width.%]="p.percent"
                    ></div>
                  </div>
                }
              </div>
            </article>
          }
        </section>
      } @else {
        <div class="fuwari-card fuwari-muted p-12 text-center">
          <i class="fas fa-book-open mb-3 text-3xl opacity-40"></i>
          @if (novelService.novels().length === 0) {
            <p class="text-sm font-medium text-[var(--fuwari-text)]">
              书库还没有收录小说
            </p>
            <p class="mt-1.5 text-xs">新书整理中，请稍后再来看看。</p>
          } @else {
            <p class="text-sm">没有符合当前筛选条件的小说</p>
            <button
              type="button"
              class="fuwari-btn mt-3 !text-xs"
              (click)="resetFilters()"
            >
              重置筛选
            </button>
          }
        </div>
      }
    </div>
  `,
})
export class NovelsPage {
  private blog = inject(BlogService)
  readonly novelService = inject(NovelService)

  readonly keyword = signal('')
  readonly selectedCategory = signal('')
  readonly selectedFormat = signal<'' | NovelFormat>('')
  readonly selectedStatus = signal<'all' | NovelReadingStatus>('all')

  readonly expanded = signal(false)
  readonly kinds = ['全部', '原创', '收藏']
  readonly kind = signal('全部')
  readonly order = signal('最近更新')
  readonly allFormats = computed(() =>
    this.novelService
      .formats()
      .map((f) => f.format)
      .filter(
        (f) =>
          this.kind() === '全部' ||
          (this.kind() === '原创') === (f === 'original'),
      ),
  )
  readonly formatLabel = novelFormatLabel
  readonly statusOptions: readonly {
    value: 'all' | NovelReadingStatus
    label: string
  }[] = [
    { value: 'all', label: '全部' },
    { value: 'reading', label: '在读' },
    { value: 'unread', label: '未读' },
    { value: 'finished', label: '已读完' },
  ]

  readonly formatWords = formatWordCount

  readonly recentList = computed(() =>
    this.novelService.recentNovels().slice(0, 6),
  )

  readonly totalWordsText = computed(() => {
    const sum = this.novelService
      .novels()
      .reduce((acc, n) => acc + (n.words || 0), 0)
    return formatWordCount(sum)
  })

  readonly filteredNovels = computed(() => {
    let list = searchNovelsList(this.novelService.novels(), this.keyword())
    if (this.kind() !== '全部')
      list = list.filter(
        (b) => (b.format === 'original') === (this.kind() === '原创'),
      )
    const cat = this.selectedCategory()
    if (cat) list = list.filter((n) => n.category === cat)
    const fmt = this.selectedFormat()
    if (fmt) list = list.filter((n) => n.format === fmt)
    const st = this.selectedStatus()
    if (st !== 'all') {
      list = list.filter(
        (n) => this.novelService.getReadingStatus(n.slug) === st,
      )
    }
    if (this.order() === '书名')
      return [...list].sort((a, b) => a.title.localeCompare(b.title, 'zh-CN'))
    if (this.order() === '最近阅读') {
      const read = (slug: string) =>
        this.novelService.getProgress(slug)?.updatedAt || ''
      return [...list].sort((a, b) => read(b.slug).localeCompare(read(a.slug)))
    }
    return list
  })

  constructor() {
    this.blog.setTitle('个人书库')
  }

  bookProgress(book: NovelMeta) {
    const rec = this.novelService.getProgress(book.slug)
    if (!rec) return null
    return {
      status: rec.status,
      percent: computeOverallProgress(
        rec.chapterIndex,
        book.chapterCount,
        rec.scrollRatio,
      ),
    }
  }

  resetFilters() {
    this.kind.set('全部')
    this.keyword.set('')
    this.selectedCategory.set('')
    this.selectedFormat.set('')
    this.selectedStatus.set('all')
  }
}
