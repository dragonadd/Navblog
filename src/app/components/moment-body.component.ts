import { Component, computed, input } from '@angular/core'
import { renderMomentMarkdown } from '../../shared/moments'

@Component({
  selector: 'app-moment-body',
  host: { class: 'block min-w-0' },
  template: `
    <div
      class="prose-moment break-words text-sm leading-7"
      [innerHTML]="html()"
    ></div>
  `,
})
export class MomentBodyComponent {
  readonly text = input.required<string>()
  readonly html = computed(() => renderMomentMarkdown(this.text()))
}
