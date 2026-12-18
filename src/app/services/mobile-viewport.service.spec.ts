import { TestBed } from '@angular/core/testing';
import { MobileViewportService } from './mobile-viewport.service';

describe('Standalone dialog scrolling', () => {
  it('allows internal scrolling and blocks swipes at the dialog edges until cleanup', () => {
    const panel = document.body.appendChild(document.createElement('div'));
    const content = panel.appendChild(document.createElement('div'));
    const field = content.appendChild(document.createElement('input'));
    content.style.overflowY = 'auto';
    spyOnProperty(content, 'clientHeight').and.returnValue(100);
    spyOnProperty(content, 'scrollHeight').and.returnValue(200);
    const top = spyOnProperty(content, 'scrollTop').and.returnValue(0);
    const stop = TestBed.inject(MobileViewportService).guardDialogScroll(panel);
    const swipe = (target: HTMLElement, end: number) => {
      const touch = (type: string, clientY: number) => new TouchEvent(type, {
        bubbles: true,
        cancelable: true,
        touches: [new Touch({identifier: 0, target, clientY})],
      });
      target.dispatchEvent(touch('touchstart', 100));
      return target.dispatchEvent(touch('touchmove', end));
    };

    try {
      expect(swipe(field, 80)).toBeTrue();
      expect(swipe(field, 120)).toBeFalse();
      expect(swipe(panel, 80)).toBeFalse();
      top.and.returnValue(100);
      expect(swipe(field, 80)).toBeFalse();
      expect(swipe(field, 120)).toBeTrue();
    } finally {
      stop();
      panel.remove();
    }
    expect(swipe(panel, 80)).toBeTrue();
  });
});

