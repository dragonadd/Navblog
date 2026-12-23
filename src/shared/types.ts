// 博客数据类型（浏览器端与构建脚本共用）
// Based on https://github.com/xjh22222228/nav (GPL-3.0)

export interface PostMeta {
  /** 正文为 Web Crypto 密文；标题、摘要、分类和封面仍公开。 */
  encrypted?: boolean
  hideSidebar?: boolean
  slug: string
  title: string
  /** 发布时间 YYYY-MM-DD 或 YYYY-MM-DD HH:mm */
  date: string
  /** 更新时间 */
  updated?: string
  category?: string
  tags: string[]
  summary?: string
  cover?: string
  draft?: boolean
  /** 不进入公开列表，仍可由站内搜索和直接链接访问。 */
  hidden?: boolean
  /** 置顶 */
  pinned?: boolean
  /** 关闭评论 */
  comments?: boolean
  /** 字数（构建/保存时统计） */
  words?: number
}

export interface Moment {
  id: string
  date: string
  text: string
  updated?: string
}

export interface SocialLink {
  /** Font Awesome class，例如 fab fa-github */
  icon: string
  label: string
  url: string
}

export interface MenuItem {
  name: string
  url: string
  /** 新窗口打开 */
  blank?: boolean
  visible?: boolean
}

export interface MenuLink extends MenuItem {
  children?: MenuItem[]
}

export type SidebarModule =
  | 'profile'
  | 'announcement'
  | 'stats'
  | 'latestPosts'
  | 'moments'
  | 'blogInfo'
  | 'categories'
  | 'tags'
  | 'toc'
export type SidebarSide = 'left' | 'right' | 'hidden'

export interface GiscusConfig {
  enable: boolean
  repo: string
  repoId: string
  category: string
  categoryId: string
  mapping: string
  strict: string
  reactionsEnabled: string
  inputPosition: string
  lang: string
}

export interface BlogSettings {
  appearance?: 'system' | 'light' | 'dark' | 'auto'
  darkStart?: number
  darkEnd?: number
  sidebarReverse?: boolean
  sidebarPositions?: Partial<Record<SidebarModule, SidebarSide>>
  beiAn?: string
  beiAnLink?: string
  beiAnGongan?: string
  rssEnable?: boolean
  rssFullContent?: boolean
  pwaEnable?: boolean
  pwaName?: string
  pwaShortName?: string
  pwaIcon?: string
  pwaIcon192?: string
  pwaIcon512?: string
  pwaIcon192Maskable?: string
  pwaIcon512Maskable?: string
  pwaThemeColor?: string
  pwaBackgroundColor?: string
  coverWidth?: number
  coverDefault?: boolean
  coverHover?: boolean
  showSummary?: boolean
  showListTags?: boolean
  listMode?: 'page' | 'scroll'
  latestPosts?: boolean
  sidebarMoments?: boolean
  profilePath?: string
  sidebarCategories?: boolean
  sidebarTags?: boolean
  sidebarStats?: boolean
  sidebarBlogInfo?: boolean
  /** 运行天数的起始日期 YYYY-MM-DD；留空不推断日期。 */
  blogStartDate?: string
  /** 已核实的公开评论（含回复）手动快照；null 表示未配置。 */
  blogCommentCount?: number | null
  blogCommentCountDate?: string
  articleToc?: boolean
  floatComment?: boolean
  floatDark?: boolean
  articleCover?: boolean
  articleCoverTop?: boolean
  articleMeta?: boolean
  articleShare?: boolean
  articleCopyright?: boolean
  articleAdjacent?: boolean
  articleComment?: boolean
  mobileMenu?: boolean
  menuHome?: boolean
  menuArchive?: boolean
  menuCategories?: boolean
  menuTags?: boolean
  menuMoments?: boolean
  menuNovels?: boolean
  homeOriginal?: boolean
  menuAbout?: boolean
  menuSearch?: boolean
  title: string
  subtitle: string
  description: string
  keywords: string
  author: string
  avatar: string
  favicon: string
  /** 网站起始年份 */
  since: number
  heroEnable: boolean
  heroImage: string
  heroCreditText: string
  heroCreditLink: string
  /** 主题色相 0-360 */
  themeHue: number
  /** 固定色相，隐藏调色盘 */
  themeFixed: boolean
  postsPerPage: number
  /** 列表卡片显示封面 */
  showCover: boolean
  /** 一言 API 地址；留空使用 https://v1.hitokoto.cn，兼容旧版设置。 */
  hitokotoApi?: string
  /** 每日文字设置，兼容仅有 hitokotoApi 的旧配置。 */
  hitokotoEnable?: boolean
  /** 接口文字默认当天不变，refresh 模式仅在当前页面内复用。 */
  hitokotoUpdateMode?: 'daily' | 'refresh'
  hitokotoShowTitle?: boolean
  hitokotoTitle?: string
  hitokotoSources?: string
  hitokotoCustomText?: string
  hitokotoShowFrom?: boolean
  hitokotoMaxLength?: number
  /** 主页公告；缺省不启用。正文支持 Markdown，保留换行。 */
  announcementEnable?: boolean
  announcementTitle?: string
  announcementText?: string
  announcementLink?: string
  announcementClosable?: boolean
  social: SocialLink[]
  /** 额外顶部菜单 */
  menus: MenuLink[]
  license: string
  licenseUrl: string
  giscus: GiscusConfig
  /** 底部自定义 HTML */
  footerHtml: string
  /** 注入到 <head> 的自定义 HTML（统计脚本等） */
  headHtml: string
  /** 专用样式和脚本设置，正式站点重新构建后生效。 */
  customCssEnable?: boolean
  customCss?: string
  customExternalCss?: string[]
  customJsEnable?: boolean
  customExternalJs?: string[]
  /** jsDelivr 等 GitHub CDN 域名 */
  gitHubCDN: string
  /** 保存后请求的部署钩子 URL（如 Vercel/Netlify/Cloudflare Deploy Hook） */
  actionUrl: string
}

