import fs from 'node:fs'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { isChapterDirectory } from '../src/shared/novels'
import {
  parseChapterFiles,
  stringifyOriginalNovelChapter,
} from '../src/shared/original-novels'

/** 构建和迁移共用，禁止跟随书籍目录、章节目录和正文文件的符号链接。 */
export function resolveChapterDirectory(
  root: string,
  file: string,
  create = false,
) {
  if (!isChapterDirectory(file)) throw new Error(`无效的章节目录：${file}`)
  let current = root
  for (const part of file.split('/')) {
    current = path.join(current, part)
    if (create && !fs.existsSync(current)) fs.mkdirSync(current)
    if (!fs.lstatSync(current, { throwIfNoEntry: false })?.isDirectory())
      throw new Error(`原创小说章节目录缺失或无效：${current}`)
  }
  return current
}

export function readMarkdownChapters(root: string, file: string) {
  const dir = resolveChapterDirectory(root, file)
  const files = fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((entry) => /\.md$/i.test(entry.name))
    .map((entry) => {
      if (!entry.isFile())
        throw new Error(`无效的章节文件：${file}/${entry.name}`)
      return {
        name: entry.name,
        content: fs.readFileSync(path.join(dir, entry.name), 'utf8'),
      }
    })
  // 只对可从静态产物还原的文本计算 Git blob ID。手写排版有差异时，后台会读取仓库原文。
  return parseChapterFiles(files).map((chapter) => {
    const content = stringifyOriginalNovelChapter(chapter, chapter.order)
    const sha = createHash('sha1')
      .update(`blob ${Buffer.byteLength(content)}\0`)
      .update(content)
      .digest('hex')
    return { ...chapter, sha }
  })
}
