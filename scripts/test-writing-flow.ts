import '@angular/compiler'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createEnvironmentInjector, signal } from '@angular/core'
import { strFromU8, unzipSync } from 'fflate'
import {
  normalizePostDate,
  postDate,
  archiveMonth,
} from '../src/shared/post-date'
import { normalizeMeta, sortPosts } from '../src/shared/frontmatter'
import {
  computeOverallProgress,
  normalizeProgressRecord,
  readingIndex,
  sourceChapterNumber,
} from '../src/shared/novels'
import { NovelService } from '../src/app/services/novel.service'
import { BlogService } from '../src/app/services/blog.service'
import { LocalDemoService } from '../src/app/services/local-demo.service'
import { SiteSearch } from '../src/app/services/site-search.service'
import {
  WritingDesk,
  draftBase,
  emptyDesk,
  keepDraft,
} from '../src/app/admin/writing-desk'
import { exportBook } from '../src/app/admin/novel-export'
import { buildOriginalNovel } from '../src/shared/original-novels'
import { buildAllNovels, mirroredPreviewCount, parseEpubBuffer } from './novels'

const book = {
  slug: 'demo',
  file: 'demo/chapters',
  format: 'original' as const,
  title: '书稿 & 测试',
  tags: [],
}
const date = '2026-12-19T00:00:00.000Z'
const chapter = {
  id: 'c1',
  volume: '第一卷',
  title: '远山',
  markdown: '**第一行**\n\n第二行 & 结尾',
  updatedAt: date,
  publishedAt: date,
}
const original = buildOriginalNovel(book, { version: 1, chapters: [chapter] })

test('只跳过卷首连续倒序、标题和正文完全一致的预览，保留普通同名章节', () => {
  const chapters = ['甲', '乙', '丙', '丁', '戊'].map((title) => ({
    title,
    paragraphs: [title + '正文'],
  }))
  const preview = chapters.slice(-3).reverse()
  assert.equal(mirroredPreviewCount([...preview, ...chapters]), 3)
  assert.equal(mirroredPreviewCount([...chapters, ...chapters]), 0)
  assert.equal(mirroredPreviewCount([preview[0], ...chapters]), 0)
  assert.equal(
    mirroredPreviewCount([
      { ...preview[0], paragraphs: ['不同'] },
      ...preview.slice(1),
      ...chapters,
    ]),
    0,
  )
})

test('去重前的 EPUB 书签和阅读进度能定位相同章节，再次保存后不会重复偏移', () => {
  const book = {
    slug: 'epub',
    title: '长篇',
    tags: [],
    file: 'x.epub',
    format: 'epub' as const,
    skippedPreviewCount: 12,
    chapterCount: 1275,
    chunkCount: 30,
    words: 10000,
  }
  const injector = createEnvironmentInjector(
    [
      NovelService,
      { provide: BlogService, useValue: {} },
      { provide: LocalDemoService, useValue: { active: signal(false) } },
    ],
    null!,
  )
  try {
    const service = injector.get(NovelService)
    Object.defineProperty(service, 'allNovels', { value: signal([book]) })
    for (let i = 0; i < 1287; i++) {
      const expected = i < 12 ? 1274 - i : i - 12
      assert.equal(readingIndex(book, i), expected)
      assert.equal(sourceChapterNumber(book, expected), expected + 13)
      const record = normalizeProgressRecord({
        slug: book.slug,
        chapterIndex: i,
        scrollRatio: 0.56,
      })!
      service.progressMap.set({ epub: record })
      assert.equal(service.getProgress('epub')?.chapterIndex, expected)
      assert.equal(service.getProgress('epub')?.scrollRatio, 0.56)
    }
    service.saveProgress('epub', 1, '第二章', 0.6, 1275)
    service.progressMap.set({
      epub: normalizeProgressRecord(service.progressMap()['epub'])!,
    })
    assert.equal(service.getProgress('epub')?.chapterIndex, 1)
    assert.equal(computeOverallProgress(1, 1275, 0), 0.08)
  } finally {
    injector.destroy()
  }
})

test('原稿日期未变也能识别手工修订，单纯移动顺序不产生草稿冲突', () => {
  const base = draftBase(chapter)
  const moved = { ...chapter, order: 2, file: 'one.md' }
  assert.equal(base, draftBase(moved))
  for (const field of [
    'markdown',
    'title',
    'volume',
    'publishedAt',
    'updatedAt',
  ]) {
    assert.notEqual(base, draftBase({ ...chapter, [field]: '修改' }))
  }
})

