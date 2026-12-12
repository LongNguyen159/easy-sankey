import { afterNextRender, DestroyRef, Directive, ElementRef, inject } from '@angular/core';

@Directive({ selector: '[appAnimateContentHeight]' })
export class AnimateContentHeightDirective {
  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const destroyRef = inject(DestroyRef);

    afterNextRender(() => {
      const content = host.firstElementChild;
      const window = host.ownerDocument.defaultView;
      if (!content || !window) return;

      const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
      let height = content.getBoundingClientRect().height;
      let animation: Animation | undefined;
      const observer = new ResizeObserver(() => {
        const nextHeight = content.getBoundingClientRect().height;
        if (nextHeight === height) return;

        const previousHeight = animation?.playState === 'running'
          ? host.getBoundingClientRect().height
          : height;
        animation?.cancel();
        height = nextHeight;
        if (reducedMotion.matches || !host.getClientRects().length || !host.offsetWidth) return;

        animation = host.animate(
          [{ height: `${previousHeight}px`, overflow: 'clip' }, { height: `${height}px`, overflow: 'clip' }],
          { duration: 240, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
        );
      });

      observer.observe(content);
      destroyRef.onDestroy(() => {
        observer.disconnect();
        animation?.cancel();
      });
    });
  }
}
