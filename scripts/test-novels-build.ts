// 真实构建回归：验证双通道小说入库、分片打包、无封面泄露、轻量壳页、RSS 隔离与 _redirects 回退
import { TEST_OUTPUT } from './test-output'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import iconv from 'iconv-lite'
import { PATHS, ROOT } from './lib'

const originalIndex = fs.existsSync(PATHS.novelsIndex)
  ? fs.readFileSync(PATHS.novelsIndex, 'utf8')
  : null
const hadDir = fs.existsSync(PATHS.novelsDir)
const existingFiles = hadDir ? new Set(fs.readdirSync(PATHS.novelsDir)) : new Set<string>()

const createdFiles: string[] = []
const log = path.join(TEST_OUTPUT, 'novels-build.log')
fs.mkdirSync(path.dirname(log), { recursive: true })

async function command(script: string, args: string[]) {
  await new Promise<void>((resolve, reject) => {
    const child = spawn(process.execPath, [script, ...args], {
      cwd: ROOT,
      windowsHide: true,
      env: {
        ...process.env,
        GITHUB_REPOSITORY: process.env['GITHUB_REPOSITORY'] || 'dragonadd/Navblog',
        CF_PAGES_BRANCH: process.env['CF_PAGES_BRANCH'] || 'main',
      },
    })
    child.stdout.on('data', (d) => fs.appendFileSync(log, d))
    child.stderr.on('data', (d) => fs.appendFileSync(log, d))
    child.on('error', reject)
    child.on('exit', (code) =>
      code === 0 ? resolve() : reject(new Error(`构建失败，详见 ${log}`)),
    )
  })
}

async function build() {
  await command('node_modules/tsx/dist/cli.mjs', ['scripts/prepare.ts'])
  await command('node_modules/@angular/cli/bin/ng.js', ['build'])
  await command('node_modules/tsx/dist/cli.mjs', ['scripts/postbuild.ts'])
}

function walk(dir: string): string[] {
  if (!fs.existsSync(dir)) return []
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((e) =>
      e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)],
    )
}

