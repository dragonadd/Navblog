# 贡献指南

感谢你愿意为 NavBlog 做贡献！

## 开发环境

- Node.js 22.12 或更新的 22 LTS，或 Node.js 24
- pnpm 10

```bash
pnpm install
pnpm start          # http://localhost:7002
```

修改 `data/` 或 `blog.config.yaml` 后需要重新运行 `pnpm start`（它会先执行 `scripts/prepare.ts` 生成 `src/generated/*.json`）。

## 项目结构

| 路径 | 说明 |
| --- | --- |
| `src/app/pages` | 前台页面（首页、文章、归档、分类标签、搜索、关于、404） |
| `src/app/components` | 前台组件（顶栏、侧边栏、目录、页脚、悬浮按钮、Giscus……） |
| `src/app/admin` | 后台（登录、文章列表、编辑器、站点设置、关于页） |
| `src/app/services/blog.service.ts` | 前台数据（设置、文章索引、分类标签） |
| `src/app/services/git.service.ts` | GitHub / Gitee / GitLab API 封装 |
| `src/shared` | 前后台与构建脚本共用：类型、front matter、Markdown 渲染 |
| `src/styles.css` | Tailwind 4 + Fuwari 主题样式（CSS 变量 `--hue` 控制主题色） |
| `scripts/prepare.ts` | 构建前：生成文章索引、`src/generated/*.json`、`src/index.html` |
| `scripts/postbuild.ts` | 构建后：每篇文章的静态 HTML、sitemap、RSS、404 等 |

## 约定

- Angular standalone 组件 + signals，**zoneless**（不要引入 zone.js）；异步更新非 signal 状态时注意手动 `markForCheck`。
- 样式优先使用 Tailwind 工具类；可复用的主题样式写在 `src/styles.css` 的 `@layer components` 中，类名以 `fuwari-` 开头。
- 颜色使用 CSS 变量（`var(--fuwari-primary)` 等），保证深色模式与调色盘正常工作。
- 前台与构建脚本共用的逻辑放到 `src/shared`，不要依赖浏览器或 Node 专有 API。
- 面向使用者的文档介绍功能和操作；个人验收记录、实施计划和开发日志放在仓库之外。
- 提交 PR 前运行 `pnpm run build` 确认构建通过，并请**不要提交**你自己的文章与设置。

## 提交信息

推荐使用 [Conventional Commits](https://www.conventionalcommits.org/zh-hans/)：`feat: ...`、`fix: ...`、`docs: ...`。

## 检查改动

提交前先运行 `pnpm run check-index`，检查 `data/posts.json` 与原稿是否一致。确认原稿无误后可用 `pnpm run sync-index` 同步索引。随后运行 `pnpm run build` 和 `pnpm test`。常规测试会读取 `src/generated` 和 `dist/browser`，请使用本次构建结果。

调试时也可以按改动范围单独执行测试。

| 范围 | 命令 |
| --- | --- |
| 登录与凭证 | `pnpm exec tsx scripts/test-admin-auth.ts`、`pnpm exec tsx scripts/test-auth-service.ts`、`pnpm exec tsx scripts/test-auth-ui.ts` |
| 文章加密 | `pnpm exec tsx scripts/test-post-crypto.ts` |
| 碎碎念 | `pnpm exec tsx scripts/test-moments.ts`、`pnpm exec tsx scripts/test-moments-git.ts` |
| 导航与侧栏 | `pnpm exec tsx scripts/test-navigation-layout.ts` |
| 外观与站点输出 | `pnpm exec tsx scripts/test-site-options.ts`、`pnpm exec tsx scripts/test-site-output.ts` |
| 小说写作、续读、搜索和导出 | `pnpm exec tsx scripts/test-writing-flow.ts`、`pnpm exec tsx scripts/test-original-novels.ts` |

涉及发布产物、仓库配置或预览服务时，请运行 `pnpm run test:build`。它在 `tmp/` 下创建独立的项目副本，串行运行需要更改示例内容和配置的测试，并在结束后清理副本。直接运行单个 `test-*-build.ts` 脚本会临时改写当前目录中的数据和构建产物，请在独立副本内调试这些脚本。

界面改动还需检查手机和桌面、浅色和深色模式。测试使用模拟凭证，请勿将真实 Token、个人数据或本机开发记录提交到仓库。

## 许可

提交的代码将以 [GPL-3.0](./LICENSE) 协议发布。
