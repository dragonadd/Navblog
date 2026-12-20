import {
  Component,
  DestroyRef,
  HostListener,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core'
import { FormsModule } from '@angular/forms'
import { Router, RouterLink } from '@angular/router'
import { BlogService } from '../services/blog.service'
import { NovelService } from '../services/novel.service'
import { renderNovelMarkdown } from '../../shared/original-novels'
import {
  READER_FONTS,
  READER_THEMES,
  computeOverallProgress,
  readingIndex,
  sourceChapterNumber,
  type NovelReaderFont,
  type NovelReaderTheme,
} from '../../shared/novels'
import type {
  NovelChapterContent,
  NovelToc,
  NovelTocChapter,
} from '../../shared/types'

@Component({
  selector: 'app-novel-reader-page',
  imports: [RouterLink, FormsModule],
  template: `
    <div
      class="novel-reader-root min-h-screen transition-colors duration-200"
      [style.--reader-bg]="activeTheme().bg"
      [style.--reader-surface]="activeTheme().surface"
      [style.--reader-text]="activeTheme().text"
      [style.--reader-muted]="activeTheme().muted"
      [style.--reader-border]="activeTheme().border"
    >
      <!-- 顶部栏：桌面端保持轻量化吸顶或折叠，手机端点击正文中央呼出/隐藏 -->
      <header
        class="novel-reader-bar fixed inset-x-0 top-0 z-40 border-b backdrop-blur-md transition-transform duration-200"
        [class.-translate-y-full]="!mobileChromeOpen() && isMobile()"
      >
        <div
          class="mx-auto flex h-13 max-w-5xl items-center justify-between gap-3 px-4"
        >
          <div class="flex min-w-0 items-center gap-2.5">
            <a
              [routerLink]="['/novels', slug()]"
              class="novel-reader-icon-btn shrink-0"
              title="返回书籍详情"
              aria-label="返回书籍详情"
            >
              <i class="fas fa-arrow-left"></i>
            </a>
            <div class="min-w-0">
              <div class="truncate text-sm font-bold">
                {{ bookTitle() }}
              </div>
              @if (chapter(); as ch) {
                <div class="novel-reader-muted truncate text-[11px]">
                  {{ ch.title }}
                </div>
              }
            </div>
          </div>

          <div class="flex shrink-0 items-center gap-2 text-xs">
            @if (chapterCount() > 0) {
              <span class="novel-reader-muted hidden sm:inline">
                第 {{ currentIndex() + 1 }} / {{ chapterCount() }} 章 ·
                {{ overallPercent() }}%
              </span>
            }
            <a
              routerLink="/novels"
              class="novel-reader-icon-btn"
              title="返回书库首页"
              aria-label="返回书库首页"
            >
              <i class="fas fa-book-open"></i>
            </a>
          </div>
        </div>
      </header>

      <!-- 正文阅读容器 -->
      <main
        class="mx-auto min-h-screen px-3 pt-16 pb-24 sm:px-6 sm:pt-20 sm:pb-20"
        [style.max-width.px]="readerSettings().maxWidth + 48"
        (click)="onContentTap($event)"
      >
        <article
          class="novel-reader-paper rounded-2xl border px-5 py-7 shadow-sm sm:px-10 sm:py-10 md:px-14"
        >
          @if (loading()) {
            <div class="novel-reader-muted py-24 text-center text-sm">
              <i class="fas fa-spinner fa-spin mr-2"></i>正在加载章节…
            </div>
          } @else if (error()) {
            <div class="py-20 text-center">
              <p class="text-sm text-red-500">{{ error() }}</p>
              <div class="mt-4 flex justify-center gap-3">
                <button
                  type="button"
                  class="novel-reader-btn"
                  (click)="reload()"
                >
                  重试
                </button>
                <a [routerLink]="['/novels', slug()]" class="novel-reader-btn">
                  返回详情
                </a>
              </div>
            </div>
          } @else if (chapter(); as ch) {
            <header
              class="mb-8 border-b pb-5"
              [style.border-color]="activeTheme().border"
            >
              <h1
                class="text-xl leading-snug font-bold sm:text-2xl"
                [style.font-family]="activeFont().stack"
              >
                {{ ch.title }}
              </h1>
              <div
                class="novel-reader-muted mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs"
              >
                <span>{{ bookTitle() }}</span>
                @if (ch.volume) {
                  <span>{{ ch.volume }}</span>
                }
                @if (bookAuthor()) {
                  <span>{{ bookAuthor() }}</span>
                }
                <span>本章 {{ ch.words }} 字</span>
                <span
                  >第 {{ currentIndex() + 1 }} / {{ chapterCount() }} 章</span
                >
              </div>
            </header>

            <div
              class="novel-reader-prose"
              [style.font-family]="activeFont().stack"
              [style.font-size.px]="readerSettings().fontSize"
              [style.line-height]="readerSettings().lineHeight"
              [style.--para-gap.px]="readerSettings().paragraphGap"
            >
              @if (ch.markdown !== undefined) {
                <div class="novel-markdown" [innerHTML]="chapterHtml()"></div>
              } @else {
                @for (para of ch.paragraphs; track $index) {
                  <p>{{ para }}</p>
                }
              }
            </div>

            <!-- 章末翻页条 -->
            <footer
              class="mt-12 grid grid-cols-3 gap-2.5 border-t pt-6 sm:gap-4"
              [style.border-color]="activeTheme().border"
            >
              <button
                type="button"
                class="novel-reader-nav-btn"
                [disabled]="!hasPrev()"
                (click)="prevChapter(); $event.stopPropagation()"
              >
                <i class="fas fa-chevron-left"></i>
                <span>上一章</span>
              </button>
              <button
                type="button"
                class="novel-reader-nav-btn"
                (click)="openPanel('toc'); $event.stopPropagation()"
              >
                <i class="fas fa-list-ul"></i>
                <span>目录</span>
              </button>
              <button
                type="button"
                class="novel-reader-nav-btn"
                [disabled]="!hasNext()"
                (click)="nextChapter(); $event.stopPropagation()"
              >
                <span>下一章</span>
                <i class="fas fa-chevron-right"></i>
              </button>
            </footer>

            @if (!hasNext() && chapterCount() > 0) {
              <p class="novel-reader-muted mt-4 text-center text-xs">
                已读至全书终章
              </p>
            }
          }
        </article>
      </main>

      <!-- 桌面端右侧轻量化悬浮工具条 -->
      <aside
        class="novel-reader-dock fixed right-4 bottom-8 z-30 hidden flex-col gap-2 lg:flex"
        aria-label="阅读工具条"
      >
        <button
          type="button"
          class="novel-reader-dock-btn"
          [class.active]="panel() === 'toc'"
          (click)="togglePanel('toc')"
          title="章节目录"
        >
          <i class="fas fa-list-ul"></i>
          <span>目录</span>
        </button>
        <button
          type="button"
          class="novel-reader-dock-btn"
          [class.active]="panel() === 'settings'"
          (click)="togglePanel('settings')"
          title="阅读设置"
        >
          <i class="fas fa-sliders-h"></i>
          <span>设置</span>
        </button>
        <button
          type="button"
          class="novel-reader-dock-btn"
          (click)="toggleNight()"
          [title]="isNight() ? '切换日间模式' : '切换夜间模式'"
        >
          <i [class]="isNight() ? 'fas fa-sun' : 'fas fa-moon'"></i>
          <span>{{ isNight() ? '日间' : '夜间' }}</span>
        </button>
        <a
          [routerLink]="['/novels', slug()]"
          class="novel-reader-dock-btn"
          title="返回书籍详情"
        >
          <i class="fas fa-book"></i>
          <span>详情</span>
        </a>
        <button
          type="button"
          class="novel-reader-dock-btn"
          (click)="scrollTop()"
          title="回到顶部"
        >
          <i class="fas fa-arrow-up"></i>
          <span>顶部</span>
        </button>
      </aside>

      <!-- 手机端底部操作栏（点击正文中央呼出/隐藏） -->
      <nav
        class="novel-reader-bar fixed inset-x-0 bottom-0 z-40 border-t backdrop-blur-md transition-transform duration-200 lg:hidden"
        [class.translate-y-full]="!mobileChromeOpen()"
        aria-label="手机阅读操作栏"
      >
        <div
          class="novel-reader-muted flex items-center justify-between border-b px-4 py-1.5 text-[11px]"
          [style.border-color]="activeTheme().border"
        >
          <span class="truncate">
            第 {{ currentIndex() + 1 }} / {{ chapterCount() }} 章
          </span>
          <span class="shrink-0">进度 {{ overallPercent() }}%</span>
        </div>
        <div class="grid grid-cols-5 py-1.5 text-center text-[11px]">
          <button
            type="button"
            class="novel-reader-mobile-btn"
            [disabled]="!hasPrev()"
            (click)="prevChapter()"
          >
            <i class="fas fa-chevron-left text-sm"></i>
            <span>上一章</span>
          </button>
          <button
            type="button"
            class="novel-reader-mobile-btn"
            (click)="togglePanel('toc')"
          >
            <i class="fas fa-list-ul text-sm"></i>
            <span>目录</span>
          </button>
          <button
            type="button"
            class="novel-reader-mobile-btn"
            (click)="toggleNight()"
          >
            <i
              [class]="(isNight() ? 'fas fa-sun' : 'fas fa-moon') + ' text-sm'"
            ></i>
            <span>{{ isNight() ? '日间' : '夜间' }}</span>
          </button>
          <button
            type="button"
            class="novel-reader-mobile-btn"
            (click)="togglePanel('settings')"
          >
            <i class="fas fa-sliders-h text-sm"></i>
            <span>设置</span>
          </button>
          <button
            type="button"
            class="novel-reader-mobile-btn"
            [disabled]="!hasNext()"
            (click)="nextChapter()"
          >
            <i class="fas fa-chevron-right text-sm"></i>
            <span>下一章</span>
          </button>
        </div>
      </nav>

      <!-- 抽屉遮罩 -->
      @if (panel() !== 'none') {
        <div
          class="fixed inset-0 z-50 bg-black/40 backdrop-blur-[1px]"
          (click)="closePanel()"
        ></div>
      }

      <!-- 目录抽屉 -->
      @if (panel() === 'toc') {
        <aside
          class="novel-reader-drawer fixed inset-y-0 left-0 z-50 flex w-[min(24rem,88vw)] flex-col border-r shadow-2xl"
          aria-label="章节目录"
        >
          <div
            class="flex items-center justify-between gap-2 border-b px-4 py-3.5"
            [style.border-color]="activeTheme().border"
          >
            <div class="min-w-0">
              <div class="truncate text-sm font-bold">{{ bookTitle() }}</div>
              <div class="novel-reader-muted text-xs">
                共 {{ chapterCount() }} 章
              </div>
            </div>
            <div class="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                class="novel-reader-btn !px-2.5 !py-1 !text-xs"
                (click)="tocDescending.set(!tocDescending())"
              >
                <i
                  [class]="
                    tocDescending()
                      ? 'fas fa-sort-amount-up'
                      : 'fas fa-sort-amount-down'
                  "
                ></i>
                {{ tocDescending() ? '倒序' : '正序' }}
              </button>
              <button
                type="button"
                class="novel-reader-icon-btn"
                (click)="closePanel()"
                aria-label="关闭目录"
              >
                <i class="fas fa-times"></i>
              </button>
            </div>
          </div>

          <div
            class="border-b px-4 py-2.5"
            [style.border-color]="activeTheme().border"
          >
            <input
              class="novel-reader-input"
              type="search"
              [ngModel]="tocQuery()"
              (ngModelChange)="tocQuery.set($event)"
              placeholder="搜索章节名称或序号…"
              aria-label="搜索目录章节"
            />
          </div>

          <div class="flex-1 overflow-y-auto px-2 py-2" id="reader-toc-scroll">
            @for (item of filteredToc(); track item.index) {
              <button
                type="button"
                [id]="'reader-toc-item-' + item.index"
                class="flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg border-0 bg-transparent px-3 py-2.5 text-left text-sm transition"
                [class.novel-reader-toc-active]="item.index === currentIndex()"
                (click)="jumpToChapter(item.index)"
              >
                <span class="min-w-0 truncate">
                  @if (item.volume) {
                    <small>{{ item.volume }} · </small>
                  }
                  {{ item.title }}</span
                >
                <span class="novel-reader-muted shrink-0 text-[11px]">
                  {{ item.words }}字
                </span>
              </button>
            } @empty {
              <div class="novel-reader-muted py-10 text-center text-xs">
                未找到匹配章节
              </div>
            }
          </div>
        </aside>
      }

      <!-- 阅读设置面板 -->
      @if (panel() === 'settings') {
        <aside
          class="novel-reader-drawer fixed right-0 bottom-0 left-0 z-50 max-h-[82vh] overflow-y-auto rounded-t-2xl border-t p-5 shadow-2xl lg:top-1/2 lg:right-20 lg:bottom-auto lg:left-auto lg:w-96 lg:-translate-y-1/2 lg:rounded-2xl lg:border"
          aria-label="阅读设置"
        >
          <div class="mb-4 flex items-center justify-between">
            <h2 class="text-sm font-bold">阅读设置</h2>
            <div class="flex items-center gap-2">
              <button
                type="button"
                class="novel-reader-btn !px-2.5 !py-1 !text-xs"
                (click)="novelService.resetReaderSettings()"
              >
                重置默认
              </button>
              <button
                type="button"
                class="novel-reader-icon-btn"
                (click)="closePanel()"
                aria-label="关闭设置"
              >
                <i class="fas fa-times"></i>
              </button>
            </div>
          </div>

          <!-- 5 种背景主题 -->
          <div class="mb-5">
            <div class="novel-reader-muted mb-2 text-xs font-semibold">
              阅读背景
            </div>
            <div class="grid grid-cols-5 gap-2">
              @for (t of themes; track t.id) {
                <button
                  type="button"
                  class="flex cursor-pointer flex-col items-center gap-1.5 rounded-xl border p-2 text-[11px] transition"
                  [style.background]="t.bg"
                  [style.color]="t.text"
                  [style.border-color]="
                    readerSettings().theme === t.id
                      ? 'var(--fuwari-primary)'
                      : t.border
                  "
                  [class.ring-2]="readerSettings().theme === t.id"
                  [class.ring-[var(--fuwari-primary)]]="
                    readerSettings().theme === t.id
                  "
                  (click)="setTheme(t.id)"
                >
                  <span
                    class="h-4 w-4 rounded-full border"
                    [style.background]="t.surface"
                    [style.border-color]="t.border"
                  ></span>
                  <span>{{ t.label }}</span>
                </button>
              }
            </div>
          </div>

          <!-- 3 种系统字体（零字体下载） -->
          <div class="mb-5">
            <div class="novel-reader-muted mb-2 text-xs font-semibold">
              阅读字体（调用设备系统字体）
            </div>
            <div class="grid grid-cols-3 gap-2">
              @for (f of fonts; track f.id) {
                <button
                  type="button"
                  class="novel-reader-btn justify-center !py-2 !text-xs"
                  [class.active]="readerSettings().font === f.id"
                  [style.font-family]="f.stack"
                  (click)="setFont(f.id)"
                >
                  {{ f.label }}
                </button>
              }
            </div>
          </div>

          <!-- 字号 -->
          <div class="mb-4">
            <div class="mb-1.5 flex items-center justify-between text-xs">
              <span class="novel-reader-muted font-semibold">字号大小</span>
              <span>{{ readerSettings().fontSize }} px</span>
            </div>
            <div class="flex items-center gap-2">
              <button
                type="button"
                class="novel-reader-btn !px-3 !py-1 !text-xs"
                (click)="stepFontSize(-1)"
              >
                A-
              </button>
              <input
                type="range"
                min="14"
                max="28"
                step="1"
                class="flex-1 accent-[var(--fuwari-primary)]"
                [value]="readerSettings().fontSize"
                (input)="updateNumber('fontSize', $event)"
              />
              <button
                type="button"
                class="novel-reader-btn !px-3 !py-1 !text-xs"
                (click)="stepFontSize(1)"
              >
                A+
              </button>
            </div>
          </div>

          <!-- 行高 -->
          <div class="mb-4">
            <div class="mb-1.5 flex items-center justify-between text-xs">
              <span class="novel-reader-muted font-semibold">行高倍数</span>
              <span>{{ readerSettings().lineHeight }}</span>
            </div>
            <input
              type="range"
              min="1.4"
              max="2.4"
              step="0.05"
              class="w-full accent-[var(--fuwari-primary)]"
              [value]="readerSettings().lineHeight"
              (input)="updateNumber('lineHeight', $event)"
            />
          </div>

          <!-- 段落间距 -->
          <div class="mb-4">
            <div class="mb-1.5 flex items-center justify-between text-xs">
              <span class="novel-reader-muted font-semibold">段落间距</span>
              <span>{{ readerSettings().paragraphGap }} px</span>
            </div>
            <input
              type="range"
              min="8"
              max="36"
              step="2"
              class="w-full accent-[var(--fuwari-primary)]"
              [value]="readerSettings().paragraphGap"
              (input)="updateNumber('paragraphGap', $event)"
            />
          </div>

          <!-- 正文宽度（桌面端） -->
          <div class="hidden sm:block">
            <div class="mb-1.5 flex items-center justify-between text-xs">
              <span class="novel-reader-muted font-semibold">正文宽度</span>
              <span>{{ readerSettings().maxWidth }} px</span>
            </div>
            <input
              type="range"
              min="600"
              max="1100"
              step="40"
              class="w-full accent-[var(--fuwari-primary)]"
              [value]="readerSettings().maxWidth"
              (input)="updateNumber('maxWidth', $event)"
            />
          </div>

          <p class="novel-reader-muted mt-4 text-[11px]">
            快捷键：键盘 ← / → 切换上一章 / 下一章，Esc 关闭面板。
          </p>
        </aside>
      }
    </div>
  `,
})
export class NovelReaderPage {
  private blog = inject(BlogService)
  readonly novelService = inject(NovelService)
  private router = inject(Router)
  private destroyRef = inject(DestroyRef)

  readonly slug = input.required<string>()
  /** /novels/:slug/chapter/:index 为 1-based 章节号；/novels/:slug/read 时为空 */
  readonly index = input<string | undefined>(undefined)

  readonly themes = READER_THEMES
  readonly fonts = READER_FONTS
  readonly readerSettings = this.novelService.readerSettings

  readonly toc = signal<NovelToc | null>(null)
  readonly chapter = signal<NovelChapterContent | null>(null)
  readonly chapterHtml = computed(() =>
    renderNovelMarkdown(this.chapter()?.markdown || ''),
  )
  readonly currentIndex = signal(0)
  readonly loading = signal(true)
  readonly error = signal('')

  readonly panel = signal<'none' | 'toc' | 'settings'>('none')
  readonly tocDescending = signal(false)
  readonly tocQuery = signal('')
  readonly isMobile = signal(false)
  readonly mobileChromeOpen = signal(false)
  readonly scrollRatio = signal(0)

  private lastDayTheme: NovelReaderTheme = 'parchment'
  private restoring = false
  private scrollTimer: ReturnType<typeof setTimeout> | null = null
  private loadSeq = 0

  readonly activeTheme = computed(
    () =>
      READER_THEMES.find((t) => t.id === this.readerSettings().theme) ||
      READER_THEMES[1],
  )
  readonly activeFont = computed(
    () =>
      READER_FONTS.find((f) => f.id === this.readerSettings().font) ||
      READER_FONTS[1],
  )
  readonly isNight = computed(() => this.readerSettings().theme === 'night')

  readonly bookMeta = computed(
    () => this.toc()?.meta || this.novelService.findNovel(this.slug()),
  )
  readonly bookTitle = computed(() => this.bookMeta()?.title || this.slug())
  readonly bookAuthor = computed(() => this.bookMeta()?.author || '')
  readonly chapterCount = computed(
    () => this.toc()?.chapters.length || this.bookMeta()?.chapterCount || 0,
  )
  readonly hasPrev = computed(() => this.currentIndex() > 0)
  readonly hasNext = computed(
    () => this.currentIndex() + 1 < this.chapterCount(),
  )
  readonly overallPercent = computed(() =>
    computeOverallProgress(
      this.currentIndex(),
      this.chapterCount(),
      this.scrollRatio(),
    ),
  )

  readonly filteredToc = computed<NovelTocChapter[]>(() => {
    const list = this.toc()?.chapters || []
    const ordered = this.tocDescending() ? [...list].reverse() : list
    const q = this.tocQuery().trim().toLowerCase()
    if (!q) return ordered
    return ordered.filter(
      (c) =>
        [c.volume, c.title].join(' ').toLowerCase().includes(q) ||
        String(c.index + 1).includes(q),
    )
  })

  constructor() {
    if (this.readerSettings().theme !== 'night') {
      this.lastDayTheme = this.readerSettings().theme
    }

    const media =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(max-width: 1023px)')
        : null
    const updateMobile = () => this.isMobile.set(!!media?.matches)
    updateMobile()
    media?.addEventListener('change', updateMobile)

    const onScroll = () => this.scheduleSaveProgress()
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') this.flushProgressNow()
    }
    const onPageHide = () => this.flushProgressNow()

    window.addEventListener('scroll', onScroll, { passive: true })
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', onPageHide)

    this.destroyRef.onDestroy(() => {
      this.flushProgressNow()
      this.loadSeq++
      media?.removeEventListener('change', updateMobile)
      window.removeEventListener('scroll', onScroll)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', onPageHide)
    })

    effect(() => {
      const slug = this.slug()
      const indexParam = this.index()
      // 阅读进度只用于恢复位置，保存进度不应重新触发章节加载。
      untracked(() => {
        void this.loadChapterForRoute(slug, indexParam)
      })
    })
  }

  private async loadChapterForRoute(slug: string, indexParam?: string) {
    this.flushProgressNow()
    const seq = ++this.loadSeq
    this.chapter.set(null)
    this.loading.set(true)
    this.error.set('')
    this.panel.set('none')
    this.mobileChromeOpen.set(false)
    this.restoring = true

    try {
      const saved = this.novelService.getProgress(slug)
      const navState = history.state as { fromTop?: boolean } | null
      const forceTop = !!navState?.fromTop
      if (forceTop) history.replaceState({ ...navState, fromTop: false }, '')

      let targetIdx = 0
      let restoreRatio = 0

      if (indexParam === undefined || indexParam === '') {
        // /novels/:slug/read：始终精准续看上次章节与滚动位置
        if (saved) {
          targetIdx = saved.chapterIndex
          restoreRatio = saved.scrollRatio
        }
      } else {
        const parsed = Number.parseInt(indexParam, 10)
        targetIdx =
          Number.isFinite(parsed) && parsed > 0
            ? readingIndex(this.novelService.findNovel(slug), parsed - 1)
            : 0
        // 若直接刷新当前阅读章节，则同样恢复段落进度
        if (!forceTop && saved && saved.chapterIndex === targetIdx) {
          restoreRatio = saved.scrollRatio
        }
      }

      const { toc, chapter } = await this.novelService.getChapter(
        slug,
        targetIdx,
      )
      if (seq !== this.loadSeq) return

      this.toc.set(toc)
      this.chapter.set(chapter)
      this.currentIndex.set(chapter.index)
      this.scrollRatio.set(restoreRatio)
      this.blog.setTitle(`${chapter.title} - ${toc.meta.title}`)

      // 后台静默预加载下一章分片
      this.novelService.preloadNextChapter(slug, toc, chapter.index)

      // 等待章节正文完成布局后再恢复 scrollRatio，避免被路由置顶覆盖
      this.loading.set(false)
      this.restoreScrollRatio(restoreRatio, seq, () => {
        if (seq !== this.loadSeq) return
        this.restoring = false
        this.scrollRatio.set(this.measureScrollRatio())
        this.flushProgressNow()
      })
    } catch (err: any) {
      if (seq !== this.loadSeq) return
      this.restoring = false
      this.loading.set(false)
      this.error.set(err?.message || String(err))
    }
  }

  private restoreScrollRatio(ratio: number, seq: number, done: () => void) {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (seq !== this.loadSeq) return
        const scrollable = Math.max(
          0,
          document.documentElement.scrollHeight - window.innerHeight,
        )
        const targetY =
          ratio > 0 && scrollable > 0 ? Math.round(scrollable * ratio) : 0
        window.scrollTo({
          top: targetY,
          behavior: 'instant' as ScrollBehavior,
        })
        done()
      })
    })
  }

  private measureScrollRatio(): number {
    const scrollable = Math.max(
      0,
      document.documentElement.scrollHeight - window.innerHeight,
    )
    if (scrollable <= 0) return 0
    return Math.min(1, Math.max(0, window.scrollY / scrollable))
  }

  private scheduleSaveProgress() {
    if (this.restoring || this.loading() || !this.chapter()) return
    const ratio = this.measureScrollRatio()
    this.scrollRatio.set(ratio)
    if (this.scrollTimer) return
    this.scrollTimer = setTimeout(() => {
      this.scrollTimer = null
      this.flushProgressNow()
    }, 300)
  }

  private flushProgressNow() {
    if (this.scrollTimer) clearTimeout(this.scrollTimer)
    this.scrollTimer = null
    if (this.restoring || !this.chapter() || !this.toc()) return
    const ch = this.chapter()!
    const toc = this.toc()!
    // 路由销毁时正文可能已移除。使用最近一次滚动时采样的位置和该章所属的书。
    this.novelService.saveProgress(
      toc.meta.slug,
      ch.index,
      ch.title,
      this.scrollRatio(),
      toc.chapters.length,
      ch.id,
    )
  }

  reload() {
    void this.loadChapterForRoute(this.slug(), this.index())
  }

  prevChapter() {
    if (!this.hasPrev()) return
    this.jumpToChapter(this.currentIndex() - 1)
  }

  nextChapter() {
    if (!this.hasNext()) return
    this.jumpToChapter(this.currentIndex() + 1)
  }

  jumpToChapter(zeroBasedIndex: number) {
    this.panel.set('none')
    this.mobileChromeOpen.set(false)
    this.router.navigate(
      [
        '/novels',
        this.slug(),
        'chapter',
        sourceChapterNumber(this.toc()?.meta, zeroBasedIndex),
      ],
      {
        state: { fromTop: true },
      },
    )
  }

  openPanel(target: 'toc' | 'settings') {
    this.panel.set(target)
    if (target === 'toc') {
      setTimeout(() => {
        document
          .getElementById(`reader-toc-item-${this.currentIndex()}`)
          ?.scrollIntoView({
            block: 'center',
            behavior: 'instant' as ScrollBehavior,
          })
      }, 30)
    }
  }

  togglePanel(target: 'toc' | 'settings') {
    if (this.panel() === target) this.closePanel()
    else this.openPanel(target)
  }

  closePanel() {
    this.panel.set('none')
  }

  toggleNight() {
    if (this.isNight()) {
      this.novelService.updateReaderSettings({ theme: this.lastDayTheme })
    } else {
      this.lastDayTheme = this.readerSettings().theme
      this.novelService.updateReaderSettings({ theme: 'night' })
    }
  }

  setTheme(theme: NovelReaderTheme) {
    if (theme !== 'night') this.lastDayTheme = theme
    this.novelService.updateReaderSettings({ theme })
  }

  setFont(font: NovelReaderFont) {
    this.novelService.updateReaderSettings({ font })
  }

  stepFontSize(delta: number) {
    this.novelService.updateReaderSettings({
      fontSize: this.readerSettings().fontSize + delta,
    })
  }

  updateNumber(
    key: 'fontSize' | 'lineHeight' | 'paragraphGap' | 'maxWidth',
    event: Event,
  ) {
    const val = Number((event.target as HTMLInputElement).value)
    if (Number.isFinite(val)) {
      this.novelService.updateReaderSettings({ [key]: val })
    }
  }

  scrollTop() {
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  onContentTap(event: MouseEvent) {
    if (!this.isMobile()) return
    if (this.panel() !== 'none') return
    const target = event.target as HTMLElement | null
    if (target?.closest('a, button, input, select, textarea')) return
    const sel = window.getSelection?.()?.toString()
    if (sel) return
    // 手机端点击屏幕中央区域呼出/隐藏顶栏与底栏
    const yRatio = event.clientY / Math.max(1, window.innerHeight)
    if (yRatio >= 0.18 && yRatio <= 0.82) {
      this.mobileChromeOpen.update((v) => !v)
    }
  }

  @HostListener('document:keydown', ['$event'])
  onKeydown(event: KeyboardEvent) {
    const tag = (event.target as HTMLElement | null)?.tagName
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
      if (event.key === 'Escape') this.closePanel()
      return
    }
    if (event.key === 'Escape') {
      this.closePanel()
      this.mobileChromeOpen.set(false)
      return
    }
    if (this.panel() !== 'none') return
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      this.prevChapter()
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      this.nextChapter()
    }
  }
}
