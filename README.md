<div align="center">

# 🌸 NavBlog

**可以在线写文章、发碎碎念、连载小说的静态个人博客**

Fuwari 风格主题 · Markdown 写作 · Git 版本管理 · 无需自建应用服务器或数据库

使用 Angular 21、TypeScript 和 Tailwind CSS 4 构建。

[功能](#-功能) · [本地试用](#本地试用) · [部署教程](#-部署教程) · [后台使用](#-后台使用) · [书库与原创小说](#书库与原创小说) · [配置](#-配置说明) · [常见问题](#-常见问题)

</div>

---

## 🖼️ 页面展示

**首页**

![NavBlog 首页：横幅、侧栏与文章列表](./docs/images/homepage.jpg)

**后台文章管理（本地演示模式）**

![NavBlog 后台：文章管理与功能导航](./docs/images/admin.jpg)

## ✨ 这是什么

NavBlog 把文章、原创小说章节和站点设置保存在你的 Git 仓库里。你可以直接编辑 Markdown，也可以在电脑或手机上打开 `/admin` 写作、传图片、管理书库和修改设置。

正式后台通过 GitHub、Gitee 或 GitLab 的 API 提交文件。配置好自动部署后，托管平台会在提交后重新构建网站。访客可以浏览文章、查看碎碎念，或者在 `/novels` 打开书库继续阅读。

```
浏览器 /admin ──(Git API 提交文件)──▶ 你的 Git 仓库 ──(自动构建)──▶ 静态网站
```

### 本地试用

建议使用 Node.js 22.12 及以上的 22.x 版本或 Node.js 24，配合 pnpm 10。在已克隆的仓库根目录运行以下命令。下载 ZIP 的用户请在安装依赖后、启动前按[快速开始](./docs/deploy.md#快速开始)运行 `pnpm run setup` 配置仓库。

```bash
pnpm install
pnpm start
```

打开 [首页](http://localhost:7002/)、[书库](http://localhost:7002/novels) 或 [后台](http://localhost:7002/admin)。在登录页点击 **进入本地演示（无需 Token）** 即可试写。演示修改只保存在当前浏览器，退出演示即可查看项目原有内容。

要检查发布效果，依次运行 `pnpm run build` 和 `pnpm run preview`，再访问[构建预览](http://localhost:4173/)。预览服务只读取 `dist/browser/`，修改原稿后需重新构建。

代码改动后，可按以下顺序在仓库根目录运行检查。`pnpm test` 需要读取上一步的构建产物。

```bash
pnpm run check-index   # 比对文章索引和 Markdown 原稿
pnpm run build         # 生成静态站点
pnpm test              # 运行常规测试
pnpm run test:build    # 在独立副本中反复构建，验证发布流程
```

如果文章索引有差异，请先检查原稿，再用 `pnpm run sync-index` 同步。更多测试说明见[贡献指南](./CONTRIBUTING.md#检查改动)。

## 📦 功能

**前台**

- 首页文章列表（置顶、封面容错、分页或自动加载）、文章页、年月归档、分类、标签、关于页、404
- 站内搜索覆盖文章、公开小说、章名、分卷和碎碎念。文章可按标题、摘要、分类和标签匹配，加密文章只匹配标题。章节目录按需加载，搜索不会下载小说正文
- **书库 `/novels`** 可切换原创与收藏，按最近更新、最近阅读或书名排序，也可以搜索书名、作者、简介或标签。展开筛选可选择分类、格式和阅读状态
- **小说阅读器** 支持继续阅读、目录跳转、键盘左右键翻章，以及背景、字体、字号、行高和正文宽度设置。进度和偏好保存在当前浏览器
- 1200px 吸顶毛玻璃导航与内容面板对齐，首页固定横幅，侧栏和文章随整块面板向上滚动
- 顶部菜单：内置菜单和额外菜单可分别显隐，额外菜单支持二级展开
- **文章密码加密**：浏览器原生 Web Crypto，保存前加密正文，访客输入密码阅读
- **碎碎念 `/moments`**：头像、时间和短文本时间线，保留换行
- Markdown：代码高亮 + 一键复制、目录（TOC，随滚动高亮）、表格、任务列表、图片懒加载
- Giscus 评论（随深色模式自动切换主题）
- 主题色相调色盘（HEX 复制、固定色相）、深浅色（系统／固定／定时切换），访客可恢复站点默认外观
- 侧栏便签公告（支持 Markdown、保留换行、可关闭）、最多三篇最新发布、最新碎碎念；联系翻转卡片用于手机
- 桌面文章正文与可见侧栏独立滚动，目录固定右侧顶部并支持显隐；文章页精简侧栏，全部隐藏时居中保持阅读宽度，单篇可全宽阅读；手机自然单列
- 独立博客信息模块：文章数（含加密和隐藏文章，排除草稿）、运行天数和最后活动；评论总数支持带核实日期的手动快照，未配置时显示明确状态
- 每日文字支持多个来源，可选“今日不变”或“刷新网页即更新”，自定义文字中的日期和时间自动更新
- 自定义 CSS、外部 CSS／JS、ICP备案与公安备案、RSS 开关及全文／摘要模式、PWA 安装参数
- 响应式布局，手机端友好
- **SEO**：构建文章及碎碎念静态 HTML，生成 Open Graph、JSON-LD、`sitemap.xml`、`robots.txt` 和可选 RSS；加密文章只预渲染公开信息和解锁提示

**后台 `/admin`**

- 双模式登录：未设密码时 Token 直登；设置密码后默认密码登录，仍保留 Token 兜底。Token 只存当前标签页 sessionStorage
- 新建 / 编辑 / 删除文章：Markdown 编辑器（工具栏、分屏实时预览、`Ctrl+B/I/K/S` 快捷键）
- 隐藏文章：不进入首页、归档、分类、标签和 RSS，仍可通过站内搜索或直接链接阅读
- 图片上传：粘贴、拖拽或按钮上传，自动存到图片分支并返回 CDN 地址
- 站点设置：标题、头像、横幅、社交链接、菜单、分页、版权协议、Giscus、页脚 HTML……
- 桌面侧栏逐模块选择位置或隐藏，内置菜单、父菜单和子菜单分别控制显隐，支持编辑二级菜单及新窗口选项
- [书库管理](#书库与原创小说)支持用 Markdown 逐章连载原创小说，也可以整本导入 TXT、EPUB 或 MOBI
- 编辑「关于」页
- 加密文章解锁编辑、修改密码和重新加密
- 登录密码独立设置／修改／移除，浏览器加密 Token 后自动提交 `data/auth.json`
- 碎碎念发布／编辑／删除，Git 文件版本核验避免静默覆盖，删除需页内确认
- 文章、站点设置和关于页保存也校验编辑版本；发现其他窗口的修改时保留输入并提示重新读取
- **本地演示无需 Token**，可以试写文章、编辑章节、修改设置和导出已保存的文本文件
- 保存即提交（GitHub 上一次保存只产生一次提交）

## 🌍 部署教程

无论部署到哪里，**第一步都一样**：

1. 点击右上角 **Fork**，把本仓库复制到你自己的账号下（仓库名随意，比如 `blog`）。
2. 默认 `blog.config.yaml` 使用 `gitRepoUrl: auto` 和 `imageRepoUrl: auto`。构建时自动识别当前 Fork，图片使用同一仓库的 `images` 分支；常规 GitHub Fork 不必手动替换原作者地址。需要指定独立仓库时，再填写完整 URL。

仓库地址在构建时由 YAML 生成到 `src/generated/config.json`，再打包给前端。`auto` 使用托管平台的仓库信息或 Git `origin`；没有来源时会停止构建，请运行 `pnpm run setup` 输入地址，或填写完整 URL。下载 ZIP 的用户也可通过初始化向导配置。修改地址后请用 `pnpm run build` 重新构建并部署；直接运行 `ng build` 会跳过配置准备步骤。部署后刷新后台并重新登录，会话按仓库和分支隔离。

然后任选一个平台：

<details open>
<summary><b>方式一：GitHub Pages（推荐，完全免费，无需注册其他平台）</b></summary>

1. 打开你的仓库 → **Settings** → 左侧 **Pages**。
2. **Build and deployment → Source** 选择 **GitHub Actions**。
3. 打开仓库 **Actions** 标签页，如果提示「Workflows aren't being run on this forked repository」，点击 **I understand my workflows, go ahead and enable them**。
4. 在 Actions 里选择 **Deploy to GitHub Pages** → **Run workflow** 手动触发第一次部署（默认工作流之后监听 `main` 分支的提交）。使用其他分支时，按 [部署说明](./docs/deploy.md#1-github-pages) 调整工作流。
5. 等待 1～2 分钟，绿色对勾后访问：
   - 仓库名为 `<用户名>.github.io` → `https://<用户名>.github.io/`
   - 其他仓库名 → `https://<用户名>.github.io/<仓库名>/`

> ✅ 子路径（`/<仓库名>/`）和站点地址会由工作流**自动识别**，`blog.config.yaml` 中的 `baseHref` 保持 `/` 即可。
>
> 自定义域名：Settings → Pages → Custom domain 填写域名，并在域名 DNS 添加 CNAME 指向 `<用户名>.github.io`。

</details>

<details>
<summary><b>方式二：Netlify</b></summary>

1. 登录 [Netlify](https://app.netlify.com/) → **Add new site → Import an existing project** → 选择 GitHub 并授权 → 选中你的仓库。
2. 构建配置会从仓库中的 `netlify.toml` 自动读取（构建命令 `pnpm run build`，发布目录 `dist/browser`），直接点 **Deploy**。
3. 部署完成后可在 **Domain management** 中修改子域名或绑定自定义域名。

</details>

<details>
<summary><b>方式三：Vercel</b></summary>

1. 登录 [Vercel](https://vercel.com/new) → **Import Git Repository** → 选中你的仓库。
2. 配置会从 `vercel.json` 自动读取，Framework Preset 选 **Other** 即可，点 **Deploy**。
3. 在 **Settings → Domains** 中可以绑定自定义域名。

</details>

<details>
<summary><b>方式四：Cloudflare Pages</b></summary>

1. 登录 [Cloudflare Dashboard](https://dash.cloudflare.com/) → **Workers & Pages → Create → Pages → Connect to Git** → 选中你的仓库。
2. 填写构建配置：
   - Framework preset：**None**
   - Build command：`pnpm run build`
   - Build output directory：`dist/browser`
   - 环境变量：`NODE_VERSION` = `22`（使用 22.12 或更新版本）
3. 点击 **Save and Deploy**。单页路由所需的 `_redirects` 会在构建时自动生成。

项目生成的 `_redirects` 覆盖后台和书库路由，包括直接打开的章节链接。`_headers` 为首页、后台和书库页面设置缓存重验证。请完整发布 `dist/browser`，保留这两个文件，避免全站回退规则把 JS、CSS 或章节数据请求改写成 HTML。

</details>

> 💡 使用 Netlify / Vercel / Cloudflare 时，可以删除 `.github/workflows/deploy-gh-pages.yml`，避免 GitHub Actions 重复构建。
>
> 💡 站点地址（用于 sitemap、RSS、canonical）：Netlify / Vercel / Cloudflare / GitHub Pages 均会自动识别；绑定自定义域名后，建议在 `blog.config.yaml` 中填写 `siteUrl`。

更详细的图文说明见 [docs/deploy.md](./docs/deploy.md)。

## ✍️ 后台使用

1. [创建有仓库写权限的 Access Token](./docs/admin.md#创建-access-token)，访问 `https://你的站点/admin` 登录。首次登录后可在 **站点设置 → 登录密码管理** 设置密码，之后支持密码或 Token 登录。
2. 点击 **写文章**，填写标题、分类、标签和封面，在 Markdown 编辑器中写作；支持图片粘贴、拖拽、实时预览及 `Ctrl+S` 保存。
3. 保存后自动提交到仓库，托管平台重新构建完成后刷新前台即可查看。若提示版本冲突，先复制保留输入，再重新读取最新内容。

其他常用入口包括[书库管理](#书库与原创小说) `/admin/novels`、碎碎念 `/admin/moments`、关于页 `/admin/about` 和站点设置 `/admin/settings`。

Token 仅存当前标签页的 `sessionStorage`，退出登录会清除。登录密码建议使用 12 位以上的独有随机密码或更长口令；忘记密码或 Token 失效时，用有效 Token 登录后重设。

详见 [后台操作指南](./docs/admin.md)、[登录密码与凭证说明](./docs/authentication.md) 和 [私有仓库部署](./docs/deploy.md#私有仓库部署)。

### 书库与原创小说

在 **书库管理 → 新建小说** 选择创建方式。

| 创建方式 | 第一次发布 | 后续更新 |
| --- | --- | --- |
| 新建原创小说 | 填写书名和资料后进入「管理章节」，输入章节标题和 Markdown 正文，可切换编辑、分屏和阅读预览 | 追加新章或修改已有章节。改章名时保留原文件名、顺序和首次发布时间 |
| 导入整本小说 | 上传 TXT、EPUB 或 MOBI，后台单文件上限为 25 MB，构建时解析目录和正文 | 修改书籍资料或替换整本文件，不支持逐章编辑 |

**写作和发布分开操作。** 停止输入约 0.7 秒后自动保存本机草稿，也可以按 `Ctrl+S` 或 `⌘S`。从「目录」打开草稿，在「笔记」里记录大纲、人物、世界观和灵感。点击「发布章节」或「发布修改」才会提交到仓库。空书会显示「作者正在创作，暂无章节」。

在目录里拖动章节或使用「…」菜单上移、下移、前插和删除。顶部「…」提供历史恢复、本机回收站和整书导出，支持 Markdown、TXT 和 EPUB。详情见[写作与备份](./docs/admin.md#写作与备份)。

**请单独备份本机资料。** 草稿、笔记、历史版本和回收站只保存在当前浏览器，未加密，也不会随章节发布或同步到其他设备。清除网站数据、换域名或换端口后可能无法找回。可在「…」中下载本机写作备份。

#### 阅读与显示范围

从 `/novels` 选书，在 `/novels/<标识>` 查看目录，或通过 `/novels/<标识>/read` 继续阅读。手机上轻触正文中部可显示或收起阅读工具栏。

阅读进度保存在当前浏览器。原创小说使用稳定的章节 ID 和章内滚动比例恢复位置，旧记录和整本导入的书按章号定位。字体、屏幕大小和正文变化可能影响具体段落。详情页支持从头开始、清除记录。已读完的书追加章节后会重新显示为在读。

在 **站点设置 → 首页** 中可关闭「最近创作」。在 **站点设置 → 菜单** 中关闭「书库菜单」只会移除导航入口。「隐藏书籍」会让该书退出书架、最近阅读、首页创作卡片和站内搜索，仍可通过直链阅读。站点构建产物包含正文和原创书籍的原稿副本，请只放入适合公开的内容。

#### 在仓库改稿

以《沐浴睡前灵感》为例，每章对应一份 Markdown 原稿。

```text
data/
  novels.json                         书籍资料，file 指向「沐浴睡前灵感/chapters」
  novels/沐浴睡前灵感/chapters/
    001-夜簿.md                       第一章的文件头和正文
```

改稿时保留文件头中的 `id` 和 `publishedAt`，更新 `updatedAt`。章节按 `order` 排序。修改后重启 `pnpm start` 或运行 `pnpm run build`，构建脚本会生成阅读目录和分片。

旧版 `.novel.json` 仍可阅读和编辑。如需拆分，先运行 `pnpm run migrate-novels` 预览，确认后运行 `pnpm run migrate-novels --write`。校验通过后脚本会更新索引并删除对应旧文件。请将新章节、索引和旧文件的删除一起提交。参见[章节格式与单本迁移示例](./docs/admin.md#原创小说原稿与迁移)。

#### 演示数据与备份

在本地演示中，用「导出演示数据」复制已保存的原创章节和书籍资料。新上传的 TXT 可临时预览。要完整阅读新导入的 EPUB 或 MOBI，请将原文件放到项目的 `data/novels/` 目录后重新构建。**演示导出只记录整本上传文件的占位信息，请另行保留原文件。**

## ⚙️ 配置说明

### 构建配置与站点数据

**`blog.config.yaml`** —— 构建相关，只能改文件（修改后需要重新构建）：

```yaml
gitRepoUrl: auto                                          # 自动识别当前 Fork，也可填写完整 URL
branch: auto                                              # 跟随所选部署分支，也可指定实际分支
imageRepoUrl: auto                                        # 跟随博客仓库的 images 分支，也可填写独立 URL
siteUrl: https://blog.example.com                           # 站点域名（不含子路径），留空则自动识别
baseHref: /                                                 # 部署子路径，GitHub Pages 会自动识别
```

**`data/settings.json`** —— 站点外观与功能，推荐在后台 **站点设置** 中修改。包括主题及定时深色、横幅、侧栏布局、博客信息、公告、每日文字、社交链接、RSS、PWA、备案、评论、版权和自定义资源。

**`data/moments.json`** 保存碎碎念列表，每条包含稳定 ID、带时区的 ISO 时间和纯文本正文。

**`data/novels.json`** 记录书籍标识、书名、作者、分类、标签、简介及原稿位置。`file` 相对于 `data/novels/` 解析。分章原创小说填写章节目录，整本导入的书籍填写文件名。

整本导入的书籍会在 `tmp/navblog-books/` 缓存解析结果，修改书名、标签或站点设置时可以复用。原文件内容、文件名、解析代码或依赖锁文件改变后会重新解析。缓存中含有正文，请勿发布或提交。需要释放空间时，可以在构建结束后清理该目录，下一次构建会自动重建。

部分 EPUB 会把末尾几章倒序重复放在卷首。连续匹配到至少三个不同章名、且标题和正文段落都与书末逐章一致时，书库会跳过这些卷首副本。章节链接保留原文件序号，因此网址中的数字可能与阅读器显示的章号不同。旧阅读记录会自动定位到对应章节，原文件保持不变。

站点设置字段见[配置指南](./docs/config.md)，小说原稿示例见[后台操作指南](./docs/admin.md#在仓库改稿)。

### 文章格式

文章放在 `data/posts/<slug>.md`，文件名即文章地址 `/posts/<slug>/`：

```markdown
---
title: 文章标题
date: 2026-11-08 12:00
updated: 2026-11-09 08:00   # 可选，更新时间
category: 随笔              # 可选，分类
tags: [博客, 开始]          # 可选，标签
summary: 文章摘要           # 可选，缺省时自动截取正文
cover: https://...jpg       # 可选，封面图
pinned: true                # 可选，置顶
draft: false                # 可选，草稿不会出现在前台
hidden: false               # 可选，true 时不进入列表，仍可搜索和直接访问
comments: true              # 可选，是否开启评论
hideSidebar: true           # 可选，全宽阅读
---

正文……
```

文章只支持 `data/posts/` 顶层 Markdown 文件。日期请使用 `YYYY-MM-DD HH:mm` 格式，月和日均补足两位，确保排序、归档和 RSS 时间正确。

直接增删或编辑文章后，运行 `pnpm run sync-index` 更新 `data/posts.json`，检查差异并将索引与原稿一起提交。`pnpm run check-index` 只检查差异。正式后台用该索引列出文章，也可点击「校验索引」比对仓库原稿，确认后只提交索引。`pnpm start` 和 `pnpm run build` 仍会重建索引。

文章日期可写成 `2026-07-07`、`2026-07-07 17:03` 或带时区的 `2026-07-07T17:03:00+08:00`。构建兼容未补零的旧日期，按原稿日历月份归档。无时区日期在排序、RSS 和静态页面时间戳中按 UTC 解释。无效日期不会再被替换成构建时间。

构建只发布经校验的非草稿文章，草稿正文和自动摘要不会进入站点产物。仓库索引仍保留草稿信息，公开 Git 仓库及历史提交本身不提供草稿保密。

### 隐藏文章

勾选“隐藏文章”或设置 `hidden: true`，文章不会出现在首页、归档、分类、标签、最新文章、RSS 或 sitemap 中，但站内搜索和直接链接仍可访问。隐藏只控制展示范围，不提供保密；草稿则不发布到前台。

### 加密文章

在后台编辑器勾选“文章密码加密”，填写并确认至少 4 个字符的密码。正文用 AES-256-GCM 加密，密码通过 PBKDF2-SHA-256 派生密钥；保存到仓库的是公开元信息和密文，密码不会写入文件。阅读和再次编辑均需解锁。短密码容易被离线猜解，敏感文章建议使用较长口令。

标题、摘要、分类、标签、封面与独立附件仍公开。加密文章只使用手写的公开摘要，留空显示加密提示；搜索、RSS 和静态页面不输出私密正文。不要给明文文章手写 `encrypted: true` 或保存密码字段。已经公开的 Git 明文历史不会因加密而消失。

详见 [文章加密](./docs/post-encryption.md) 和 [碎碎念](./docs/moments.md)。

### 博客信息

在 **站点设置 → 博客信息** 开启模块，并在“侧栏模块位置”选择左侧、右侧或隐藏；位置只控制桌面，模块开关同时控制手机。旧配置缺省关闭，保留原有侧栏布局。

侧栏统计卡片和博客信息模块的文章数均包含公开、加密和隐藏文章，排除草稿；最后活动取公开文章与碎碎念的发布及更新时间。运行天数需填写明确的 `YYYY-MM-DD` 起始日期，按访客本地日历计算，起始当天为 0 天；留空显示“未配置”。

Giscus 未提供全站评论汇总。需要显示评论数时，在后台同时填写已核实的公开评论总数（含回复）和核实日期，前台会标注为手动快照；留空显示“未配置”，新增评论后需自行更新。详见 [博客信息配置](./docs/config.md#博客信息)。

需要访问统计时，可自行通过自定义外部 JS 或高级 `headHtml` 接入，并重新构建。

### 每日文字与安装参数

在后台 **站点设置 → 首页 → 每日一言 / 每日文字 → 更新方式** 选择“今日不变”（默认）或“刷新网页即更新”。前者在同一浏览器中按访客本地日期每天更新一次，后者每次刷新网页都会重新请求文字来源。

自定义文字支持 `{date} {time} {weekday} {month} {day}`。`{time}` 使用访客设备本地时间，格式为 `HH:mm`，在两种模式下都会随分钟变化，不会因此重新请求接口一言。

PWA 提供名称、颜色、Apple touch 图标及 192／512 PNG 安装图标配置，支持部署子路径；安装 PNG 文件放在 `public/`，构建校验尺寸。当前未提供 Service Worker 或离线阅读，浏览器是否显示安装入口取决于其条件。

## 🗂️ 目录结构

```
blog.config.yaml        仓库地址、分支、图片仓库、站点地址、baseHref
data/
  posts/*.md            文章（YAML front matter + Markdown 正文）
  posts.json            正式后台读取的文章索引，随文章提交，构建时重新生成
  novels.json           书籍资料和原稿位置
  novels/               导入的 TXT、EPUB、MOBI 和旧版 .novel.json
    <标识>/chapters/    原创小说，每章一个 Markdown 文件
  settings.json         站点设置（后台「站点设置」编辑的就是它）
  about.md              关于页
  moments.json          碎碎念（ID、ISO 时间、纯文本、可选更新时间）
  auth.json             可选的后台密码密文凭证（设置密码后自动提交）
public/                 静态资源（favicon、默认头像等），原样复制到站点根目录
scripts/                构建、预览、小说解析与迁移、初始化和测试脚本
src/app/                前台页面与组件；src/app/admin 为后台
src/shared/             文章解析、加密、小说分章、动态校验、主题与每日文字等共用模块
src/generated/          构建生成的索引、阅读分片和原稿副本，无需手动维护
docs/                   部署、配置、后台使用与功能说明
```

## ❓ 常见问题

<details>
<summary>后台登录提示「Token 无效」或「无权访问仓库」</summary>

- 检查登录页显示的仓库是否是**你自己的仓库**。默认 `auto` 跟随当前 Fork；填写了显式 URL 时需自行修改并重新部署。
- 检查 Token 是否勾选了对应权限、是否过期；Fine-grained Token 需要在 Repository access 中选中该仓库。

</details>

<details>
<summary>本地演示保存了，但重新构建或换浏览器后没有修改</summary>

演示保存只更新当前浏览器副本。构建读取项目文件，不能自动读取浏览器存储。请用「导出演示数据」核对并同步文本文件，或在正式后台提交。整本导入的小说需保留原文件，详见[书库与原创小说](#书库与原创小说)。

</details>

<details>
<summary>保存文章后前台没有变化</summary>

正式后台提交后，需要等待托管平台重新构建。若后台取得 GitHub 或 GitLab 提交号，可点「核对站点版本」与当前站点的 `build.json` 比较。构建环境没有提供版本号、版本不同或读取失败时，请到托管平台查看构建记录。如果平台没有自动构建，可在站点设置中填写「部署钩子 URL」。

</details>

<details>
<summary>GitHub Pages 页面样式丢失或空白</summary>

确认 Settings → Pages 的 Source 是 **GitHub Actions**（而不是 Deploy from a branch），并检查 Actions 中最近一次运行是否成功。

</details>

<details>
<summary>图片上传后无法显示</summary>

GitHub 图片默认通过 jsDelivr CDN 访问，首次上传后可能需要几十秒生效；国内访问不稳定时，可在站点设置中更换 `GitHub CDN` 域名（如 `gcore.jsdelivr.net`、`fastly.jsdelivr.net`）。私有仓库的图片无法通过 CDN 访问，请使用公开的图片仓库。

</details>

更多问题见 [docs/faq.md](./docs/faq.md)，或在 [Issues](../../issues) 中提问。

保存时若提示版本冲突，请先复制保留当前输入，再重新打开对应编辑页读取最新内容。GitHub/GitLab 可将正文及索引作为一次条件提交；Gitee 使用逐文件 SHA 更新，若中途失败可能部分提交，需要查看仓库并重新读取后处理。

## 🙏 致谢

- [xjh22222228/nav](https://github.com/xjh22222228/nav) —— 「纯静态 + Git API 在线编辑」架构来源，本项目基于它改造（GPL-3.0）
- [saicaca/fuwari](https://github.com/saicaca/fuwari) —— 主题设计参考
- Handsome —— 碎碎念时间线与博客信息侧栏的 UI 结构参考；本项目使用 Angular 重写，未引入 PHP
- [Angular](https://angular.dev/)、[Tailwind CSS](https://tailwindcss.com/)、[marked](https://marked.js.org/)、[highlight.js](https://highlightjs.org/)、[Font Awesome](https://fontawesome.com/)、[Giscus](https://giscus.app/)

## 📄 License

[GPL-3.0](./LICENSE)
