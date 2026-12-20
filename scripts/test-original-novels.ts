import '@angular/compiler'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import {
  ChangeDetectorRef,
  createEnvironmentInjector,
  signal,
} from '@angular/core'
import { Router } from '@angular/router'
import { AdminStore } from '../src/app/admin/admin-store.service'
import { AdminNovelChaptersPage } from '../src/app/admin/novel-chapters.page'
import { AdminNovelEditorPage } from '../src/app/admin/novel-editor.page'
import { BlogService } from '../src/app/services/blog.service'
import { GitService, type FileChange } from '../src/app/services/git.service'
import { NovelService } from '../src/app/services/novel.service'
import { LocalDemoService } from '../src/app/services/local-demo.service'
import { ToastService } from '../src/app/services/toast.service'
import {
  buildOriginalNovel,
  normalizeOriginalChapter,
  parseChapterFiles,
  parseOriginalNovel,
  renderNovelMarkdown,
  stringifyOriginalNovelChapter,
} from '../src/shared/original-novels'
import {
  chapterDirectory,
  normalizeNovelIndexEntry,
  parseNovelIndex,
} from '../src/shared/novels'
import type { NovelIndexEntry } from '../src/shared/types'
import { buildAllNovels, writeBuiltNovels } from './novels'
import { migrateNovels } from './migrate-novels'

const book: NovelIndexEntry = {
  slug: 'my-story',
  file: 'my-story.novel.json',
  format: 'original',
  title: '我的连载',
  tags: [],
}
const time = '2026-12-18T00:00:00.000Z'
const folderBook = { ...book, file: chapterDirectory(book.slug) }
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

test('分章 Markdown 保留中文与 YAML 特殊字符，按 order 排序，拒绝路径越界、重复和错误元信息', () => {
  assert.equal(chapterDirectory('沐浴睡前灵感'), '沐浴睡前灵感/chapters')
  for (const file of [
    '../chapters',
    'x/y/chapters',
    '/chapters',
    'x\\y/chapters',
    'C:/chapters',
    'con/chapters',
    'book/other',
  ])
    assert.throws(() => normalizeNovelIndexEntry({ ...book, file }), /文件名/)
  assert.throws(
    () =>
      parseNovelIndex(
        JSON.stringify([
          folderBook,
          { ...folderBook, slug: 'other', file: 'MY-STORY/chapters' },
        ]),
      ),
    /重复/,
  )
  const first = {
    ...chapter,
    title: '01: "初见" #夜色',
    markdown: '正文\n\n---\n\n下一段。',
  }
  const a = {
    name: 'B.md',
    content: stringifyOriginalNovelChapter(first, 3).replace(/\n/g, '\r\n'),
  }
  const b = {
    name: 'A.md',
    content: stringifyOriginalNovelChapter({ ...chapter, id: 'b' }, 7),
  }
  assert.deepEqual(parseChapterFiles([b, a])[0], {
    ...first,
    file: 'B.md',
    order: 3,
  })
  for (const order of ['0', '-1', 'abc', 'true', '2.4', ''])
    assert.throws(
      () =>
        parseChapterFiles([
          { ...b, content: b.content.replace('order: 7', 'order: ' + order) },
        ]),
      /order/,
    )
  assert.throws(
    () => parseChapterFiles([a, { ...b, name: '../B.md' }]),
    /文件名/,
  )
  assert.throws(
    () =>
      parseChapterFiles([
        a,
        { ...b, content: stringifyOriginalNovelChapter(chapter, 7) },
      ]),
    /重复章节 ID/,
  )
  assert.throws(
    () =>
      parseChapterFiles([
        a,
        { ...b, content: b.content.replace('order: 7', 'order: 3') },
      ]),
    /顺序重复/,
  )
})

