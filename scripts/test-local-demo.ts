import '@angular/compiler'
import assert from 'node:assert/strict'
import { afterEach, beforeEach, test } from 'node:test'
import { createEnvironmentInjector, type EnvironmentInjector } from '@angular/core'
import { LocalDemoService, isLocalPreview } from '../src/app/services/local-demo.service'
import { GitService, parseRepo } from '../src/app/services/git.service'
import { authIdentity } from '../src/shared/auth'
import config from '../src/generated/config.json'
import { BlogService } from '../src/app/services/blog.service'
import { AdminStore } from '../src/app/admin/admin-store.service'
import { NovelService } from '../src/app/services/novel.service'

const names = ['location', 'document', 'localStorage', 'sessionStorage', 'FileReader'] as const
const originals = new Map(names.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]))
let local: Map<string, string>
let session: Map<string, string>
let injector: EnvironmentInjector | undefined
function setGlobal(name: string, value: unknown) {
  Object.defineProperty(globalThis, name, { configurable: true, value })
}
function storage(map: Map<string, string>) {
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => { map.set(key, value) },
    removeItem: (key: string) => { map.delete(key) },
  }
}
beforeEach(() => {
  local = new Map()
  session = new Map([[`navblog:token:v1:/:${authIdentity(parseRepo(config.gitRepoUrl, config.branch))}`, 'test-existing-token']])
  setGlobal('location', { hostname: 'localhost' })
  setGlobal('document', { baseURI: 'http://localhost:4173/' })
  setGlobal('localStorage', storage(local))
  setGlobal('sessionStorage', storage(session))
})
afterEach(() => {
  injector?.destroy()
  injector = undefined
  for (const name of names) {
    const descriptor = originals.get(name)
    if (descriptor) Object.defineProperty(globalThis, name, descriptor)
    else Reflect.deleteProperty(globalThis, name)
  }
})
function services() {
  injector = createEnvironmentInjector([LocalDemoService, BlogService, GitService, AdminStore], null!)
  return { demo: injector.get(LocalDemoService), blog: injector.get(BlogService), git: injector.get(GitService), store: injector.get(AdminStore) }
}

test('仅允许明确的回环地址', () => {
  for (const host of ['localhost', '127.0.0.1', '::1', '[::1]']) assert.equal(isLocalPreview(host), true)
  for (const host of ['example.com', 'localhost.example.com', '127.0.0.1.example.com', '192.168.1.10', '0.0.0.0']) assert.equal(isLocalPreview(host), false)
})

test('进入、刷新和退出演示，不修改已有 Token；退出后重进保留演示数据', () => {
  const demo = new LocalDemoService()
  demo.enter()
  demo.save([{ path: 'data/about.md', content: '本地关于页' }])
  const reload = new LocalDemoService()
  assert.equal(reload.active(), true)
  assert.equal(reload.read('data/about.md'), '本地关于页')
  reload.exit()
  assert.equal(reload.read('data/about.md'), undefined)
  assert.equal(new LocalDemoService().active(), false)
  reload.enter()
  assert.equal(reload.read('data/about.md'), '本地关于页')
  assert.equal(local.has('token'), false)
})

test('线上域名即便存在演示标记也无法进入或写入演示', () => {
  session.set('navblog:local-demo:v1:/', 'active')
  setGlobal('location', { hostname: 'blog.example.com' })
  const demo = new LocalDemoService()
  assert.equal(demo.available, false)
  assert.equal(demo.active(), false)
  assert.throws(() => demo.enter(), /仅可/)
  assert.throws(() => demo.save([{ path: 'data/about.md', content: 'test' }]), /请先/)
})

test('浏览器保存失败时不产生部分修改，损坏的 JSON 使用默认数据', () => {
  const demo = new LocalDemoService()
  demo.enter()
  demo.save([{ path: 'data/posts.json', content: 'false' }])
  assert.deepEqual(demo.readJson('data/posts.json', []), [])
  setGlobal('localStorage', { setItem: () => { throw new Error('quota') } })
  assert.throws(() => demo.save([{ path: 'data/about.md', content: 'unsaved' }]), /无法保存/)
  assert.equal(demo.read('data/about.md'), undefined)
})

