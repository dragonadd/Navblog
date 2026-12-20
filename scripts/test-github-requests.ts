import '@angular/compiler'
import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { createEnvironmentInjector, signal } from '@angular/core'
import { GitService } from '../src/app/services/git.service'
import { BlogService } from '../src/app/services/blog.service'
import { LocalDemoService } from '../src/app/services/local-demo.service'
import { AuthService } from '../src/app/services/auth.service'
import { authIdentity, decryptAuth } from '../src/shared/auth'

const originals = new Map(
  ['document', 'localStorage', 'sessionStorage'].map((key) => [
    key,
    Object.getOwnPropertyDescriptor(globalThis, key),
  ]),
)
afterEach(() => {
  for (const [key, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor)
    else Reflect.deleteProperty(globalThis, key)
  }
})
const response = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), { status })
function setup(repo = 'https://github.com/dragonadd/Navblog', branch = 'main') {
  const local = new Map([['token', 'legacy-test-token']]),
    session = new Map<string, string>()
  const storage = (map: Map<string, string>) => ({
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => map.set(key, value),
    removeItem: (key: string) => map.delete(key),
  })
  for (const [key, value] of [
    ['document', { baseURI: 'https://site.example/' }],
    ['localStorage', storage(local)],
    ['sessionStorage', storage(session)],
  ] as const)
    Object.defineProperty(globalThis, key, { configurable: true, value })
  const injector = createEnvironmentInjector(
    [
      GitService,
      AuthService,
      {
        provide: BlogService,
        useValue: {
          config: { gitRepoUrl: repo, branch, imageRepoUrl: '' },
          url: (path: string) => 'https://site.example/' + path,
          settings: signal({ actionUrl: '' }),
        },
      },
      { provide: LocalDemoService, useValue: { active: () => false } },
    ],
    null as any,
  )
  const git = injector.get(GitService)
  git.token.set('old-test-token')
  session.set(git.sessionKey, 'old-test-token')
  return { injector, git, local, session }
}

test('核对站点版本只在构建号相同时确认上线，未提供或无法读取时如实提示', async (t) => {
  const s = setup(),
    sha = 'a'.repeat(40)
  let build = response({ commit: '' })
  const checks: RequestInit[] = []
  t.mock.method(globalThis, 'fetch', async (url, options: RequestInit = {}) => {
    if (String(url) === 'https://site.example/build.json') {
      checks.push(options)
      return build
    }
    assert.equal(
      new URL(String(url)).pathname,
      '/repos/dragonadd/Navblog/contents/data/new.md',
    )
    if (options.method === 'PUT') return response({ commit: { sha } })
    return response({ message: 'Not Found' }, 404)
  })
  try {
    assert.equal(s.git.canCheck, false)
    await s.git.commit(
      [{ path: 'data/new.md', content: '正文', expectedSha: null }],
      'test',
    )
    assert.equal(s.git.canCheck, true)
    assert.match(s.git.publication(), /等待/)
    await s.git.checkPublication()
    assert.match(s.git.publication(), /未提供/)
    build = response({ commit: 'b'.repeat(40) })
    await s.git.checkPublication()
    assert.match(s.git.publication(), /不同/)
    build = response({}, 503)
    await s.git.checkPublication()
    assert.match(s.git.publication(), /无法获取/)
    build = response({ commit: sha })
    await s.git.checkPublication()
    assert.match(s.git.publication(), /已核实/)
    assert.equal(checks.length, 4)
    for (const opts of checks) {
      assert.ok(!new Headers(opts.headers).has('Authorization'))
      assert.equal(opts.cache, 'no-store')
    }
    s.git.logout()
    assert.equal(s.git.canCheck, false)
  } finally {
    s.injector.destroy()
  }
})

test('GitHub 长篇目录可经父目录和 Git tree 读取，截断时停止', async (t) => {
  const s = setup()
  const dir = 'data/novels/long/chapters'
  const items = Array.from({ length: 1001 }, (_, i) => ({
    type: 'blob',
    path: `${i + 1}.md`,
    sha: 'file-' + i,
  }))
  let truncated = false
  t.mock.method(globalThis, 'fetch', async (url) => {
    const path = new URL(String(url)).pathname
    if (path.endsWith('/contents/' + dir)) return response(items.slice(0, 1000))
    if (path.endsWith('/contents/data/novels/long'))
      return response([{ name: 'chapters', type: 'dir', sha: 'chapters-tree' }])
    assert.ok(path.endsWith('/git/trees/chapters-tree'))
    return response({ tree: items, truncated })
  })
  try {
    const result = await s.git.listDir(dir)
    assert.equal(result.length, 1001)
    assert.equal(result[1000].path, dir + '/1001.md')
    truncated = true
    await assert.rejects(s.git.listDir(dir), /目录不完整/)
  } finally {
    s.injector.destroy()
  }
})

