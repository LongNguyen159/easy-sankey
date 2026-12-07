import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { DatePipe } from '@angular/common';
import { provideRouter } from '@angular/router';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { testDatabase } from '../../../testing/database';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NgZone } from '@angular/core';
import { DataService } from '../../../services/data.service';
import { EntryType } from '../../models';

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

  it('renders the requested entry highlighted on the first frame and focuses its name', async () => {
    const data = TestBed.inject(DataService);
    await data.ready;
    const month = '2026-03';
    fake.months.set(month, {
      month, lastUpdated: '2026-03-01T00:00:00.000Z', revision: 1,
      entries: [{ id: 'coffee', type: EntryType.Expense, target: 'Coffee', value: 5 }],
    });
    await data.selectMonth(month);

    fixture.destroy();
    TestBed.inject(MAT_DIALOG_DATA).initialEntryId = 'coffee';
    fixture = TestBed.createComponent(InputListDialogComponent);
    fixture.detectChanges();

    const input = fixture.nativeElement.querySelector('[data-entry-id="coffee"]') as HTMLInputElement;
    const row = input.closest<HTMLElement>('.entry-editor-row')!;
    expect(row.style.backgroundColor).toContain('color-mix');

    await fixture.whenStable();
    expect(document.activeElement).toBe(input);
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
      // Match an Electron response outside Angular; do not click or force detection.
      await TestBed.inject(NgZone).runOutsideAngular(async () => {
        await Promise.resolve();
        await data.selectMonth(month);
      });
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
