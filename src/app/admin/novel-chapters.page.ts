import { countWords } from '../../shared/frontmatter'
import {
  draftBase,
  emptyDesk,
  keepDraft,
  noteNames,
  WritingDesk,
  type DeskData,
  type Draft,
  type NoteName,
  type Recycled,
} from './writing-desk'
import type { ExportFormat } from './novel-export'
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
  templateUrl: './novel-chapters.page.html',
  styleUrl: './novel-chapters.page.css',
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
    { id: 'preview', label: '预览' },
  ] as const
  readonly tools = [
    {
      label: '标题',
      icon: 'fa-heading',
      before: '\n## ',
      after: '\n',
      sample: '小节标题',
    },
    {
      label: '加粗',
      icon: 'fa-bold',
      before: '**',
      after: '**',
      sample: '加粗文字',
    },
    {
      label: '斜体',
      icon: 'fa-italic',
      before: '*',
      after: '*',
      sample: '斜体文字',
    },
    {
      label: '引用',
      icon: 'fa-quote-left',
      before: '\n> ',
      after: '\n',
      sample: '引用文字',
    },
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
  readonly mobile = signal(window.innerWidth < 900)
  readonly viewMode = computed(() =>
    this.mobile() && this.mode() === 'split' ? 'edit' : this.mode(),
  )
  readonly focused = signal(false)
  readonly drawer = signal(window.innerWidth >= 1024)
  readonly panel = signal<'' | 'notes' | 'more'>('')
  readonly menu = signal('')
  dragged = ''
  readonly exports = ['md', 'txt', 'epub'] as const
  readonly noteNames = noteNames
  readonly note = signal<NoteName>('大纲')
  readonly noteText = signal('')
  readonly noteDirty = computed(
    () => this.noteText() !== (this.data().notes[this.note()] || ''),
  )
  readonly volume = signal('')
  readonly before = signal<string | undefined>(undefined)
  readonly volumes = computed(() => [
    ...new Set(
      this.chapters()
        .map((c) => c.volume)
        .filter(Boolean),
    ),
  ])
  readonly wordCount = computed(() => countWords(this.body()))
  readonly data = signal<DeskData>(emptyDesk())
  readonly activeKey = signal('')
  readonly storageError = signal('')
  private desk?: WritingDesk
  private timer?: ReturnType<typeof setTimeout>
  private noteTimer?: ReturnType<typeof setTimeout>
  private baseline = signal('')
  private local = signal('')
  private current = computed(() =>
    this.chapters().find((c) => c.id === this.editingId()),
  )
  private base = computed(() => draftBase(this.current()))
  private content = computed(() =>
    JSON.stringify([this.title(), this.body(), this.volume()]),
  )
  readonly dirty = computed(() => this.content() !== this.baseline())
  readonly history = computed(() =>
    this.data().history.filter(
      (d) =>
        d.key === this.activeKey() ||
        (!!this.editingId() && d.id === this.editingId()),
    ),
  )
  readonly stateText = computed(() => {
    if (this.dirty())
      return this.local() === this.content() ? '草稿已存本机' : '尚未保存'
    if (this.before())
      return (
        '插在「' +
        this.chapters().find((c) => c.id === this.before())?.title +
        '」之前'
      )
    if (this.editingId()) return this.demo.active() ? '演示副本' : '已提交版本'
    return this.data().drafts.length
      ? '目录中有 ' + this.data().drafts.length + ' 份草稿'
      : '自动保存到本机'
  })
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
      this.storageError.set('')
      this.desk = undefined
      try {
        const config = this.blog.config
        const desk = new WritingDesk(
          [
            config?.gitRepoUrl || '',
            config?.branch || '',
            this.demo.active() ? 'demo' : 'repo',
            loaded.entry.file,
          ],
          localStorage,
        )
        this.data.set(desk.read())
        this.desk = desk
      } catch {
        this.storageError.set(
          '本机存储不可用，草稿、笔记与回收站无法保存。请先导出备份。',
        )
      }
      this.noteText.set(this.data().notes[this.note()] || '')
      this.setChapter(undefined)
      if (this.data().drafts.length && window.innerWidth < 1024)
        this.drawer.set(true)
      this.blog.setTitle(`章节管理 - ${loaded.entry.title}`)
    } catch (err: any) {
      this.error.set(err?.message || String(err))
    } finally {
      this.loading.set(false)
    }
  }

  @HostListener('window:resize') resize() {
    this.mobile.set(window.innerWidth < 900)
  }
  @HostListener('window:keydown', ['$event']) shortcut(e: KeyboardEvent) {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault()
      if (this.panel() === 'notes') this.saveNote()
      else this.saveDraft(true)
    }
  }
  escape() {
    if (this.panel()) this.closePanel()
    else if (this.drawer()) this.drawer.set(false)
    else this.focused.set(false)
  }
  toggleDrawer() {
    if (this.closePanel()) this.drawer.set(!this.drawer())
  }
  openPanel(panel: 'notes' | 'more') {
    if (!this.closePanel()) return
    this.panel.set(panel)
    if (window.innerWidth < 1024) this.drawer.set(false)
  }
  closePanel() {
    if (!this.saveNote()) {
      if (!confirm('笔记未能保存。可取消并下载备份。确定放弃未保存的笔记吗？'))
        return false
      this.noteText.set(this.data().notes[this.note()] || '')
    }
    this.panel.set('')
    return true
  }
  switchNote(name: NoteName) {
    if (!this.saveNote()) return
    this.note.set(name)
    this.noteText.set(this.data().notes[name] || '')
  }
  noteChanged() {
    clearTimeout(this.noteTimer)
    this.noteTimer = setTimeout(() => this.saveNote(), 600)
  }
  saveNote() {
    clearTimeout(this.noteTimer)
    return (
      !this.noteDirty() ||
      this.persist({
        ...this.data(),
        notes: { ...this.data().notes, [this.note()]: this.noteText() },
      })
    )
  }
  time(date: number) {
    return new Date(date).toLocaleString('zh-CN', {
      month: 'numeric',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  }
  private persist(next: DeskData) {
    if (!this.desk) return false
    try {
      this.data.set(this.desk.write(next))
      this.storageError.set('')
      return true
    } catch (e: any) {
      this.storageError.set(
        '本机保存失败，请立即备份。' + (e?.message || '请检查存储空间'),
      )
      return false
    }
  }
  changed() {
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.saveDraft(false), 700)
  }
  private manuscript(): Draft {
    return {
      key: this.activeKey(),
      id: this.editingId(),
      title: this.title(),
      markdown: this.body(),
      volume: this.volume(),
      before: this.before(),
      saved: Date.now(),
      base: this.base(),
    }
  }
  saveDraft(manual: boolean) {
    clearTimeout(this.timer)
    this.timer = undefined
    if (this.saving()) return false
    if (!this.dirty()) {
      if (
        this.local() &&
        this.data().drafts.some((d) => d.key === this.activeKey())
      ) {
        if (
          this.persist({
            ...this.data(),
            drafts: this.data().drafts.filter(
              (d) => d.key !== this.activeKey(),
            ),
          })
        )
          this.local.set('')
      }
      return false
    }
    const saved = this.persist(
      keepDraft(this.data(), this.manuscript(), manual),
    )
    if (saved) {
      this.local.set(this.content())
      if (manual) this.toast.success('草稿已存到本机')
    }
    return saved
  }
  private safeToLeave() {
    if (this.timer) this.saveDraft(false)
    return this.saveNote() && (!this.dirty() || this.local() === this.content())
  }
  canLeave() {
    return (
      !this.saving() &&
      (this.safeToLeave() ||
        confirm('有未能保存到本机的修改，确定放弃并离开吗？'))
    )
  }
  async reload() {
    if (this.canLeave()) {
      this.panel.set('')
      await this.load()
    }
  }
  newChapter(before?: string) {
    if (this.canLeave()) {
      this.setChapter(undefined)
      this.before.set(before)
      this.hideDrawer()
    }
  }
  editChapter(chapter: OriginalNovelChapter) {
    if (!this.canLeave()) return
    const draft = this.data().drafts.find((d) => d.id === chapter.id)
    if (
      draft &&
      confirm('这章有本机草稿，打开草稿继续写吗？取消可查看已发布版本。')
    ) {
      this.restoreDraft(draft)
      return
    }
    this.setChapter(chapter)
    this.hideDrawer()
  }
  private hideDrawer() {
    this.menu.set('')
    if (window.innerWidth < 1024) this.drawer.set(false)
  }
  private setChapter(chapter: OriginalNovelChapter | undefined) {
    clearTimeout(this.timer)
    this.timer = undefined
    this.editingId.set(chapter?.id)
    this.activeKey.set(crypto.randomUUID())
    this.before.set(undefined)
    this.title.set(chapter?.title || '')
    this.body.set(chapter?.markdown || '')
    this.volume.set(chapter?.volume || '')
    this.baseline.set(this.content())
    this.local.set('')
    const el = this.editor()?.nativeElement
    if (el) el.scrollTop = 0
  }
  restoreDraft(d: Draft, history = false) {
    if (!this.canLeave() || !this.closePanel()) return
    let ch = this.chapters().find((c) => c.id === d.id)
    if (d.id && (!ch || (!history && d.base !== draftBase(ch)))) {
      if (!confirm('原章节已变更或删除。将草稿作为新章节打开以保护原稿？'))
        return
      ch = undefined
    }
    this.setChapter(ch)
    if (!history) this.activeKey.set(d.key)
    this.before.set(ch ? undefined : d.before)
    this.title.set(d.title)
    this.volume.set(d.volume || '')
    this.body.set(d.markdown)
    if (history) this.saveDraft(true)
    else this.local.set(this.content())
    this.hideDrawer()
  }
  discard(d: Draft) {
    if (this.saving() || !confirm('丢弃这份本机草稿？')) return
    if (d.key === this.activeKey()) clearTimeout(this.timer)
    if (
      this.persist({
        ...this.data(),
        drafts: this.data().drafts.filter((t) => t.key !== d.key),
      }) &&
      d.key === this.activeKey()
    )
      this.setChapter(this.current())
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
    this.changed()
    area.value = this.body()
    area.focus()
    area.setSelectionRange(
      start + before.length,
      start + before.length + selected.length,
    )
  }

  @HostListener('window:beforeunload', ['$event'])
  beforeUnload(event: BeforeUnloadEvent) {
    if (this.saving() || !this.safeToLeave()) {
      event.preventDefault()
      event.returnValue = ''
    }
  }

  @HostListener('document:visibilitychange') visibility() {
    if (document.hidden && !this.saving()) this.safeToLeave()
  }
  ngOnDestroy() {
    clearTimeout(this.timer)
    clearTimeout(this.noteTimer)
  }
  private warn() {
    return !this.demo.active() &&
      /gitee/i.test(this.blog.config?.gitRepoUrl || '')
      ? 'Gitee 将逐个提交文件，中断时请检查目录。\n'
      : ''
  }
  drop(event: DragEvent, to: number) {
    event.preventDefault()
    if (this.dragged) this.move(this.dragged, to)
    this.dragged = ''
  }
  async move(id: string, to: number) {
    if (
      this.saving() ||
      this.chapters()[to]?.id === id ||
      !this.canLeave() ||
      !confirm(this.warn() + '将此章移至第 ' + (to + 1) + ' 章并保存目录？')
    )
      return
    await this.arrange({ kind: 'move', id, to })
  }
  async remove(chapter: OriginalNovelChapter, position: number) {
    if (
      !this.canLeave() ||
      !confirm(
        this.warn() +
          '从' +
          (this.demo.active() ? '演示' : '仓库') +
          '删除「' +
          chapter.title +
          '」？副本仅保留在本机回收站。',
      )
    )
      return
    const item = { chapter, position, saved: Date.now() }
    if (
      !this.persist({ ...this.data(), trash: [item, ...this.data().trash] })
    ) {
      this.toast.error('本机回收站不可用，已取消删除')
      return
    }
    if (await this.arrange({ kind: 'delete', id: chapter.id })) {
      if (this.editingId() === chapter.id || this.before() === chapter.id)
        this.setChapter(undefined)
    } else {
      this.toast.error(
        '删除结果未确认，回收站已保留副本。请重新读取目录后核对。',
      )
    }
  }
  async recover(t: Recycled) {
    if (
      !this.canLeave() ||
      !confirm(this.warn() + '恢复并重新发布「' + t.chapter.title + '」？')
    )
      return
    if (
      await this.arrange({
        kind: 'insert',
        to: t.position,
        value: t.chapter,
        restore: t.chapter,
      })
    )
      this.forget(t, true)
  }
  forget(t: Recycled, restored = false) {
    if (restored || confirm('永久清除此回收站副本？'))
      this.persist({
        ...this.data(),
        trash: this.data().trash.filter((x) => x !== t),
      })
  }
  private async arrange(action: Parameters<AdminStore['arrangeChapters']>[2]) {
    this.saving.set(true)
    try {
      const result = await this.store.arrangeChapters(
        this.slug(),
        this.revision(),
        action,
      )
      this.chapters.set(result.source.chapters)
      this.revision.set(result.sourceText)
      this.menu.set('')
      this.toast.success(
        this.demo.active() ? '演示目录已更新' : '目录已提交，等待构建',
      )
      return true
    } catch (err: any) {
      this.toast.error(err.message)
      return false
    } finally {
      this.saving.set(false)
    }
  }
  private download(blob: Blob, suffix: string) {
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = this.slug() + suffix
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 30000)
  }
  async downloadBook(format: ExportFormat) {
    try {
      const { exportBook } = await import('./novel-export')
      this.download(
        exportBook(this.book()!, this.chapters(), format),
        '.' + format,
      )
    } catch (err: any) {
      this.toast.error(err.message)
    }
  }
  backup() {
    this.download(
      new Blob(
        [
          JSON.stringify(
            {
              ...this.data(),
              current: this.manuscript(),
              notes: { ...this.data().notes, [this.note()]: this.noteText() },
            },
            null,
            2,
          ),
        ],
        { type: 'application/json' },
      ),
      '-本机写作备份.json',
    )
  }
  async save(event: Event) {
    event.preventDefault()
    if (this.saving() || !this.dirty()) return
    const to = this.chapters().findIndex((c) => c.id === this.before())
    if (this.before() && to < 0) {
      if (confirm('插入位置已失效，改为追加到末尾？'))
        this.before.set(undefined)
      else return
    }
    if (to >= 0 && this.warn() && !confirm(this.warn() + '继续插入？')) return
    this.saveDraft(false)
    this.saving.set(true)
    const previous = this.current(),
      key = this.activeKey()
    const value = {
      title: this.title(),
      markdown: this.body(),
      volume: this.volume(),
    }
    try {
      const result =
        to < 0
          ? await this.store.saveNovelChapter(
              this.slug(),
              { ...value, id: this.editingId() },
              this.revision(),
            )
          : await this.store.arrangeChapters(this.slug(), this.revision(), {
              kind: 'insert',
              to,
              value,
            })
      const chapter = 'chapter' in result ? result.chapter : result.added!
      this.chapters.set(result.source.chapters)
      this.revision.set(result.sourceText)
      const data = this.data()
      const history = data.history.map((d) =>
        d.key === key ? { ...d, id: chapter.id } : d,
      )
      if (previous) history.unshift({ ...previous, key, saved: Date.now() })
      this.persist({
        ...data,
        drafts: data.drafts.filter((d) => d.key !== key),
        history: history.slice(0, 30),
      })
      this.setChapter(chapter)
      this.toast.success(
        this.demo.active()
          ? '章节已保存到本地演示，可前往书库阅读'
          : '章节已提交，等待构建',
      )
    } catch (err: any) {
      this.toast.error('保存失败：' + (err?.message || err))
    } finally {
      this.saving.set(false)
    }
  }
}
