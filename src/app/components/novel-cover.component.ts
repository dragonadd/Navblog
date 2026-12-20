import { Component, computed, effect, input, signal } from '@angular/core'
import { novelCoverPalette, novelFormatLabel } from '../../shared/novels'
import type { NovelFormat } from '../../shared/types'

@Component({
  selector: 'app-novel-cover',
  template: `
    <div
      class="novel-cover-frame relative aspect-[3/4] w-full overflow-hidden rounded-xl shadow-sm select-none"
      [style.background]="palette().bg"
    >
      @if (showExternalImage()) {
        <img
          [src]="cover()"
          [alt]="title()"
          class="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
          loading="lazy"
          referrerpolicy="no-referrer"
          (error)="onImgError()"
        />
      } @else if (size() === 'sm') {
        <div
          class="absolute inset-1 grid place-items-center rounded-lg border border-white/25 px-1 text-center text-[10px] leading-tight font-semibold break-all"
          [style.color]="palette().ink"
        >
          <span class="line-clamp-4">{{ title() }}</span>
        </div>
      } @else {
        <!-- 书脊立体阴影 -->
        <div
          class="pointer-events-none absolute inset-y-0 left-0 w-3 opacity-70"
          [style.background]="
            'linear-gradient(90deg, ' +
            palette().spine +
            ' 0%, rgba(255,255,255,0.14) 55%, transparent 100%)'
          "
        ></div>
        <!-- 装饰内框 -->
        <div
          class="pointer-events-none absolute inset-2.5 rounded-lg border opacity-35"
          [style.border-color]="palette().accent"
        ></div>
        <!-- 排版文字书皮 -->
        <div
          class="relative flex h-full flex-col justify-between p-4 pl-5"
          [style.color]="palette().ink"
        >
          <div class="flex items-center gap-1.5">
            <span
              class="inline-block h-0.5 w-4 rounded-full opacity-75"
              [style.background]="palette().accent"
            ></span>
          </div>
          <div class="my-auto py-2">
            <div
              class="novel-cover-title line-clamp-4 font-bold tracking-wide break-words"
              [class.text-base]="size() === 'md'"
              [class.leading-snug]="size() === 'md'"
              [class.text-xl]="size() === 'lg'"
              [class.md:text-2xl]="size() === 'lg'"
              [class.leading-normal]="size() === 'lg'"
            >
              {{ title() }}
            </div>
            <div
              class="mt-2 h-px w-8 opacity-50"
              [style.background]="palette().accent"
            ></div>
          </div>
          <div
            class="truncate text-[11px] opacity-80"
            [style.color]="palette().accent"
          >
            {{ author() || '佚名' }}
          </div>
        </div>
      }

      @if (format() && showBadge()) {
        <span
          class="novel-format-badge absolute top-2 right-2 rounded-md px-1.5 py-0.5 text-[10px] font-bold tracking-wider uppercase backdrop-blur-sm"
        >
          {{ formatLabel(format()!) }}
        </span>
      }
    </div>
  `,
})
export class NovelCoverComponent {
  readonly formatLabel = novelFormatLabel
  readonly title = input.required<string>()
  readonly author = input<string | undefined>('')
  readonly format = input<NovelFormat | undefined>(undefined)
  readonly cover = input<string | undefined>('')
  readonly seed = input<string>('')
  readonly size = input<'sm' | 'md' | 'lg'>('md')
  readonly showBadge = input<boolean>(true)

  private readonly failed = signal(false)

  readonly palette = computed(() =>
    novelCoverPalette(this.seed() || this.title() || 'novel'),
  )

  readonly showExternalImage = computed(() => {
    const url = (this.cover() || '').trim()
    return !!url && /^https?:\/\//i.test(url) && !this.failed()
  })

  constructor() {
    effect(() => {
      // 外链地址变更时重置错误状态（支持后台编辑时实时预览）
      this.cover()
      this.failed.set(false)
    })
  }

  onImgError() {
    this.failed.set(true)
  }
}
