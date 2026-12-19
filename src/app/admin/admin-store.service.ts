import { Injectable, inject, signal } from '@angular/core'
import { BlogService } from '../services/blog.service'
import { GitService, type FileChange } from '../services/git.service'
import { LocalDemoService } from '../services/local-demo.service'
import { NovelService } from '../services/novel.service'
import type {
  BlogSettings,
  PostMeta,
  Moment,
  NovelIndexEntry,
  OriginalNovelChapter,
  OriginalNovelSource,
} from '../../shared/types'
import { normalizeMoment, parseMoments } from '../../shared/moments'
import {
  MAX_NOVEL_FILE_BYTES,
  buildNovelChunks,
  makeNovelSlug,
  isOriginalNovelFileName,
  normalizeNovelIndexEntry,
  novelFormatFromFile,
  parseNovelFilename,
  parseNovelIndex,
  sortNovels,
  splitTxtToChapters,
} from '../../shared/novels'
import {
  buildOriginalNovel,
  normalizeOriginalChapter,
  parseOriginalNovel,
} from '../../shared/original-novels'
import {
  normalizeMeta,
  parseFrontMatter,
  sortPosts,
  stringifyPost,
} from '../../shared/frontmatter'
import { encryptPostBody } from '../../shared/post-crypto'
import { mergeThemeSettings } from '../../shared/theme-settings'

export const PATH_INDEX = 'data/posts.json'
export const PATH_SETTINGS = 'data/settings.json'
export const PATH_ABOUT = 'data/about.md'
export const PATH_MOMENTS = 'data/moments.json'
export const PATH_NOVELS = 'data/novels.json'
export const PATH_NOVELS_DIR = 'data/novels'
export const postPath = (slug: string) => `data/posts/${slug}.md`
export const novelFilePath = (file: string) => `${PATH_NOVELS_DIR}/${file}`

export interface AdminNovelItem extends NovelIndexEntry {
  words?: number
  chapterCount?: number
  /** 是否已在 data/novels.json 中登记（false 表示由 GitHub 网页直传） */
  indexed: boolean
  fileExists: boolean
}

async function fileToBase64(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const chunkSize = 0x8000
  const parts: string[] = []
  for (let i = 0; i < bytes.length; i += chunkSize) {
    parts.push(String.fromCharCode(...bytes.subarray(i, i + chunkSize)))
  }
  return btoa(parts.join(''))
}

async function decodeDemoTxt(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    try {
      return new TextDecoder('gb18030').decode(bytes)
    } catch {
      return new TextDecoder('utf-8').decode(bytes)
    }
  }
}

/** 后台数据：从仓库读取最新内容（部署后的静态数据可能有延迟） */
@Injectable({ providedIn: 'root' })
export class AdminStore {
  private git = inject(GitService)
  private blog = inject(BlogService)
  private demo = inject(LocalDemoService, { optional: true })
  private novelService = inject(NovelService, { optional: true })
  readonly posts = signal<PostMeta[]>(this.blog.allPosts())
  readonly loaded = signal(false)
  readonly moments = signal<Moment[]>([])
  readonly novels = signal<AdminNovelItem[]>([])
  private snapshots = new Map<string, string | null>()

  private async loadFile(path: string) {
    const file = await this.git.getFile(path)
    this.snapshots.set(path, file?.content ?? null)
    return file
  }

  private expected(path: string): string | null {
    if (!this.snapshots.has(path))
      throw new Error('请先读取文件再保存，避免覆盖未确认的修改')
    return this.snapshots.get(path)!
  }

  private async change(
    path: string,
    content: string | null,
    expected: string | null,
  ): Promise<FileChange> {
    const file = await this.git.getFile(path)
    if ((file?.content ?? null) !== expected)
      throw new Error('文件已被其他窗口修改，请重新读取后保存；当前输入已保留')
    return {
      path,
      content,
      expectedSha: file?.sha ?? null,
      expectedLastCommit: file?.lastCommit,
      expectedContent: expected,
    }
  }

