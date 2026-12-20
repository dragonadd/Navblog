import {
  ChangeDetectorRef,
  Component,
  OnInit,
  computed,
  inject,
  input,
  signal,
} from '@angular/core'
import { FormsModule } from '@angular/forms'
import { Router, RouterLink } from '@angular/router'
import { AdminStore } from './admin-store.service'
import { BlogService } from '../services/blog.service'
import { LocalDemoService } from '../services/local-demo.service'
import { NovelService } from '../services/novel.service'
import { ToastService } from '../services/toast.service'
import { NovelCoverComponent } from '../components/novel-cover.component'
import {
  MAX_NOVEL_FILE_BYTES,
  chapterDirectory,
  makeNovelSlug,
  normalizeNovelCoverUrl,
  novelFormatFromFile,
  parseNovelFilename,
} from '../../shared/novels'
import type { NovelFormat, NovelIndexEntry } from '../../shared/types'

@Component({
  selector: 'app-admin-novel-editor-page',
  imports: [FormsModule, RouterLink, NovelCoverComponent],
  template: `
    @if (loading()) {
      <div class="fuwari-card fuwari-muted p-14 text-center text-sm">
        <i class="fas fa-spinner fa-spin mr-2"></i>正在读取小说元信息…
      </div>
    } @else {
      <form class="flex flex-col gap-4" (submit)="save($event)">
        <div class="fuwari-card flex flex-wrap items-center gap-3 p-5">
          <h1 class="fuwari-section-title !text-lg">
            {{
              isNew()
                ? creationMode() === 'original'
                  ? '新建原创小说'
                  : '导入整本小说'
                : '编辑小说'
            }}
          </h1>
          <div class="ml-auto flex gap-2">
            <a class="fuwari-btn" routerLink="/admin/novels">
              <i class="fas fa-arrow-left"></i>返回书库管理
            </a>
            <button
              type="submit"
              class="fuwari-btn solid"
              [disabled]="saving() || loadFailed()"
            >
              <i
                [class]="
                  saving()
                    ? 'fas fa-spinner fa-spin'
                    : 'fas fa-cloud-upload-alt'
                "
              ></i>
              {{
                saving()
                  ? '提交中…'
                  : demo.active()
                    ? '保存到本地演示'
                    : isNew()
                      ? creationMode() === 'original'
                        ? '创建书籍'
                        : '上传并发布'
                      : '保存修改'
              }}
            </button>
          </div>
        </div>

        @if (loadFailed()) {
          <div class="fuwari-card p-6 text-center text-sm text-red-500">
            未找到指定小说，请返回列表刷新后重试。
          </div>
        } @else {
          @if (isNew()) {
            <section class="fuwari-card p-5" aria-label="创建方式">
              <div class="fuwari-section-title mb-3">创建方式</div>
              <div class="flex flex-wrap gap-2">
                <button
                  type="button"
                  class="fuwari-btn"
                  [class.solid]="creationMode() === 'import'"
                  [attr.aria-pressed]="creationMode() === 'import'"
                  [disabled]="saving()"
                  (click)="setCreationMode('import')"
                >
                  导入整本小说
                </button>
                <button
                  type="button"
                  class="fuwari-btn"
                  [class.solid]="creationMode() === 'original'"
                  [attr.aria-pressed]="creationMode() === 'original'"
                  [disabled]="saving()"
                  (click)="setCreationMode('original')"
                >
                  新建原创小说
                </button>
              </div>
              <p class="fuwari-muted mt-3 text-sm">
                {{
                  creationMode() === 'original'
                    ? '创建后即可逐章写作。每章保存为独立的 Markdown 文件。'
                    : '上传 TXT、EPUB 或 MOBI 文件，自动生成目录与阅读正文。'
                }}
              </p>
            </section>
          }
          @if (creationMode() === 'original' && !isNew()) {
            <section class="fuwari-card flex flex-wrap items-center gap-3 p-5">
              <div class="min-w-0 flex-1">
                <div class="fuwari-section-title">原创小说</div>
                <p class="fuwari-muted mt-1 text-sm">
                  在章节管理中逐章编写、预览或修改正文。
                </p>
              </div>
              <a
                class="fuwari-btn solid"
                [routerLink]="['/admin/novels', routeSlug(), 'chapters']"
                >管理章节</a
              >
            </section>
          }
          @if (creationMode() === 'import') {
            <!-- 小说文件选择区 -->
            <section class="fuwari-card p-5">
              <div class="fuwari-section-title mb-3">
                {{
                  isNew()
                    ? '选择整本小说文件（导入时必选）'
                    : '原文件（可选替换）'
                }}
              </div>
              <div
                class="flex flex-col gap-3 rounded-2xl border border-dashed border-[var(--fuwari-border)] bg-[var(--fuwari-bg-soft)] p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div class="min-w-0">
                  @if (selectedFile(); as file) {
                    <div class="flex items-center gap-2 text-sm font-semibold">
                      <i
                        class="fas fa-file-lines text-[var(--fuwari-primary)]"
                      ></i>
                      <span class="truncate">{{ file.name }}</span>
                      <span
                        class="rounded bg-[var(--fuwari-primary-soft)] px-1.5 py-0.5 text-[11px] font-bold text-[var(--fuwari-primary)] uppercase"
                      >
                        {{ format() }}
                      </span>
                    </div>
                    <p class="fuwari-muted mt-1 text-xs">
                      文件大小：{{ formatFileSize(file.size) }}
                      @if (file.size > maxBytes) {
                        <span class="ml-2 font-semibold text-red-500">
                          超过 25MB 建议上限
                        </span>
                      }
                    </p>
                  } @else if (fileName()) {
                    <div class="flex items-center gap-2 text-sm font-medium">
                      <i class="fas fa-book text-[var(--fuwari-primary)]"></i>
                      <span class="truncate">data/novels/{{ fileName() }}</span>
                      <span
                        class="rounded bg-[var(--fuwari-primary-soft)] px-1.5 py-0.5 text-[11px] font-bold text-[var(--fuwari-primary)] uppercase"
                      >
                        {{ format() }}
                      </span>
                    </div>
                    <p class="fuwari-muted mt-1 text-xs">
                      不重新选择文件时仅更新元信息，保留仓库内原小说文件。
                    </p>
                  } @else {
                    <p class="text-sm font-medium">
                      支持 TXT、EPUB、MOBI 整本上传
                    </p>
                    <p class="fuwari-muted mt-1 text-xs">
                      单文件建议 ≤ 25MB（与 GitHub
                      网页版及浏览器上传稳定性一致）；不支持 PDF。大文件将通过
                      GitHub Git Blobs（base64）稳定提交。
                    </p>
                  }
                </div>

                <div class="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    class="fuwari-btn solid !text-xs"
                    (click)="novelInput.click()"
                    [disabled]="saving()"
                  >
                    <i class="fas fa-folder-open"></i>
                    {{ selectedFile() || fileName() ? '更换文件' : '选择文件' }}
                  </button>
                  @if (selectedFile() && !isNew()) {
                    <button
                      type="button"
                      class="fuwari-btn !text-xs"
                      (click)="clearSelectedFile()"
                      [disabled]="saving()"
                    >
                      取消替换
                    </button>
                  }
                  <input
                    #novelInput
                    type="file"
                    accept=".txt,.epub,.mobi"
                    class="hidden"
                    (change)="onFileSelected($event)"
                  />
                </div>
              </div>
            </section>
          }

          <!-- 元信息 + 封面外链预览 -->
          <section class="fuwari-card p-5">
            <div class="fuwari-section-title mb-4">书籍元信息</div>

            <div class="grid gap-6 lg:grid-cols-[minmax(0,1fr)_180px]">
              <div class="grid gap-4 md:grid-cols-2">
                <div>
                  <label class="fuwari-label" for="novel-title">书名 *</label>
                  <input
                    id="novel-title"
                    name="title"
                    class="fuwari-input"
                    [(ngModel)]="title"
                    (ngModelChange)="onTitleChange()"
                    placeholder="例如：三体"
                    required
                  />
                </div>
                <div>
                  <label class="fuwari-label" for="novel-slug"
                    >Slug（URL 标识）*</label
                  >
                  <input
                    id="novel-slug"
                    name="slug"
                    class="fuwari-input"
                    [(ngModel)]="slug"
                    (ngModelChange)="slugTouched = true"
                    placeholder="例如：san-ti 或 三体"
                    required
                  />
                </div>
                <div>
                  <label class="fuwari-label" for="novel-author">
                    {{
                      creationMode() === 'original'
                        ? '作者 / 笔名'
                        : '作者（EPUB/MOBI 留空则自动读取内置作者）'
                    }}
                  </label>
                  <input
                    id="novel-author"
                    name="author"
                    class="fuwari-input"
                    [(ngModel)]="author"
                    placeholder="例如：刘慈欣"
                  />
                </div>
                <div>
                  <label class="fuwari-label" for="novel-category">分类</label>
                  <input
                    id="novel-category"
                    name="category"
                    class="fuwari-input"
                    [(ngModel)]="category"
                    list="novel-cat-list"
                    placeholder="例如：科幻 / 武侠 / 玄幻 / 文学"
                  />
                  <datalist id="novel-cat-list">
                    @for (c of existingCategories(); track c) {
                      <option [value]="c"></option>
                    }
                  </datalist>
                </div>
                <div class="md:col-span-2">
                  <label class="fuwari-label" for="novel-tags"
                    >标签（逗号分隔）</label
                  >
                  <input
                    id="novel-tags"
                    name="tags"
                    class="fuwari-input"
                    [(ngModel)]="tagsText"
                    placeholder="例如：硬科幻, 经典, 完结"
                  />
                </div>
                <div class="md:col-span-2">
                  <label class="fuwari-label" for="novel-desc">
                    {{
                      creationMode() === 'original'
                        ? '简介（可选）'
                        : '简介（留空时构建阶段自动提取内置简介或开篇摘要）'
                    }}
                  </label>
                  <textarea
                    id="novel-desc"
                    name="description"
                    class="fuwari-input"
                    rows="4"
                    [(ngModel)]="description"
                    placeholder="输入书籍简介…"
                  ></textarea>
                </div>
                <div class="md:col-span-2">
                  <label class="fuwari-label" for="novel-cover">
                    封面图链接（外链 URL，可选）
                  </label>
                  <input
                    id="novel-cover"
                    name="cover"
                    type="url"
                    class="fuwari-input"
                    [(ngModel)]="cover"
                    placeholder="https://example.com/cover.jpg（留空则自动显示小说名文字封面）"
                  />
                  <p class="fuwari-muted mt-1 text-xs">
                    仅支持外部 http/https 图片链接，严禁上传封面图片到仓库或
                    images
                    图床分支；留空或外链加载失败时自动降级为排版文字封面。
                  </p>
                </div>
                <div class="md:col-span-2">
                  @if (creationMode() === 'original') {
                    <label class="fuwari-label" for="novel-status"
                      >创作状态</label
                    >
                    <select
                      class="fuwari-input mb-4"
                      id="novel-status"
                      name="status"
                      [(ngModel)]="status"
                    >
                      <option value="">不显示</option>
                      <option>连载中</option>
                      <option>已完结</option>
                      <option>暂停更新</option>
                    </select>
                  }
                  <label class="flex cursor-pointer items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      name="hidden"
                      class="accent-[var(--fuwari-primary)]"
                      [(ngModel)]="hidden"
                    />
                    隐藏书籍（不在书库首页展示，仍可通过直链阅读）
                  </label>
                </div>
              </div>

              <!-- 实时封面预览（遵循外链优先、无图/失效自动降级文字书皮规则） -->
              <div class="flex flex-col items-center gap-2">
                <div class="fuwari-label text-center">前台书卡封面预览</div>
                <div class="w-40">
                  <app-novel-cover
                    [title]="title || '未命名小说'"
                    [author]="author"
                    [format]="
                      creationMode() === 'original'
                        ? 'original'
                        : format() || undefined
                    "
                    [cover]="cover"
                    [seed]="slug || title || 'preview'"
                    size="md"
                  />
                </div>
                <p class="fuwari-muted text-center text-[11px]">
                  {{
                    cover.trim()
                      ? '外链图片（失效自动降级文字封面）'
                      : '默认文字书皮封面'
                  }}
                </p>
              </div>
            </div>
          </section>
        }
      </form>
    }
  `,
})
export class AdminNovelEditorPage implements OnInit {
  private store = inject(AdminStore)
  private blog = inject(BlogService)
  private novelService = inject(NovelService)
  readonly demo = inject(LocalDemoService)
  private toast = inject(ToastService)
  private router = inject(Router)
  private cdr = inject(ChangeDetectorRef)