describe('Mobile sheet keyboard scrolling', () => {
  it('only dismisses on release after a deliberate downward pull from the top', () => {
    const panel = document.createElement('div');
    panel.innerHTML = '<div class="mat-mdc-dialog-surface"><mat-dialog-content><input></mat-dialog-content></div>';
    const surface = panel.firstElementChild as HTMLElement;
    const content = panel.querySelector<HTMLElement>('mat-dialog-content')!;
    const field = content.querySelector('input')!;
    const top = spyOnProperty(content, 'scrollTop').and.returnValue(0);
    const dismiss = jasmine.createSpy('dismiss').and.returnValue(true);
    const stop = TestBed.inject(MobileViewportService).keepSheetFieldVisible(panel, content, {
      dismiss, enabled: () => true,
    });
    const touch = (type: string, y: number, x = 0, target: HTMLElement = content) => target.dispatchEvent(new TouchEvent(type, {
      bubbles: true,
      cancelable: true,
      touches: type === 'touchstart' || type === 'touchmove'
        ? [new Touch({identifier: 0, target, clientX: x, clientY: y})]
        : [],
    }));

    try {
      top.and.returnValue(50);
      touch('touchstart', 100);
      touch('touchmove', 150);
      top.and.returnValue(0);
      touch('touchmove', 220);
      touch('touchend', 220);

      touch('touchstart', 100, 0, field);
      touch('touchmove', 220, 0, field);
      touch('touchend', 220, 0, field);

      touch('touchstart', 100);
      touch('touchmove', 115, 60);
      touch('touchmove', 220, 60);
      touch('touchend', 220, 60);

      touch('touchstart', 100);
      expect(touch('touchmove', 150)).toBeFalse();
      touch('touchend', 150);
      expect(surface.style.translate).toBe('');

      touch('touchstart', 100);
      touch('touchmove', 220);
      touch('touchcancel', 220);
      expect(dismiss).not.toHaveBeenCalled();

      touch('touchstart', 100);
      expect(touch('touchmove', 220)).toBeFalse();
      expect(dismiss).not.toHaveBeenCalled();
      touch('touchend', 220);
      expect(dismiss).toHaveBeenCalledOnceWith();
    } finally {
      stop();
    }
  });

  it('lets the standalone sheet scroll while blocking swipes that would reach the page', () => {
    spyOn(window, 'matchMedia').and.callThrough()
      .withArgs('(display-mode: standalone)').and.returnValue({matches: true} as MediaQueryList);
    const panel = document.createElement('div');
    const content = document.createElement('mat-dialog-content');
    const field = content.appendChild(document.createElement('input'));
    panel.append(content);
    spyOnProperty(content, 'clientHeight').and.returnValue(100);
    spyOnProperty(content, 'scrollHeight').and.returnValue(200);
    const top = spyOnProperty(content, 'scrollTop').and.returnValue(0);
    const stop = TestBed.inject(MobileViewportService).keepSheetFieldVisible(panel, content);
    const swipe = (target: HTMLElement, end: number) => {
      const touch = (type: string, clientY: number) => new TouchEvent(type, {
        bubbles: true,
        cancelable: true,
        touches: [new Touch({identifier: 0, target, clientY})],
      });
      target.dispatchEvent(touch('touchstart', 100));
      return target.dispatchEvent(touch('touchmove', end));
    };

    try {
      expect(swipe(field, 80)).toBeTrue();
      expect(swipe(field, 120)).toBeFalse();
      expect(swipe(panel, 80)).toBeFalse();
      top.and.returnValue(100);
      expect(swipe(field, 80)).toBeFalse();
      expect(swipe(field, 120)).toBeTrue();
    } finally {
      stop();
    }
    expect(swipe(panel, 80)).toBeTrue();
  });

  it('lets an inline menu scroll without pulling the sheet', () => {
    spyOn(window, 'matchMedia').and.callThrough()
      .withArgs('(display-mode: standalone)').and.returnValue({matches: true} as MediaQueryList);
    const panel = document.body.appendChild(document.createElement('div'));
    panel.innerHTML = '<div class="mat-mdc-dialog-surface"><mat-dialog-content>' +
      '<div role="listbox" style="height:100px; overflow-y:auto"><div role="option" style="height:200px"></div></div>' +
      '</mat-dialog-content></div>';
    const content = panel.querySelector<HTMLElement>('mat-dialog-content')!;
    const menu = panel.querySelector<HTMLElement>('[role="listbox"]')!;
    const option = menu.firstElementChild!;
    const dismiss = jasmine.createSpy('dismiss').and.returnValue(true);
    const stop = TestBed.inject(MobileViewportService).keepSheetFieldVisible(panel, content, {
      dismiss, enabled: () => true,
    });
    const swipe = (end: number) => {
      const touch = (type: string, clientY: number) => new TouchEvent(type, {
        bubbles: true,
        cancelable: true,
        touches: type === 'touchend' ? [] : [new Touch({identifier: 0, target: option, clientY})],
      });
      option.dispatchEvent(touch('touchstart', 100));
      const allowed = option.dispatchEvent(touch('touchmove', end));
      option.dispatchEvent(touch('touchend', end));
      return allowed;
    };

    try {
      expect(swipe(80)).toBeTrue();
      expect(swipe(220)).toBeFalse();
      menu.scrollTop = 100;
      expect(swipe(80)).toBeFalse();
      expect(swipe(220)).toBeTrue();
      expect(dismiss).not.toHaveBeenCalled();
    } finally {
      stop();
      panel.remove();
    }
  });

  it('tracks keyboard geometry when the sheet focuses a field before the watcher starts', () => {
    const mobileViewport = TestBed.inject(MobileViewportService);
    const viewport = window.visualViewport!;
    const height = spyOnProperty(viewport, 'height').and.returnValue(window.innerHeight);
    spyOnProperty(viewport, 'offsetTop').and.returnValue(0);
    spyOnProperty(viewport, 'scale').and.returnValue(1);
    const panel = document.body.appendChild(document.createElement('div'));
    const input = panel.appendChild(document.createElement('input'));
    input.focus({preventScroll: true});
    const frames = spyOn(window, 'requestAnimationFrame').and.returnValue(1);
    const update = jasmine.createSpy('update');
    const stop = mobileViewport.watch(panel, update);

    try {
      expect(frames).toHaveBeenCalledTimes(1);
      height.and.returnValue(window.innerHeight - 200);
      frames.calls.mostRecent().args[0](0);
      expect(update).toHaveBeenCalledWith(`${window.innerHeight - 200}px`, 200);
    } finally {
      stop();
      panel.remove();
    }
  });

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

  it('ignores the opening slide when measuring how much the keyboard covers', () => {
    const viewport = window.visualViewport!;
    const height = spyOnProperty(viewport, 'height').and.returnValue(window.innerHeight);
    spyOnProperty(viewport, 'offsetTop').and.returnValue(0);
    const panel = document.body.appendChild(document.createElement('div'));
    panel.style.cssText = 'position:fixed; bottom:0; inset-inline:0';
    const surface = panel.appendChild(document.createElement('div'));
    surface.className = 'mat-mdc-dialog-surface';
    surface.style.transform = 'translateY(120px)';
    const content = surface.appendChild(document.createElement('mat-dialog-content'));
    content.style.display = 'block';
    const input = content.appendChild(document.createElement('input'));
    const stop = TestBed.inject(MobileViewportService).keepSheetFieldVisible(panel, content);
    try {
      input.focus({preventScroll: true});
      height.and.returnValue(window.innerHeight - 200);
      viewport.dispatchEvent(new Event('resize'));
      expect(content.style.getPropertyValue('--app-sheet-keyboard-space')).toBe('212px');
    } finally {
      stop();
      panel.remove();
    }
  });
});
