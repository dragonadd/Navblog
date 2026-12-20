import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  chapterDirectory,
  isOriginalNovelFileName,
  parseNovelIndex,
} from '../src/shared/novels'
import {
  chapterFileName,
  normalizeOriginalChapter,
  parseOriginalNovel,
  stringifyOriginalNovelChapter,
} from '../src/shared/original-novels'
import { PATHS } from './lib'
import { readMarkdownChapters, resolveChapterDirectory } from './novel-chapters'

/** 只迁移本地工作树。校验全部章节后切换索引，最后才清理已核对的旧文件。 */
export function migrateNovels(
  root: string,
  indexPath: string,
  write: boolean,
  slug?: string,
) {
  const index = fs.readFileSync(indexPath, 'utf8')
  const entries = parseNovelIndex(index)
  if (slug && !entries.some((entry) => entry.slug === slug))
    throw new Error(`找不到书籍：${slug}`)
  const plans = entries
    .filter(
      (entry) =>
        entry.format === 'original' &&
        isOriginalNovelFileName(entry.file) &&
        (!slug || entry.slug === slug),
    )
    .map((entry) => {
      const old = path.join(root, entry.file)
      if (!fs.lstatSync(old).isFile()) throw new Error(`旧文件无效：${old}`)
      const text = fs.readFileSync(old, 'utf8')
      const source = parseOriginalNovel(text)
      // 不在转换过程中丢弃旧文件里的额外字段或空白。
      assert.deepStrictEqual(
        JSON.parse(text),
        source,
        `${entry.file} 含非标准内容，请先核对原稿`,
      )
      const file = chapterDirectory(entry.slug)
      const files = source.chapters.map((chapter, i) => ({
        name: chapterFileName(i + 1, chapter.title),
        content: stringifyOriginalNovelChapter(chapter, i + 1),
      }))
      if (!files.length) files.push({ name: '.gitkeep', content: '' })
      console.log(`${entry.file} → ${file}/ （${source.chapters.length} 章）`)
      return { slug: entry.slug, old, text, source, file, files }
    })
  if (!plans.length) return 0

  // 保留索引原有顺序和自定义字段，只修改目标书的 file。
  const raw = JSON.parse(index) as { slug: string; file: string }[]
  for (const plan of plans) {
    const item = raw.find((item) => String(item.slug).trim() === plan.slug)
    assert.ok(
      item && String(item.file).trim() === path.basename(plan.old),
      '原书索引不匹配',
    )
    item.file = plan.file
  }
  const next = JSON.stringify(raw, null, 2) + '\n'
  const checked = parseNovelIndex(next)
  for (const plan of plans)
    assert.ok(
      checked.some(
        (item) => item.slug === plan.slug && item.file === plan.file,
      ),
      '章节目录未登记',
    )
  for (const plan of plans) {
    const dir = path.join(root, plan.file)
    if (!fs.existsSync(dir)) continue
    resolveChapterDirectory(root, plan.file)
    for (const name of fs.readdirSync(dir)) {
      const target = path.join(dir, name)
      const planned = plan.files.find((file) => file.name === name)
      if (
        !planned ||
        !fs.lstatSync(target).isFile() ||
        fs.readFileSync(target, 'utf8') !== planned.content
      )
        throw new Error(`目标文件已存在，未覆盖：${target}`)
    }
  }
  if (!write) return plans.length

  for (const plan of plans) {
    const dir = resolveChapterDirectory(root, plan.file, true)
    for (const { name, content } of plan.files) {
      const target = path.join(dir, name)
      if (!fs.existsSync(target))
        fs.writeFileSync(target, content, { flag: 'wx' })
    }
    const chapters = readMarkdownChapters(root, plan.file)
    assert.deepStrictEqual(
      chapters.map(normalizeOriginalChapter),
      plan.source.chapters,
    )
    chapters.forEach((chapter, i) => assert.equal(chapter.order, i + 1))
  }
  for (const { old, text } of plans)
    assert.equal(fs.readFileSync(old, 'utf8'), text, '迁移过程中旧文件已修改')
  assert.equal(
    fs.readFileSync(indexPath, 'utf8'),
    index,
    '迁移过程中书库索引已修改',
  )
  const tmp = `${indexPath}.${process.pid}.tmp`
  fs.writeFileSync(tmp, next, { flag: 'wx' })
  fs.renameSync(tmp, indexPath)
  assert.equal(fs.readFileSync(indexPath, 'utf8'), next, '请核对书库索引')
  for (const { old, text } of plans) {
    assert.equal(fs.readFileSync(old, 'utf8'), text, '旧文件已修改，保留原稿')
    fs.unlinkSync(old)
  }
  return plans.length
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2).filter((arg) => arg !== '--')
  const write = args.includes('--write')
  const slugs = args.filter((arg) => arg !== '--write')
  if (slugs.length > 1 || slugs[0]?.startsWith('-'))
    throw new Error('用法：pnpm run migrate-novels [书籍标识] [--write]')
  const count = migrateNovels(
    PATHS.novelsDir,
    PATHS.novelsIndex,
    write,
    slugs[0],
  )
  console.log(
    write
      ? `已迁移并核对 ${count} 本原创小说。`
      : `预览 ${count} 本，未写入。添加 --write 执行迁移。`,
  )
}