  /** 路由参数 /admin/novels/edit/:slug；新建页为空 */
  readonly routeSlug = input<string | undefined>(undefined, { alias: 'slug' })

  readonly isNew = computed(() => !this.routeSlug())
  readonly loading = signal(false)
  readonly saving = signal(false)
  readonly loadFailed = signal(false)
  readonly selectedFile = signal<File | null>(null)
  readonly fileName = signal('')
  readonly format = signal<NovelFormat | ''>('')
  readonly creationMode = signal<'import' | 'original'>('import')
  readonly maxBytes = MAX_NOVEL_FILE_BYTES

  title = ''
  slug = ''
  author = ''
  category = ''
  tagsText = ''
  description = ''
  cover = ''
  hidden = false
  status: NovelIndexEntry['status'] | '' = '连载中'
  slugTouched = false

  private originalSlug = ''
  private originalFile = ''
  private originalFormat: NovelFormat | '' = ''
  private addedAt = ''

  readonly existingCategories = computed(() =>
    [
      ...new Set(
        [...this.store.novels(), ...this.novelService.allNovels()]
          .map((n) => n.category || '')
          .filter(Boolean),
      ),
    ].sort((a, b) => a.localeCompare(b, 'zh-Hans-CN')),
  )

  async ngOnInit() {
    const editSlug = this.routeSlug()
    this.blog.setTitle(editSlug ? '编辑小说' : '新建小说')
    this.loading.set(true)
    try {
      const list = await this.store.loadNovels()
      if (editSlug) {
        const found = list.find((item) => item.slug === editSlug)
        if (!found) {
          this.loadFailed.set(true)
          return
        }
        this.originalSlug = found.slug
        this.originalFile = found.file
        this.originalFormat = found.format
        this.creationMode.set(
          found.format === 'original' ? 'original' : 'import',
        )
        this.addedAt = found.addedAt || ''
        this.title = found.title
        this.slug = found.slug
        this.slugTouched = true
        this.author = found.author || ''
        this.category = found.category || ''
        this.tagsText = (found.tags || []).join(', ')
        this.description = found.description || ''
        this.cover = found.cover || ''
        this.status = found.status || ''
        this.hidden = !!found.hidden
        this.fileName.set(found.file)
        this.format.set(found.format)
      }
    } catch (e: any) {
      this.toast.error('读取失败：' + (e?.message || e))
      if (editSlug) this.loadFailed.set(true)
    } finally {
      this.loading.set(false)
      this.cdr.markForCheck()
    }
  }

