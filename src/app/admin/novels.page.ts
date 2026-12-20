import { Component, computed, inject, signal } from '@angular/core'
import { FormsModule } from '@angular/forms'
import { RouterLink } from '@angular/router'
import { AdminStore } from './admin-store.service'
import { BlogService } from '../services/blog.service'
import { LocalDemoService } from '../services/local-demo.service'
import { ToastService } from '../services/toast.service'
import { NovelCoverComponent } from '../components/novel-cover.component'
import {
  formatWordCount,
  isChapterDirectory,
  novelFormatLabel,
} from '../../shared/novels'

@Component({
  selector: 'app-admin-novels-page',
  imports: [RouterLink, FormsModule, NovelCoverComponent],
  template: `
    <div class="fuwari-card p-5">
      <div class="flex flex-wrap items-center gap-3">
        <h1 class="fuwari-section-title !text-lg">
          书库管理
          <span class="fuwari-muted text-sm font-normal">
            共 {{ store.novels().length }} 本
          </span>
        </h1>
        <div class="ml-auto flex flex-wrap gap-2">
          <input
            class="fuwari-input !w-52"
            placeholder="筛选书名 / 作者 / 分类"
            [ngModel]="kw()"
            (ngModelChange)="kw.set($event)"
          />
          <button
            type="button"
            class="fuwari-btn"
            [title]="demo.active() ? '刷新本地演示' : '从仓库刷新'"
            (click)="refresh()"
            [disabled]="loading()"
          >
            <i class="fas fa-sync" [class.fa-spin]="loading()"></i>
          </button>
          <a class="fuwari-btn !text-xs" routerLink="/novels">
            <i class="far fa-eye"></i>查看书库
          </a>
          <a class="fuwari-btn solid shrink-0" routerLink="/admin/novels/new">
            <i class="fas fa-plus"></i>新建小说
          </a>
        </div>
      </div>

      @if (error()) {
        <div
          class="mt-4 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-500"
          role="alert"
        >
          {{ error() }}
        </div>
      }

      <div class="mt-4 overflow-x-auto">
        <table class="w-full text-sm">
          <thead>
            <tr
              class="fuwari-muted border-b border-[var(--fuwari-border)] text-left text-xs"
            >
              <th class="px-2 py-2 font-semibold">书籍</th>
              <th class="px-2 py-2 font-semibold">格式</th>
              <th class="hidden px-2 py-2 font-semibold sm:table-cell">分类</th>
              <th class="hidden px-2 py-2 font-semibold md:table-cell">体量</th>
              <th class="px-2 py-2 text-right font-semibold">操作</th>
            </tr>
          </thead>
          <tbody>
            @for (book of list(); track book.slug) {
              <tr
                class="border-b border-dashed border-[var(--fuwari-border)] last:border-0"
              >
                <td class="px-2 py-2.5">
                  <div class="flex items-center gap-3">
                    <div class="w-10 shrink-0">
                      <app-novel-cover
                        [title]="book.title"
                        [author]="book.author"
                        [format]="book.format"
                        [cover]="book.cover"
                        [seed]="book.slug"
                        size="sm"
                        [showBadge]="false"
                      />
                    </div>
                    <div class="min-w-0">
                      <div class="flex flex-wrap items-center gap-1.5">
                        <a
                          [routerLink]="['/admin/novels/edit', book.slug]"
                          class="font-medium hover:text-[var(--fuwari-primary)]"
                        >
                          {{ book.title }}
                        </a>
                        @if (book.hidden) {
                          <span class="fuwari-chip !px-1.5 !py-0 text-[11px]">
                            隐藏
                          </span>
                        }
                        @if (!book.indexed) {
                          <span
                            class="rounded-full bg-sky-500/15 px-2 py-0.5 text-[11px] text-sky-600 dark:text-sky-400"
                            title="直接上传到 data/novels/ 目录，尚未在 data/novels.json 自定义元信息"
                          >
                            仓库直传
                          </span>
                        }
                        @if (!book.fileExists) {
                          <span
                            class="rounded-full bg-orange-500/15 px-2 py-0.5 text-[11px] text-orange-600 dark:text-orange-400"
                          >
                            {{
                              book.format === 'original'
                                ? '内容文件缺失'
                                : '原文件缺失'
                            }}
                          </span>
                        }
                      </div>
                      <div class="fuwari-muted mt-0.5 truncate text-xs">
                        {{ book.author || '佚名' }} ·
                        {{
                          book.format === 'original'
                            ? isChapterDirectory(book.file)
                              ? '逐章 Markdown'
                              : '旧版 JSON'
                            : book.file
                        }}
                      </div>
                    </div>
                  </div>
                </td>
                <td class="px-2 py-2.5 whitespace-nowrap">
                  <span
                    class="rounded-md bg-[var(--fuwari-bg-soft)] px-2 py-0.5 text-xs font-semibold uppercase"
                  >
                    {{ formatLabel(book.format) }}
                  </span>
                </td>
                <td class="hidden px-2 py-2.5 sm:table-cell">
                  {{ book.category || '-' }}
                </td>
                <td
                  class="fuwari-muted hidden px-2 py-2.5 text-xs whitespace-nowrap md:table-cell"
                >
                  @if (book.chapterCount) {
                    {{ formatWords(book.words || 0) }} ·
                    {{ book.chapterCount }} 章
                  } @else if (book.format === 'original') {
                    <span>暂无章节</span>
                  } @else {
                    <span>构建后解析</span>
                  }
                </td>
                <td class="px-2 py-2.5 text-right whitespace-nowrap">
                  @if (book.format === 'original') {
                    <a
                      class="fuwari-btn !mr-1 !px-2 !py-1 !text-xs"
                      [routerLink]="['/admin/novels', book.slug, 'chapters']"
                      title="管理章节"
                      >管理章节</a
                    >
                  }
                  <a
                    class="fuwari-tool-btn"
                    [routerLink]="['/novels', book.slug]"
                    title="前台查看"
                  >
                    <i class="far fa-eye"></i>
                  </a>
                  <a
                    class="fuwari-tool-btn"
                    [routerLink]="['/admin/novels/edit', book.slug]"
                    title="编辑元信息"
                  >
                    <i class="fas fa-pen"></i>
                  </a>
                  <button
                    type="button"
                    class="fuwari-tool-btn hover:!text-red-500"
                    title="删除小说"
                    [disabled]="deleting() === book.slug"
                    (click)="remove(book.slug, book.title)"
                  >
                    <i
                      [class]="
                        deleting() === book.slug
                          ? 'fas fa-spinner fa-spin'
                          : 'far fa-trash-alt'
                      "
                    ></i>
                  </button>
                </td>
              </tr>
            } @empty {
              <tr>
                <td colspan="5" class="fuwari-muted py-10 text-center">
                  @if (loading()) {
                    <i class="fas fa-spinner fa-spin mr-2"></i>正在读取仓库书库…
                  } @else {
                    暂无小说，点击右上角「新建小说」逐章创作或导入整本文件，也可在
                    GitHub 拖入 data/novels/ 目录
                  }
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>

      <p class="fuwari-muted mt-4 text-xs leading-relaxed">
        <i class="fas fa-info-circle mr-1"></i>
        可新建原创小说，使用 Markdown 逐章编写与发布，无需整本文件；也可导入 TXT
        / EPUB / MOBI 整本小说，或在 GitHub 网页版放入
        <code>data/novels/</code> 目录。整本导入的书籍只支持替换文件与编辑资料。
      </p>
    </div>
  `,
})
export class AdminNovelsPage {
  readonly store = inject(AdminStore)
  readonly demo = inject(LocalDemoService)
  private toast = inject(ToastService)
  readonly formatWords = formatWordCount
  readonly formatLabel = novelFormatLabel
  readonly isChapterDirectory = isChapterDirectory

