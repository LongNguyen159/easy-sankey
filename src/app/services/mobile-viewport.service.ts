import { DOCUMENT } from '@angular/common';
import { inject, Injectable } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class MobileViewportService {
  private readonly window = inject(DOCUMENT).defaultView;

  watch(update: (height: string, bottom: number) => void): () => void {
    const window = this.window;
    const viewport = window?.visualViewport;
    if (!window || !viewport) {
      update('100dvh', 0);
      return () => {};
    }

    let lastHeight: string | undefined;
    let lastBottom: number | undefined;
    const measure = () => {
      // Pinch zoom also changes the visual viewport. Keep the surface anchored while zooming.
      const zoomed = Math.abs(viewport.scale - 1) > 0.01;
      const visibleHeight = viewport.height;
      const height = zoomed ? '100dvh' : `${visibleHeight}px`;
      const bottom = zoomed ? 0 : Math.max(0, window.innerHeight - visibleHeight - viewport.offsetTop);
      if (height === lastHeight && bottom === lastBottom) return;
      lastHeight = height;
      lastBottom = bottom;
      update(height, bottom);
    };

    // Apply each viewport change before the browser paints the keyboard position.
    measure();
    viewport.addEventListener('resize', measure);
    viewport.addEventListener('scroll', measure);
    window.addEventListener('resize', measure);
    return () => {
      viewport.removeEventListener('resize', measure);
      viewport.removeEventListener('scroll', measure);
      window.removeEventListener('resize', measure);
    };
  }
}