  async loadMoments(): Promise<Moment[]> {
    return (await this.readMoments()).items
  }

  private async readMoments() {
    const file = await this.git.getFile(PATH_MOMENTS)
    const items = file ? parseMoments(file.content) : []
    this.moments.set(items)
    return { file, items }
  }

  async saveMoment(value: Moment, editing: boolean, original?: Moment) {
    const moment = normalizeMoment(value)
    const { file, items: current } = await this.readMoments()
    if (current.some((m) => m.id === moment.id) !== editing)
      throw new Error(
        editing ? '这条动态已被删除，请刷新后重试' : '动态 ID 已存在',
      )
    if (
      original &&
      JSON.stringify(current.find((m) => m.id === moment.id)) !==
        JSON.stringify(normalizeMoment(original))
    )
      throw new Error('这条动态已被修改，请刷新后重新编辑；当前草稿已保留')
    const items = parseMoments(
      JSON.stringify([...current.filter((m) => m.id !== moment.id), moment]),
    )
    await this.git.commit(
      [
        {
          path: PATH_MOMENTS,
          content: JSON.stringify(items, null, 2) + '\n',
          expectedSha: file?.sha ?? null,
          expectedLastCommit: file?.lastCommit,
          expectedContent: file?.content ?? null,
        },
      ],
      `${editing ? 'update' : 'create'} moment`,
    )
    this.moments.set(items)
  }

  async deleteMoment(id: string) {
    const { file, items: current } = await this.readMoments()
    if (!current.some((m) => m.id === id))
      throw new Error('这条动态已被删除，请刷新后重试')
    const items = current.filter((m) => m.id !== id)
    await this.git.commit(
      [
        {
          path: PATH_MOMENTS,
          content: JSON.stringify(items, null, 2) + '\n',
          expectedSha: file?.sha ?? null,
          expectedLastCommit: file?.lastCommit,
          expectedContent: file?.content ?? null,
        },
      ],
      'delete moment',
    )
    this.moments.set(items)
  }

  async loadIndex() {
    await this.readIndex()
    this.loaded.set(true)
  }

  private async readIndex() {
    const f = await this.git.getFile(PATH_INDEX)
    let items: PostMeta[] = []
    try {
      if (f) {
        const data = JSON.parse(f.content)
        if (
          !Array.isArray(data) ||
          data.some(
            (p) =>
              !p ||
              typeof p !== 'object' ||
              typeof p.slug !== 'string' ||
              !p.slug ||
              p.slug === '.' ||
              p.slug === '..' ||
              /[/\\\u0000-\u001f\u007f]/.test(p.slug) ||
              typeof p.title !== 'string' ||
              typeof p.date !== 'string' ||
              (p.hidden !== undefined && typeof p.hidden !== 'boolean') ||
              !Array.isArray(p.tags) ||
              p.tags.some((tag: unknown) => typeof tag !== 'string'),
          ) ||
          new Set(data.map((p) => p.slug)).size !== data.length
        )
          throw new Error()
        items = sortPosts(data)
      }
    } catch {
      throw new Error('文章索引 JSON 损坏，已停止操作，请修复或重新构建索引')
    }
    this.posts.set(items)
    return { file: f, items }
  }

  async loadPost(slug: string): Promise<{
    meta: PostMeta
    body: string
    data: Record<string, unknown>
  } | null> {
    const f = await this.loadFile(postPath(slug))
    if (!f) return null
    const { data, body } = parseFrontMatter(f.content)
    return { meta: normalizeMeta(data, slug, body), body, data }
  }

