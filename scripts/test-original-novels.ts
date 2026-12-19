import '@angular/compiler'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { createEnvironmentInjector, signal } from '@angular/core'
import { AdminStore } from '../src/app/admin/admin-store.service'
import { AdminNovelChaptersPage } from '../src/app/admin/novel-chapters.page'
import { BlogService } from '../src/app/services/blog.service'
import { GitService, type FileChange } from '../src/app/services/git.service'
import { NovelService } from '../src/app/services/novel.service'
import { LocalDemoService } from '../src/app/services/local-demo.service'
import { ToastService } from '../src/app/services/toast.service'
import {
  buildOriginalNovel,
  normalizeOriginalChapter,
  parseOriginalNovel,
  renderNovelMarkdown,
} from '../src/shared/original-novels'
import { normalizeNovelIndexEntry, parseNovelIndex } from '../src/shared/novels'
import type { NovelIndexEntry } from '../src/shared/types'
import { buildAllNovels, writeBuiltNovels } from './novels'

const book: NovelIndexEntry = {
  slug: 'my-story',
  file: 'my-story.novel.json',
  format: 'original',
  title: '我的连载',
  tags: [],
}
const time = '2026-12-18T00:00:00.000Z'
const chapter = {
  id: 'chapter-1',
  title: '第一章 初遇',
  markdown: '## 山中\n\n**风**吹过山林。\n\n> 远方有人归来。',
  publishedAt: time,
  updatedAt: time,
}

test('原创小说无需整本文件，索引限制内容文件路径且兼容整本导入', () => {
  assert.deepEqual(normalizeNovelIndexEntry(book), book)
  assert.equal(
    normalizeNovelIndexEntry({ slug: 'imported', file: '原书.epub', tags: [] })
      .format,
    'epub',
  )
  for (const file of [
    '../story.novel.json',
    'x\\story.novel.json',
    'story.epub',
    'bad\n.novel.json',
    '',
  ]) {
    assert.throws(() => normalizeNovelIndexEntry({ ...book, file }), /文件名/)
  }
  assert.throws(() => parseNovelIndex(JSON.stringify([book, book])), /重复/)
  assert.throws(() => normalizeNovelIndexEntry({ ...book, title: '' }), /书名/)
})

test('Markdown 预览与阅读保留格式，原始 HTML 和危险链接不执行', () => {
  const html = renderNovelMarkdown(
    chapter.markdown +
      '\n\n<script>alert(1)</script>\n\n[链接](javascript:alert%281%29)\n\n![图](data:image/svg+xml,test)',
  )
  assert.match(html, /<h2>山中<\/h2>/)
  assert.match(html, /<strong>风<\/strong>/)
  assert.match(html, /<blockquote>/)
  assert.ok(!html.includes('<script>'))
  assert.ok(!html.includes('href="javascript:'))
  assert.ok(!html.includes('src="data:'))
  const built = buildOriginalNovel(book, { version: 1, chapters: [chapter] })
  assert.equal(built.meta.chapterCount, 1)
  assert.ok(built.meta.words > 0)
  assert.equal(built.chunks[0].chapters[0].markdown, chapter.markdown)
  assert.ok(built.chunks[0].chapters[0].paragraphs.includes('风吹过山林。'))
  assert.throws(
    () => normalizeOriginalChapter({ ...chapter, markdown: ' \n ' }),
    /正文/,
  )
  assert.throws(
    () =>
      parseOriginalNovel(
        JSON.stringify({ version: 1, chapters: [chapter, chapter] }),
      ),
    /重复/,
  )
  assert.throws(() => parseOriginalNovel('{'), /JSON/)
})

test('正式构建合并原创和导入书籍，保留 Markdown，并支持尚无章节的书籍', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'navblog-original-test-'))
  try {
    const dir = path.join(root, 'novels'),
      out = path.join(root, 'generated'),
      index = path.join(root, 'novels.json')
    fs.mkdirSync(dir)
    fs.mkdirSync(out)
    const empty = {
      ...book,
      slug: 'empty-story',
      file: 'empty.novel.json',
      title: '尚在构思',
    }
    fs.writeFileSync(index, JSON.stringify([book, empty]))
    fs.writeFileSync(
      path.join(dir, book.file),
      JSON.stringify({ version: 1, chapters: [chapter] }),
    )
    fs.writeFileSync(
      path.join(dir, empty.file),
      JSON.stringify({ version: 1, chapters: [] }),
    )
    fs.writeFileSync(
      path.join(dir, '导入小说.txt'),
      '第一章 启程\n原有导入小说正文。',
    )
    const built = await buildAllNovels(dir, index)
    assert.equal(built.length, 3)
    assert.equal(
      built.find((item) => item.meta.slug === book.slug)?.meta.chapterCount,
      1,
    )
    assert.equal(
      built.find((item) => item.meta.slug === empty.slug)?.meta.chapterCount,
      0,
    )
    assert.equal(
      built.find((item) => item.meta.format === 'txt')?.meta.chapterCount,
      1,
    )
    writeBuiltNovels(built, out)
    assert.equal(
      JSON.parse(
        fs.readFileSync(
          path.join(out, 'novels', book.slug, 'chunk-000.json'),
          'utf8',
        ),
      ).chapters[0].markdown,
      chapter.markdown,
    )
    assert.equal(
      parseOriginalNovel(
        fs.readFileSync(
          path.join(out, 'novels', book.slug, 'source.json'),
          'utf8',
        ),
      ).chapters[0].id,
      chapter.id,
    )
    assert.deepEqual(
      JSON.parse(
        fs.readFileSync(
          path.join(out, 'novels', empty.slug, 'toc.json'),
          'utf8',
        ),
      ).chapters,
      [],
    )
    fs.unlinkSync(path.join(dir, book.file))
    await assert.rejects(buildAllNovels(dir, index), /内容文件缺失/)
  } finally {
    assert.equal(path.dirname(path.resolve(root)), path.resolve(os.tmpdir()))
    assert.ok(path.basename(root).startsWith('navblog-original-test-'))
    fs.rmSync(root, { recursive: true, force: true })
  }
})