test('演示设置、文章增改删、关于页均写入本地，并同步前台；Git 和部署钩子无请求', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => { throw new Error('Unexpected network') })
  const { demo, blog, git, store } = services()
  const title = blog.settings().title
  demo.enter()
  await store.loadSettings()
  await store.saveSettings({ ...blog.settings(), title: '演示标题', hitokotoApi: 'https://example.com/quote', actionUrl: 'https://example.com/deploy' })
  assert.equal((await store.loadSettings()).title, '演示标题')
  assert.equal(blog.settings().hitokotoApi, 'https://example.com/quote')
  await store.savePost({ slug: 'local-test', title: '本地文章', date: '2026-11-10', tags: [] }, '演示正文')
  assert.equal(blog.findPost('local-test')?.title, '本地文章')
  assert.equal((await store.loadPost('local-test'))?.body.trim(), '演示正文')
  await store.savePost({ slug: 'local-renamed', title: '修改后的文章', date: '2026-11-10', tags: [] }, '修改正文', 'local-test')
  assert.equal(await git.getFile('data/posts/local-test.md'), null)
  assert.match(await blog.getPostSource('local-renamed'), /修改正文/)
  await store.deletePost('local-renamed')
  assert.equal(blog.findPost('local-renamed'), undefined)
  demo.save([{ path: 'data/about.md', content: '原关于页' }])
  await store.loadAbout()
  await store.saveAbout('本地关于')
  assert.equal(await blog.getAboutSource(), '本地关于')
  await git.fetchUser()
  git.triggerDeploy()
  await assert.rejects(git.login('unused-token'), /不会访问/)
  assert.equal(fetch.mock.callCount(), 0)
  assert.equal(local.has('token'), false)
  demo.exit()
  blog.refreshDemo()
  assert.equal(blog.settings().title, title)
})

test('未修改的文章和关于页只读取本地静态资源', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async (url) => {
    assert.match(String(url), /^http:\/\/localhost:4173\/content\//)
    return new Response('---\ntitle: 本地示例\ndate: 2026-11-10\n---\n本地文件正文')
  })
  const { demo, store, blog } = services()
  demo.enter()
  demo.save([{ path: 'data/posts.json', content: JSON.stringify([{ slug: 'local-fixture', title: '本地示例', date: '2026-11-10', tags: [] }]) }])
  blog.refreshDemo()
  assert.equal((await store.loadPost('local-fixture'))?.body.trim(), '本地文件正文')
  assert.match(await store.loadAbout(), /本地文件正文/)
  assert.equal(fetch.mock.callCount(), 2)
})

test('原创小说在演示中无文件创建、发布与修改章节，刷新后可读且没有 Git 或部署请求', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => { throw new Error('Unexpected network') })
  const make = () => {
    injector = createEnvironmentInjector([LocalDemoService, BlogService, GitService, AdminStore, NovelService], null!)
    return { demo: injector.get(LocalDemoService), store: injector.get(AdminStore), novels: injector.get(NovelService) }
  }
  let s = make()
  s.demo.enter()
  const entry = { slug: 'local-original', file: 'local-original.novel.json', format: 'original' as const, title: '本地原创', tags: [] }
  await s.store.saveNovel(entry)
  assert.equal(s.novels.findNovel(entry.slug)?.chapterCount, 0)
  const loaded = await s.store.loadOriginalNovel(entry.slug)
  const first = await s.store.saveNovelChapter(entry.slug, { title: '第一章 初遇', markdown: '**原创正文**' }, loaded.sourceText)
  await s.store.saveNovelChapter(entry.slug, { id: first.chapter.id, title: '第一章 初遇', markdown: '> 修订正文' }, first.sourceText)
  assert.equal((await s.novels.getChapter(entry.slug, 0)).chapter.markdown, '> 修订正文')
  injector!.destroy()
  s = make()
  assert.equal(s.demo.active(), true)
  assert.equal((await s.novels.getChapter(entry.slug, 0)).chapter.markdown, '> 修订正文')
  await s.store.saveNovel({ ...entry, slug: 'renamed-original', title: '改名后的原创' }, { oldSlug: entry.slug, oldFile: entry.file })
  assert.equal(s.novels.findNovel(entry.slug), undefined)
  assert.equal((await s.novels.getChapter('renamed-original', 0)).chapter.markdown, '> 修订正文')
  assert.equal(fetch.mock.callCount(), 0)
})

