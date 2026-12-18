import { afterNextRender, DestroyRef, Directive, ElementRef, inject, input } from '@angular/core';

@Directive({
  selector: '[appGlassSwitchBar]',
  host: { class: 'app-glass-switch-bar' },
})
export class GlassSwitchBarDirective {
  readonly appGlassSwitchBar = input('');

  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    afterNextRender(() => {
      const resize = new ResizeObserver(() => this.updateHighlight());
      // Measure again when the toggle group or router changes the active item.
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
    const activeItemSelector = this.appGlassSwitchBar() || 'mat-button-toggle.mat-button-toggle-checked';
    const selected = group.querySelector<HTMLElement>(`:scope > ${activeItemSelector}`);
    const selectedBounds = selected?.getBoundingClientRect();
    const groupBounds = group.getBoundingClientRect();
    if (!selectedBounds?.width || !groupBounds.width || !groupBounds.height) {
      group.removeAttribute('data-glass-highlight');
      return;
    }

    // The highlight uses the group's local coordinates, including during dialog scale animations.
    const { width, height } = getComputedStyle(group);
    const layoutPerScreenX = parseFloat(width) / groupBounds.width;
    const layoutPerScreenY = parseFloat(height) / groupBounds.height;
    const x = (selectedBounds.left - groupBounds.left) * layoutPerScreenX - group.clientLeft;
    const y = (selectedBounds.top - groupBounds.top) * layoutPerScreenY - group.clientTop;
    group.style.setProperty('--app-glass-highlight-x', `${x}px`);
    group.style.setProperty('--app-glass-highlight-y', `${y}px`);
    group.style.setProperty('--app-glass-highlight-width', `${selectedBounds.width * layoutPerScreenX}px`);
    group.style.setProperty('--app-glass-highlight-height', `${selectedBounds.height * layoutPerScreenY}px`);
    group.setAttribute('data-glass-highlight', '');
  }
}