  async savePost(
    meta: PostMeta,
    body: string,
    oldSlug?: string,
    password?: string,
  ) {
    if (meta.encrypted && !password) throw new Error('保存加密文章需要密码')
    const storedBody = meta.encrypted
      ? await encryptPostBody(body, password!)
      : body
    const md = stringifyPost(meta, storedBody)
    const { data } = parseFrontMatter(md)
    const full = normalizeMeta(data, meta.slug, storedBody)
    const { file: indexFile, items: latest } = await this.readIndex()
    const list = latest.filter(
      (p) => p.slug !== meta.slug && p.slug !== oldSlug,
    )
    list.push(full)
    const index = sortPosts(list)
    const changes: FileChange[] = [
      await this.change(
        postPath(meta.slug),
        md,
        oldSlug === meta.slug ? this.expected(postPath(oldSlug)) : null,
      ),
      {
        path: PATH_INDEX,
        content: JSON.stringify(index, null, 2) + '\n',
        expectedSha: indexFile?.sha ?? null,
        expectedLastCommit: indexFile?.lastCommit,
        expectedContent: indexFile?.content ?? null,
      },
    ]
    if (oldSlug && oldSlug !== meta.slug)
      changes.push(
        await this.change(
          postPath(oldSlug),
          null,
          this.expected(postPath(oldSlug)),
        ),
      )
    await this.git.commit(
      changes,
      `${oldSlug ? 'update' : 'create'} post: ${meta.title}`,
    )
    this.snapshots.set(postPath(meta.slug), md)
    if (oldSlug && oldSlug !== meta.slug)
      this.snapshots.set(postPath(oldSlug), null)
    this.posts.set(index)
  }

  async deletePost(slug: string) {
    const { file: indexFile, items } = await this.readIndex()
    const post = await this.git.getFile(postPath(slug))
    if (!post) throw new Error('文章已被删除，请刷新后重试')
    const index = items.filter((p) => p.slug !== slug)
    await this.git.commit(
      [
        {
          path: postPath(slug),
          content: null,
          expectedSha: post.sha,
          expectedLastCommit: post.lastCommit,
          expectedContent: post.content,
        },
        {
          path: PATH_INDEX,
          content: JSON.stringify(index, null, 2) + '\n',
          expectedSha: indexFile?.sha ?? null,
          expectedLastCommit: indexFile?.lastCommit,
          expectedContent: indexFile?.content ?? null,
        },
      ],
      `delete post: ${slug}`,
    )
    this.snapshots.set(postPath(slug), null)
    this.posts.set(index)
  }

  async loadSettings(): Promise<BlogSettings> {
    const f = await this.loadFile(PATH_SETTINGS)
    const current = this.blog.settings()
    if (!f) return structuredClone(current)
    return mergeThemeSettings(structuredClone(current), JSON.parse(f.content))
  }

  async saveSettings(s: BlogSettings) {
    const content = JSON.stringify(s, null, 2) + '\n'
    await this.git.commit(
      [await this.change(PATH_SETTINGS, content, this.expected(PATH_SETTINGS))],
      'update settings',
    )
    this.snapshots.set(PATH_SETTINGS, content)
    this.blog.settings.set(s)
  }

  async loadAbout(): Promise<string> {
    const f = await this.loadFile(PATH_ABOUT)
    return f?.content ?? ''
  }

  async saveAbout(md: string) {
    await this.git.commit(
      [await this.change(PATH_ABOUT, md, this.expected(PATH_ABOUT))],
      'update about',
    )
    this.snapshots.set(PATH_ABOUT, md)
  }

  async loadNovels(): Promise<AdminNovelItem[]> {
    return (await this.readNovels()).items
  }