test('分章演示可新建、导出 Markdown、刷新阅读、改标识和独立删除', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('Unexpected network')
  })
  const make = () => {
    injector = createEnvironmentInjector(
      [LocalDemoService, BlogService, GitService, AdminStore, NovelService],
      null!,
    )
    return {
      demo: injector.get(LocalDemoService),
      store: injector.get(AdminStore),
      novels: injector.get(NovelService),
    }
  }
  const book = {
    slug: 'demo-book',
    title: '演示分章',
    file: 'demo-book/chapters',
    format: 'original' as const,
    tags: [],
  }
  let s = make()
  s.demo.enter()
  s.demo.save([{ path: 'data/novels.json', content: '[]' }])
  await s.store.saveNovel(book)
  const { sourceText, entry } = await s.store.loadOriginalNovel(book.slug)
  assert.ok(entry.fileExists)
  assert.deepEqual((await s.novels.getToc(book.slug)).chapters, [])
  const first = await s.store.saveNovelChapter(
    book.slug,
    { title: '山中', markdown: '**山中有雨**' },
    sourceText,
  )
  await s.store.saveNovelChapter(
    book.slug,
    { ...first.chapter, markdown: '> 雨过天晴' },
    first.sourceText,
  )
  const exported = JSON.parse(s.demo.exportFiles())
  assert.match(
    exported['data/novels/demo-book/chapters/001-山中.md'],
    /\n> 雨过天晴\n/,
  )
  assert.ok(!Object.keys(exported).some((key) => key.endsWith('.novel.json')))
  injector!.destroy()
  s = make()
  assert.equal(
    (await s.novels.getChapter(book.slug, 0)).chapter.markdown,
    '> 雨过天晴',
  )
  await s.store.saveNovel(
    { ...book, slug: 'renamed' },
    { oldSlug: book.slug, oldFile: book.file },
  )
  assert.equal(s.novels.findNovel(book.slug), undefined)
  assert.equal(
    (await s.novels.getChapter('renamed', 0)).chapter.markdown,
    '> 雨过天晴',
  )
  await s.store.deleteNovel('renamed')
  assert.equal(s.novels.findNovel('renamed'), undefined)
  assert.equal(fetch.mock.callCount(), 0)
})

test('迁移后沿用演示中的书名和网址，有本地旧稿时保留它，明确删书不会重新出现', async (t) => {
  const book = {
    slug: 'published',
    title: '原书名',
    file: 'published/chapters',
    format: 'original',
    tags: [],
    words: 2,
    chapterCount: 1,
    chunkCount: 1,
  }
  const localBook = {
    ...book,
    slug: 'renamed',
    file: 'published.novel.json',
    title: '演示书名',
  }
  const index = 'data/novels.json'
  const sourcePath = 'data/novels/' + localBook.file
  const time = '2026-12-20T04:00:00.000Z'
  const chapter = {
    id: 'test',
    title: '标题',
    publishedAt: time,
    updatedAt: time,
    markdown: '演示中的旧稿',
  }
  const fetch = t.mock.method(globalThis, 'fetch', async (url) => {
    assert.equal(
      String(url),
      'http://localhost:4173/content/novels/published/toc.json',
    )
    return new Response(JSON.stringify({ meta: book, chapters: [] }))
  })
  injector = createEnvironmentInjector(
    [LocalDemoService, BlogService, GitService, AdminStore, NovelService],
    null!,
  )
  const demo = injector.get(LocalDemoService)
  const novels = injector.get(NovelService)
  const store = injector.get(AdminStore)
  Object.defineProperty(novels, 'builtNovels', { value: [book] })
  demo.enter()
  const oldIndex = JSON.stringify([localBook])
  demo.save([{ path: index, content: oldIndex }])
  assert.equal(novels.allNovels().length, 1)
  assert.equal(novels.findNovel(localBook.slug)?.file, book.file)
  assert.equal((await store.loadNovels())[0].file, book.file)
  const toc = await novels.getToc(localBook.slug)
  assert.equal(toc.meta.slug, localBook.slug)
  assert.equal(toc.meta.title, localBook.title)
  assert.equal(demo.read(index), oldIndex)

  const oldCopy = JSON.stringify({ version: 1, chapters: [chapter] })
  demo.save([{ path: sourcePath, content: oldCopy }])
  assert.equal(novels.findNovel(localBook.slug)?.file, localBook.file)
  assert.equal(
    (await store.loadOriginalNovel(localBook.slug)).sourceText,
    oldCopy,
  )
  assert.equal(
    (await novels.getChapter(localBook.slug, 0)).chapter.markdown,
    chapter.markdown,
  )
  await store.deleteNovel(localBook.slug)
  assert.deepEqual(novels.allNovels(), [])
  assert.deepEqual(await store.loadNovels(), [])
  assert.equal(fetch.mock.callCount(), 1)
  demo.exit()
  assert.equal(novels.findNovel(book.slug)?.title, book.title)
})

