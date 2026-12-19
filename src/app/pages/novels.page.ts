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
    <div class="flex flex-col gap-5">
      <!-- 书库标题与概况 -->
      <header class="fuwari-card p-5 md:p-6">
        <div class="flex flex-wrap items-start justify-between gap-4">
          <div class="min-w-0">
            <div
              class="fuwari-muted text-xs font-semibold tracking-widest uppercase"
            >
              Personal Library
            </div>
            <h1 class="mt-1 text-2xl font-bold md:text-3xl">个人小说书库</h1>
            <p class="fuwari-muted mt-1.5 text-sm">
              共收录 {{ novelService.novels().length }} 本小说 · 合计
              {{ totalWordsText() }} · 阅读进度自动保存在本设备
            </p>
          </div>
        </div>
      </header>

      <!-- 顶部「继续阅读」区 -->
      @if (recentList().length) {
        <section class="fuwari-card p-5" aria-label="继续阅读">
          <div class="mb-3 flex items-center justify-between gap-2">
            <h2 class="fuwari-section-title">继续阅读</h2>
            <span class="fuwari-muted text-xs">点击直达上次阅读位置</span>
          </div>
          <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            @for (item of recentList(); track item.novel.slug) {
              <a
                [routerLink]="['/novels', item.novel.slug, 'read']"
                class="group flex items-center gap-3.5 rounded-2xl border border-[var(--fuwari-border)] bg-[var(--fuwari-bg-soft)] p-3 transition hover:border-[var(--fuwari-primary)] hover:shadow-sm"
              >
                <div class="w-14 shrink-0">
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
                  @if (item.progress.chapterTitle) {
                    <div
                      class="fuwari-muted mt-0.5 truncate text-[11px] opacity-80"
                    >
                      {{ item.progress.chapterTitle }}
                    </div>
                  }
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
      <section class="fuwari-card p-4 md:p-5" aria-label="筛选与搜索">
        <div class="flex flex-col gap-3">
          <div class="relative">
            <i
              class="fas fa-search fuwari-muted pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-xs"
            ></i>
            <input
              class="fuwari-input !pl-9"
              type="search"
              [ngModel]="keyword()"
              (ngModelChange)="keyword.set($event)"
              placeholder="搜索书名、作者、分类、标签或简介…"
              aria-label="搜索书库"
            />
          </div>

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
                @for (fmt of allFormats; track fmt) {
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
                @if (bookProgress(book); as p) {
                  <span
                    class="absolute bottom-2 left-2 rounded-md px-1.5 py-0.5 text-[10px] font-semibold text-white backdrop-blur-sm"
                    [class.bg-emerald-600/85]="p.status === 'finished'"
                    [class.bg-black/65]="p.status !== 'finished'"
                  >
                    {{ p.status === 'finished' ? '已读完' : p.percent + '%' }}
                  </span>
                }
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

  readonly allFormats: readonly NovelFormat[] = [
    'txt',
    'epub',
    'mobi',
    'original',
  ]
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
    this.keyword.set('')
    this.selectedCategory.set('')
    this.selectedFormat.set('')
    this.selectedStatus.set('all')
  }
}
