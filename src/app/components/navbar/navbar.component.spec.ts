import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { DatePipe } from '@angular/common';
import { Component, signal } from '@angular/core';
import { MobileLayoutService } from '../../services/mobile-layout.service';
import { MobileEntryService } from '../../services/mobile-entry.service';
import { provideRouter, Router } from '@angular/router';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { testDatabase } from '../../testing/database';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { DataService } from '../../services/data.service';
import { DialogsService } from '../../services/dialogs.service';
import { RoutePath } from '../models';

import { NavbarComponent } from './navbar.component';

@Component({ template: '' })
class TestPageComponent {}

describe('NavbarComponent', () => {
  let component: NavbarComponent;
  let fixture: ComponentFixture<NavbarComponent>;
  let database: ReturnType<typeof testDatabase>;
  const mobile = signal(false);

  function searchClosed(dialog: HTMLDialogElement): Promise<void> {
    return new Promise(resolve => dialog.addEventListener('close', () => resolve(), { once: true }));
  }

  beforeEach(async () => {
    mobile.set(false);
    database = testDatabase();
    await TestBed.configureTestingModule({
      providers: [{ provide: MobileLayoutService, useValue: { active: mobile } }, DatePipe, provideNoopAnimations(), provideRouter([]), { provide: MAT_DIALOG_DATA, useValue: {} }, { provide: MatDialogRef, useValue: { close: () => {} } }, ...database.providers],
      imports: [NavbarComponent]
    })
    .compileComponents();

    fixture = TestBed.createComponent(NavbarComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('aligns the mobile highlight with the active route link', async () => {
    const router = TestBed.inject(Router);
    router.resetConfig([{ path: RoutePath.MainPage.replace(/^\//, ''), component: TestPageComponent }]);
    mobile.set(true);
    fixture.autoDetectChanges();
    const host: HTMLElement = fixture.nativeElement;
    const bar = host.querySelector<HTMLElement>('.app-mobile-tab-bar')!;

    for (const [view, label] of [[undefined, 'Home'], ['sankey', 'Sankey'], ['budgets', undefined]]) {
      await router.navigate([RoutePath.MainPage], { queryParams: view ? { view } : {} });
      await fixture.whenStable();
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));

      const active = bar.querySelector('[aria-current="page"]');
      expect(active?.getAttribute('aria-label') ?? undefined).toBe(label);
      expect(bar.hasAttribute('data-glass-highlight')).toBe(!!label);
      if (active) {
        const bounds = active.getBoundingClientRect();
        const offset = bounds.left - bar.getBoundingClientRect().left;
        const highlight = getComputedStyle(bar, '::before');
        expect(parseFloat(highlight.getPropertyValue('--app-glass-highlight-x'))).toBeCloseTo(offset, 1);
        expect(parseFloat(highlight.getPropertyValue('--app-glass-highlight-width'))).toBeCloseTo(bounds.width, 1);
      }
    }
  });

  it('keeps focus off menu items when opening the web navbar menu with a pointer', async () => {
    const trigger: HTMLButtonElement = fixture.nativeElement.querySelector('[aria-label="More options"]');
    const press = new MouseEvent('mousedown', {button: 0, bubbles: true, cancelable: true});
    expect(trigger.dispatchEvent(press)).toBeFalse();
    trigger.click();
    fixture.detectChanges();
    await fixture.whenStable();

    const menu = document.getElementById(trigger.getAttribute('aria-controls')!);
    expect(menu).not.toBeNull();
    expect(document.activeElement).toBe(menu);

    trigger.click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(document.activeElement).not.toBe(trigger);

    trigger.focus();
    trigger.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', bubbles: true}));
    trigger.click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(document.activeElement?.matches('[role="menuitem"]')).toBeTrue();
  });

  it('groups the viewing month and opens the exact month and entry selected from search', async () => {
    const search = spyOn(database.api.entries, 'search').and.resolveTo([
      { month: '2026-12', id: 'coffee', name: 'Morning Coffee', amount: 5, categoryId: 'Housing@__system/category__' },
      { month: '2027-01', id: 'coffee', name: 'Coffee', amount: 4, categoryId: null },
    ]);
    const router = TestBed.inject(Router);
    spyOnProperty(router, 'url').and.returnValue(RoutePath.MainPage);
    const data = TestBed.inject(DataService);
    const selectMonth = spyOn(data, 'selectMonth').and.resolveTo();
    const openEditor = spyOn(TestBed.inject(DialogsService), 'openInputListDialog');
    fixture.componentRef.setInput('searchPreferredMonth', '2026-12');
    fixture.autoDetectChanges();
    await fixture.whenStable();

    const input: HTMLInputElement = fixture.nativeElement.querySelector('[aria-label="Search all entries"]');
    input.focus();
    input.value = 'of';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise(resolve => setTimeout(resolve, 220));
    await fixture.whenStable();

    expect(search).toHaveBeenCalledOnceWith({ query: 'of', preferredMonth: '2026-12' });
    const panelId = input.getAttribute('aria-controls');
    const panel = panelId ? input.ownerDocument.getElementById(panelId) : null;
    expect(panel).withContext('Search results panel').not.toBeNull();
    const groups = Array.from(panel?.querySelectorAll('mat-optgroup') ?? []);
    expect(groups.map(group => group.querySelector('.mat-mdc-optgroup-label')?.textContent?.trim()))
      .toEqual(['Viewing month · Dec 2026', 'Other months']);
    expect(groups[0]?.textContent).toContain('Morning Coffee');
    expect(groups[0]?.textContent).toContain('Housing');
    expect(input.getAttribute('aria-activedescendant')).toBe(groups[0]!.querySelector('mat-option')!.id);
    const futureOption = groups[1]?.querySelector<HTMLElement>('mat-option');
    expect(futureOption?.textContent).toContain('Jan 2027');
    futureOption?.click();
    await fixture.whenStable();
    expect(selectMonth).toHaveBeenCalledOnceWith('2027-01');
    expect(openEditor).toHaveBeenCalledOnceWith('coffee');
  });

  it('opens the compact editor with Enter from mobile global search', async () => {
    mobile.set(true);
    fixture.componentRef.setInput('searchPreferredMonth', '2000-01');
    spyOn(database.api.entries, 'search').and.resolveTo([
      { month: '2000-02', id: 'other', name: 'Coffee beans', amount: 8, categoryId: null },
      { month: '2000-01', id: 'coffee', name: 'Coffee', amount: 4, categoryId: null },
    ]);
    const edit = spyOn(TestBed.inject(MobileEntryService), 'edit').and.resolveTo();
    fixture.autoDetectChanges();
    await fixture.whenStable();
    const host: HTMLElement = fixture.nativeElement;
    const dialog = host.querySelector<HTMLDialogElement>('dialog')!;
    const input = dialog.querySelector<HTMLInputElement>('input')!;
    const trigger = host.querySelector<HTMLButtonElement>('.app-mobile-tab-bar button[aria-label="Search all entries"]')!;
    const rootTop = document.documentElement.style.top;
    expect(dialog.open).toBeFalse();
    trigger.click();
    expect(dialog.open).toBeTrue();
    expect(document.activeElement).toBe(input);
    input.value = 'coffee';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise(resolve => setTimeout(resolve, 220));
    await fixture.whenStable();

    const option = dialog.querySelector<HTMLButtonElement>('.app-mobile-search-result-active');
    expect(option?.textContent).toContain('Jan 2000');
    expect(document.activeElement).toBe(input);
    const closed = searchClosed(dialog);
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await closed;
    expect(dialog.open).toBeFalse();
    expect(document.activeElement).toBe(trigger);
    expect(document.documentElement.style.top).toBe(rootTop);
    expect(edit).toHaveBeenCalledOnceWith('2000-01', 'coffee');
  });

  it('moves only the search panel and follows keyboard dismissal before the next viewport event', async () => {
    mobile.set(true);
    fixture.detectChanges();
    const viewport = window.visualViewport!;
    const height = spyOnProperty(viewport, 'height').and.returnValue(window.innerHeight);
    const offset = spyOnProperty(viewport, 'offsetTop').and.returnValue(0);
    const host: HTMLElement = fixture.nativeElement;
    const dialog = host.querySelector<HTMLDialogElement>('dialog')!;
    const trigger = host.querySelector<HTMLButtonElement>('.app-mobile-tab-bar button[aria-label="Search all entries"]')!;
    const toolbar = trigger.closest<HTMLElement>('.app-mobile-tab-bar')!;
    trigger.focus();
    trigger.click();
    // The bottom edge is anchored. The top can move if the toolbar's contents
    // change height while the browser lays out the open dialog.
    const toolbarInset = () => window.innerHeight - toolbar.getBoundingClientRect().bottom;
    const lockedToolbarInset = toolbarInset();
    const lockedPageTop = document.documentElement.style.top;
    expect(dialog.style.getPropertyValue('--search-viewport-bottom')).toBe('0px');

    height.and.returnValue(window.innerHeight - 300);
    offset.and.returnValue(60);
    viewport.dispatchEvent(new Event('resize'));
    expect(dialog.style.getPropertyValue('--search-viewport-bottom')).toBe('240px');
    expect(toolbarInset()).toBeCloseTo(lockedToolbarInset, 0);

    height.and.returnValue(window.innerHeight);
    offset.and.returnValue(0);
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    expect(dialog.style.getPropertyValue('--search-viewport-bottom')).toBe('0px');
    expect(document.documentElement.style.top).toBe(lockedPageTop);
    expect(toolbarInset()).toBeCloseTo(lockedToolbarInset, 0);

    const input = dialog.querySelector<HTMLInputElement>('input')!;
    height.and.returnValue(window.innerHeight - 300);
    viewport.dispatchEvent(new Event('resize'));
    expect(dialog.style.getPropertyValue('--search-viewport-bottom')).toBe('300px');
    input.value = 'Coffee';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(dialog.open).toBeTrue();
    expect(document.activeElement).not.toBe(input);
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    expect(dialog.style.getPropertyValue('--search-viewport-bottom')).toBe('0px');
    viewport.dispatchEvent(new Event('resize'));
    expect(dialog.style.getPropertyValue('--search-viewport-bottom')).toBe('0px');

    height.and.returnValue(window.innerHeight);
    input.focus({ preventScroll: true });
    input.value = '';
    expect(input.getAttribute('enterkeyhint')).toBe('done');
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true }));
    expect(dialog.open).toBeTrue();
    let closed = searchClosed(dialog);
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await closed;
    expect(dialog.open).toBeFalse();
    expect(document.activeElement).not.toBe(trigger);
    const button = trigger.getBoundingClientRect();
    expect(trigger.contains(document.elementFromPoint(button.x + button.width / 2, button.y + button.height / 2))).toBeTrue();

    trigger.focus();
    trigger.click();
    expect(dialog.open).toBeTrue();
    closed = searchClosed(dialog);
    input.blur();
    await closed;
    expect(dialog.open).toBeFalse();
    expect(document.activeElement).not.toBe(trigger);
    trigger.focus();
    trigger.click();
    closed = searchClosed(dialog);
    dialog.querySelector<HTMLButtonElement>('[aria-label="Close search"]')!
      .dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    await closed;
    expect(dialog.open).toBeFalse();
    expect(document.activeElement).not.toBe(trigger);
  });

  it('preserves navbar height through modal scroll restoration and page size changes', () => {
    const root = document.documentElement;
    const scrollTop = spyOnProperty(root, 'scrollTop', 'get');
    const navbar: HTMLElement = fixture.nativeElement;
    const scrollTo = (position: number) => {
      scrollTop.and.returnValue(position);
      window.dispatchEvent(new Event('scroll'));
      fixture.detectChanges();
      return Number(navbar.style.getPropertyValue('--navbar-collapse'));
    };

    scrollTo(400);
    expect(scrollTo(336)).toBe(0);

    root.classList.add('cdk-global-scrollblock');
    try {
      expect(scrollTo(0)).toBe(0);
    } finally {
      root.classList.remove('cdk-global-scrollblock');
    }

    expect(scrollTo(336)).toBe(0);
    expect(scrollTo(352)).toBe(0.25);

    const originalHeight = root.scrollHeight;
    const scrollHeight = spyOnProperty(root, 'scrollHeight', 'get');
    scrollHeight.and.returnValue(originalHeight + 600);
    expect(scrollTo(0)).toBe(0.25);
    scrollHeight.and.returnValue(originalHeight + 1200);
    expect(scrollTo(400)).toBe(0.25);
    expect(scrollTo(384)).toBe(0);
  });

  it('shrinks as the viewport moves deeper into the page and expands on return', () => {
    const scrollTop = spyOnProperty(document.documentElement, 'scrollTop', 'get');
    const navbar: HTMLElement = fixture.nativeElement;
    const scrollTo = (position: number) => {
      scrollTop.and.returnValue(position);
      window.dispatchEvent(new Event('scroll'));
      fixture.detectChanges();
      return Number(navbar.style.getPropertyValue('--navbar-collapse'));
    };

    expect(scrollTo(64)).toBe(0);
    expect(scrollTo(80)).toBe(0.25);
    expect(navbar.classList.contains('app-navbar-actions-hidden')).toBeFalse();
    expect(scrollTo(128)).toBe(1);
    expect(navbar.classList.contains('app-navbar-actions-hidden')).toBeTrue();
    expect(scrollTo(400)).toBe(1);
    expect(scrollTo(384)).toBe(0.75);
    expect(scrollTo(336)).toBe(0);
    expect(navbar.classList.contains('app-navbar-actions-hidden')).toBeFalse();

    expect(scrollTo(400)).toBe(1);
    const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');
    spyOn(window, 'matchMedia').and.returnValue({ ...motionPreference, matches: false });
    spyOn(window.performance, 'now').and.returnValue(100);
    const requestFrame = spyOn(window, 'requestAnimationFrame').and.returnValue(1);
    navbar.querySelector<HTMLElement>('.app-navbar')!.click();
    requestFrame.calls.mostRecent().args[0](190);
    fixture.detectChanges();
    expect(Number(navbar.style.getPropertyValue('--navbar-collapse'))).toBe(0.25);
    requestFrame.calls.mostRecent().args[0](280);
    fixture.detectChanges();
    expect(Number(navbar.style.getPropertyValue('--navbar-collapse'))).toBe(0);
    expect(navbar.classList.contains('app-navbar-actions-hidden')).toBeFalse();
    expect(scrollTo(416)).toBe(0.25);
  });

  it('expands when a navbar control stops the click from bubbling', () => {
    const root = document.documentElement;
    const scrollTop = spyOnProperty(root, 'scrollTop', 'get').and.returnValue(0);
    window.dispatchEvent(new Event('scroll'));
    scrollTop.and.returnValue(160);
    window.dispatchEvent(new Event('scroll'));
    fixture.detectChanges();

    const navbar: HTMLElement = fixture.nativeElement;
    expect(navbar.classList.contains('app-navbar-actions-hidden')).toBeTrue();
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    spyOn(window, 'matchMedia').and.returnValue({ ...preference, matches: true });
    spyOn(window.performance, 'now').and.returnValue(100);
    const requestFrame = spyOn(window, 'requestAnimationFrame').and.returnValue(1);
    const expandButton = navbar.querySelector<HTMLButtonElement>('.app-navbar-expand')!;
    const controlClick = jasmine.createSpy().and.callFake((event: Event) => event.stopPropagation());
    expandButton.addEventListener('click', controlClick);
    expandButton.click();
    requestFrame.calls.mostRecent().args[0](280);
    fixture.detectChanges();

    expect(controlClick).toHaveBeenCalledTimes(1);
    expect(navbar.classList.contains('app-navbar-actions-hidden')).toBeFalse();
  });
});