test('旧演示书单补入新书，改稿、改名、刷新和删除都保留本地资料，退出后恢复构建书单', async (t) => {
  const book = {
    slug: 'published',
    title: '已构建的书',
    file: 'published/chapters',
    format: 'original',
    tags: [],
    words: 4,
    chapterCount: 2,
    chunkCount: 1,
  }
  const time = '2026-12-19T04:00:00.000Z'
  const imported = {
    ...book,
    slug: 'imported',
    file: 'imported.epub',
    format: 'epub',
    title: '导入书',
  }
  const chapters = [1, 2].map((order) => ({
    order,
    file: `00${order}-章.md`,
    id: 'ch-' + order,
    title: '第' + order + '章',
    publishedAt: time,
    updatedAt: time,
    markdown: '正文' + order,
  }))
  const fetch = t.mock.method(globalThis, 'fetch', async (url) => {
    assert.equal(
      String(url),
      'http://localhost:4173/content/novels/published/source.json',
    )
    return new Response(JSON.stringify({ version: 1, chapters }))
  })
  const make = () => {
    injector = createEnvironmentInjector(
      [LocalDemoService, BlogService, GitService, AdminStore, NovelService],
      null!,
    )
    const novels = injector.get(NovelService)
    Object.defineProperty(novels, 'builtNovels', { value: [book, imported] })
    return {
      demo: injector.get(LocalDemoService),
      store: injector.get(AdminStore),
      novels,
    }
  }
  let s = make()
  s.demo.enter()
  const index = 'data/novels.json'
  const oldIndex = JSON.stringify([
    { ...imported, title: '本地改名', hidden: true },
  ])
  s.demo.save([{ path: index, content: oldIndex }])
  assert.equal(s.novels.findNovel(book.slug)?.chapterCount, 2)
  assert.equal(s.novels.findNovel(imported.slug)?.title, '本地改名')
  assert.equal(s.novels.novels().length, 1)
  assert.equal((await s.store.loadNovels()).length, 2)
  assert.equal(s.demo.read(index), oldIndex)
  const loaded = await s.store.loadOriginalNovel(book.slug)
  assert.equal(loaded.source.chapters.length, 2)
  await s.store.saveNovelChapter(
    book.slug,
    { ...chapters[1], markdown: '修订的第二章' },
    loaded.sourceText,
  )
  const savedIndex = JSON.parse(s.demo.read(index)!)
  assert.equal(savedIndex.length, 2)
  assert.equal(
    savedIndex.find((b: any) => b.slug === imported.slug).title,
    '本地改名',
  )
  await s.store.saveNovel(
    { ...loaded.entry, slug: 'renamed', title: '本地新书名' },
    { oldSlug: book.slug, oldFile: book.file },
  )
  injector!.destroy()
  s = make()
  assert.equal(s.novels.findNovel(book.slug), undefined)
  assert.equal(s.novels.findNovel('renamed')?.title, '本地新书名')
  assert.equal(
    (await s.novels.getChapter('renamed', 0)).chapter.markdown,
    '正文1',
  )
  assert.equal(
    (await s.novels.getChapter('renamed', 1)).chapter.markdown,
    '修订的第二章',
  )
  assert.equal(
    (await s.store.loadOriginalNovel('renamed')).source.chapters.length,
    2,
  )
  await s.store.deleteNovel('renamed')
  injector!.destroy()
  s = make()
  assert.equal(s.novels.findNovel('renamed'), undefined)
  assert.equal(s.novels.findNovel(book.slug), undefined)
  assert.deepEqual(
    (await s.store.loadNovels()).map((b) => b.title),
    ['本地改名'],
  )
  assert.equal(fetch.mock.callCount(), 1)
  s.demo.exit()
  assert.equal(s.novels.findNovel(book.slug)?.chapterCount, 2)
  assert.equal(s.novels.findNovel(imported.slug)?.title, '导入书')
})