  private async readNovels() {
    const [indexFile, dirEntries] = await Promise.all([
      this.git.getFile(PATH_NOVELS),
      this.git.listDir(PATH_NOVELS_DIR),
    ])
    const indexEntries = indexFile ? parseNovelIndex(indexFile.content) : []
    const built = this.novelService?.allNovels() || []
    const builtBySlug = new Map(built.map((n) => [n.slug, n]))
    const builtByFile = new Map(built.map((n) => [n.file, n]))
    const demoActive = !!this.demo?.active?.()
    const demoFiles = demoActive
      ? this.demo?.listPrefix?.(`${PATH_NOVELS_DIR}/`) || {}
      : {}

    const repoFileSet = new Set(
      dirEntries
        .filter(
          (e) =>
            e.type === 'file' &&
            (novelFormatFromFile(e.name) !== null ||
              isOriginalNovelFileName(e.name)),
        )
        .map((e) => e.name),
    )
    if (demoActive) {
      for (const n of built) {
        if (demoFiles[novelFilePath(n.file)] !== null) repoFileSet.add(n.file)
      }
    }

    const items: AdminNovelItem[] = []
    const seenFiles = new Set<string>()
    const usedSlugs = new Set<string>()

    for (const entry of indexEntries) {
      const b = builtBySlug.get(entry.slug) || builtByFile.get(entry.file)
      const originalFile =
        entry.format === 'original'
          ? await this.git.getFile(novelFilePath(entry.file))
          : null
      const original = originalFile
        ? parseOriginalNovel(originalFile.content)
        : null
      const originalMeta = original
        ? buildOriginalNovel(entry, original).meta
        : undefined
      seenFiles.add(entry.file)
      usedSlugs.add(entry.slug)
      items.push({
        ...entry,
        words: originalMeta?.words ?? b?.words,
        chapterCount: originalMeta?.chapterCount ?? b?.chapterCount,
        indexed: true,
        fileExists: repoFileSet.has(entry.file),
      })
    }

    for (const fileName of [...repoFileSet].sort((a, b) =>
      a.localeCompare(b, 'zh-Hans-CN'),
    )) {
      if (seenFiles.has(fileName)) continue
      if (isOriginalNovelFileName(fileName)) continue
      const b = builtByFile.get(fileName)
      const fromName = parseNovelFilename(fileName)
      const slug = b?.slug || makeNovelSlug(fromName.title, usedSlugs)
      usedSlugs.add(slug)
      items.push({
        slug,
        file: fileName,
        format: b?.format || fromName.format!,
        title: b?.title || fromName.title,
        author: b?.author || fromName.author || undefined,
        category: b?.category,
        tags: b?.tags || [],
        description: b?.description,
        cover: b?.cover,
        hidden: b?.hidden,
        addedAt: b?.addedAt,
        updatedAt: b?.updatedAt,
        words: b?.words,
        chapterCount: b?.chapterCount,
        indexed: false,
        fileExists: true,
      })
    }

    const sorted = sortNovels(items)
    this.novels.set(sorted)
    return { file: indexFile, indexEntries, repoFileSet, items: sorted }
  }

