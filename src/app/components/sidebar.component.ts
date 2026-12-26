import { newestFirst } from '../../shared/post-date'
import { Component, computed, inject, input } from '@angular/core'
import { RouterLink } from '@angular/router'
import { BlogService } from '../services/blog.service'
import { TocComponent } from './toc.component'
import { AnnouncementComponent } from './announcement.component'
import { BlogInfoComponent } from './blog-info.component'
import { MomentBodyComponent } from './moment-body.component'
import { SIDEBAR_MODULES, articleTocVisible } from '../../shared/theme-settings'
import type { SidebarModule } from '../../shared/types'
import { formatMomentDate } from '../../shared/moments'

@Component({
  selector: 'app-sidebar',
  imports: [
    RouterLink,
    TocComponent,
    AnnouncementComponent,
    BlogInfoComponent,
    MomentBodyComponent,
  ],
  template: `
    <div class="flex flex-col gap-4">
      @if (has('toc') && articleTocVisible(settings()) && blog.toc().length) {
        <div class="hidden lg:block">
          <div class="fuwari-card p-4">
            <div class="fuwari-section-title mb-3">目录</div>
            <app-toc />
          </div>
        </div>
      }
      @if (has('profile')) {
        <div class="fuwari-card p-4">
          <a
            [routerLink]="settings().profilePath || '/about'"
            class="fuwari-profile-avatar group relative mx-auto block overflow-hidden rounded-full"
          >
            <img
              [src]="blog.url(settings().avatar)"
              [alt]="settings().author"
              class="aspect-square w-full object-cover transition-transform duration-300 group-hover:scale-105"
            />
            <div
              class="absolute inset-0 flex items-center justify-center bg-black/30 opacity-0 transition-opacity group-hover:opacity-100"
            >
              <i class="far fa-id-card text-3xl text-white"></i>
            </div>
          </a>
          <div class="mt-3 text-center">
            <div class="text-lg font-bold">{{ settings().author }}</div>
            <div
              class="mx-auto mt-1 h-1 w-5 rounded bg-[var(--fuwari-primary)]"
            ></div>
            <p class="fuwari-muted mt-2 text-sm">{{ settings().subtitle }}</p>
          </div>
          @if (social().length) {
            <div class="mt-3 flex flex-wrap justify-center gap-2">
              @for (s of social(); track s.url) {
                <a
                  class="fuwari-social-btn"
                  [href]="blog.url(s.url)"
                  [title]="s.label || s.url"
                  [attr.aria-label]="s.label || s.url"
                  target="_blank"
                  rel="noopener"
                >
                  <i [class]="s.icon"></i>
                </a>
              }
            </div>
          }
        </div>
      }
      @if (has('announcement')) {
        <app-announcement />
      }
      @if (has('stats') && settings().sidebarStats !== false) {
        <div class="fuwari-card grid grid-cols-3 gap-2 p-3 text-center">
          <a
            routerLink="/archive"
            class="rounded-xl p-2 hover:bg-[var(--fuwari-primary-soft)]"
            title="包含公开、加密和隐藏文章；排除草稿"
          >
            <div class="text-lg font-bold">
              {{ blog.publishedPosts().length }}
            </div>
            <div class="fuwari-muted text-xs">文章总数</div>
          </a>
          <a
            routerLink="/categories"
            class="rounded-xl p-2 hover:bg-[var(--fuwari-primary-soft)]"
          >
            <div class="text-lg font-bold">{{ blog.categories().length }}</div>
            <div class="fuwari-muted text-xs">分类</div>
          </a>
          <a
            routerLink="/tags"
            class="rounded-xl p-2 hover:bg-[var(--fuwari-primary-soft)]"
          >
            <div class="text-lg font-bold">{{ blog.tags().length }}</div>
            <div class="fuwari-muted text-xs">标签</div>
          </a>
        </div>
      }
      @if (has('latestPosts') && settings().latestPosts) {
        <section class="fuwari-card p-4">
          <h2 class="fuwari-section-title mb-3">最新发布</h2>
          @for (p of latest(); track p.slug) {
            <a
              [routerLink]="['/posts', p.slug]"
              class="fuwari-link block py-1.5 text-sm"
              >{{ p.title }}</a
            >
          }
        </section>
      }
      @if (has('moments') && settings().sidebarMoments !== false) {
        <section class="fuwari-card p-4" aria-label="最新碎碎念">
          <h2 class="fuwari-section-title mb-3">碎碎念</h2>
          @if (latestMoment(); as moment) {
            <app-moment-body
              class="max-h-48 overflow-y-auto"
              [text]="moment.text"
            />
            <time
              class="fuwari-muted mt-2 block text-xs"
              [attr.datetime]="moment.date"
              >{{ momentDate(moment.date) }}</time
            >
          } @else {
            <p class="fuwari-muted text-sm">暂无可显示的碎碎念。</p>
          }
          <a
            routerLink="/moments"
            class="fuwari-link mt-3 inline-flex items-center gap-2 text-sm"
            >查看碎碎念<i
              class="fas fa-arrow-right text-xs"
              aria-hidden="true"
            ></i
          ></a>
        </section>
      }
      @if (has('blogInfo') && settings().sidebarBlogInfo) {
        <app-blog-info />
      }
      @if (
        has('categories') &&
        settings().sidebarCategories !== false &&
        blog.categories().length
      ) {
        <div class="fuwari-card p-4">
          <div class="fuwari-section-title mb-3">分类</div>
          <div class="flex flex-col gap-1">
            @for (c of blog.categories(); track c.name) {
              <a
                [routerLink]="['/categories', c.name]"
                class="flex items-center justify-between rounded-lg px-2.5 py-1.5 text-sm transition-colors hover:bg-[var(--fuwari-primary-soft)] hover:text-[var(--fuwari-primary)]"
              >
                <span
                  ><i class="far fa-folder mr-2 opacity-60"></i
                  >{{ c.name }}</span
                >
                <span class="fuwari-chip !px-2 !py-0 text-xs">{{
                  c.count
                }}</span>
              </a>
            }
          </div>
        </div>
      }

      @if (
        has('tags') && settings().sidebarTags !== false && blog.tags().length
      ) {
        <div class="fuwari-card p-4">
          <div class="fuwari-section-title mb-3">标签</div>
          <div class="flex flex-wrap gap-2">
            @for (t of blog.tags(); track t.name) {
              <a [routerLink]="['/tags', t.name]" class="fuwari-chip"
                >#{{ t.name }}</a
              >
            }
          </div>
        </div>
      }
    </div>
  `,
})
export class SidebarComponent {
  readonly articleTocVisible = articleTocVisible
  readonly blog = inject(BlogService)
  readonly settings = this.blog.settings
  readonly modules = input<readonly SidebarModule[]>(
    SIDEBAR_MODULES.map(({ key }) => key),
  )
  has(key: SidebarModule) {
    return this.modules().includes(key)
  }
  readonly social = computed(() => {
    const social = this.settings().social.filter((s) => {
      const value = s.url?.trim()
      return (
        !!value &&
        /^(?:https?:\/\/|mailto:|tel:|\/|\.\.?\/|[^\s:]*[./][^\s]+$)/i.test(
          value,
        )
      )
    })
    if (this.settings().rssEnable !== false) return social
    const rss = new URL(this.blog.url('rss.xml'))
    return social.filter((s) => {
      try {
        const url = new URL(this.blog.url(s.url), document.baseURI)
        return url.origin !== rss.origin || url.pathname !== rss.pathname
      } catch {
        return true
      }
    })
  })
  readonly latest = computed(() =>
    [...this.blog.posts()]
      .filter((p) => !p.draft && !p.hidden)
      .sort(newestFirst)
      .slice(0, 3),
  )
  readonly momentDate = formatMomentDate
  readonly latestMoment = computed(() => {
    // 演示保存会刷新 settings，触发重新读取本地动态。
    this.settings()
    try {
      return this.blog.getMoments()[0]
    } catch {
      return undefined
    }
  })
}