test('碎碎念演示增改删和导出只写浏览器，退出恢复正式动态', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => { throw new Error('Unexpected network') })
  const { demo, blog, store } = services()
  const originalMoments = blog.getMoments()
  demo.enter()
  demo.save([{ path: 'data/moments.json', content: '[]' }])
  assert.deepEqual(await store.loadMoments(), [])
  const item = { id: 'demo-moment', date: '2026-11-10T00:00:00Z', text: '第一行\n第二行' }
  await store.saveMoment(item, false)
  assert.equal(blog.getMoments()[0].text, item.text)
  assert.ok(JSON.parse(demo.exportFiles())['data/moments.json'].includes('第二行'))
  await store.saveMoment({ ...item, text: '修改后' }, true)
  assert.equal(blog.getMoments()[0].text, '修改后')
  await store.deleteMoment(item.id)
  assert.deepEqual(blog.getMoments(), [])
  assert.equal(fetch.mock.callCount(), 0)
  assert.equal(local.has('token'), false)
  demo.exit()
  assert.deepEqual(blog.getMoments(), originalMoments)
})

test('本地演示版本保护拒绝另一个窗口已更新的动态文件', () => {
  const demo = new LocalDemoService()
  demo.enter()
  demo.save([{ path: 'data/moments.json', content: '[]' }])
  const anotherWindow = new LocalDemoService()
  const latest = '[{"id":"remote","date":"2026-11-10T00:00:00Z","text":"新动态"}]'
  anotherWindow.save([{ path: 'data/moments.json', content: latest }])
  assert.throws(() => demo.save([{ path: 'data/moments.json', content: '[]', expectedContent: '[]' }]), /已被其他窗口修改/)
  assert.equal(new LocalDemoService().read('data/moments.json'), latest)
})

test('每日文字保存和刷新后保留两个开关的关闭状态和选定的更新方式', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => { throw new Error('Unexpected network') })
  const { demo, blog, store } = services()
  demo.enter()
  await store.loadSettings()
  await store.saveSettings({ ...blog.settings(), hitokotoEnable: false, hitokotoShowTitle: false, hitokotoUpdateMode: 'refresh' })
  blog.refreshDemo()
  assert.equal(blog.settings().hitokotoEnable, false)
  assert.equal(blog.settings().hitokotoShowTitle, false)
  assert.equal(blog.settings().hitokotoUpdateMode, 'refresh')
  const saved = await store.loadSettings()
  assert.equal(saved.hitokotoEnable, false)
  assert.equal(saved.hitokotoShowTitle, false)
  assert.equal(saved.hitokotoUpdateMode, 'refresh')
  const reloaded = new LocalDemoService().readJson('data/settings.json', blog.settings())
  assert.equal(reloaded.hitokotoEnable, false)
  assert.equal(reloaded.hitokotoShowTitle, false)
  assert.equal(reloaded.hitokotoUpdateMode, 'refresh')
  assert.equal(fetch.mock.callCount(), 0)
})

test('图片在演示中返回 Data URL，不上传到 Git', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => { throw new Error('Unexpected upload') })
  setGlobal('FileReader', class {
    result = 'data:image/png;base64,aGVsbG8='
    onload?: () => void
    readAsDataURL() { this.onload?.() }
  })
  const { demo, git } = services()
  demo.enter()
  assert.equal(await git.uploadImage(new File(['hello'], 'test.png', { type: 'image/png' })), 'data:image/png;base64,aGVsbG8=')
  assert.equal(fetch.mock.callCount(), 0)
})

test('普通 Token 模式仍通过 Git API 读取文件', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.match(String(url), /\/contents\/data\/about.md/)
    assert.equal((options?.headers as Record<string, string>).Authorization, 'Bearer test-existing-token')
    return new Response(JSON.stringify({ content: Buffer.from('远程正文').toString('base64'), sha: 'remote-sha' }))
  })
  const { demo, git } = services()
  assert.equal(demo.active(), false)
  assert.deepEqual(await git.getFile('data/about.md'), { content: '远程正文', sha: 'remote-sha' })
  assert.equal(fetch.mock.callCount(), 1)
})