export interface BlogConfig {
  gitRepoUrl: string
  branch: string
  imageRepoUrl: string
  siteUrl: string
  baseHref: string
}

export interface TocItem {
  id: string
  text: string
  level: number
}

export interface TaxonomyItem {
  name: string
  count: number
}

export type NovelFileFormat = 'txt' | 'epub' | 'mobi'
export type NovelFormat = NovelFileFormat | 'original'

export interface OriginalNovelChapter {
  volume?: string
  id: string
  title: string
  markdown: string
  publishedAt: string
  updatedAt: string
}

export interface OriginalNovelSource {
  version: 1
  chapters: OriginalNovelChapter[]
}

export interface NovelIndexEntry {
  status?: '连载中' | '已完结' | '暂停更新'
  slug: string
  /** 相对 data/novels/ 的路径。原创使用 <标识>/chapters，兼容旧版 .novel.json。 */
  file: string
  format: NovelFormat
  title: string
  author?: string
  category?: string
  tags: string[]
  description?: string
  /** 可选外链封面 URL（仅允许 http/https） */
  cover?: string
  hidden?: boolean
  addedAt?: string
  updatedAt?: string
}

export interface NovelMeta extends NovelIndexEntry {
  /** EPUB 卷首倒序预览副本数量，用来兼容原始章节链接。 */
  skippedPreviewCount?: number
  chapterIds?: string[]
  latestChapter?: { title: string; index: number; updatedAt: string }
  words: number
  chapterCount: number
  chunkCount: number
}

export interface NovelTocChapter {
  id?: string
  volume?: string
  index: number
  title: string
  words: number
  chunk: string
  offset: number
}

export interface NovelToc {
  meta: NovelMeta
  chapters: NovelTocChapter[]
}

export interface NovelChapterContent {
  id?: string
  volume?: string
  index: number
  title: string
  words: number
  paragraphs: string[]
  /** 原创章节保留 Markdown，导入书籍继续按纯文本段落阅读 */
  markdown?: string
}

export interface NovelChunk {
  chunkIndex: number
  chapters: NovelChapterContent[]
}
