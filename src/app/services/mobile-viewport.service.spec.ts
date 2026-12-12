import { TestBed } from '@angular/core/testing';
import { MobileViewportService } from './mobile-viewport.service';

describe('Mobile sheet keyboard scrolling', () => {
  it('keeps the sheet anchored and scrolls an overlapping field into view', () => {
    const viewport = window.visualViewport!;
    const height = spyOnProperty(viewport, 'height').and.returnValue(window.innerHeight);
    spyOnProperty(viewport, 'offsetTop').and.returnValue(0);
    const panel = document.createElement('div');
    panel.className = 'app-touch-sheet';
    panel.style.cssText = 'position:fixed; bottom:0; inset-inline:0; display:flex; flex-direction:column';
    panel.innerHTML = '<mat-dialog-content style="display:block; overflow:auto; box-sizing:border-box">' +
      '<input aria-label="First field"><div style="height:300px"></div><input aria-label="Last field">' +
      '</mat-dialog-content>';
    document.body.append(panel);
    const content = panel.querySelector<HTMLElement>('mat-dialog-content')!;
    const [first, last] = panel.querySelectorAll('input');
    const stop = TestBed.inject(MobileViewportService).keepSheetFieldVisible(panel, content);
    try {
      const initialBounds = panel.getBoundingClientRect();
      first.focus({ preventScroll: true });
      const keyboardTop = window.innerHeight - 200;
      height.and.returnValue(keyboardTop);
      viewport.dispatchEvent(new Event('resize'));
      expect(content.scrollTop).toBe(0);

      last.focus({ preventScroll: true });
      expect(panel.getBoundingClientRect().top).toBe(initialBounds.top);
      expect(panel.getBoundingClientRect().bottom).toBe(initialBounds.bottom);
      expect(content.scrollTop).toBeGreaterThan(0);
      expect(last.getBoundingClientRect().bottom).toBeLessThanOrEqual(keyboardTop - 11);

      height.and.returnValue(window.innerHeight);
      viewport.dispatchEvent(new Event('resize'));
      expect(content.classList.contains('app-sheet-keyboard-open')).toBeFalse();
      expect(panel.getBoundingClientRect().top).toBe(initialBounds.top);
    } finally {
      stop();
      panel.remove();
    }
  });
});
