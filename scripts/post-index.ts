import fs from 'node:fs'
import { PATHS, readPostFiles } from './lib'

const posts = readPostFiles().map(({ meta }) => meta)
const expected = JSON.stringify(posts, null, 2) + '\n'
const current = fs.existsSync(PATHS.postsIndex)
  ? fs.readFileSync(PATHS.postsIndex, 'utf8').replace(/\r\n/g, '\n')
  : ''
if (current !== expected && process.argv.includes('--check')) {
  console.error(
    '文章索引与 Markdown 不一致，请运行 pnpm run sync-index 并检查 data/posts.json。',
  )
  process.exitCode = 1
} else {
  if (current !== expected) fs.writeFileSync(PATHS.postsIndex, expected)
  console.log(
    '索引已同步，共 ' +
      posts.length +
      ' 篇，公开 ' +
      posts.filter((p) => !p.hidden && !p.draft).length +
      ' 篇。',
  )
}
