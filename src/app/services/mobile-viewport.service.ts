import { DOCUMENT } from '@angular/common';
import { inject, Injectable } from '@angular/core';

interface SheetDismissGesture {
  // Return true when closing starts immediately so the sheet exits from the release point.
  dismiss: () => boolean;
  enabled: () => boolean;
}

@Injectable({ providedIn: 'root' })
export class MobileViewportService {
  private readonly document = inject(DOCUMENT);

  guardDialogScroll(panel: HTMLElement): () => void {
    return this.handleOverlayTouches(panel, undefined, true);
  }

  keepSheetFieldVisible(panel: HTMLElement, content: HTMLElement, gesture?: SheetDismissGesture): () => void {
    const window = this.document.defaultView;
    if (!window) return () => {};

    const gap = 12;
    let keyboardTop: number | undefined;
    let restingHeight = 0;
    const surface = panel.querySelector<HTMLElement>('.mat-mdc-dialog-surface');
    // Both bottom edges coincide at rest. Ignore the visual slide when measuring keyboard overlap.
    const sheetOffset = () => surface
      ? surface.getBoundingClientRect().bottom - panel.getBoundingClientRect().bottom
      : 0;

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
      const offset = sheetOffset();
      const inContent = content.contains(field);
      // A very short sheet may need more height before any part of its form
      // reaches above the keyboard. Its bottom edge stays anchored.
      const extraHeight = (inContent
        ? contentBox.top + fieldBox.height + 2 * gap - keyboardTop
        : fieldBox.bottom + gap - keyboardTop) - offset;
      const currentHeight = content.clientHeight;
      const height = Math.max(restingHeight, currentHeight + extraHeight);
      content.classList.add('app-sheet-keyboard-open');
      content.style.setProperty('--app-sheet-scroll-height', `${height}px`);
      const scrollBounds = content.getBoundingClientRect();
      const adjustedOffset = sheetOffset();
      content.style.setProperty('--app-sheet-keyboard-space', `${Math.max(0, scrollBounds.bottom - adjustedOffset - keyboardTop + gap)}px`);

      if (inContent) {
        const bounds = fieldControl.getBoundingClientRect();
        const top = Math.max(scrollBounds.top - adjustedOffset, window.visualViewport?.offsetTop ?? 0);
        const overlap = bounds.bottom - adjustedOffset + gap - keyboardTop;
        content.scrollTop += overlap > 0 ? overlap : Math.min(0, bounds.top - adjustedOffset - top);
      }
    };

