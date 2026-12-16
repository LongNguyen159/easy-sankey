import { ChangeDetectionStrategy, Component, booleanAttribute, input } from '@angular/core';

@Component({
  selector: 'div[appScrollableRow]',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: '<ng-content />',
  host: { '[class.scrollable-row]': 'appScrollableRow()' },
  styles: `
    :host(.scrollable-row) {
      display: flex;
      min-width: 0;
      max-width: 100%;
      justify-content: safe center;
      gap: 0.25rem;
      overflow-x: auto;
      padding-inline: 0.5rem;
      -webkit-user-select: none;
      user-select: none;
    }
  `,
})
export class ScrollableRowComponent {
  readonly appScrollableRow = input(true, { transform: booleanAttribute });
}