function setupStore() {
  const files = new Map<string, string>([['data/novels.json', '[]']])
  const changes: FileChange[][] = []
  const git = {
    getFile: async (file: string) =>
      files.has(file)
        ? { content: files.get(file)!, sha: 'sha-' + files.get(file)! }
        : null,
    listDir: async (dir: string) =>
      [...files.keys()]
        .filter((file) => file.startsWith(dir + '/'))
        .map((file) => ({ name: file.slice(dir.length + 1), type: 'file' })),
    commit: async (items: FileChange[]) => {
      for (const item of items)
        if (
          item.expectedContent !== undefined &&
          (files.get(item.path) ?? null) !== item.expectedContent
        )
          throw new Error('版本冲突')
      changes.push(items)
      for (const item of items) {
        if (item.content === null) files.delete(item.path)
        else files.set(item.path, item.content)
      }
    },
  }
  const injector = createEnvironmentInjector(
    [
      AdminStore,
      { provide: GitService, useValue: git },
      { provide: BlogService, useValue: { allPosts: signal([]) } },
    ],
    null as any,
  )
  return { files, changes, injector, store: injector.get(AdminStore) }
}

test('后台无需上传即可创建、逐章发布和修改；章节顺序及发布时间不变', async () => {
  const s = setupStore()
  try {
    await s.store.saveNovel(book)
    const empty = await s.store.loadOriginalNovel(book.slug)
    assert.deepEqual(empty.source.chapters, [])
    const first = await s.store.saveNovelChapter(
      book.slug,
      { title: chapter.title, markdown: chapter.markdown },
      empty.sourceText,
    )
    const second = await s.store.saveNovelChapter(
      book.slug,
      { title: '第二章 远行', markdown: '新的**旅程**开始。' },
      first.sourceText,
    )
    const edited = await s.store.saveNovelChapter(
      book.slug,
      {
        id: first.chapter.id,
        title: '第一章 修订',
        markdown: '修订后的正文。',
      },
      second.sourceText,
    )
    assert.deepEqual(
      edited.source.chapters.map((item) => item.id),
      [first.chapter.id, second.chapter.id],
    )
    assert.equal(
      edited.source.chapters[0].publishedAt,
      first.chapter.publishedAt,
    )
    assert.equal(edited.source.chapters[0].markdown, '修订后的正文。')
    const item = (await s.store.loadNovels())[0]
    assert.equal(item.chapterCount, 2)
    assert.ok((item.words || 0) > 0)
    assert.ok(item.fileExists)
    assert.ok(
      s.changes.flat().every((item) => item.expectedContent !== undefined),
    )
    await assert.rejects(
      s.store.saveNovelChapter(
        book.slug,
        { title: '第三章', markdown: '正文' },
        second.sourceText,
      ),
      /修改|冲突/,
    )
    assert.equal(
      (await s.store.loadOriginalNovel(book.slug)).source.chapters.length,
      2,
    )
    await assert.rejects(
      s.store.saveNovelChapter(
        book.slug,
        { title: '', markdown: '正文' },
        edited.sourceText,
      ),
      /标题/,
    )
    await assert.rejects(
      s.store.saveNovelChapter(
        book.slug,
        { title: '第三章', markdown: '' },
        edited.sourceText,
      ),
      /正文/,
    )
  } finally {
    s.injector.destroy()
  }
})

