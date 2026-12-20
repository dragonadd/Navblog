import {
  Component,
  ElementRef,
  HostListener,
  OnInit,
  computed,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core'
import { FormsModule } from '@angular/forms'
import { RouterLink } from '@angular/router'
import {
  AdminStore,
  type AdminNovelItem,
  type NovelRevision,
} from './admin-store.service'
import { isChapterDirectory } from '../../shared/novels'
import { BlogService } from '../services/blog.service'
import { LocalDemoService } from '../services/local-demo.service'
import { ToastService } from '../services/toast.service'
import { renderNovelMarkdown } from '../../shared/original-novels'
import type { OriginalNovelChapter } from '../../shared/types'

@Component({
  selector: 'app-admin-novel-chapters',
  imports: [FormsModule, RouterLink],
  template: `
    <div class="flex flex-col gap-4">
      <header class="fuwari-card flex flex-wrap items-center gap-3 p-5">
        <div class="min-w-0 flex-1">
          <h1 class="fuwari-section-title !text-lg">
            章节管理{{ book() ? ' · ' + book()!.title : '' }}
          </h1>
          <p class="fuwari-muted mt-1 text-xs">
            {{
              demo.active()
                ? '演示修改仅保存在当前浏览器，可导出原稿。'
                : '保存即发布，已发布的章节可以继续修改。'
            }}
          </p>
          @if (book(); as current) {
            <p class="fuwari-muted mt-1 break-all text-xs">
              @if (isChapterDirectory(current.file)) {
                每章一个 Markdown 文件 ·
                <code>data/novels/{{ current.file }}/{{ chapterFile() }}</code>
              } @else {
                此书沿用旧版 JSON。在项目目录运行
                <code>pnpm run migrate-novels</code> 可预览迁移。
              }
            </p>
          }
        </div>
        <a class="fuwari-btn" routerLink="/admin/novels">返回书库管理</a>
        @if (book()) {
          <a class="fuwari-btn" [routerLink]="['/admin/novels/edit', slug()]"
            >书籍资料</a
          >
          <a class="fuwari-btn" [routerLink]="['/novels', slug()]">前台查看</a>
        }
      </header>

      @if (loading()) {
        <div class="fuwari-card fuwari-muted p-12 text-center">
          正在读取章节…
        </div>
      } @else if (error()) {
        <div class="fuwari-card p-6" role="alert">
          <p class="text-red-500">{{ error() }}</p>
          <button class="fuwari-btn mt-3" type="button" (click)="reload()">
            重新读取
          </button>
        </div>
      } @else if (book()) {
        <div class="grid min-w-0 gap-4 xl:grid-cols-[240px_minmax(0,1fr)]">
          <aside
            class="fuwari-card min-w-0 self-start p-4"
            aria-label="已发布章节"
          >
            <div class="mb-3 flex items-center justify-between gap-2">
              <h2 class="font-semibold">已发布 {{ chapters().length }} 章</h2>
              <button
                type="button"
                class="fuwari-btn !px-2 !text-xs"
                [disabled]="saving()"
                (click)="newChapter()"
              >
                新增章节
              </button>
            </div>
            <div
              class="flex max-h-72 flex-col gap-1 overflow-y-auto xl:max-h-[70vh]"
            >
              @for (chapter of chapters(); track chapter.id; let i = $index) {
                <button
                  type="button"
                  class="rounded-xl px-3 py-2 text-left text-sm hover:bg-[var(--fuwari-bg-soft)]"
                  [class.bg-[var(--fuwari-primary-soft)]]="
                    editingId() === chapter.id
                  "
                  [attr.aria-current]="
                    editingId() === chapter.id ? 'true' : null
                  "
                  [disabled]="saving()"
                  (click)="editChapter(chapter)"
                >
                  <span class="fuwari-muted mr-1 text-xs">{{ i + 1 }}.</span
                  >{{ chapter.title }}
                </button>
              } @empty {
                <p class="fuwari-muted py-6 text-sm">
                  还没有章节，从右侧编写第一章。
                </p>
              }
            </div>
          </aside>

          <form class="fuwari-card min-w-0 p-4 sm:p-5" (submit)="save($event)">
            <div class="mb-4 flex flex-wrap items-center gap-2">
              <h2 class="font-semibold">
                {{ editingId() ? '编辑已发布章节' : '编写新章节' }}
              </h2>
              @if (dirty()) {
                <span class="fuwari-muted text-xs">有未保存修改</span>
              }
              <button
                type="submit"
                class="fuwari-btn solid ml-auto"
                [disabled]="
                  saving() || !title().trim() || !body().trim() || !dirty()
                "
              >
                {{
                  saving()
                    ? '保存中…'
                    : demo.active()
                      ? '保存到本地演示'
                      : editingId()
                        ? '保存并更新'
                        : '发布章节'
                }}
              </button>
            </div>
            <label class="fuwari-label" for="chapter-title">章节标题 *</label>
            <input
              id="chapter-title"
              name="chapter-title"
              class="fuwari-input mb-4"
              placeholder="例如：第一章 初遇"
              required
              [disabled]="saving()"
              [ngModel]="title()"
              (ngModelChange)="title.set($event)"
            />
            <label class="fuwari-label" for="chapter-body"
              >章节正文（Markdown）*</label
            >
            <div
              class="overflow-hidden rounded-2xl border border-[var(--fuwari-border)]"
            >
              <div
                class="flex flex-wrap items-center gap-1 border-b border-[var(--fuwari-border)] bg-[var(--fuwari-bg-soft)] p-2"
              >
                @for (tool of tools; track tool.label) {
                  <button
                    type="button"
                    class="fuwari-btn !px-2 !py-1 !text-xs"
                    [disabled]="saving() || mode() === 'preview'"
                    (click)="insert(tool.before, tool.after, tool.sample)"
                  >
                    {{ tool.label }}
                  </button>
                }
                <div class="ml-auto flex gap-1" aria-label="编辑显示方式">
                  @for (item of modes; track item.id) {
                    <button
                      type="button"
                      class="fuwari-btn !px-2 !py-1 !text-xs"
                      [class.solid]="mode() === item.id"
                      [attr.aria-pressed]="mode() === item.id"
                      (click)="mode.set(item.id)"
                    >
                      {{ item.label }}
                    </button>
                  }
                </div>
              </div>
              <div
                class="grid min-w-0"
                [class.lg:grid-cols-2]="mode() === 'split'"
              >
                @if (mode() !== 'preview') {
                  <textarea
                    #editor
                    id="chapter-body"
                    name="chapter-body"
                    aria-label="章节正文"
                    class="min-h-96 w-full resize-y bg-[var(--fuwari-surface)] p-4 font-mono text-sm leading-7 text-[var(--fuwari-text)] outline-none"
                    placeholder="在这里逐章写作，支持 Markdown…"
                    required
                    [disabled]="saving()"
                    [ngModel]="body()"
                    (ngModelChange)="body.set($event)"
                  ></textarea>
                }
                @if (mode() !== 'edit') {
                  <section
                    class="min-w-0 overflow-x-auto border-[var(--fuwari-border)] p-4"
                    [class.lg:border-l]="mode() === 'split'"
                    aria-label="章节阅读预览"
                  >
                    <h3 class="mb-4 text-xl font-bold">
                      {{ title() || '未命名章节' }}
                    </h3>
                    <div
                      class="prose-blog novel-markdown"
                      [innerHTML]="preview()"
                    ></div>
                    @if (!body().trim()) {
                      <p class="fuwari-muted text-sm">
                        输入正文后在这里预览阅读效果。
                      </p>
                    }
                  </section>
                }
              </div>
            </div>
            <p class="fuwari-muted mt-3 text-xs">
              {{
                demo.active()
                  ? '本地演示只保存在当前浏览器，不会提交到仓库。'
                  : '保存后即发布，前台将在站点构建完成后更新。'
              }}
            </p>
          </form>
        </div>
      }
    </div>
  `,
})
export class AdminNovelChaptersPage implements OnInit {
  private store = inject(AdminStore)
  private blog = inject(BlogService)
  private toast = inject(ToastService)
  readonly demo = inject(LocalDemoService)
  readonly slug = input.required<string>()
  readonly book = signal<AdminNovelItem | null>(null)
  readonly chapters = signal<OriginalNovelChapter[]>([])
  readonly loading = signal(true)
  readonly saving = signal(false)
  readonly error = signal('')
  readonly editingId = signal<string | undefined>(undefined)
  readonly title = signal('')
  readonly body = signal('')
  readonly mode = signal<'edit' | 'split' | 'preview'>(
    window.innerWidth < 768 ? 'edit' : 'split',
  )
  readonly modes = [
    { id: 'edit', label: '编辑' },
    { id: 'split', label: '分屏' },
    { id: 'preview', label: '阅读预览' },
  ] as const
  readonly tools = [
    { label: '标题', before: '\n## ', after: '\n', sample: '小节标题' },
    { label: '加粗', before: '**', after: '**', sample: '加粗文字' },
    { label: '斜体', before: '*', after: '*', sample: '斜体文字' },
    { label: '引用', before: '\n> ', after: '\n', sample: '引用文字' },
  ]
  private editor = viewChild<ElementRef<HTMLTextAreaElement>>('editor')
  readonly isChapterDirectory = isChapterDirectory
  private revision = signal<NovelRevision>('')
  readonly chapterFile = computed(() => {
    const source = this.revision()
    const id = this.editingId()
    if (!id || typeof source === 'string') return ''
    return source.chapters.find((chapter) => chapter.id === id)?.file || ''
  })
  private baseline = signal('\n')
  readonly dirty = computed(
    () => this.title() + '\n' + this.body() !== this.baseline(),
  )
  readonly preview = computed(() => renderNovelMarkdown(this.body()))

  async ngOnInit() {
    await this.load()
  }

  private async load() {
    this.loading.set(true)
    this.error.set('')
    try {
      const loaded = await this.store.loadOriginalNovel(this.slug())
      this.book.set(loaded.entry)
      this.chapters.set(loaded.source.chapters)
      this.revision.set(loaded.sourceText)
      this.setChapter(undefined)
      this.blog.setTitle(`章节管理 - ${loaded.entry.title}`)
    } catch (err: any) {
      this.error.set(err?.message || String(err))
    } finally {
      this.loading.set(false)
    }
  }

  canLeave(): boolean {
    return (
      !this.saving() &&
      (!this.dirty() || confirm('当前章节有未保存修改，确定离开吗？'))
    )
  }
  async reload() {
    if (this.canLeave()) await this.load()
  }
  newChapter() {
    if (this.canLeave()) this.setChapter(undefined)
  }
  editChapter(chapter: OriginalNovelChapter) {
    if (chapter.id !== this.editingId() && this.canLeave())
      this.setChapter(chapter)
  }

  private setChapter(chapter: OriginalNovelChapter | undefined) {
    this.editingId.set(chapter?.id)
    this.title.set(chapter?.title || '')
    this.body.set(chapter?.markdown || '')
    this.baseline.set(this.title() + '\n' + this.body())
  }

  insert(before: string, after: string, sample: string) {
    const area = this.editor()?.nativeElement
    if (!area) return
    const start = area.selectionStart,
      end = area.selectionEnd
    const selected = this.body().slice(start, end) || sample
    this.body.set(
      this.body().slice(0, start) +
        before +
        selected +
        after +
        this.body().slice(end),
    )
    area.value = this.body()
    area.focus()
    area.setSelectionRange(
      start + before.length,
      start + before.length + selected.length,
    )
  }

  @HostListener('window:beforeunload', ['$event'])
  beforeUnload(event: BeforeUnloadEvent) {
    if (this.dirty() || this.saving()) {
      event.preventDefault()
      event.returnValue = ''
    }
  }

  async save(event: Event) {
    event.preventDefault()
    if (this.saving() || !this.dirty()) return
    this.saving.set(true)
    try {
      const saved = await this.store.saveNovelChapter(
        this.slug(),
        { id: this.editingId(), title: this.title(), markdown: this.body() },
        this.revision(),
      )
      this.chapters.set(saved.source.chapters)
      this.revision.set(saved.sourceText)
      this.setChapter(saved.chapter)
      this.toast.success(
        this.demo.active()
          ? '章节已保存到本地演示，可前往书库阅读'
          : '章节已发布，构建完成后更新前台',
      )
    } catch (err: any) {
      this.toast.error('保存失败：' + (err?.message || err))
    } finally {
      this.saving.set(false)
    }
  }
}
