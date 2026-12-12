import { Component, CUSTOM_ELEMENTS_SCHEMA, ElementRef, input, OnDestroy, output, viewChild } from '@angular/core';
import { initialize } from '@ionic/core/components';
import { defineCustomElement as defineItem } from '@ionic/core/components/ion-item.js';
import { defineCustomElement as defineItemOption } from '@ionic/core/components/ion-item-option.js';
import { defineCustomElement as defineItemOptions } from '@ionic/core/components/ion-item-options.js';
import { defineCustomElement as defineItemSliding } from '@ionic/core/components/ion-item-sliding.js';

// The standalone custom elements need Ionic's mode resolver for their built-in styles.
initialize({ mode: 'ios' });
defineItemOption();
defineItemOptions();
defineItem();
defineItemSliding();

@Component({
  selector: 'app-entry-swipe-row',
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  host: {
    '(wheel)': 'onWheel($event)',
    '(pointerdown)': 'cancelWheel()',
  },
  styles: `
    ion-item-option {
      --background: var(--mat-sys-error, #ba1a1a);
      --color: var(--mat-sys-on-error, #fff);
      margin: 0.25rem;
      border-radius: 999px;
      overflow: clip;
    }

    ion-item-option::part(native) {
      border-radius: inherit;
    }

    ion-item-option:focus-within {
      outline: 2px solid currentColor;
      outline-offset: -3px;
    }
  `,
  template: `
    <ion-item-sliding #sliding [disabled]="!enabled()">
      <ion-item [lines]="lines()" (mousedown)="protectEditorInput($event)">
        <ng-content />
      </ion-item>
      <ion-item-options side="end" (ionSwipe)="requestDelete()">
        <ion-item-option expandable [attr.aria-label]="deleteLabel()"
            (click)="requestDelete()">Delete</ion-item-option>
      </ion-item-options>
    </ion-item-sliding>
  `,
})
export class EntrySwipeRowComponent implements OnDestroy {
  private readonly sliding = viewChild.required<ElementRef<HTMLIonItemSlidingElement>>('sliding');
  private wheelDistance = 0;
  private wheelEnd?: ReturnType<typeof setTimeout>;
  private destroyed = false;

  readonly enabled = input(true);
  readonly lines = input<'none' | 'inset'>('none');
  readonly deleteLabel = input.required<string>();
  readonly deleteRequested = output<void>();

  close(): void {
    this.cancelWheel();
    void this.sliding().nativeElement.close();
  }

  protected requestDelete(): void {
    if (!this.enabled()) return;
    this.close();
    this.deleteRequested.emit();
  }

  protected protectEditorInput(event: MouseEvent): void {
    if ((event.target as Element).closest('input, textarea, [contenteditable]')) event.stopPropagation();
  }

  protected onWheel(event: WheelEvent): void {
    // Mac trackpads report two-finger swipes as horizontal wheel events.
    if (!this.enabled() || event.ctrlKey || event.shiftKey || event.defaultPrevented ||
        event.deltaMode !== WheelEvent.DOM_DELTA_PIXEL || Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return;

    event.preventDefault();
    this.wheelDistance += event.deltaX;
    clearTimeout(this.wheelEnd);
    this.wheelEnd = setTimeout(() => void this.finishWheel(), 180);
  }

  protected cancelWheel(): void {
    clearTimeout(this.wheelEnd);
    this.wheelDistance = 0;
  }

  private async finishWheel(): Promise<void> {
    const distance = this.wheelDistance;
    this.cancelWheel();
    const row = this.sliding().nativeElement;
    const previouslyOpen = await row.getOpenAmount();
    if (this.destroyed || !this.enabled()) return;

    const total = previouslyOpen + distance;
    if (total >= Math.max(116, row.clientWidth * 0.6)) this.requestDelete();
    else if (total >= 42) await row.open('end');
    else if (previouslyOpen) await row.close();
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.cancelWheel();
  }
}
