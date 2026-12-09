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
    if (!selected?.offsetWidth) {
      group.removeAttribute('data-glass-highlight');
      return;
    }

    group.style.setProperty('--app-glass-highlight-x', `${selected.offsetLeft}px`);
    group.style.setProperty('--app-glass-highlight-y', `${selected.offsetTop}px`);
    group.style.setProperty('--app-glass-highlight-width', `${selected.offsetWidth}px`);
    group.style.setProperty('--app-glass-highlight-height', `${selected.offsetHeight}px`);
    group.setAttribute('data-glass-highlight', '');
  }
}
