import { DOCUMENT } from '@angular/common';
import { inject, Injectable } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class MobileViewportService {
  private readonly document = inject(DOCUMENT);

  watch(surface: HTMLElement, update: (height: string, bottom: number) => void): () => void {
    const window = this.document.defaultView;
    const viewport = window?.visualViewport;
    if (!window || !viewport) {
      update('100dvh', 0);
      return () => {};
    }

    let lastHeight: string | undefined;
    let lastBottom: number | undefined;
    let frame: number | undefined;
    let sampleUntil = 0;
    let editingEnded = false;
    let focusFrame: number | undefined;
    const isKeyboardField = (target: EventTarget | null): boolean =>
      target instanceof HTMLElement && surface.contains(target) &&
      (target.matches('input:not([readonly]):not([inputmode="none"]), textarea:not([readonly])') || target.isContentEditable);

    const sample = () => {
      const zoomed = Math.abs(viewport.scale - 1) > 0.01;
      const visibleHeight = viewport.height;
      const covered = zoomed ? 0 : window.innerHeight - visibleHeight;
      const height = zoomed || editingEnded ? '100dvh' : `${visibleHeight}px`;
      const bottom = zoomed || editingEnded ? 0 : Math.max(0, covered - viewport.offsetTop);
      if (height !== lastHeight || bottom !== lastBottom) {
        lastHeight = height;
        lastBottom = bottom;
        update(height, bottom);
      }
      // Catch dismissal without blur when geometry changes before resize or scroll fires.
      if (!editingEnded && frame === undefined && (covered > 80 || window.performance.now() < sampleUntil)) {
        frame = window.requestAnimationFrame(() => {
          frame = undefined;
          sample();
        });
      }
    };
    const onFocusIn = (event: FocusEvent) => {
      if (!isKeyboardField(event.target)) return;
      editingEnded = false;
      sampleUntil = window.performance.now() + 500;
      sample();
    };
    const onFocusOut = (event: FocusEvent) => {
      if (!isKeyboardField(event.target) || focusFrame !== undefined) return;
      // Focus can move between fields without dismissing the keyboard.
      focusFrame = window.requestAnimationFrame(() => {
        focusFrame = undefined;
        if (isKeyboardField(this.document.activeElement)) return;
        // The browser can keep reporting the keyboard inset after text editing ends.
        editingEnded = true;
        sample();
      });
    };

    sample();
    viewport.addEventListener('resize', sample);
    viewport.addEventListener('scroll', sample);
    window.addEventListener('resize', sample);
    surface.addEventListener('focusin', onFocusIn);
    surface.addEventListener('focusout', onFocusOut);
    return () => {
      if (frame !== undefined) window.cancelAnimationFrame(frame);
      if (focusFrame !== undefined) window.cancelAnimationFrame(focusFrame);
      viewport.removeEventListener('resize', sample);
      viewport.removeEventListener('scroll', sample);
      window.removeEventListener('resize', sample);
      surface.removeEventListener('focusin', onFocusIn);
      surface.removeEventListener('focusout', onFocusOut);
    };
  }
}