  onTitleChange() {
    if (!this.slugTouched && this.isNew()) {
      const used = new Set(this.store.novels().map((n) => n.slug))
      this.slug = makeNovelSlug(this.title, used)
    }
  }

  setCreationMode(mode: 'import' | 'original') {
    this.creationMode.set(mode)
    this.clearSelectedFile()
  }

  onFileSelected(event: Event) {
    const input = event.target as HTMLInputElement
    const file = input.files?.[0]
    input.value = ''
    if (!file) return

    const fmt = novelFormatFromFile(file.name)
    if (!fmt) {
      this.toast.error(
        '不支持的文件格式，仅支持 TXT / EPUB / MOBI（不支持 PDF）',
      )
      return
    }
    if (file.size === 0) {
      this.toast.error('所选文件为空，请重新选择')
      return
    }
    if (file.size > MAX_NOVEL_FILE_BYTES) {
      this.toast.error('单文件超过 25MB 上限，建议压缩或拆分后再上传')
      return
    }

    this.selectedFile.set(file)
    this.fileName.set(file.name)
    this.format.set(fmt)

    const parsed = parseNovelFilename(file.name)
    if (this.isNew()) {
      if (!this.title.trim()) this.title = parsed.title
      if (!this.author.trim() && parsed.author) this.author = parsed.author
      if (!this.slugTouched) {
        const used = new Set(this.store.novels().map((n) => n.slug))
        this.slug = makeNovelSlug(this.title || parsed.title, used)
      }
    }
    this.cdr.markForCheck()
  }

