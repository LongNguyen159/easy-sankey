import { afterNextRender, DestroyRef, Directive, ElementRef, inject } from '@angular/core';

@Directive({
  selector: 'mat-button-toggle-group[appGlassSwitchBar]',
  host: { class: 'app-glass-switch-bar' },
})
export class GlassSwitchBarDirective {
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    afterNextRender(() => {
      const resize = new ResizeObserver(() => this.updateHighlight());
      // Material updates the checked class for keyboard, pointer, and programmatic selection.
      const selection = new MutationObserver(() => this.updateHighlight());
      resize.observe(this.element);
      selection.observe(this.element, { attributes: true, attributeFilter: ['class'], childList: true, subtree: true });
      this.destroyRef.onDestroy(() => {
        resize.disconnect();
        selection.disconnect();
      });
      this.updateHighlight();
    });
  }

  private updateHighlight(): void {
    const group = this.element;
    const selected = group.querySelector<HTMLElement>(':scope > mat-button-toggle.mat-button-toggle-checked');
    const selectedBounds = selected?.getBoundingClientRect();
    if (!selectedBounds?.width) {
      group.removeAttribute('data-glass-highlight');
      return;
    }

    const groupBounds = group.getBoundingClientRect();
    group.style.setProperty('--app-glass-highlight-x', `${selectedBounds.left - groupBounds.left - group.clientLeft}px`);
    group.style.setProperty('--app-glass-highlight-y', `${selectedBounds.top - groupBounds.top - group.clientTop}px`);
    group.style.setProperty('--app-glass-highlight-width', `${selectedBounds.width}px`);
    group.style.setProperty('--app-glass-highlight-height', `${selectedBounds.height}px`);
    group.setAttribute('data-glass-highlight', '');
  }
}
