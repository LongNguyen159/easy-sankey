import { MobileEntryService } from '../../services/mobile-entry.service';
import { FixedCostService } from '../../services/fixed-cost.service';
import { calculateMonth } from '../../utils/month-calculation';
import { firstValueFrom } from 'rxjs';
import { signal } from '@angular/core';
import { MobileLayoutService } from '../../services/mobile-layout.service';
import { EntryType } from '../../components/models';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { DatePipe } from '@angular/common';
import { provideRouter } from '@angular/router';
import { MAT_DIALOG_DATA, MatDialog, MatDialogRef } from '@angular/material/dialog';
import { provideTestDatabase } from '../../testing/database';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { MainPageComponent } from './main-page.component';

describe('MainPageComponent', () => {
  let component: MainPageComponent;
  let fixture: ComponentFixture<MainPageComponent>;
  const mobile = signal(false);

  beforeEach(async () => {
    mobile.set(false);
    await TestBed.configureTestingModule({
      providers: [{ provide: MobileLayoutService, useValue: { active: mobile } }, DatePipe, provideNoopAnimations(), provideRouter([]), { provide: MAT_DIALOG_DATA, useValue: {} }, { provide: MatDialogRef, useValue: { close: () => {} } }, ...provideTestDatabase()],
      imports: [MainPageComponent]
    })
    .compileComponents();

    fixture = TestBed.createComponent(MainPageComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
  it('applies and updates recurring templates on mobile Home for the selected month', async () => {
    mobile.set(true);
    const data = component.dataService;
    const templates = TestBed.inject(FixedCostService);
    const salary = { id: 'template', type: EntryType.Income, target: 'Salary', value: 1000 };
    const rent = { id: 'rent-template', type: EntryType.Expense, target: 'Rent', value: 500 };
    const internet = { id: 'internet-template', type: EntryType.Expense, target: 'Internet', value: 30 };
    const groceries = { id: 'groceries', type: EntryType.Expense, target: 'Groceries', value: 20 };
    const month = '2000-01';
    await data.ready;
    await data.selectMonth(month);
    await data.saveMonthDraft([groceries], month);
    await templates.save([salary, rent]);
    const apply = spyOn(data, 'applyMonthlyRecurring').and.callThrough();

    const recurringButton = () => [...fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>]
      .find(button => button.textContent?.includes('Monthly Recurring'))!;
    fixture.detectChanges();
    expect(recurringButton().textContent).toContain('Apply Monthly Recurring');
    const openConfirmation = async () => {
      recurringButton().click();
      await fixture.whenStable();
      fixture.detectChanges();
      return document.querySelector<HTMLElement>('app-confirm-dialog')!;
    };

    let confirmation = await openConfirmation();
    expect(confirmation.textContent).toContain('January 2000');
    const updates = confirmation.querySelector<HTMLElement>('#confirm-updates')!;
    const showUpdates = confirmation.querySelector<HTMLButtonElement>('button[mat-button]')!;
    expect(showUpdates.textContent).toContain('Show updates');
    expect(updates.hidden).toBeTrue();
    showUpdates.click();
    fixture.detectChanges();
    expect(updates.hidden).toBeFalse();
    expect(updates.querySelector('th[scope=row]')?.textContent).toContain('Salary');
    expect(updates.querySelector('td .added')).not.toBeNull();
    confirmation.querySelector<HTMLButtonElement>('button[mat-stroked-button]')!.click();
    await apply.calls.mostRecent().returnValue;
    expect(component.entriesOfOneMonth.rawInput.map(entry => entry.target)).toEqual(['Groceries']);

    fixture.detectChanges();
    confirmation = await openConfirmation();
    confirmation.querySelector<HTMLButtonElement>('button[mat-flat-button]')!.click();
    await apply.calls.mostRecent().returnValue;
    await fixture.whenStable();
    fixture.detectChanges();
    expect(apply).toHaveBeenCalledWith(month);
    expect(component.entriesOfOneMonth.rawInput.map(entry => entry.target)).toEqual(['Groceries', 'Salary', 'Rent']);

    const savedSalary = component.entriesOfOneMonth.rawInput[1];
    await templates.save([{ ...salary, value: 1200 }, internet]);
    fixture.detectChanges();
    expect(recurringButton().textContent).toContain('Update Monthly Recurring');

    confirmation = await openConfirmation();
    expect(confirmation.textContent).toContain('1 addition, 1 update, 1 deletion');
    confirmation.querySelector<HTMLButtonElement>('button[mat-button]')!.click();
    fixture.detectChanges();
    const comparisonRows = [...confirmation.querySelectorAll('tbody tr')];
    expect(comparisonRows.map(row => row.querySelector('th')?.textContent?.trim()))
      .toEqual(['Salary', 'Internet', 'Rent']);
    expect(comparisonRows[0].querySelector('td .changed')).not.toBeNull();
    expect(comparisonRows[1].querySelector('td .added')).not.toBeNull();
    expect(comparisonRows[2].querySelector('td .removed')?.textContent).toBe('Deleted');
    confirmation.querySelector<HTMLButtonElement>('button[mat-flat-button]')!.click();
    await apply.calls.mostRecent().returnValue;
    await fixture.whenStable();
    fixture.detectChanges();
    expect(component.entriesOfOneMonth.rawInput.map(entry => entry.value)).toEqual([20, 1200, 30]);
    expect(component.entriesOfOneMonth.rawInput[1].id).toBe(savedSalary.id);

    const updated = component.entriesOfOneMonth.rawInput;
    recurringButton().click();
    await apply.calls.mostRecent().returnValue;
    expect(component.entriesOfOneMonth.rawInput).toBe(updated);

    await templates.save([]);
    fixture.detectChanges();
    confirmation = await openConfirmation();
    expect(confirmation.textContent).toContain('0 additions, 0 updates, 2 deletions');
    confirmation.querySelector<HTMLButtonElement>('button[mat-flat-button]')!.click();
    await apply.calls.mostRecent().returnValue;
    expect(component.entriesOfOneMonth.rawInput).toEqual([jasmine.objectContaining(groceries)]);
  });

  it('scrolls to an entry revealed from its sheet while the mobile list is collapsed', async () => {
    mobile.set(true);
    const data = component.dataService;
    const month = '2000-01';
    const entries = Array.from({ length: 30 }, (_, index) => ({
      id: `expense-${index}`, target: `Expense ${index}`, type: EntryType.Expense,
      value: 10, lastEditedAt: 30 - index,
    }));
    await data.ready;
    await data.selectMonth(month);
    await data.saveMonthDraft(entries, month);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const target = '[data-entry-id="expense-29"]';
    expect(host.querySelector(target)).toBeNull();

    await TestBed.inject(MobileEntryService).edit(month, 'expense-29');
    fixture.detectChanges();
    await fixture.whenStable();
    const sheet = document.querySelector<HTMLElement>('app-mobile-entry-sheet')!;
    const reveal = Array.from(sheet.querySelectorAll('button'))
      .find(button => button.textContent?.includes('Reveal in list'))!;
    window.scrollTo({ top: 0, behavior: 'instant' });
    const closed = firstValueFrom(TestBed.inject(MatDialog).getDialogById('mobile-entry')!.afterClosed());
    reveal.click();
    await closed;
    await fixture.whenStable();
    fixture.detectChanges();
    await new Promise<void>(resolve => {
      requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    });
    fixture.detectChanges();

    expect(window.scrollY).toBeGreaterThan(0);
    expect(host.querySelector('button[aria-expanded="true"]')?.textContent).toContain('Show less');
    const row = host.querySelector<HTMLElement>(target)!;
    expect(row.querySelector('.entry-highlighted')).not.toBeNull();
    expect(row.getBoundingClientRect().bottom).toBeLessThanOrEqual(window.innerHeight);
    expect(row.getBoundingClientRect().top).toBeGreaterThanOrEqual(0);
  });

  it('keeps the compact entry draft when desktop charts take over after a resize', async () => {
    mobile.set(true);
    await component.dataService.ready;
    fixture.detectChanges();
    const host: HTMLElement = fixture.nativeElement;
    expect(host.querySelector('app-sankey-chart')).toBeNull();
    expect(host.querySelector('.app-mobile-tab-bar')).not.toBeNull();
    expect(host.querySelector('.app-navbar-drag-surface')).toBeNull();

    host.querySelector<HTMLButtonElement>('.mobile-add-entry')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    const dialog = TestBed.inject(MatDialog).getDialogById('mobile-entry');
    const amount = document.querySelector<HTMLInputElement>('[data-mobile-amount]')!;
    amount.value = '12,50';
    amount.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    mobile.set(false);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(host.querySelector('app-sankey-chart')).not.toBeNull();
    expect(host.querySelector('.app-navbar-drag-surface')).not.toBeNull();
    expect(TestBed.inject(MatDialog).getDialogById('mobile-entry')).toBe(dialog);
    expect(document.querySelector<HTMLInputElement>('[data-mobile-amount]')?.value).toBe('12,50');
    dialog?.close();
    await fixture.whenStable();
  });

  it('keeps the entry sheet height when switching type with details expanded', async () => {
    mobile.set(true);
    await component.dataService.ready;
    fixture.detectChanges();
    fixture.nativeElement.querySelector('.mobile-add-entry').click();
    fixture.detectChanges();
    await fixture.whenStable();

    const sheet = document.querySelector<HTMLElement>('app-mobile-entry-sheet')!;
    sheet.querySelector<HTMLElement>('mat-expansion-panel-header')!.click();
    fixture.detectChanges();
    await fixture.whenStable();

    const category = sheet.querySelector('#mobile-entry-category + mat-select');
    const budget = sheet.querySelector('#mobile-entry-budget + mat-select');
    const height = sheet.getBoundingClientRect().height;
    const types = sheet.querySelectorAll<HTMLButtonElement>('mat-button-toggle button');
    types[1].click();
    fixture.detectChanges();
    await fixture.whenStable();

    expect(sheet.getBoundingClientRect().height).toBeCloseTo(height, 0);
    expect(sheet.querySelector('#mobile-entry-category + mat-select')).toBe(category);
    expect(category?.getAttribute('aria-disabled')).toBe('true');
    expect(sheet.querySelector('#mobile-entry-budget + mat-select')).toBe(budget);
    expect(budget?.getAttribute('aria-disabled')).toBe('true');
    TestBed.inject(MatDialog).getDialogById('mobile-entry')?.close();
    await fixture.whenStable();
  });

  it('shows bars for spending budgets and adds the radar chart at three', async () => {
    await component.dataService.ready;
    const envelopes = [
      {id: 'revolut', name: 'Revolut spending', budget: 500, isGlobal: true},
      {id: 'holiday', name: 'Holiday', budget: 200},
      {id: 'food', name: 'Food', budget: 0},
      {id: 'unused', name: 'Unused budget', budget: 100},
    ];
    const entries = [
      {id: 'salary', type: EntryType.Income, target: 'Salary', value: 1000},
      {id: 'dinner', type: EntryType.Expense, target: 'Dinner', value: 40, envelopeId: 'revolut'},
      {id: 'tickets', type: EntryType.Expense, target: 'Tickets', value: 210, envelopeId: 'holiday'},
      {id: 'lunch', type: EntryType.Expense, target: 'Lunch', value: 15, envelopeId: 'food'},
    ];

    for (const spendingBudgetCount of [2, 3]) {
      const month = calculateMonth(entries.slice(0, spendingBudgetCount + 1), '2026-11', '-', () => false, envelopes);
      component.entriesOfOneMonth = month;
      component.pieChartDataNetto = month.pieData;
      fixture.detectChanges();

      const section: HTMLElement = fixture.nativeElement.querySelector('[aria-label="Budgets"]');
      const bars = section.querySelectorAll<HTMLProgressElement>('progress');
      expect(bars.length).toBe(spendingBudgetCount);
      expect(bars[0].value).toBeCloseTo(0.08);
      expect(bars[1].value).toBe(1);
      expect(section.textContent).not.toContain('Unused budget');
      expect(section.querySelectorAll('app-budget-radar-chart').length).toBe(spendingBudgetCount === 3 ? 1 : 0);
      if (spendingBudgetCount === 3) {
        expect(bars[2].value).toBe(1);
      }
    }
  });
});
