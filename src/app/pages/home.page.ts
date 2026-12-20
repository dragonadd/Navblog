import { RouterLink } from '@angular/router'
import { NovelService } from '../services/novel.service'
import { Component, computed, effect, inject, input } from '@angular/core'
import { BlogService } from '../services/blog.service'
import { PostListComponent } from '../components/post-list.component'
import { PaginationComponent } from '../components/pagination.component'
import { HitokotoComponent } from '../components/hitokoto.component'
import { ScrollPostListComponent } from '../components/scroll-post-list.component'
import { normalizePostsPerPage } from '../../shared/theme-settings'

@Component({
  selector: 'app-home-page',
  imports: [
    RouterLink,
    PostListComponent,
    PaginationComponent,
    HitokotoComponent,
    ScrollPostListComponent,
  ],
  template: `
    <app-hitokoto />
    @if (current() === 1 && blog.settings().homeOriginal !== false) {
      @if (recent(); as book) {
        <aside
          class="fuwari-card mb-4 flex items-center gap-3 p-4 md:gap-4 md:px-6"
          aria-label="最近创作"
        >
          <div
            class="grid size-11 shrink-0 place-items-center rounded-2xl bg-[var(--fuwari-primary-soft)] text-[var(--fuwari-primary-strong)]"
          >
            <i class="fas fa-feather-pointed text-lg"></i>
          </div>
          <div class="min-w-0 flex-1">
            <p class="fuwari-muted mb-1 text-xs">
              最近创作
              @if (book.status) {
                · {{ book.status }}
              }
              · {{ book.chapterCount }} 章
            </p>
            <a
              class="block truncate font-bold hover:underline"
              [routerLink]="['/novels', book.slug]"
              >{{ book.title }}</a
            >
          </div>
          @if (book.latestChapter; as last) {
            <a
              class="fuwari-btn !max-w-[44%] !px-3"
              [routerLink]="['/novels', book.slug, 'chapter', last.index + 1]"
              ><span class="truncate">{{ last.title }}</span
              ><i class="fas fa-chevron-right text-xs"></i
            ></a>
          }
        </aside>
      }
    }
    @if (blog.settings().listMode === 'scroll') {
      <app-scroll-post-list [posts]="blog.posts()" />
    } @else {
      <app-post-list [posts]="list()" [showCover]="blog.settings().showCover" />
      <app-pagination [current]="current()" [total]="totalPages()" />
    }
  `,
})
export class HomePage {
  private novels = inject(NovelService, { optional: true })
  readonly recent = computed(
    () =>
      this.novels
        ?.novels()
        .filter((b) => b.format === 'original' && b.latestChapter)
        .sort(
          (a, b) =>
            Date.parse(b.latestChapter!.updatedAt) -
            Date.parse(a.latestChapter!.updatedAt),
        )[0],
  )
  readonly blog = inject(BlogService)
  readonly page = input<string>()
  readonly size = computed(() =>
    normalizePostsPerPage(this.blog.settings().postsPerPage),
  )
  readonly totalPages = computed(() =>
    Math.max(1, Math.ceil(this.blog.posts().length / this.size())),
  )
  readonly current = computed(() =>
    Math.min(this.totalPages(), Math.max(1, Number(this.page()) || 1)),
  )
  readonly list = computed(() => {
    const s = this.size()
    return this.blog.posts().slice((this.current() - 1) * s, this.current() * s)
  })
  constructor() {
    effect(() =>
      this.blog.setTitle(
        this.blog.settings().listMode !== 'scroll' && this.current() > 1
          ? `第 ${this.current()} 页`
          : undefined,
      ),
    )
  }
}