  clearSelectedFile() {
    this.selectedFile.set(null)
    this.fileName.set(this.originalFile)
    this.format.set(this.originalFormat)
  }

  formatFileSize(bytes: number): string {
    if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(2)} MB`
    if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`
    return `${bytes} B`
  }

  async save(event: Event) {
    event.preventDefault()
    if (this.saving()) return
    const file = this.selectedFile()
    const original = this.creationMode() === 'original'
    if (this.isNew() && !original && !file) {
      this.toast.error('请先选择要上传的小说文件')
      return
    }
    if (!this.title.trim()) {
      this.toast.error('请填写书名')
      return
    }
    if (!this.slug.trim()) {
      this.toast.error('请填写 Slug')
      return
    }
    let targetFile: string
    try {
      targetFile = original
        ? this.originalFile || chapterDirectory(this.slug.trim())
        : file?.name || this.fileName()
    } catch (err: any) {
      this.toast.error(err.message)
      return
    }
    const targetFmt = original ? 'original' : novelFormatFromFile(targetFile)
    if (!targetFmt) {
      this.toast.error('小说文件格式无效，仅支持 TXT / EPUB / MOBI')
      return
    }

    let normalizedCover = ''
    try {
      normalizedCover = normalizeNovelCoverUrl(this.cover)
    } catch (err: any) {
      this.toast.error(err?.message || String(err))
      return
    }

    const entry: NovelIndexEntry = {
      slug: this.slug.trim(),
      file: targetFile,
      format: targetFmt,
      ...(original && this.status ? { status: this.status } : {}),
      title: this.title.trim(),
      tags: this.tagsText
        .split(/[,，]/)
        .map((t) => t.trim())
        .filter(Boolean),
      ...(this.author.trim() ? { author: this.author.trim() } : {}),
      ...(this.category.trim() ? { category: this.category.trim() } : {}),
      ...(this.description.trim()
        ? { description: this.description.trim() }
        : {}),
      ...(normalizedCover ? { cover: normalizedCover } : {}),
      ...(this.hidden ? { hidden: true } : {}),
      ...(this.addedAt ? { addedAt: this.addedAt } : {}),
    }

    this.saving.set(true)
    try {
      await this.store.saveNovel(entry, {
        uploadFile: original ? undefined : file || undefined,
        oldSlug: this.originalSlug || undefined,
        oldFile: this.originalFile || undefined,
      })
      this.toast.success(
        this.demo.active()
          ? '已保存到本地演示，可前往书库预览'
          : original && this.isNew()
            ? '书籍已创建，可以开始编写章节'
            : '小说已提交，构建完成后更新前台',
      )
      if (original && this.isNew())
        await this.router.navigate(['/admin/novels', entry.slug, 'chapters'])
      else await this.router.navigateByUrl('/admin/novels')
    } catch (err: any) {
      this.toast.error('提交失败：' + (err?.message || err))
    } finally {
      this.saving.set(false)
    }
  }
}
