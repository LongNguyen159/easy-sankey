import { DOCUMENT } from '@angular/common';
import { inject, Injectable } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class MobileViewportService {
  private readonly document = inject(DOCUMENT);

  keepSheetFieldVisible(panel: HTMLElement, content: HTMLElement): () => void {
    const window = this.document.defaultView;
    if (!window) return () => {};

    const gap = 12;
    let keyboardTop: number | undefined;
    let restingHeight = 0;

    const revealField = () => {
      const field = this.document.activeElement;
      if (keyboardTop === undefined || !this.isKeyboardField(panel, field)) {
        content.classList.remove('app-sheet-keyboard-open');
        content.style.removeProperty('--app-sheet-scroll-height');
        content.style.removeProperty('--app-sheet-keyboard-space');
        restingHeight = 0;
        return;
      }

      restingHeight ||= content.clientHeight;
      const fieldControl = field.closest('mat-form-field') ?? field;
      const fieldBox = fieldControl.getBoundingClientRect();
      const contentBox = content.getBoundingClientRect();
      const inContent = content.contains(field);
      // A very short sheet may need more height before any part of its form
      // reaches above the keyboard. Its bottom edge stays anchored.
      const extraHeight = inContent
        ? contentBox.top + fieldBox.height + 2 * gap - keyboardTop
        : fieldBox.bottom + gap - keyboardTop;
      const currentHeight = content.clientHeight;
      const height = Math.max(restingHeight, currentHeight + extraHeight);
      content.classList.add('app-sheet-keyboard-open');
      content.style.setProperty('--app-sheet-scroll-height', `${height}px`);
      const scrollBounds = content.getBoundingClientRect();
      content.style.setProperty('--app-sheet-keyboard-space', `${Math.max(0, scrollBounds.bottom - keyboardTop + gap)}px`);

      if (inContent) {
        const bounds = fieldControl.getBoundingClientRect();
        const top = Math.max(scrollBounds.top, window.visualViewport?.offsetTop ?? 0);
        const overlap = bounds.bottom + gap - keyboardTop;
        content.scrollTop += overlap > 0 ? overlap : Math.min(0, bounds.top - top);
      }
    };

    const stopWatching = this.watch(panel, (_height, bottom) => {
      keyboardTop = bottom > 0 ? window.innerHeight - bottom : undefined;
      revealField();
    });
    const stopBlockingScroll = window.matchMedia('(display-mode: standalone)').matches
      ? this.blockSheetScrollThrough(panel, content)
      : undefined;
    panel.addEventListener('focusin', revealField);
    return () => {
      stopBlockingScroll?.();
      stopWatching();
      panel.removeEventListener('focusin', revealField);
    };
  }

  private blockSheetScrollThrough(panel: HTMLElement, content: HTMLElement): () => void {
    let previousTouch: Touch | undefined;

    const onTouchStart = (event: TouchEvent) => {
      previousTouch = event.touches[0];
    };
    const onTouchMove = (event: TouchEvent) => {
      const start = previousTouch;
      previousTouch = event.touches[0];
      if (!start || event.touches.length !== 1) return;

      const deltaY = previousTouch.clientY - start.clientY;
      if (Math.abs(deltaY) <= Math.abs(previousTouch.clientX - start.clientX)) return;

      const canScroll = event.target instanceof Node && content.contains(event.target) &&
        (deltaY > 0 ? content.scrollTop > 0 : content.scrollTop + content.clientHeight < content.scrollHeight - 1);
      if (!canScroll && event.cancelable) event.preventDefault();
    };

    // Keep Safari from handing the gesture to the page without repositioning the document.
    panel.addEventListener('touchstart', onTouchStart, {passive: true});
    panel.addEventListener('touchmove', onTouchMove, {passive: false});
    return () => {
      panel.removeEventListener('touchstart', onTouchStart);
      panel.removeEventListener('touchmove', onTouchMove);
    };
  }

  private isKeyboardField(surface: HTMLElement, target: EventTarget | null): target is HTMLElement {
    return target instanceof HTMLElement && surface.contains(target) &&
      (target.matches('input:not([readonly]):not([inputmode="none"]), textarea:not([readonly])') || target.isContentEditable);
  }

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
      if (!this.isKeyboardField(surface, event.target)) return;
      editingEnded = false;
      sampleUntil = window.performance.now() + 500;
      sample();
    };
    const onFocusOut = (event: FocusEvent) => {
      if (!this.isKeyboardField(surface, event.target) || focusFrame !== undefined) return;
      // Focus can move between fields without dismissing the keyboard.
      focusFrame = window.requestAnimationFrame(() => {
        focusFrame = undefined;
        if (this.isKeyboardField(surface, this.document.activeElement)) return;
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