try {
  fs.mkdirSync(PATHS.novelsDir, { recursive: true })

  // 1. 通道 A：直接放入 GBK 编码 TXT（不在 data/novels.json 登记）
  const gbkText = [
    '第一章 风雪夜归',
    '这是一段用于构建验收的正文。',
    '第二章 拂晓启程',
    'NOVEL_BODY_SECRET_GBK',
    '朝阳升起在群山之上，照亮漫长归途。',
  ].join('\r\n')
  const gbkFile = '风雪录 - 沧溟.txt'
  fs.writeFileSync(path.join(PATHS.novelsDir, gbkFile), iconv.encode(gbkText, 'gbk'))
  createdFiles.push(gbkFile)

  // 2. 通道 B：在 data/novels.json 覆盖元数据并配置外链封面
  const overrideFile = 'test-override.txt'
  const overrideChapters = Array.from(
    { length: 55 },
    (_, i) => `第${i + 1}章 试炼之路\n这是第${i + 1}章的测试正文内容，用于验证多分片打包与按章加载。`,
  ).join('\n\n')
  fs.writeFileSync(path.join(PATHS.novelsDir, overrideFile), overrideChapters, 'utf8')
  createdFiles.push(overrideFile)

  // 仅使用测试目录里已有的 EPUB，不读写工作区以外的书籍。
  const hasRealEpub = existingFiles.has('最强剑神系统.epub')

  fs.writeFileSync(
    PATHS.novelsIndex,
    JSON.stringify(
      [
        {
          slug: 'custom-override-book',
          file: overrideFile,
          format: 'txt',
          title: '自定义覆盖书名',
          author: '自定义作者',
          category: '玄幻',
          tags: ['测试'],
          description: '由 data/novels.json 覆盖的简介。',
          cover: 'https://cdn.example.com/custom-cover.jpg',
        },
      ],
      null,
      2,
    ) + '\n',
  )

  await build()

  // 验证生成索引
  const generatedNovels = JSON.parse(
    fs.readFileSync(path.join(PATHS.generated, 'novels.json'), 'utf8'),
  ) as any[]
  const gbkMeta = generatedNovels.find((n) => n.file === gbkFile)
  assert.ok(gbkMeta, '通道 A 直传文件应自动入库')
  assert.equal(gbkMeta.title, '风雪录')
  assert.equal(gbkMeta.author, '沧溟')
  assert.equal(gbkMeta.cover, undefined, '通道 A 直传默认无封面')
  assert.equal(gbkMeta.chapterCount, 2)

  const overrideMeta = generatedNovels.find(
    (n) => n.slug === 'custom-override-book',
  )
  assert.ok(overrideMeta)
  assert.equal(overrideMeta.title, '自定义覆盖书名')
  assert.equal(overrideMeta.cover, 'https://cdn.example.com/custom-cover.jpg')
  assert.equal(overrideMeta.chapterCount, 55)
  assert.ok(overrideMeta.chunkCount >= 2, '55 章应拆分为多个 chunk 分片')

  // 验证 dist/browser/content/novels 产物
  const distNovelsContent = path.join(PATHS.dist, 'content', 'novels')
  const contentFiles = walk(distNovelsContent)
  assert.ok(contentFiles.length > 0)
  for (const file of contentFiles) {
    assert.ok(file.endsWith('.json'), `小说产物目录不应出现非 JSON 图片文件：${file}`)
    assert.ok(
      fs.statSync(file).size < 25 * 1024 * 1024,
      `分片文件不能超过 25MB：${file}`,
    )
  }
  const gbkChunk0 = JSON.parse(
    fs.readFileSync(
      path.join(distNovelsContent, gbkMeta.slug, 'chunk-000.json'),
      'utf8',
    ),
  )
  assert.ok(
    gbkChunk0.chapters
      .flatMap((chapter: any) => chapter.paragraphs)
      .some((paragraph: string) => paragraph.includes('NOVEL_BODY_SECRET_GBK')),
    'GBK 编码正文应完整转码为 UTF-8',
  )

  if (hasRealEpub) {
    const epubMeta = generatedNovels.find((n) => n.file === '最强剑神系统.epub')
    assert.ok(epubMeta)
    assert.equal(epubMeta.skippedPreviewCount, 12)
    assert.equal(epubMeta.chapterCount, 1275)
    assert.equal(epubMeta.chapterCount + epubMeta.skippedPreviewCount, 1287)
    const epubDir = path.join(distNovelsContent, epubMeta.slug)
    const epubFiles = fs.readdirSync(epubDir)
    assert.ok(epubFiles.includes('toc.json'))
    const epubToc = JSON.parse(fs.readFileSync(path.join(epubDir, 'toc.json'), 'utf8'))
    assert.match(epubToc.chapters[0].title, /^第一章 /)
    assert.match(epubToc.chapters.at(-1).title, /^第一千二百四十七章 /)
    assert.equal(epubToc.chapters.filter((c: any) => c.title === '第六百七十五章 动身').length, 2)
    assert.ok(epubFiles.length <= 60, `长篇小说分片文件数应控制在几十个以内，实际 ${epubFiles.length}`)
  }

  // 验证轻量壳页不包含正文 & RSS 不包含小说
  const detailHtml = fs.readFileSync(
    path.join(PATHS.dist, 'novels', gbkMeta.slug, 'index.html'),
    'utf8',
  )
  assert.ok(detailHtml.includes('风雪录'))
  assert.ok(
    !detailHtml.includes('NOVEL_BODY_SECRET_GBK'),
    '静态壳页不应预渲染小说正文',
  )
  const rss = fs.readFileSync(path.join(PATHS.dist, 'rss.xml'), 'utf8')
  assert.ok(!rss.includes('NOVEL_BODY_SECRET_GBK'), 'RSS 不应包含小说正文')
  assert.ok(!rss.includes('自定义覆盖书名'), 'RSS 不应包含小说条目')

  // 验证 _redirects 覆盖所有书库与后台书库路由且不覆盖静态分片资源
  const rules = fs
    .readFileSync(path.join(PATHS.dist, '_redirects'), 'utf8')
    .trim()
    .split('\n')
    .filter((l) => l && !l.startsWith('#'))
  const matches = (route: string) =>
    rules.some((line) =>
      new RegExp(
        '^' +
          line
            .split(/\s+/)[0]
            .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
            .replace(/\*/g, '.*') +
          '$',
      ).test(route),
    )

  for (const route of [
    '/novels',
    '/novels/',
    '/novels/custom-override-book',
    '/novels/custom-override-book/read',
    '/novels/custom-override-book/chapter/12',
    '/admin/novels',
    '/admin/novels/',
    '/admin/novels/new',
    '/admin/novels/edit/custom-override-book',
  ]) {
    assert.ok(matches(route), `_redirects 缺少路由回退：${route}`)
  }
  assert.equal(
    matches('/content/novels/custom-override-book/toc.json'),
    false,
    '_redirects 不应拦截小说 JSON 分片资源',
  )

  // 确认没有任何封面图片泄露到仓库
  assert.ok(!fs.existsSync(path.join(ROOT, 'images')))
  for (const f of fs.readdirSync(PATHS.novelsDir)) {
    assert.ok(!/\.(png|jpe?g|webp|gif)$/i.test(f), `data/novels/ 不应存在封面图：${f}`)
  }

  console.log(
    `[novels-build] 双通道入库、GBK/EPUB 分片构建、无封面泄露、轻量壳页、RSS 隔离与 _redirects 验收全部通过（realEpub=${hasRealEpub}）。`,
  )
} finally {
  for (const f of createdFiles) {
    if (!existingFiles.has(f)) {
      fs.rmSync(path.join(PATHS.novelsDir, f), { force: true })
    }
  }
  if (originalIndex === null) fs.rmSync(PATHS.novelsIndex, { force: true })
  else fs.writeFileSync(PATHS.novelsIndex, originalIndex)
  await build()
  console.log('[novels-build] 临时验收小说已清理，正式构建已恢复。')
}