test('整本导入仍要求文件，不开放逐章追加；同名书籍及内容文件不会覆盖', async () => {
  const s = setupStore()
  try {
    const imported: NovelIndexEntry = {
      slug: 'imported',
      file: 'imported.epub',
      format: 'epub',
      title: '导入书籍',
      tags: [],
    }
    await assert.rejects(s.store.saveNovel(imported), /请选择/)
    await s.store.saveNovel(imported, {
      uploadFile: new File(['epub-test-content'], imported.file),
    })
    assert.ok(
      s.changes[0].some(
        (item) =>
          item.path.endsWith('imported.epub') && item.base64 && item.useBlob,
      ),
    )
    await assert.rejects(s.store.loadOriginalNovel(imported.slug), /仅原创/)
    await assert.rejects(
      s.store.saveNovelChapter(
        imported.slug,
        { title: '章节', markdown: '正文' },
        '{"version":1,"chapters":[]}',
      ),
      /仅原创/,
    )
    await s.store.saveNovel(book)
    await assert.rejects(s.store.saveNovel(book), /已被其他小说使用/)
    await assert.rejects(
      s.store.saveNovel({ ...book, slug: 'another' }),
      /文件名/,
    )
    await assert.rejects(
      s.store.saveNovel(
        { ...book, file: 'other.novel.json' },
        { oldSlug: book.slug },
      ),
      /不能替换/,
    )
    assert.equal(
      s.files.get('data/novels/imported.epub'),
      Buffer.from('epub-test-content').toString('base64'),
    )
  } finally {
    s.injector.destroy()
  }
})

test('章节编辑页可预览与发布，保存冲突时保留输入并提示未保存修改', async () => {
  const s = setupStore()
  const originals = new Map(
    ['window', 'confirm'].map((name) => [
      name,
      Object.getOwnPropertyDescriptor(globalThis, name),
    ]),
  )
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { innerWidth: 1200 },
  })
  Object.defineProperty(globalThis, 'confirm', {
    configurable: true,
    value: () => false,
  })
  const errors: string[] = []
  const injector = createEnvironmentInjector(
    [
      { provide: AdminStore, useValue: s.store },
      { provide: BlogService, useValue: { setTitle() {} } },
      {
        provide: ToastService,
        useValue: {
          success() {},
          error: (message: string) => errors.push(message),
        },
      },
      { provide: LocalDemoService, useValue: { active: signal(true) } },
    ],
    null as any,
  )
  try {
    await s.store.saveNovel(book)
    const page = injector.runInContext(() => new AdminNovelChaptersPage())
    ;(page as any).slug = signal(book.slug)
    await page.ngOnInit()
    assert.equal(page.dirty(), false)
    page.title.set('第一章 初遇')
    page.body.set('**正文**')
    assert.match(page.preview(), /<strong>正文<\/strong>/)
    assert.equal(page.canLeave(), false)
    await page.save(new Event('submit'))
    assert.equal(page.chapters().length, 1)
    assert.ok(page.editingId())
    assert.equal(page.dirty(), false)
    const loaded = await s.store.loadOriginalNovel(book.slug)
    await s.store.saveNovelChapter(
      book.slug,
      { title: '第二章', markdown: '其他窗口发布的章节' },
      loaded.sourceText,
    )
    page.body.set('本窗口尚未保存的修订')
    await page.save(new Event('submit'))
    assert.equal(page.body(), '本窗口尚未保存的修订')
    assert.equal(page.dirty(), true)
    assert.match(errors[0], /修改|冲突/)
    page.newChapter()
    assert.equal(page.body(), '本窗口尚未保存的修订')
    assert.equal(page.saving(), false)
  } finally {
    injector.destroy()
    s.injector.destroy()
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor)
      else Reflect.deleteProperty(globalThis, name)
    }
  }
})

test('原创章节在本地演示保存后同步前台，重建服务后仍可阅读', async () => {
  const files = new Map<string, string>([
    ['data/novels.json', JSON.stringify([book])],
    [
      'data/novels/' + book.file,
      JSON.stringify({ version: 1, chapters: [chapter] }),
    ],
  ])
  const demo = {
    active: signal(true),
    version: signal(0),
    read: (file: string) => files.get(file),
    listPrefix: (prefix: string) =>
      Object.fromEntries(
        [...files].filter(([file]) => file.startsWith(prefix)),
      ),
  }
  for (let reload = 0; reload < 2; reload++) {
    const injector = createEnvironmentInjector(
      [
        NovelService,
        { provide: BlogService, useValue: { url: (file: string) => file } },
        { provide: LocalDemoService, useValue: demo },
      ],
      null as any,
    )
    try {
      const service = injector.get(NovelService)
      assert.equal(service.findNovel(book.slug)?.chapterCount, 1)
      assert.equal(
        (await service.getChapter(book.slug, 0)).chapter.markdown,
        chapter.markdown,
      )
      files.set(
        'data/novels/' + book.file,
        JSON.stringify({
          version: 1,
          chapters: [
            chapter,
            { ...chapter, id: 'chapter-2', title: '第二章 远行' },
          ],
        }),
      )
      demo.version.update((value) => value + 1)
      assert.equal(service.findNovel(book.slug)?.chapterCount, 2)
      assert.equal(
        (await service.getChapter(book.slug, 1)).chapter.title,
        '第二章 远行',
      )
    } finally {
      injector.destroy()
    }
    files.set(
      'data/novels/' + book.file,
      JSON.stringify({ version: 1, chapters: [chapter] }),
    )
    demo.version.update((value) => value + 1)
  }
})