test('迁移先预览，遇到同名文件不覆盖，保留章节、分片、索引和旧书，空书可以重新构建', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'navblog-migration-'))
  try {
    const dir = path.join(root, 'novels'),
      index = path.join(root, 'novels.json')
    const empty = { ...book, slug: 'empty', file: 'empty.novel.json' }
    const original = path.join(dir, book.file),
      dest = path.join(dir, folderBook.file, '001-第一章-初遇.md')
    const data = JSON.stringify([{ ...book, note: '保留其他字段' }, empty])
    const source = JSON.stringify({
      version: 1,
      chapters: [
        chapter,
        { ...chapter, id: 'chapter-2', title: '第二章 / 归途' },
      ],
    })
    fs.mkdirSync(dir)
    fs.writeFileSync(index, data)
    fs.writeFileSync(original, source)
    fs.writeFileSync(
      path.join(dir, empty.file),
      JSON.stringify({ version: 1, chapters: [] }),
    )
    const before = await buildAllNovels(dir, index)
    assert.equal(migrateNovels(dir, index, false), 2)
    assert.deepEqual(fs.readdirSync(dir).sort(), [empty.file, book.file])
    fs.mkdirSync(path.dirname(dest), { recursive: true })
    fs.writeFileSync(dest, '手动编辑的原稿')
    assert.throws(() => migrateNovels(dir, index, true), /未覆盖/)
    assert.equal(fs.readFileSync(dest, 'utf8'), '手动编辑的原稿')
    assert.equal(fs.readFileSync(index, 'utf8'), data)
    assert.equal(fs.readFileSync(original, 'utf8'), source)
    fs.writeFileSync(dest, stringifyOriginalNovelChapter(chapter, 1))
    assert.equal(migrateNovels(dir, index, true, book.slug), 1)
    assert.equal(fs.existsSync(original), false)
    assert.ok(fs.existsSync(path.join(dir, empty.file)))
    const migrated = JSON.parse(fs.readFileSync(index, 'utf8'))
    assert.deepEqual(migrated, [{ ...folderBook, note: '保留其他字段' }, empty])
    const after = await buildAllNovels(dir, index)
    assert.deepEqual(
      after.map((b) => b.chunks),
      before.map((b) => b.chunks),
    )
    assert.deepEqual(
      after.map((b) => b.toc.chapters),
      before.map((b) => b.toc.chapters),
    )
    assert.equal(migrateNovels(dir, index, true), 1)
    assert.equal(migrateNovels(dir, index, true), 0)
    assert.ok(fs.existsSync(path.join(dir, 'empty/chapters/.gitkeep')))
    assert.equal(
      (await buildAllNovels(dir, index)).find((b) => b.meta.slug === empty.slug)
        ?.meta.chapterCount,
      0,
    )
    fs.writeFileSync(dest, '缺少元信息')
    await assert.rejects(buildAllNovels(dir, index), /001-第一章-初遇.md/)
  } finally {
    assert.equal(path.dirname(path.resolve(root)), path.resolve(os.tmpdir()))
    assert.ok(path.basename(root).startsWith('navblog-migration-'))
    fs.rmSync(root, { recursive: true, force: true })
  }
})

function setupStore(novelService?: Partial<NovelService>) {
  const files = new Map<string, string>([['data/novels.json', '[]']])
  const reads: string[] = []
  const changes: FileChange[][] = []
  const git = {
    getFile: async (file: string) => {
      reads.push(file)
      return files.has(file)
        ? { content: files.get(file)!, sha: 'sha-' + files.get(file)! }
        : null
    },
    listDir: async (dir: string) => {
      const entries = new Map<
        string,
        { name: string; type: string; sha: string }
      >()
      for (const [path, content] of files) {
        if (!path.startsWith(dir + '/')) continue
        const [name, child] = path.slice(dir.length + 1).split('/')
        entries.set(name, {
          name,
          type: child ? 'dir' : 'file',
          sha: 'sha-' + content,
        })
      }
      return [...entries.values()]
    },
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
      { provide: NovelService, useValue: novelService || null },
      { provide: BlogService, useValue: { allPosts: signal([]) } },
    ],
    null as any,
  )
  return { files, reads, changes, injector, store: injector.get(AdminStore) }
}