    const stopWatching = this.watch(panel, (_height, bottom) => {
      keyboardTop = bottom > 0 ? window.innerHeight - bottom : undefined;
      revealField();
    });
    const blockScrollThrough = window.matchMedia('(display-mode: standalone)').matches;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const stopTouchHandling = this.handleOverlayTouches(panel, content, blockScrollThrough, reduceMotion, gesture);
    panel.addEventListener('focusin', revealField);
    return () => {
      stopTouchHandling();
      stopWatching();
      panel.removeEventListener('focusin', revealField);
    };
  }

  private handleOverlayTouches(
    panel: HTMLElement, content: HTMLElement | undefined, blockScrollThrough: boolean, reduceMotion?: MediaQueryList,
    gesture?: SheetDismissGesture,
  ): () => void {
    const surface = gesture && panel.querySelector<HTMLElement>('.mat-mdc-dialog-surface');
    if (!blockScrollThrough && (!surface || !gesture)) return () => {};

    const dismissDistance = 88;
    let previousTouch: Touch | undefined;
    let pullStart: Touch | undefined;
    let pulling = false;
    let distance = 0;
    let snapBack: Animation | undefined;

    // Connected popovers can be rendered inline inside the dialog pane.
    const scrollRegions = function* (target: EventTarget | null) {
      for (let element = target instanceof Element ? target : null;
        element && element !== panel; element = element.parentElement) {
        const overflow = element.ownerDocument.defaultView?.getComputedStyle(element).overflowY;
        if (element === content || ((overflow === 'auto' || overflow === 'scroll') &&
          element.scrollHeight > element.clientHeight)) {
          yield element;
        }
      }
    };

    const finishPull = (released: boolean) => {
      const offset = surface?.style.translate;
      const shouldDismiss = pulling && released && distance >= dismissDistance && gesture?.enabled();
      pullStart = undefined;
      pulling = false;
      distance = 0;
      if (shouldDismiss && gesture?.dismiss()) return;
      if (surface && offset) {
        surface.style.removeProperty('translate');
        if (!reduceMotion?.matches) {
          snapBack = surface.animate([{translate: offset}, {translate: '0 0'}], {
            duration: 180, easing: 'ease-out',
          });
        }
      }
    };

    const onTouchStart = (event: TouchEvent) => {
      finishPull(false);
      previousTouch = event.touches[0];
      if (!surface || !content || !gesture?.enabled() || event.touches.length !== 1 || !(event.target instanceof Element)) return;
      const nearestScrollRegion = scrollRegions(event.target).next().value;
      if (nearestScrollRegion && nearestScrollRegion !== content) return;
      if (!event.target.closest('input, textarea, [contenteditable]') &&
        (!content.contains(event.target) || content.scrollTop <= 0)) {
        pullStart = previousTouch;
      }
    };
    const onTouchMove = (event: TouchEvent) => {
      const start = previousTouch;
      previousTouch = event.touches[0];
      if (!start || event.touches.length !== 1) return;

      if (pullStart && surface) {
        const x = Math.abs(previousTouch.clientX - pullStart.clientX);
        const y = previousTouch.clientY - pullStart.clientY;
        if (pulling || (y > x && event.cancelable)) {
          if (event.cancelable) event.preventDefault();
          pulling = true;
          distance = Math.max(0, y);
          if (!reduceMotion?.matches) {
            snapBack?.cancel();
            surface.style.translate = `0 ${distance * 0.8}px`;
          }
          return;
        }
        // Once native scrolling takes over, let it finish before accepting a new pull.
        if (!event.cancelable || Math.max(x, Math.abs(y)) >= 4) pullStart = undefined;
      }

      if (!blockScrollThrough) return;
      const deltaY = previousTouch.clientY - start.clientY;
      if (Math.abs(deltaY) <= Math.abs(previousTouch.clientX - start.clientX)) return;

      const canScroll = (element: Element) => deltaY > 0
        ? element.scrollTop > 0
        : element.scrollTop + element.clientHeight < element.scrollHeight - 1;
      for (const element of scrollRegions(event.target)) {
        if (canScroll(element)) return;
      }
      if (event.cancelable) event.preventDefault();
    };
    const onTouchEnd = () => finishPull(true);
    const onTouchCancel = () => finishPull(false);

    // Keep Safari from handing the gesture to the page without repositioning the document.
    panel.addEventListener('touchstart', onTouchStart, {passive: true});
    panel.addEventListener('touchmove', onTouchMove, {passive: false});
    panel.addEventListener('touchend', onTouchEnd);
    panel.addEventListener('touchcancel', onTouchCancel);
    return () => {
      panel.removeEventListener('touchstart', onTouchStart);
      panel.removeEventListener('touchmove', onTouchMove);
      panel.removeEventListener('touchend', onTouchEnd);
      panel.removeEventListener('touchcancel', onTouchCancel);
      snapBack?.cancel();
      surface?.style.removeProperty('translate');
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
    const keyboardSampleDuration = 500;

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
      sampleUntil = window.performance.now() + keyboardSampleDuration;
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

    // Add Entry can focus the amount field before the sheet registers this watcher.
    if (this.isKeyboardField(surface, this.document.activeElement)) {
      sampleUntil = window.performance.now() + keyboardSampleDuration;
    }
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