  async saveNovel(
    rawEntry: NovelIndexEntry,
    options: { uploadFile?: File; oldSlug?: string; oldFile?: string } = {},
  ) {
    const { uploadFile, oldSlug, oldFile } = options
    if (uploadFile) {
      if (!novelFormatFromFile(uploadFile.name)) {
        throw new Error('不支持的文件格式，请上传 TXT / EPUB / MOBI 小说文件')
      }
      if (uploadFile.size === 0) throw new Error('所选小说文件为空')
      if (uploadFile.size > MAX_NOVEL_FILE_BYTES) {
        throw new Error('单个小说文件建议不超过 25MB，请压缩或拆分后再上传')
      }
    }

    const nowIso = new Date().toISOString()
    const normalized = normalizeNovelIndexEntry({
      ...rawEntry,
      addedAt: rawEntry.addedAt || nowIso,
      updatedAt: nowIso,
    })

    const { file: indexFile, indexEntries, items } = await this.readNovels()
    const previous = oldSlug
      ? items.find((item) => item.slug === oldSlug)
      : undefined
    if (oldSlug && !previous) throw new Error('小说已被删除，请刷新后重试')
    if (
      previous &&
      (previous.format === 'original') !== (normalized.format === 'original')
    )
      throw new Error('已有小说不能切换创作方式')
    if (normalized.format === 'original' && uploadFile)
      throw new Error('原创小说请通过章节管理更新正文')
    if (normalized.format !== 'original' && !previous && !uploadFile)
      throw new Error('导入整本小说时请选择小说文件')
    if (previous?.format === 'original' && normalized.file !== previous.file)
      throw new Error('原创小说内容文件不能替换')
    if (
      items.some(
        (item) => item.slug === normalized.slug && item.slug !== oldSlug,
      )
    ) {
      throw new Error(`Slug「${normalized.slug}」已被其他小说使用，请更换`)
    }
    if (
      items.some(
        (item) =>
          item.file === normalized.file &&
          item.slug !== oldSlug &&
          item.file !== oldFile,
      )
    ) {
      throw new Error(
        `文件名「${normalized.file}」已存在，请重命名文件或修改目标文件名`,
      )
    }

    const nextEntries = sortNovels([
      ...indexEntries.filter(
        (item) =>
          item.slug !== normalized.slug &&
          item.slug !== oldSlug &&
          item.file !== normalized.file &&
          item.file !== oldFile,
      ),
      normalized,
    ])

    const changes: FileChange[] = []
    if (normalized.format === 'original') {
      const sourceFile = await this.git.getFile(novelFilePath(normalized.file))
      if (!previous) {
        if (sourceFile) throw new Error('原创小说内容文件已存在，请更换 Slug')
        changes.push(
          await this.change(
            novelFilePath(normalized.file),
            JSON.stringify({ version: 1, chapters: [] }, null, 2) + '\n',
            null,
          ),
        )
      } else if (!sourceFile)
        throw new Error('原创小说内容文件缺失，请先恢复内容文件')
      else if (this.demo?.active?.())
        changes.push(
          await this.change(
            novelFilePath(normalized.file),
            sourceFile.content,
            sourceFile.content,
          ),
        )
    }
    if (uploadFile) {
      const base64 = await fileToBase64(uploadFile)
      changes.push({
        path: novelFilePath(normalized.file),
        content: base64,
        base64: true,
        useBlob: true,
      })
      if (oldFile && oldFile !== normalized.file) {
        changes.push({
          path: novelFilePath(oldFile),
          content: null,
        })
      }
    }

    changes.push({
      path: PATH_NOVELS,
      content: JSON.stringify(nextEntries, null, 2) + '\n',
      expectedSha: indexFile?.sha ?? null,
      expectedLastCommit: indexFile?.lastCommit,
      expectedContent: indexFile?.content ?? null,
    })

    await this.git.commit(
      changes,
      `${oldSlug ? 'update' : 'upload'} novel: ${normalized.title}`,
    )

    // 本地演示模式下顺便生成浏览器可读预览，确保新建小说可立即点击阅读
    if (this.demo?.active?.() && uploadFile) {
      let rawChapters
      if (normalized.format === 'txt') {
        const text = await decodeDemoTxt(uploadFile)
        rawChapters = splitTxtToChapters(text)
      } else {
        rawChapters = [
          {
            title: '本地演示预览提示',
            paragraphs: [
              `已将「${normalized.title}」（${normalized.format.toUpperCase()}）模拟入库到本地演示环境。`,
              'EPUB / MOBI 的完整章节解压、目录解析与分片打包在正式构建阶段（pnpm run build）由 Node.js 解析器完成。',
              '正式环境下提交到 GitHub 后，托管平台会自动构建并生成完整目录与所有章节分片。',
            ],
          },
        ]
      }
      const { tocChapters, chunks, totalWords } = buildNovelChunks(rawChapters)
      const meta = {
        ...normalized,
        words: totalWords,
        chapterCount: tocChapters.length,
        chunkCount: chunks.length,
      }
      this.demo.setNovelPreview?.(
        normalized.slug,
        { meta, chapters: tocChapters },
        chunks,
      )
      this.demo.version?.update((v) => v + 1)
    }

    this.novelService?.clearContentCache?.()
    await this.readNovels()
  }