test('GitLab 长篇章节目录会读取后续分页', async (t) => {
  const s = setup('https://gitlab.com/example/repo')
  const dir = 'data/novels/long/chapters'
  const pages: number[] = []
  t.mock.method(globalThis, 'fetch', async (url) => {
    const query = new URL(String(url)).searchParams
    assert.equal(query.get('path'), dir)
    const page = Number(query.get('page'))
    pages.push(page)
    return response(
      Array.from({ length: page === 1 ? 100 : 2 }, (_, i) => ({
        type: 'blob',
        name: `${page}-${i}.md`,
      })),
    )
  })
  try {
    const result = await s.git.listDir(dir)
    assert.equal(result.length, 102)
    assert.deepEqual(pages, [1, 2])
    assert.equal(result[101].name, '2-1.md')
  } finally {
    s.injector.destroy()
  }
})

test('配置中的仓库名用于实际请求，Bearer/Accept齐全，新登录不会使用旧缓存Token', async (t) => {
  for (const [repo, expectedPath] of [
    ['https://github.com/dragonadd/Navblog', '/repos/dragonadd/Navblog'],
    [
      'https://github.com/other-owner/another-blog?branch=develop',
      '/repos/other-owner/another-blog',
    ],
  ]) {
    const s = setup(repo),
      paths: string[] = []
    t.mock.method(globalThis, 'fetch', async (url, options) => {
      const path = new URL(String(url)).pathname,
        headers = new Headers(options?.headers)
      paths.push(path)
      assert.equal(headers.get('Authorization'), 'Bearer new-test-token')
      assert.equal(headers.get('Accept'), 'application/vnd.github.v3+json')
      assert.equal(options?.cache, 'no-store')
      if (path === '/user') return response({ login: 'dragonadd' })
      if (path === expectedPath)
        return response({ permissions: { push: true } })
      assert.equal(path, expectedPath + '/contents/data/moments.json')
      return response({ content: 'W10=', sha: 'file-sha' })
    })
    try {
      await s.git.login('new-test-token')
      assert.deepEqual(await s.git.getFile('data/moments.json'), {
        content: '[]',
        sha: 'file-sha',
      })
      assert.equal(s.session.get(s.git.sessionKey), 'new-test-token')
      assert.equal(s.local.size, 0)
      assert.equal(paths.length, 3)
    } finally {
      s.injector.destroy()
    }
  }
})

test('test分支设置密码、部署读取和密码登录使用同一凭证，不写main', async (t) => {
  const s = setup('https://github.com/dragonadd/Navblog', 'test'),
    auth = s.injector.get(AuthService),
    password = 'Test1234'
  const files = new Map([
    ['main', { content: 'unchanged-main-credential', sha: 'main-sha' }],
  ])
  let testFile: { content: string; sha: string } | null = null,
    deployed = ''
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const target = new URL(String(url))
    if (target.hostname === 'site.example')
      return new Response(deployed, {
        headers: { 'Content-Type': 'application/json' },
      })
    if (target.pathname === '/user') return response({ login: 'dragonadd' })
    if (target.pathname === '/repos/dragonadd/Navblog')
      return response({ permissions: { push: true } })
    assert.equal(
      target.pathname,
      '/repos/dragonadd/Navblog/contents/data/auth.json',
    )
    if (options?.method === 'GET') {
      assert.equal(target.searchParams.get('ref'), 'test')
      return testFile
        ? response({
            content: Buffer.from(testFile.content).toString('base64'),
            sha: testFile.sha,
          })
        : response({ message: 'Not Found' }, 404)
    }
    const body = JSON.parse(String(options?.body))
    assert.equal(body.branch, 'test')
    assert.equal(body.sha, testFile?.sha)
    testFile = {
      content: Buffer.from(body.content, 'base64').toString('utf8'),
      sha: 'test-auth-sha',
    }
    files.set(body.branch, testFile)
    return response({})
  })
  try {
    assert.equal(await auth.loadManagement(), 'unset')
    await auth.setPassword(password, password)
    deployed = testFile!.content
    await assert.rejects(
      decryptAuth(
        deployed,
        password,
        authIdentity({ ...s.git.repo, branch: 'main' }),
      ),
    )
    s.git.logout()
    const source = await auth.loadPublic()
    const token = await decryptAuth(source!, password, authIdentity(s.git.repo))
    await s.git.login(token)
    assert.equal(s.git.repo.branch, 'test')
    assert.equal(s.git.isLogin(), true)
    assert.equal(s.session.get(s.git.sessionKey), token)
    assert.equal(files.get('main')?.content, 'unchanged-main-credential')
  } finally {
    s.injector.destroy()
  }
})

