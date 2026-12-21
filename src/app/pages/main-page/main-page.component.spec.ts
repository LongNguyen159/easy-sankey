import { CategoryService } from '../../services/category.service';
import { MobileEntryService } from '../../services/mobile-entry.service';
import { FixedCostService } from '../../services/fixed-cost.service';
import { calculateMonth } from '../../utils/month-calculation';
import { firstValueFrom } from 'rxjs';
import { signal } from '@angular/core';
import { MobileLayoutService } from '../../services/mobile-layout.service';
import { EntryType } from '../../components/models';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { DatePipe } from '@angular/common';
import { By } from '@angular/platform-browser';
import { provideRouter, Router } from '@angular/router';
import { MAT_DIALOG_DATA, MatDialog, MatDialogRef } from '@angular/material/dialog';
import { provideTestDatabase } from '../../testing/database';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { MatMenuHarness } from '@angular/material/menu/testing';

import { MainPageComponent } from './main-page.component';
import { MainPageDialogComponent } from '../../components/dialogs/main-page-dialog/main-page-dialog.component';

// cspell:words treemap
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
  it('lets compact Home change months from the navbar after scrolling past the page picker', async () => {
    mobile.set(true);
    const data = component.dataService;
    await data.ready;
    await data.selectMonth('2000-01');
    fixture.detectChanges();
    await fixture.whenStable();

    const host = fixture.nativeElement as HTMLElement;
    const navbarPicker = host.querySelector<HTMLElement>('.app-navbar-mobile-month')!;
    const pagePicker = host.querySelector<HTMLElement>('.mobile-month-picker')!;
    const navbar = host.querySelector<HTMLElement>('.app-navbar')!;
    const navbarBottom = navbar.getBoundingClientRect().bottom;
    const pickerBounds = spyOn(pagePicker, 'getBoundingClientRect')
      .and.returnValue(new DOMRect(0, navbarBottom + 1, 200, 48));
    const updateScroll = () => {
      window.dispatchEvent(new Event('scroll'));
      fixture.detectChanges();
    };

    updateScroll();
    expect(navbarPicker.hasAttribute('inert')).toBeTrue();

    pickerBounds.and.returnValue(new DOMRect(0, navbarBottom - 49, 200, 48));
    updateScroll();
    expect(navbarPicker.hasAttribute('inert')).toBeFalse();
    expect(navbarPicker.querySelector('.month-picker-trigger')?.textContent).toContain('Jan 2000');

    navbarPicker.querySelector<HTMLButtonElement>('[aria-label="Next month"]')!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(component.entriesOfOneMonth.month).toBe('2000-02');
    expect(pagePicker.querySelector('.month-picker-trigger')?.textContent).toContain('Feb 2000');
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

  it('closes stacked dialogs and sheets before revealing an entry in the collapsed mobile list', async () => {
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

    const dialog = TestBed.inject(MatDialog);
    const details = dialog.open(MainPageDialogComponent, { data: { monthData: component.entriesOfOneMonth } });
    details.componentRef!.changeDetectorRef.detectChanges();
    const editEntries = Array.from(document.querySelectorAll<HTMLButtonElement>('app-main-page-dialog button'))
      .find(button => button.textContent?.trim() === 'Edit entries')!;
    editEntries.click();
    await fixture.whenStable();
    const edit = spyOn(TestBed.inject(MobileEntryService), 'edit').and.callThrough();
    document.querySelector<HTMLButtonElement>(`app-mobile-entry-list-sheet ${target} .entry-edit`)!.click();
    await edit.calls.mostRecent().returnValue;
    fixture.detectChanges();
    await fixture.whenStable();
    const sheet = document.querySelector<HTMLElement>('app-mobile-entry-sheet')!;
    const reveal = Array.from(sheet.querySelectorAll('button'))
      .find(button => button.textContent?.includes('Reveal in list'))!;
    window.scrollTo({ top: 0, behavior: 'instant' });
    const closed = firstValueFrom(dialog.getDialogById('mobile-entry')!.afterClosed());
    reveal.click();
    await closed;
    await fixture.whenStable();
    fixture.detectChanges();
    await new Promise<void>(resolve => {
      requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    });
    fixture.detectChanges();

    expect(dialog.openDialogs).toEqual([]);
    expect(window.scrollY).toBeGreaterThan(0);
    expect(host.querySelector('button[aria-expanded="true"]')?.textContent).toContain('Show less');
    const row = host.querySelector<HTMLElement>(target)!;
    expect(row.querySelector('.entry-highlighted')).not.toBeNull();
    expect(row.getBoundingClientRect().bottom).toBeLessThanOrEqual(window.innerHeight);
    expect(row.getBoundingClientRect().top).toBeGreaterThanOrEqual(0);
  });

  it('drills into compact Sankey groups, switches charts, and keeps reveals in the full chart', async () => {
    const host = fixture.nativeElement as HTMLElement;
    const findButton = (label: string) => [...host.querySelectorAll('button')]
      .find(button => button.textContent?.includes(label))!;
    const month = '2000-01';
    const salary = { id: 'salary', target: 'Salary', type: EntryType.Income, value: 1000 };
    const groceries = { id: 'groceries', target: 'Groceries', type: EntryType.Expense, value: 50 };
    const data = component.dataService;
    mobile.set(true);
    await data.ready;
    await data.selectMonth(month);
    await data.saveMonthDraft([salary, groceries], month);
    await TestBed.inject(Router).navigateByUrl('/?view=sankey');
    fixture.detectChanges();

    expect(host.querySelector('app-mobile-sankey-overview')).not.toBeNull();
    expect(host.querySelector('app-sankey-chart')).toBeNull();
    const distribution = host.querySelector('app-income-distribution-chart')!;
    const overview = host.querySelector('app-mobile-sankey-overview')!;
    expect(overview.compareDocumentPosition(distribution) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(distribution.querySelector('[aria-label="Chart type: Total bars"]')).not.toBeNull();

    const barChart = fixture.debugElement.query(By.css('app-income-distribution-chart [echarts]'));
    barChart.triggerEventHandler('chartClick', { seriesType: 'bar', data: { name: 'Groceries', value: 50 } });
    fixture.detectChanges();
    const barSheet = document.querySelector<HTMLElement>('app-sankey-breakdown-sheet')!;
    expect(barSheet.querySelector('h2')?.textContent).toContain('Groceries');
    const barSheetRef = TestBed.inject(MatDialog).openDialogs.at(-1)!;
    const barSheetClosed = firstValueFrom(barSheetRef.afterClosed());
    barSheetRef.close();
    await barSheetClosed;

    const loader = TestbedHarnessEnvironment.loader(fixture);
    const chartMenu = await loader.getHarness(MatMenuHarness.with({ selector: '[aria-label="Chart type: Total bars"]' }));
    await chartMenu.clickItem({ text: 'Treemap' });
    const treemap = distribution.querySelector('app-treemap-chart')!;
    expect(treemap.querySelector('[echarts]')?.classList.contains('treemap-roam')).toBeTrue();
    expect(treemap.querySelector('app-chart-view-menu')).toBeNull();
    expect(distribution.querySelectorAll('app-chart-view-menu')).toHaveSize(1);
    await chartMenu.clickItem({ text: 'Total bars' });

    const browse = () => {
      findButton('Browse groups').click();
      fixture.detectChanges();
      return document.querySelector<HTMLElement>('app-sankey-breakdown-sheet')!;
    };
    const sheetButton = (sheet: HTMLElement, label: string) => [...sheet.querySelectorAll('button')]
      .find(button => button.textContent?.includes(label))!;
    expect(findButton('Uncategorised')).toBeUndefined();
    const sheet = browse();
    expect(sheet.closest('.app-touch-sheet')).not.toBeNull();
    sheetButton(sheet, 'Uncategorised').click();
    fixture.detectChanges();
    expect(sheet.querySelector('h2')?.textContent).toContain('Uncategorised');
    sheet.querySelector<HTMLButtonElement>('[aria-label="Back to groups"]')!.click();
    fixture.detectChanges();
    expect(sheet.querySelector('h2')?.textContent).toContain('Browse groups');
    sheetButton(sheet, 'Uncategorised').click();
    const edit = spyOn(TestBed.inject(MobileEntryService), 'edit').and.callThrough();
    const largerExpense = { ...groceries, id: 'larger', target: 'Larger expense', value: 100 };
    await data.saveMonthDraft([salary, { ...groceries, target: 'Weekly groceries' }, largerExpense], month);
    fixture.detectChanges();
    const entryButton = [...sheet.querySelectorAll('button')]
      .find(button => button.textContent?.includes('Weekly groceries'))!;
    expect(sheet.querySelector('.flow-entries button')?.textContent).toContain('Larger expense');
    entryButton.click();
    await edit.calls.mostRecent().returnValue;
    fixture.detectChanges();
    const editor = TestBed.inject(MatDialog).getDialogById('mobile-entry');
    expect(editor).toBeDefined();
    expect(edit).toHaveBeenCalledOnceWith(month, 'groceries');
    expect(document.querySelector('app-sankey-breakdown-sheet')).toBe(sheet);
    const editorClosed = firstValueFrom(editor!.afterClosed());
    editor!.close();
    await editorClosed;
    expect(sheet.querySelector('h2')?.textContent).toContain('Uncategorised');

    findButton('Full Sankey').click();
    fixture.detectChanges();
    expect(host.querySelector('app-sankey-chart')).not.toBeNull();
    expect(host.querySelector('.sankey-resize-handle')).toBeNull();
    expect(host.querySelector('app-mobile-sankey-overview')).toBeNull();
    expect(component.entriesOfOneMonth.month).toBe(month);
    findButton('Overview').click();
    fixture.detectChanges();

    const categoryIds = TestBed.inject(CategoryService).categories().slice(0, 3).map(category => category.value);
    const categoryExpenses = categoryIds.map((source, index) => ({
      id: `larger-${index}`, target: `Larger expense ${index}`, type: EntryType.Expense, value: 100, source,
    }));
    await data.saveMonthDraft([salary, groceries, ...categoryExpenses], month);
    fixture.detectChanges();
    const groups = browse();
    expect(sheetButton(groups, 'Other spending')).toBeDefined();
    expect(sheetButton(groups, 'Uncategorised')).toBeUndefined();
    groups.querySelector<HTMLButtonElement>('[aria-label="Close breakdown"]')!.click();
    await fixture.whenStable();
    fixture.detectChanges();

    const scroll = spyOn(HTMLElement.prototype, 'scrollIntoView');
    data.chartEntryReveal.set({ month, id: 'groceries' });
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(host.querySelector('app-sankey-chart')).not.toBeNull();
    expect(scroll).toHaveBeenCalled();
    data.chartEntryReveal.set(null);
    fixture.detectChanges();
    expect(host.querySelector('app-sankey-chart')).not.toBeNull();

    findButton('Overview').click();
    fixture.detectChanges();
    sheetButton(browse(), 'Other spending').click();
    fixture.detectChanges();
    component.entriesOfOneMonth = calculateMonth([salary, groceries], '2000-02', '-', () => false);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(document.querySelector('app-sankey-breakdown-sheet')).toBeNull();
    findButton('Full Sankey').click();
    fixture.detectChanges();
    await TestBed.inject(Router).navigateByUrl('/');
    fixture.detectChanges();
    await TestBed.inject(Router).navigateByUrl('/?view=sankey');
    fixture.detectChanges();
    expect(host.querySelector('app-mobile-sankey-overview')).not.toBeNull();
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
    const data = component.dataService;
    const month = '2000-01';
    const entry = { id: 'groceries', type: EntryType.Expense, target: 'Groceries', value: 20 };
    await data.ready;
    await data.selectMonth(month);
    await data.saveMonthDraft([entry], month);
    await TestBed.inject(MobileEntryService).edit(month, entry.id);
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

  it('shows spending budgets on desktop and compact Sankey, with a radar chart at three', async () => {
    const data = component.dataService;
    const month = '2026-11';
    await data.ready;
    await data.selectMonth(month);
    const envelopes = [
      {id: 'holiday', name: 'Holiday', budget: 200},
      {id: 'food', name: 'Food', budget: 0},
      {id: 'unused', name: 'Unused budget', budget: 100},
    ];
    await data.saveEnvelopes(month, envelopes, [
      {id: 'revolut', name: 'Revolut spending', budget: 500, isGlobal: true},
    ]);
    const entries = [
      {id: 'salary', type: EntryType.Income, target: 'Salary', value: 1000},
      {id: 'dinner', type: EntryType.Expense, target: 'Dinner', value: 40, envelopeId: 'revolut'},
      {id: 'tickets', type: EntryType.Expense, target: 'Tickets', value: 210, envelopeId: 'holiday'},
      {id: 'lunch', type: EntryType.Expense, target: 'Lunch', value: 15, envelopeId: 'food'},
    ];

    for (const spendingBudgetCount of [2, 3]) {
      await data.saveMonthDraft(entries.slice(0, spendingBudgetCount + 1), month);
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

    mobile.set(true);
    await TestBed.inject(Router).navigateByUrl('/?view=sankey');
    fixture.detectChanges();
    await fixture.whenStable();

    const section: HTMLElement = fixture.nativeElement.querySelector('[aria-label="Budgets"]');
    expect(section.querySelectorAll('progress').length).toBe(3);
    expect(section.textContent).not.toContain('Unused budget');
  });
});
