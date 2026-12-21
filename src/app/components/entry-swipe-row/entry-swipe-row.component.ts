import { Component, CUSTOM_ELEMENTS_SCHEMA, ElementRef, inject, input, OnDestroy, output, Renderer2, viewChild } from '@angular/core';
import { CdkDrag } from '@angular/cdk/drag-drop';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import '../../ionic-config';
import { defineCustomElement as defineItem } from '@ionic/core/components/ion-item.js';
import { defineCustomElement as defineItemOption } from '@ionic/core/components/ion-item-option.js';
import { defineCustomElement as defineItemOptions } from '@ionic/core/components/ion-item-options.js';
import { defineCustomElement as defineItemSliding } from '@ionic/core/components/ion-item-sliding.js';

defineItemOption();
defineItemOptions();
defineItem();
defineItemSliding();

@Component({
  selector: 'app-entry-swipe-row',
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  host: {
    '[attr.data-presentation]': 'presentation()',
    '(wheel)': 'onWheel($event)',
    '(pointerdown)': 'onPointerDown($event)',
  },
  styles: `
    :host {
      --app-swipe-row-surface: var(--app-swipe-list-surface, var(--app-page-background, Canvas));
    }

    :host-context(.mat-mdc-dialog-surface) {
      --app-swipe-row-surface: var(--app-swipe-list-surface, transparent);
    }

    :host-context(.mat-mdc-dialog-surface) .item-sliding-active-slide ion-item {
      --app-swipe-row-surface: Canvas;
    }

    ion-item {
      --background: color-mix(
        in srgb,
        var(--app-swipe-row-tint-color, var(--mat-sys-primary, CanvasText)) var(--app-swipe-row-tint, 0%),
        var(--app-swipe-row-surface)
      );
      --color: CanvasText;
    }

    :host([data-presentation='editor']) ion-item::part(native) {
      border-radius: var(--app-editor-entry-row-radius, 0px);
    }

    :host([data-presentation='list']) {
      display: block;
    }

    :host([data-presentation='list']) ion-item {
      --padding-start: 0px;
      --padding-end: 0px;
      --inner-padding-start: 0px;
      --inner-padding-end: 0px;
      border-radius: var(--app-mobile-entry-row-radius, var(--app-radius));
      overflow: clip;
    }

    /* Ionic disables hit testing on the sliding item. Give its exposed face a tap target. */
    ion-item-sliding.item-sliding-active-options-end:not(.item-sliding-closing) > ion-item::after {
      content: '';
      position: absolute;
      inset: 0;
      z-index: 2;
      pointer-events: auto;
    }

    ion-item-options[side='end'] {
      border-bottom-width: 0;
    }

    ion-item-option {
      --background: var(--mat-sys-error, #ba1a1a);
      --color: var(--mat-sys-on-error, #fff);
      margin: 0.25rem;
      border-radius: var(--app-radius-large);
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
      <ion-item lines="none" (mousedown)="protectEditorInput($event)">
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
  private rowPress?: { x: number; y: number };
  private readonly stopListeningForClicks = inject(Renderer2).listen(
    inject(ElementRef<HTMLElement>).nativeElement,
    'click',
    (event: MouseEvent) => this.closeOnRowClick(event),
    { capture: true },
  );

  readonly presentation = input<'list' | 'editor'>('editor');
  readonly enabled = input(true);
  readonly deleteLabel = input.required<string>();
  readonly deleteRequested = output<void>();

  constructor() {
    inject(CdkDrag, { optional: true, skipSelf: true })?.started.pipe(takeUntilDestroyed()).subscribe(() => {
      if (this.presentation() === 'editor') this.close();
    });
  }

  close(): void {
    this.cancelWheel();
    void this.sliding().nativeElement.close();
  }

  protected onPointerDown(event: PointerEvent): void {
    this.cancelWheel();
    this.rowPress = this.isOpenRowTarget(event) ? { x: event.clientX, y: event.clientY } : undefined;
  }

  private isOpenRowTarget(event: MouseEvent): boolean {
    const row = this.sliding().nativeElement;
    return row.classList.contains('item-sliding-active-options-end') &&
      !row.classList.contains('item-sliding-closing') &&
      event.target instanceof Element && !!event.target.closest('ion-item');
  }

  private closeOnRowClick(event: MouseEvent): void {
    const press = this.rowPress;
    this.rowPress = undefined;
    if (!this.isOpenRowTarget(event)) return;

    // A click synthesized at the end of a drag must not dismiss the swipe it just revealed.
    if (event.detail !== 0 && (!press || Math.hypot(event.clientX - press.x, event.clientY - press.y) > 8)) return;
    event.preventDefault();
    event.stopPropagation();
    this.close();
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
    this.stopListeningForClicks();
    this.cancelWheel();
  }
}
