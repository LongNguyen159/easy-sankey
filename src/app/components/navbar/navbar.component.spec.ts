import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { DatePipe } from '@angular/common';
import { provideRouter, Router } from '@angular/router';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { testDatabase } from '../../testing/database';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { DataService } from '../../services/data.service';
import { DialogsService } from '../../services/dialogs.service';
import { RoutePath } from '../models';

import { NavbarComponent } from './navbar.component';

describe('NavbarComponent', () => {
  let component: NavbarComponent;
  let fixture: ComponentFixture<NavbarComponent>;
  let database: ReturnType<typeof testDatabase>;

  beforeEach(async () => {
    database = testDatabase();
    await TestBed.configureTestingModule({
      providers: [DatePipe, provideNoopAnimations(), provideRouter([]), { provide: MAT_DIALOG_DATA, useValue: {} }, { provide: MatDialogRef, useValue: { close: () => {} } }, ...database.providers],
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
    const futureOption = groups[1]?.querySelector<HTMLElement>('mat-option');
    expect(futureOption?.textContent).toContain('Jan 2027');
    futureOption?.click();
    await fixture.whenStable();
    expect(selectMonth).toHaveBeenCalledOnceWith('2027-01');
    expect(openEditor).toHaveBeenCalledOnceWith('coffee');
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
    const expandButton = navbar.querySelector<HTMLButtonElement>('.app-navbar-expand')!;
    const controlClick = jasmine.createSpy().and.callFake((event: Event) => event.stopPropagation());
    expandButton.addEventListener('click', controlClick);
    expandButton.click();
    fixture.detectChanges();

    expect(controlClick).toHaveBeenCalledTimes(1);
    expect(navbar.classList.contains('app-navbar-actions-hidden')).toBeFalse();
  });
});
