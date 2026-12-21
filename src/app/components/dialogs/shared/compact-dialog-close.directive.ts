import {
  afterRenderEffect, Component, Directive, ElementRef, inject, output, Renderer2, ViewContainerRef,
} from '@angular/core';
import { MatIconButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { MobileLayoutService } from '../../../services/mobile-layout.service';

@Component({
  selector: 'app-floating-dialog-close',
  imports: [MatIconButton, MatIcon],
  host: { class: 'app-floating-dialog-close' },
  template: `
    <button mat-icon-button type="button" class="app-glass" aria-label="Close dialog"
      (click)="dismissed.emit()">
      <mat-icon fontSet="material-symbols-outlined">close</mat-icon>
    </button>
  `,
})
class FloatingDialogCloseComponent {
  readonly dismissed = output<void>();
}

@Directive({ selector: 'button[appCompactDialogClose]' })
export class CompactDialogCloseDirective {
  private readonly button = inject<ElementRef<HTMLButtonElement>>(ElementRef).nativeElement;
  private readonly renderer = inject(Renderer2);
  private readonly layout = inject(MobileLayoutService);
  private readonly view = inject(ViewContainerRef);

  constructor() {
    afterRenderEffect({
      mixedReadWrite: (onCleanup) => {
        if (!this.layout.active()) return;

        const container = this.button.closest('mat-dialog-container');
        if (!container || container.closest('.app-touch-sheet')) return;

        const close = this.view.createComponent(FloatingDialogCloseComponent);
        close.instance.dismissed.subscribe(() => this.button.click());
        close.changeDetectorRef.detectChanges();

        const host: HTMLElement = close.location.nativeElement;
        const floatingButton = host.querySelector('button')!;
        if (this.button.hasAttribute('cdkFocusInitial')) {
          this.renderer.setAttribute(floatingButton, 'cdkFocusInitial', '');
        }
        // Keep the floating control within the focus trap and use the original dismissal result.
        this.renderer.appendChild(container, host);
        this.renderer.addClass(this.button, 'app-compact-dialog-dismiss-source');

        onCleanup(() => {
          this.renderer.removeClass(this.button, 'app-compact-dialog-dismiss-source');
          close.destroy();
        });
      },
    });
  }
}
