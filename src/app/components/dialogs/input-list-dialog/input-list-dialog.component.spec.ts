import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { DatePipe } from '@angular/common';
import { provideRouter } from '@angular/router';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { testDatabase } from '../../../testing/database';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { DataService } from '../../../services/data.service';
import { InputListComponent } from '../../input-list/input-list.component';
import { EntryType } from '../../models';
import { By } from '@angular/platform-browser';

import { InputListDialogComponent } from './input-list-dialog.component';

describe('InputListDialogComponent', () => {
  let component: InputListDialogComponent;
  let fixture: ComponentFixture<InputListDialogComponent>;
  let fake: ReturnType<typeof testDatabase>;

  beforeEach(async () => {
    fake = testDatabase();
    await TestBed.configureTestingModule({
      providers: [DatePipe, provideNoopAnimations(), provideRouter([]), { provide: MAT_DIALOG_DATA, useValue: {} }, { provide: MatDialogRef, useValue: { close: () => {} } }, ...fake.providers],
      imports: [InputListDialogComponent]
    })
    .compileComponents();

    fixture = TestBed.createComponent(InputListDialogComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('scrolls to the new row only when it is outside the visible editor area', async () => {
    const data = TestBed.inject(DataService);
    await data.ready;
    const month = '2026-03';
    fake.months.set(month, {
      month, lastUpdated: '2026-03-01T00:00:00.000Z', revision: 1,
      entries: Array.from({ length: 16 }, (_, index) => ({
        id: `expense-${index}`, type: EntryType.Expense, target: `Expense ${index}`, value: 10,
      })),
    });
    await data.selectMonth(month);

    fixture.destroy();
    fixture = TestBed.createComponent(InputListDialogComponent);
    const dialog: HTMLElement = fixture.nativeElement;
    dialog.style.cssText = 'display:block;height:480px;width:1000px';
    fixture.detectChanges();
    const editor = fixture.debugElement.query(By.directive(InputListComponent)).componentInstance as InputListComponent;
    const selectedDate = data.selectedActiveDate;
    await editor.onMonthChanges({ previousMonth: selectedDate, currentMonth: selectedDate });
    fixture.detectChanges();
    const viewport = dialog.querySelector<HTMLElement>('.entry-sections-scroll')!;
    viewport.scrollTop = viewport.scrollHeight;
    const previousScrollTop = viewport.scrollTop;
    expect(previousScrollTop).toBeGreaterThan(0);

    const addEntry = dialog.querySelector<HTMLButtonElement>('.entry-toolbar-container button.app-button-primary')!;
    addEntry.click();
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));

    const name = Array.from(viewport.querySelectorAll<HTMLInputElement>('input[data-entry-id]'))
      .find(input => input.value === '')!;
    const row = name.closest<HTMLElement>('.entry-editor-row')!;
    expect(viewport.scrollTop).toBeLessThan(previousScrollTop);
    expect(row.getBoundingClientRect().top).toBeGreaterThanOrEqual(viewport.getBoundingClientRect().top - 1);
    expect(row.getBoundingClientRect().top).toBeLessThan(viewport.getBoundingClientRect().bottom);
    expect(document.activeElement).toBe(name);

    viewport.scrollTop = 0;
    const scrollBy = spyOn(viewport, 'scrollBy').and.callThrough();
    addEntry.click();
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));

    expect(scrollBy).not.toHaveBeenCalled();
    expect(viewport.scrollTop).toBe(0);
  });

  it('highlights the requested entry on the first render, then scrolls its row into view without focusing a field', async () => {
    const data = TestBed.inject(DataService);
    await data.ready;
    const month = '2026-03';
    fake.months.set(month, {
      month, lastUpdated: '2026-03-01T00:00:00.000Z', revision: 1,
      entries: [
        ...Array.from({ length: 16 }, (_, index) => ({
          id: `expense-${index}`, type: EntryType.Expense, target: `Expense ${index}`, value: 10,
        })),
        { id: 'coffee', type: EntryType.Expense, target: 'Coffee', value: 5 },
      ],
    });
    await data.selectMonth(month);

    fixture.destroy();
    TestBed.inject(MAT_DIALOG_DATA).initialEntryId = 'coffee';
    fixture = TestBed.createComponent(InputListDialogComponent);
    fixture.nativeElement.style.cssText = 'display:block;height:480px;width:1000px';
    fixture.detectChanges();

    const viewport = fixture.nativeElement.querySelector('.entry-sections-scroll') as HTMLElement;
    const input = fixture.nativeElement.querySelector('[data-entry-id="coffee"]') as HTMLInputElement;
    const row = input.closest<HTMLElement>('.entry-editor-row')!;
    expect(row.style.backgroundColor).toContain('color-mix');
    expect(getComputedStyle(row).borderRadius).toBe('16px');

    await fixture.whenStable();
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    expect(viewport.scrollTop).toBeGreaterThan(0);
    expect(row.getBoundingClientRect().top).toBeGreaterThanOrEqual(viewport.getBoundingClientRect().top - 1);
    expect(row.getBoundingClientRect().bottom).toBeLessThanOrEqual(viewport.getBoundingClientRect().bottom + 1);
    expect(document.activeElement).toBe(row);
    expect(row.querySelector('.mat-focused')).toBeNull();
  });

  it('focuses search with Command+F and consumes Escape only in the search field', async () => {
    await TestBed.inject(DataService).ready;
    fixture.detectChanges();

    const dialog: HTMLElement = fixture.nativeElement;
    const search = dialog.querySelector<HTMLInputElement>('[aria-label="Search entries"]')!;
    const close = dialog.querySelector<HTMLButtonElement>('[aria-label="Close entries dialog"]')!;
    const find = new KeyboardEvent('keydown', { key: 'f', metaKey: true, bubbles: true, cancelable: true });

    close.focus();
    close.dispatchEvent(find);
    expect(find.defaultPrevented).toBeTrue();
    expect(document.activeElement).toBe(search);

    search.value = 'Dinner';
    search.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    const onEscape = jasmine.createSpy('onEscape');
    dialog.addEventListener('keydown', onEscape);
    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    search.dispatchEvent(escape);
    fixture.detectChanges();

    expect(search.value).toBe('');
    expect(document.activeElement).toBe(search);
    expect(onEscape).not.toHaveBeenCalled();

    close.focus();
    close.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(onEscape).toHaveBeenCalledTimes(1);
  });

  it('opens the clipboard menu from empty dialog space', async () => {
    await TestBed.inject(DataService).ready;
    fixture.detectChanges();

    const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 });
    fixture.nativeElement.querySelector('mat-dialog-content').dispatchEvent(event);
    fixture.detectChanges();

    expect(event.defaultPrevented).toBeTrue();
    const menu = document.querySelector('[role="menu"][aria-label="Entry actions"]');
    expect(menu?.querySelector('button')?.textContent).toContain('Add new entries');
    expect(menu?.textContent).toContain('Paste');
    expect(menu?.querySelector('button[disabled]')?.textContent).toContain('Copy all entries');
  });

  it('renders the title and entry rows after asynchronous data arrives without another click', async () => {
    const data = TestBed.inject(DataService);
    await data.ready;
    fixture.autoDetectChanges();
    await fixture.whenStable();
    for (const [month, name, amount] of [
      ['2026-03', 'March salary', 1000],
      ['2026-04', 'April salary', 2000],
    ] as const) {
      fake.months.set(month, {
        month, lastUpdated: `${month}-01T00:00:00.000Z`, revision: 1,
        entries: [{id: month, type: EntryType.Income, target: name, value: amount}],
      });
    }
    for (const [month, title, name, amount] of [
      ['2026-03', 'Mar 2026', 'March salary', '1000'],
      ['2026-04', 'Apr 2026', 'April salary', '2000'],
    ]) {
      // Update the service asynchronously without a template event.
      await Promise.resolve();
      await data.selectMonth(month);
      await fixture.whenStable();
      const element: HTMLElement = fixture.nativeElement;
      expect(element.querySelector('[mat-dialog-title]')?.textContent).toContain(title);
      expect(element.querySelector('[mat-dialog-title] [role="status"]')?.textContent).toBe('Saved');
      const names = Array.from(element.querySelectorAll<HTMLInputElement>('input[formControlName="target"]'));
      const amounts = Array.from(element.querySelectorAll<HTMLInputElement>('input[formControlName="value"]'));
      expect(names.map(input => input.value)).toEqual([name]);
      expect(amounts.map(input => input.value)).toEqual([amount]);
    }
  });
});