test('分章目录可前插、重排、删除、恢复，保留文件名、批注和首次发布时间', async () => {
  const s = setupStore()
  try {
    await s.store.saveNovel({ ...folderBook, status: '连载中' })
    const dir = 'data/novels/' + folderBook.file + '/'
    const content = stringifyOriginalNovelChapter(chapter, 1)
      .replace('order: 1', 'order: 1 # 顺序')
      .replace(/\n/g, '\r\n')
    s.files.set(dir + '001-第一章-初遇.md', content)
    const loaded = await s.store.loadOriginalNovel(book.slug)
    assert.equal(loaded.entry.status, '连载中')
    const inserted = await s.store.arrangeChapters(
      book.slug,
      loaded.sourceText,
      {
        kind: 'insert',
        to: 0,
        value: { title: chapter.title, markdown: '新增', volume: '第一卷' },
      },
    )
    assert.equal(inserted.source.chapters[0].volume, '第一卷')
    assert.equal(
      s.files.get(dir + '001-第一章-初遇.md'),
      content.replace('order: 1', 'order: 2'),
    )
    await assert.rejects(
      s.store.arrangeChapters(book.slug, loaded.sourceText, {
        kind: 'delete',
        id: chapter.id,
      }),
      /修改/,
    )
    const moved = await s.store.arrangeChapters(
      book.slug,
      inserted.sourceText,
      { kind: 'move', id: chapter.id, to: 0 },
    )
    assert.equal(s.files.get(dir + '001-第一章-初遇.md'), content)
    assert.equal(moved.source.chapters[0].id, chapter.id)
    const del = await s.store.arrangeChapters(book.slug, moved.sourceText, {
      kind: 'delete',
      id: chapter.id,
    })
    assert.equal(del.source.chapters.length, 1)
    s.files.delete(dir + '.gitkeep')
    await s.store.arrangeChapters(book.slug, del.sourceText, {
      kind: 'delete',
      id: inserted.added!.id,
    })
    assert.ok(s.files.has(dir + '.gitkeep'))
    const empty = await s.store.loadOriginalNovel(book.slug)
    const restored = await s.store.arrangeChapters(
      book.slug,
      empty.sourceText,
      { kind: 'insert', to: 0, value: chapter, restore: chapter },
    )
    assert.equal(restored.source.chapters[0].publishedAt, time)
    assert.equal(restored.source.chapters[0].id, chapter.id)
    assert.equal(restored.source.chapters[0].markdown, chapter.markdown)
  } finally {
    s.injector.destroy()
  }
})

test('打开分章书时只复用同名且 Git 版本一致的静态原稿，修改只读写该章', async () => {
  const dir = 'data/novels/' + folderBook.file + '/'
  const first = stringifyOriginalNovelChapter(chapter, 1)
  const second = stringifyOriginalNovelChapter(
    { ...chapter, id: 'ch-2', markdown: '新章节' },
    2,
  )
  const s = setupStore({
    allNovels: signal([]),
    builtChapterFiles: async () => [
      { name: '001.md', content: first, sha: 'sha-' + first },
      { name: '002.md', content: '旧内容', sha: 'old-version' },
    ],
  })
  try {
    s.files.set('data/novels.json', JSON.stringify([folderBook]))
    s.files.set(dir + '001.md', first)
    s.files.set(dir + '002.md', second)
    await s.store.loadNovels()
    assert.deepEqual(s.reads, ['data/novels.json'])
    const loaded = await s.store.loadOriginalNovel(book.slug)
    assert.equal(loaded.source.chapters[1].markdown, '新章节')
    assert.deepEqual(
      s.reads.filter((p) => p.endsWith('.md')),
      [dir + '002.md'],
    )
    s.reads.length = 0
    await s.store.saveNovelChapter(
      book.slug,
      { ...chapter, markdown: '改动第一章' },
      loaded.sourceText,
    )
    assert.deepEqual(
      s.reads.filter((p) => p.endsWith('.md')),
      [dir + '001.md'],
    )
    assert.equal(s.files.get(dir + '002.md'), second)
  } finally {
    s.injector.destroy()
  }
})

