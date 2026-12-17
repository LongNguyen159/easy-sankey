import { CurrencyPipe } from '@angular/common';
import { Component, input, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { EntryType } from '../models';
import { EntrySwipeRowComponent } from '../entry-swipe-row/entry-swipe-row.component';

@Component({
  selector: 'app-mobile-entry-row',
  imports: [CurrencyPipe, MatButtonModule, EntrySwipeRowComponent],
  host: { class: 'app-mobile-list-content' },
  styles: `
    .entry-edit {
      --app-touch-target: var(--app-mobile-list-row-height, 3.5rem);
      --mat-button-text-container-shape: var(--app-mobile-entry-row-radius, var(--app-radius));
      --mat-button-text-label-text-color: CanvasText;
      --mat-button-text-state-layer-color: CanvasText;
      inline-size: 100%;
      block-size: auto;
      min-block-size: var(--app-touch-target);
      padding-block: var(--app-mobile-list-row-padding-block, 0.875rem);
      padding-inline: var(--app-mobile-list-inset, 0.875rem);
      font-size: 0.9375rem;
      font-weight: 400;
      text-align: start;
      position: relative;
      isolation: isolate;
    }

    .entry-edit::before {
      content: '';
      position: absolute;
      inset: 0;
      z-index: -1;
      pointer-events: none;
      border-radius: inherit;
      background-color: light-dark(rgb(0 122 255 / 14%), rgb(10 132 255 / 24%));
      opacity: 0;
      transition: opacity 450ms ease-out;
    }

    .entry-edit.entry-highlighted::before {
      opacity: 1;
      transition-duration: 200ms;
    }

    .entry-line {
      display: flex;
      align-items: center;
      justify-content: space-between;
      inline-size: 100%;
      gap: 0.75rem;
      line-height: 1.4;
    }

    .entry-edit:enabled .entry-name {
      color: CanvasText;
    }

    .entry-name, .entry-amount {
      font-family: var(--app-font-family);
      overflow-wrap: anywhere;
      min-inline-size: 0;
    }

    .entry-amount {
      flex-shrink: 0;
      max-inline-size: 50%;
      color: color-mix(in srgb, CanvasText 65%, Canvas);
      font-weight: 500;
      font-variant-numeric: tabular-nums;
    }
  `,
  template: `
    <app-entry-swipe-row presentation="list" [enabled]="!disabled()" [deleteLabel]="'Delete ' + name()"
        (deleteRequested)="deleteRequested.emit()">
      <button mat-button disableRipple type="button" class="entry-edit" [class.entry-highlighted]="highlighted()" [disabled]="disabled()"
          (click)="editRequested.emit()" (keydown.delete)="deleteRequested.emit()">
        <span class="entry-line">
          <span class="entry-name" data-sensitive-data>{{ name() }}</span>
          <span class="entry-amount" data-sensitive-data>{{ type() === income ? '+' : '−' }}{{ amount() | currency: currency() }}</span>
        </span>
      </button>
    </app-entry-swipe-row>
  `,
})
export class MobileEntryRowComponent {
  protected readonly income = EntryType.Income;
  readonly name = input.required<string>();
  readonly type = input.required<EntryType>();
  readonly amount = input.required<number>();
  readonly currency = input.required<string>();
  readonly disabled = input(false);
  readonly highlighted = input(false);
  readonly editRequested = output<void>();
  readonly deleteRequested = output<void>();
}