test('单文件更新、新建、删除先GET，SHA绑定当前文件，Base64保真且不重复编码', async (t) => {
  const s = setup(),
    methods: string[] = []
  let file: { content: string; sha: string } | null = {
    content: '旧正文',
    sha: 'original-sha',
  }
  let expectedContent = '中文正文 🌹\n$& $$'
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(
      new URL(String(url)).pathname,
      '/repos/dragonadd/Navblog/contents/data/moments.json',
    )
    methods.push(options!.method!)
    if (options?.method === 'GET')
      return file
        ? response({
            content: Buffer.from(file.content).toString('base64'),
            sha: file.sha,
          })
        : response({ message: 'Not Found' }, 404)
    const body = JSON.parse(String(options?.body))
    assert.equal(body.sha, file?.sha)
    assert.equal(body.branch, 'main')
    if (options?.method === 'DELETE') {
      assert.equal(body.content, undefined)
      file = null
    } else {
      assert.equal(
        body.content,
        Buffer.from(expectedContent).toString('base64'),
      )
      file = { content: expectedContent, sha: 'written-sha' }
    }
    return response({})
  })
  try {
    await s.git.commit(
      [
        {
          path: 'data/moments.json',
          content: expectedContent,
          expectedSha: 'original-sha',
        },
      ],
      'update',
    )
    assert.deepEqual(methods.splice(0), ['GET', 'PUT'])
    await s.git.commit(
      [
        {
          path: 'data/moments.json',
          content: null,
          expectedSha: 'written-sha',
        },
      ],
      'delete',
    )
    assert.deepEqual(methods.splice(0), ['GET', 'DELETE'])
    expectedContent = '新文件'
    await s.git.commit(
      [
        {
          path: 'data/moments.json',
          content: expectedContent,
          expectedSha: null,
        },
      ],
      'create',
    )
    assert.deepEqual(methods.splice(0), ['GET', 'PUT'])
    expectedContent = '预编码内容 🌹'
    await s.git.commit(
      [
        {
          path: 'data/moments.json',
          content: Buffer.from(expectedContent).toString('base64'),
          base64: true,
          expectedSha: 'written-sha',
        },
      ],
      'encoded',
    )
    assert.deepEqual(methods.splice(0), ['GET', 'PUT'])
  } finally {
    s.injector.destroy()
  }
})

test('单文件版本冲突在写入前拒绝，不用最新SHA覆盖旧编辑内容', async (t) => {
  const s = setup()
  let writes = 0
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    if (options?.method === 'GET')
      return response({ content: 'W10=', sha: 'other-window-sha' })
    writes++
    return response({})
  })
  try {
    await assert.rejects(
      s.git.commit(
        [
          {
            path: 'data/moments.json',
            content: '旧编辑',
            expectedSha: 'old-sha',
          },
        ],
        'update',
      ),
      /修改|冲突/,
    )
    assert.equal(writes, 0)
    assert.equal(s.git.busy(), false)
  } finally {
    s.injector.destroy()
  }
})

test('Git错误标明请求位置，不包含Token或提交正文', async (t) => {
  const s = setup()
  t.mock.method(globalThis, 'fetch', async () =>
    response(
      { message: 'Resource not accessible by personal access token' },
      403,
    ),
  )
  try {
    await assert.rejects(s.git.getFile('data/moments.json'), (error: any) => {
      assert.equal(error.status, 403)
      assert.match(
        error.message,
        /GET \/repos\/dragonadd\/Navblog\/contents\/data\/moments\.json/,
      )
      assert.ok(!error.message.includes('old-test-token'))
      return true
    })
  } finally {
    s.injector.destroy()
  }
})

test('密码管理通过实际Git请求提交密文，移除携带SHA且不泄漏凭证', async (t) => {
  const s = setup(),
    auth = s.injector.get(AuthService),
    password = 'Test1234'
  let file: { content: string; sha: string } | null = null
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const target = new URL(String(url)),
      headers = new Headers(options?.headers)
    assert.equal(headers.get('Authorization'), 'Bearer old-test-token')
    assert.equal(headers.get('Accept'), 'application/vnd.github.v3+json')
    if (target.pathname === '/user') return response({ login: 'dragonadd' })
    if (target.pathname === '/repos/dragonadd/Navblog')
      return response({ permissions: { push: true } })
    assert.equal(
      target.pathname,
      '/repos/dragonadd/Navblog/contents/data/auth.json',
    )
    if (options?.method === 'GET')
      return file
        ? response({
            content: Buffer.from(file.content).toString('base64'),
            sha: file.sha,
          })
        : response({ message: 'Not Found' }, 404)
    const body = JSON.parse(String(options?.body))
    assert.equal(body.sha, file?.sha)
    if (options?.method === 'DELETE') file = null
    else {
      assert.equal(options?.method, 'PUT')
      const raw = Buffer.from(body.content, 'base64').toString('utf8')
      assert.ok(!raw.includes('old-test-token') && !raw.includes(password))
      assert.equal(
        await decryptAuth(raw, password, authIdentity(s.git.repo)),
        'old-test-token',
      )
      file = { content: raw, sha: 'auth-saved-sha' }
    }
    return response({})
  })
  try {
    assert.equal(await auth.loadManagement(), 'unset')
    await auth.setPassword(password, password)
    assert.equal(await auth.loadManagement(), 'set')
    await auth.removePassword()
    assert.equal(file, null)
  } finally {
    s.injector.destroy()
  }
})