  async loadOriginalNovel(slug: string) {
    const items = await this.loadNovels()
    const entry = items.find((item) => item.slug === slug)
    if (!entry || entry.format !== 'original')
      throw new Error('仅原创小说支持逐章管理')
    const file = await this.git.getFile(novelFilePath(entry.file))
    if (!file) throw new Error('原创小说内容文件缺失')
    return {
      entry,
      source: parseOriginalNovel(file.content),
      sourceText: file.content,
    }
  }

  async saveNovelChapter(
    slug: string,
    value: { id?: string; title: string; markdown: string },
    expectedSource: string,
  ) {
    const { file: indexFile, indexEntries, items } = await this.readNovels()
    const entry = items.find((item) => item.slug === slug)
    if (!entry || entry.format !== 'original')
      throw new Error('仅原创小说支持逐章管理')
    const source = parseOriginalNovel(expectedSource)
    const previous = value.id
      ? source.chapters.find((item) => item.id === value.id)
      : undefined
    if (value.id && !previous) throw new Error('章节不存在，请刷新后重试')
    const now = new Date().toISOString()
    const chapter: OriginalNovelChapter = normalizeOriginalChapter({
      ...value,
      id: previous?.id || crypto.randomUUID(),
      publishedAt: previous?.publishedAt || now,
      updatedAt: now,
    })
    const nextSource: OriginalNovelSource = {
      version: 1,
      chapters: previous
        ? source.chapters.map((item) =>
            item.id === chapter.id ? chapter : item,
          )
        : [...source.chapters, chapter],
    }
    const sourceText = JSON.stringify(nextSource, null, 2) + '\n'
    const updatedEntry: NovelIndexEntry = normalizeNovelIndexEntry({
      ...entry,
      updatedAt: now,
    })
    await this.git.commit(
      [
        await this.change(
          novelFilePath(entry.file),
          sourceText,
          expectedSource,
        ),
        {
          path: PATH_NOVELS,
          content:
            JSON.stringify(
              sortNovels(
                indexEntries.map((item) =>
                  item.slug === slug ? updatedEntry : item,
                ),
              ),
              null,
              2,
            ) + '\n',
          expectedSha: indexFile?.sha ?? null,
          expectedLastCommit: indexFile?.lastCommit,
          expectedContent: indexFile?.content ?? null,
        },
      ],
      `${previous ? 'update' : 'publish'} novel chapter: ${entry.title} / ${chapter.title}`,
    )
    this.novelService?.clearContentCache?.()
    await this.readNovels()
    return { chapter, source: nextSource, sourceText }
  }

  async deleteNovel(slug: string) {
    const {
      file: indexFile,
      indexEntries,
      repoFileSet,
      items,
    } = await this.readNovels()
    const target = items.find((item) => item.slug === slug)
    if (!target) throw new Error('小说已被删除，请刷新后重试')

    const changes: FileChange[] = []
    if (repoFileSet.has(target.file)) {
      changes.push({
        path: novelFilePath(target.file),
        content: null,
      })
    }

    const nextEntries = indexEntries.filter(
      (item) => item.slug !== slug && item.file !== target.file,
    )
    if (indexFile || nextEntries.length !== indexEntries.length) {
      changes.push({
        path: PATH_NOVELS,
        content: JSON.stringify(nextEntries, null, 2) + '\n',
        expectedSha: indexFile?.sha ?? null,
        expectedLastCommit: indexFile?.lastCommit,
        expectedContent: indexFile?.content ?? null,
      })
    }

    if (!changes.length) throw new Error('未找到可删除的小说文件或索引条目')

    await this.git.commit(changes, `delete novel: ${target.title}`)
    if (this.demo?.active?.()) {
      this.demo.deleteNovelPreview?.(slug)
      this.demo.version?.update((v) => v + 1)
    }
    this.novelService?.clearContentCache?.()
    await this.readNovels()
  }
}