test('整本导入复用缓存，更新资料即时生效，缓存损坏或原文件有改动会重建', async () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'navblog-cache-'))
  try {
    const index = path.join(temp, 'novels.json'),
      cache = path.join(temp, 'cache'),
      file = 'book.txt'
    const build = async () => (await buildAllNovels(temp, index, cache))[0]
    fs.writeFileSync(path.join(temp, file), '第一章 远山\n这是一段原文。')
    const first = await build()
    const cached = path.join(cache, fs.readdirSync(cache)[0])
    fs.utimesSync(cached, 100, 100)
    const stamp = fs.statSync(cached).mtimeMs
    fs.writeFileSync(
      index,
      JSON.stringify([
        {
          slug: 'book',
          file,
          title: '修改后的书名',
          tags: ['新标签'],
          format: 'txt',
        },
      ]),
    )
    const next = await build()
    assert.equal(next.meta.title, '修改后的书名')
    assert.deepEqual(next.meta.tags, ['新标签'])
    assert.deepEqual(next.chunks, first.chunks)
    assert.equal(fs.statSync(cached).mtimeMs, stamp)
    fs.writeFileSync(cached, '{')
    assert.deepEqual((await build()).chunks, first.chunks)
    assert.ok(JSON.parse(fs.readFileSync(cached, 'utf8')).chunks.length)
    fs.appendFileSync(path.join(temp, file), '\n新内容。')
    assert.match(JSON.stringify((await build()).chunks), /新内容/)
    assert.equal(fs.readdirSync(cache).length, 2)
  } finally {
    fs.rmSync(temp, { recursive: true, force: true })
  }
})

test('补零、跨月排序、闰年、日期与 ISO 时间偏移在各时区结果一致', () => {
  assert.equal(normalizePostDate('2026-7-07 17:03'), '2026-07-07 17:03')
  assert.equal(archiveMonth('2026-7-7'), '2026-07')
  assert.equal(
    postDate('2026-7-07 17:03')?.toISOString(),
    '2026-07-07T17:03:00.000Z',
  )
  assert.equal(
    postDate('2024-02-29T01:02:03.000+0800')?.toISOString(),
    '2024-02-28T17:02:03.000Z',
  )
  for (const bad of [
    '',
    '2026-02-29',
    '2026-04-31',
    '2026-02-28 24:00',
    '2026-1-2 01:60',
    'bad',
  ])
    assert.equal(postDate(bad), undefined)
  const posts = ['2026-7-07', '2026-11-07', '2026-7-8', '2025-1-1'].map(
    (date, i) => normalizeMeta({ date, pinned: i === 3 }, String(i)),
  )
  assert.deepEqual(
    sortPosts(posts).map((p) => p.slug),
    ['3', '1', '2', '0'],
  )
})

test('本机写作资料按仓库、分支、书籍和模式隔离，保留历史并拒绝旧窗口覆盖', () => {
  const map = new Map<string, string>()
  const storage = {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, s: string) => map.set(key, s),
  } as Storage
  const desk = (scope = ['repo', 'main', 'demo', 'a']) =>
    new WritingDesk(scope, storage)
  const a = desk(),
    b = desk()
  const source = a.read()
  b.read()
  const draft = { key: 'a', saved: 10, title: '标题', markdown: '草稿' }
  const one = a.write(keepDraft(source, draft, false))
  const two = a.write(
    keepDraft(one, { ...draft, saved: 20, markdown: '修订' }, true),
  )
  assert.equal(two.history[0].markdown, '草稿')
  assert.equal(desk().read().drafts[0].markdown, '修订')
  for (const scope of [
    ['repo', 'main', 'repo', 'a'],
    ['repo', 'test', 'demo', 'a'],
    ['repo', 'main', 'demo', 'b'],
    ['repo2', 'main', 'demo', 'a'],
  ])
    assert.deepEqual(desk(scope).read(), emptyDesk())
  assert.throws(() => b.write(source), /其他窗口/)
  assert.equal(desk().read().drafts.length, 1)
})

