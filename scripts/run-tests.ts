import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { ROOT } from './lib'

const integration = process.argv.includes('--build')
const files = fs
  .readdirSync(path.join(ROOT, 'scripts'))
  .filter((name) => /^test-.*\.ts$/.test(name) && name !== 'test-output.ts')
  .filter(
    (name) =>
      integration ===
      /(-build|deployment-branch|repository-config|preview)\.ts$/.test(name),
  )
  .map((name) => 'scripts/' + name)
function run(cwd: string, args: string[], env = process.env) {
  const child = spawnSync(process.execPath, args, {
    cwd,
    env,
    windowsHide: true,
    stdio: 'inherit',
  })
  if (child.error) throw child.error
  if (child.status !== 0) process.exitCode = child.status || 1
}
if (!integration) {
  run(ROOT, ['--import', 'tsx', '--test', '--test-concurrency=4', ...files])
} else {
  // 真实构建用例会修改设置、示例文章和 dist。复制到独立临时目录后逐项运行。
  const parent = path.resolve(ROOT, 'tmp')
  fs.mkdirSync(parent, { recursive: true })
  if (fs.lstatSync(parent).isSymbolicLink())
    throw new Error('测试临时目录不能是链接')
  const temp = fs.mkdtempSync(path.join(parent, 'navblog-regression-'))
  // 只为使用相对路径的命令和字体建联接。其他模块由上级项目目录解析。
  const links = ['tsx', '@angular/cli', '@fortawesome/fontawesome-free'].map(
    (name) => path.join('node_modules', name),
  )
  try {
    for (const name of [
      'scripts',
      'src',
      'public',
      'data',
      'angular.json',
      'blog.config.yaml',
      'package.json',
      'pnpm-lock.yaml',
      'tsconfig.app.json',
      'tsconfig.json',
      '.postcssrc.json',
      '.gitignore',
    ])
      fs.cpSync(path.join(ROOT, name), path.join(temp, name), {
        recursive: true,
        filter: (src) => !fs.lstatSync(src).isSymbolicLink(),
      })
    for (const link of links) {
      const target = path.join(temp, link)
      fs.mkdirSync(path.dirname(target), { recursive: true })
      fs.symlinkSync(
        path.join(ROOT, link),
        target,
        process.platform === 'win32' ? 'junction' : 'dir',
      )
    }
    const env = {
      ...process.env,
      GITHUB_REPOSITORY: process.env['GITHUB_REPOSITORY'] || 'example/Navblog',
      GITHUB_REF_NAME: process.env['GITHUB_REF_NAME'] || 'main',
    }
    run(temp, ['--import', 'tsx', 'scripts/prepare.ts'], env)
    if (!process.exitCode)
      run(
        temp,
        ['--import', 'tsx', '--test', '--test-concurrency=1', ...files],
        env,
      )
  } finally {
    if (
      path.dirname(temp) !== parent ||
      !path.basename(temp).startsWith('navblog-regression-')
    )
      throw new Error('临时目录路径异常')
    for (const link of links) {
      const target = path.join(temp, link)
      if (fs.lstatSync(target, { throwIfNoEntry: false })?.isSymbolicLink())
        fs.unlinkSync(target)
    }
    fs.rmSync(temp, { recursive: true, force: true, maxRetries: 4 })
  }
}