  readonly kw = signal('')
  readonly loading = signal(false)
  readonly deleting = signal('')
  readonly error = signal('')

  readonly list = computed(() => {
    const k = this.kw().trim().toLowerCase()
    return this.store
      .novels()
      .filter(
        (b) =>
          !k ||
          [b.title, b.author, b.slug, b.file, b.category, b.format, ...b.tags]
            .filter(Boolean)
            .join(' ')
            .toLowerCase()
            .includes(k),
      )
  })

  constructor() {
    inject(BlogService).setTitle('书库管理')
    void this.refresh()
  }

  async refresh() {
    this.loading.set(true)
    this.error.set('')
    try {
      await this.store.loadNovels()
    } catch (e: any) {
      const msg = e?.message || String(e)
      this.error.set('读取仓库书库失败：' + msg)
      this.toast.error('读取失败：' + msg)
    } finally {
      this.loading.set(false)
    }
  }

  async remove(slug: string, title: string) {
    if (
      !confirm(
        `确定删除小说「${title}」吗？${
          this.demo.active()
            ? '仅影响本地演示，退出演示恢复原始内容。'
            : '将删除该书的全部章节或原文件，以及书库索引中的对应条目，并提交到仓库。'
        }`,
      )
    ) {
      return
    }
    this.deleting.set(slug)
    try {
      await this.store.deleteNovel(slug)
      this.toast.success(
        this.demo.active()
          ? '已从本地演示删除'
          : '小说已删除，等待自动构建更新',
      )
    } catch (e: any) {
      this.toast.error('删除失败：' + (e?.message || e))
    } finally {
      this.deleting.set('')
    }
  }
}