test('整书导出保留章节顺序、分卷与中文，EPUB 可由项目解析器重新打开', async () => {
  const chapters = [
    chapter,
    { ...chapter, id: 'c2', title: '归去', markdown: '末章正文' },
  ]
  const md = await exportBook(book, chapters, 'md').text()
  assert.ok(md.includes('**第一行**'))
  assert.ok(md.indexOf('远山') < md.indexOf('归去'))
  const txt = await exportBook(book, chapters, 'txt').text()
  assert.match(txt, /第一卷 · 远山/)
  assert.ok(!txt.includes('**'))
  const zip = Buffer.from(
    await exportBook(book, chapters, 'epub').arrayBuffer(),
  )
  assert.equal(zip.readUInt16LE(8), 0)
  const entries = unzipSync(zip)
  assert.equal(Object.keys(entries)[0], 'mimetype')
  assert.match(strFromU8(entries['book.opf']), /书稿 &amp; 测试/)
  const result = await parseEpubBuffer(zip, 'work.epub')
  assert.equal(result.chapters.length, 2)
  assert.ok(result.chapters[1].paragraphs.join('').includes('末章正文'))
})

test('原创续读按稳定 ID 跟随重排和书籍改名，追加后取消已读完，隐藏记录不进入最近阅读', () => {
  const demo = { active: signal(false) }
  const injector = createEnvironmentInjector(
    [
      NovelService,
      { provide: BlogService, useValue: {} },
      { provide: LocalDemoService, useValue: demo },
    ],
    null!,
  )
  try {
    const service = injector.get(NovelService)
    const current = signal([original.meta])
    Object.defineProperty(service, 'allNovels', { value: current })
    service.saveProgress(book.slug, 0, chapter.title, 0.95, 1, chapter.id)
    assert.equal(service.getReadingStatus(book.slug), 'finished')
    const moved = {
      ...original.meta,
      chapterCount: 3,
      chapterIds: ['c0', 'c1', 'c2'],
      slug: 'changed',
    }
    current.set([moved])
    assert.equal(service.addedChapters(moved.slug), 2)
    assert.equal(service.getReadingStatus(moved.slug), 'reading')
    assert.equal(service.getProgress(moved.slug)?.chapterIndex, 1)
    assert.equal(service.getProgress(moved.slug)?.scrollRatio, 0.95)
    assert.equal(service.recentNovels()[0].percent, 65)
    current.set([{ ...moved, hidden: true }])
    assert.deepEqual(service.recentNovels(), [])
    current.set([{ ...moved, chapterCount: 2, chapterIds: ['c0', 'c2'] }])
    assert.equal(service.getProgress(moved.slug)?.scrollRatio, 0)
    service.clearProgress(moved.slug)
    assert.deepEqual(service.progressMap(), {})
    const legacy = normalizeProgressRecord({
      slug: 'changed',
      chapterIndex: 1,
      scrollRatio: 0.4,
    })!
    service.progressMap.set({ changed: legacy })
    assert.equal(service.getProgress('changed')?.scrollRatio, 0.4)
  } finally {
    injector.destroy()
  }
})

test('站内搜索按需请求目录，过滤隐藏书名与章节，碎碎念指向锚点', async () => {
  const requests: string[] = []
  const blog = {
    fetchText: async (path: string) => {
      requests.push(path)
      return JSON.stringify([
        { file: book.file, titles: ['第一卷 · 远山'] },
        { file: 'other', titles: ['隐藏章节'] },
      ])
    },
    getMoments: () => [{ id: 'one', text: '随手一记', date }],
  }
  const injector = createEnvironmentInjector(
    [
      SiteSearch,
      { provide: BlogService, useValue: blog },
      {
        provide: LocalDemoService,
        useValue: { version: signal(0), active: signal(false) },
      },
      { provide: NovelService, useValue: { novels: signal([original.meta]) } },
    ],
    null!,
  )
  try {
    const search = injector.get(SiteSearch)
    assert.equal(requests.length, 0)
    assert.equal(search.find('随手')[0].fragment, 'moment-one')
    await search.load()
    await search.load()
    assert.deepEqual(search.find('书稿 远山')[0].route, [
      '/novels',
      'demo',
      'chapter',
      1,
    ])
    assert.deepEqual(search.find('隐藏章节'), [])
    assert.deepEqual(search.find('第一行'), [])
    assert.deepEqual(requests, ['content/novels/search.json'])
  } finally {
    injector.destroy()
  }
})
