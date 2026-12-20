import { SiteSearch } from '../services/site-search.service'
import {
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
} from '@angular/core'
import { FormsModule } from '@angular/forms'
import { Router, RouterLink } from '@angular/router'
import { BlogService } from '../services/blog.service'
import { ScrollPostListComponent } from '../components/scroll-post-list.component'
import { PostListComponent } from '../components/post-list.component'

@Component({
  selector: 'app-search-page',
  imports: [
    RouterLink,
    FormsModule,
    PostListComponent,
    ScrollPostListComponent,
  ],
  template: `
    <div class="fuwari-card mb-4 p-6">
      <div class="fuwari-muted text-xs font-semibold tracking-widest uppercase">
        Search
      </div>
      <h1 class="mt-1 text-3xl font-bold">搜索</h1>
      <form class="mt-4 flex gap-2" (submit)="submit($event)">
        <input
          class="fuwari-input"
          name="kw"
          [ngModel]="kw()"
          (ngModelChange)="kw.set($event)"
          placeholder="搜索文章、小说、章节名或碎碎念"
        />
        <button class="fuwari-btn solid shrink-0" type="submit">
          <i class="fas fa-search"></i>搜索
        </button>
      </form>
      @if (kw().trim()) {
        <div class="mt-3 flex flex-wrap gap-2 text-xs">
          @for (group of groups; track group) {
            <button
              class="fuwari-chip"
              [class.active]="filter() === group"
              (click)="filter.set(group); limit.set(25)"
            >
              {{ group }} {{ count(group) }}
            </button>
          }
        </div>
        @if (search?.notice()) {
          <p class="fuwari-muted mt-2 text-xs">{{ search?.notice() }}</p>
        }
      }
    </div>
    @if (kw().trim()) {
      @if (filtered().length) {
        <section
          class="fuwari-card mb-4 divide-y divide-[var(--fuwari-border)] px-5"
        >
          @for (hit of filtered().slice(0, limit()); track $index) {
            <a
              class="flex items-center gap-3 py-4 hover:text-[var(--fuwari-primary-strong)]"
              [routerLink]="hit.route"
              [fragment]="hit.fragment"
            >
              <span class="fuwari-chip shrink-0 text-xs">{{ hit.kind }}</span>
              <div class="min-w-0">
                <h2 class="line-clamp-2 font-semibold">{{ hit.title }}</h2>
                <p class="fuwari-muted mt-1 text-xs">{{ hit.detail }}</p>
              </div></a
            >
          }
          @if (limit() < filtered().length) {
            <button class="fuwari-btn my-3" (click)="limit.set(limit() + 25)">
              查看更多
            </button>
          }
        </section>
      }
      @if (!count(filter()) && !search?.notice()) {
        <p class="fuwari-muted p-6 text-center">
          没有匹配的内容，试试更短的关键词。
        </p>
      }
      @if ((filter() === '全部' || filter() === '文章') && results().length) {
        @if (blog.settings().listMode === 'scroll') {
          <app-scroll-post-list [posts]="results()" [query]="kw()" />
        } @else {
          <app-post-list
            [posts]="results()"
            [showCover]="blog.settings().showCover"
            [query]="kw()"
          />
        }
      }
    }
  `,
})
export class SearchPage {
  readonly blog = inject(BlogService)
  private router = inject(Router)
  readonly q = input<string>('')
  readonly kw = signal('')
  readonly search = inject(SiteSearch, { optional: true })
  readonly groups = ['全部', '文章', '小说', '章节', '碎碎念']
  readonly filter = signal('全部')
  readonly limit = signal(25)
  readonly hits = computed(() => this.search?.find(this.kw()) || [])
  readonly filtered = computed(() =>
    this.filter() === '全部'
      ? this.hits()
      : this.hits().filter((h) => h.kind === this.filter()),
  )
  count(kind: string) {
    return kind === '全部'
      ? this.results().length + this.hits().length
      : kind === '文章'
        ? this.results().length
        : this.hits().filter((h) => h.kind === kind).length
  }
  readonly results = computed(() => this.blog.searchPosts(this.kw()))
  constructor() {
    this.blog.setTitle('搜索')
    effect(() => this.kw.set(this.q() || ''))
    effect(() => {
      this.limit.set(25)
      this.filter.set('全部')
      if (this.kw().trim()) void this.search?.load()
    })
  }
  submit(e: Event) {
    e.preventDefault()
    this.router.navigate(['/search'], { queryParams: { q: this.kw().trim() } })
  }
}