test('新目录仅改动目标章节，跨窗口编辑不同章节可合并，同章和过期追加会拦截，删书保留其他文件', async () => {
  const s = setupStore()
  const dir = 'data/novels/' + folderBook.file + '/'
  try {
    await s.store.saveNovel(folderBook)
    assert.equal(s.files.get(dir + '.gitkeep'), '')
    assert.ok(![...s.files.keys()].some((file) => file.endsWith('.novel.json')))
    const empty = await s.store.loadOriginalNovel(book.slug)
    assert.equal(empty.entry.fileExists, true)
    assert.deepEqual(empty.source.chapters, [])
    const first = await s.store.saveNovelChapter(
      book.slug,
      { title: '夜簿', markdown: chapter.markdown },
      empty.sourceText,
    )
    const second = await s.store.saveNovelChapter(
      book.slug,
      { title: '夜簿', markdown: '第二章正文' },
      first.sourceText,
    )
    assert.equal(second.source.chapters.length, 2)
    await assert.rejects(
      s.store.saveNovelChapter(
        book.slug,
        { title: '并发发布', markdown: '新正文' },
        first.sourceText,
      ),
      /修改/,
    )
    const raw2 = s.files.get(dir + '002-夜簿.md')
    const edited = await s.store.saveNovelChapter(
      book.slug,
      { id: first.chapter.id, title: '夜簿 修订', markdown: '第一章修改稿' },
      second.sourceText,
    )
    assert.equal(edited.chapter.publishedAt, first.chapter.publishedAt)
    assert.deepEqual(
      s.changes.at(-1)?.map((c) => c.path),
      [dir + '001-夜簿.md'],
    )
    assert.equal(s.files.get(dir + '002-夜簿.md'), raw2)
    assert.match(s.files.get(dir + '001-夜簿.md')!, /title: 夜簿 修订/)
    await assert.rejects(
      s.store.saveNovelChapter(book.slug, first.chapter, second.sourceText),
      /修改/,
    )
    await s.store.saveNovelChapter(
      book.slug,
      { ...second.chapter, markdown: '第二章修改稿' },
      second.sourceText,
    )
    const result = await s.store.loadOriginalNovel(book.slug)
    assert.deepEqual(
      result.source.chapters.map((c) => c.markdown),
      ['第一章修改稿', '第二章修改稿'],
    )
    assert.equal(result.entry.chapterCount, 2)
    const name = dir + '001-夜簿.md'
    s.files.set(
      name,
      s.files.get(name)!.replace('order: 1', 'order: 8').replace(/\n/g, '\r\n'),
    )
    await assert.rejects(
      s.store.saveNovelChapter(book.slug, edited.chapter, result.sourceText),
      /修改/,
    )
    const reordered = await s.store.loadOriginalNovel(book.slug)
    const appended = await s.store.saveNovelChapter(
      book.slug,
      { title: '结局', markdown: '终章' },
      reordered.sourceText,
    )
    assert.ok(s.files.has(dir + '009-结局.md'))
    assert.deepEqual(
      appended.source.chapters.map((c) => c.id),
      [second.chapter.id, first.chapter.id, appended.chapter.id],
    )
    await s.store.saveNovel(
      { ...folderBook, slug: 'new-name' },
      { oldSlug: book.slug, oldFile: folderBook.file },
    )
    assert.equal(
      (await s.store.loadOriginalNovel('new-name')).source.chapters.length,
      3,
    )
    s.files.set(dir + 'notes.txt', '随手笔记')
    await s.store.deleteNovel('new-name')
    assert.equal(s.changes.at(-1)?.[0].path, 'data/novels.json')
    assert.deepEqual(
      [...s.files.keys()],
      ['data/novels.json', dir + 'notes.txt'],
    )
    await assert.rejects(s.store.saveNovel(folderBook), /目录已存在/)
  } finally {
    s.injector.destroy()
  }
})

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

test('后台新建原创书籍直接进入分章管理，使用中文目录且不创建整本 JSON', async () => {
  const s = setupStore()
  const navigations: string[][] = []
  const injector = createEnvironmentInjector(
    [
      { provide: AdminStore, useValue: s.store },
      { provide: BlogService, useValue: { setTitle() {} } },
      { provide: NovelService, useValue: { allNovels: signal([]) } },
      { provide: LocalDemoService, useValue: { active: signal(false) } },
      { provide: ChangeDetectorRef, useValue: { markForCheck() {} } },
      { provide: ToastService, useValue: { success() {}, error: assert.fail } },
      {
        provide: Router,
        useValue: { navigate: (route: string[]) => navigations.push(route) },
      },
    ],
    null!,
  )
  try {
    const page = injector.runInContext(() => new AdminNovelEditorPage())
    await page.ngOnInit()
    page.setCreationMode('original')
    page.title = '沐浴睡前灵感'
    page.onTitleChange()
    await page.save(new Event('submit'))
    assert.deepEqual(navigations, [['/admin/novels', page.title, 'chapters']])
    assert.deepEqual(
      [...s.files.keys()],
      ['data/novels.json', 'data/novels/沐浴睡前灵感/chapters/.gitkeep'],
    )
    assert.equal(s.store.novels()[0].file, '沐浴睡前灵感/chapters')
  } finally {
    injector.destroy()
    s.injector.destroy()
  }
})

test('章节编辑页显示实际文件名，可预览与发布，同章保存冲突时保留输入并提示未保存修改', async () => {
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
    await s.store.saveNovel(folderBook)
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
    assert.equal(page.chapterFile(), '001-第一章-初遇.md')
    page.title.set('第一章 修订')
    await page.save(new Event('submit'))
    assert.equal(page.chapterFile(), '001-第一章-初遇.md')
    assert.equal(page.dirty(), false)
    const loaded = await s.store.loadOriginalNovel(book.slug)
    await s.store.saveNovelChapter(
      book.slug,
      { id: page.editingId(), title: '第一章', markdown: '其他窗口的修改' },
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
