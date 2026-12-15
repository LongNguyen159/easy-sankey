import { signal } from '@angular/core';
import { MobileLayoutService } from '../../services/mobile-layout.service';
import { calculateMonth } from '../../utils/month-calculation';
import { EntryType, ExpenseCategory } from '../models';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { DatePipe } from '@angular/common';
import { provideRouter } from '@angular/router';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { provideTestDatabase } from '../../testing/database';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { MatSelectHarness } from '@angular/material/select/testing';
import { By } from '@angular/platform-browser';
import { CategoryService } from '../../services/category.service';
import { CategoryRegressionChartComponent } from '../charts/category-regression-chart/category-regression-chart.component';

import { StorageManagerComponent } from './storage-manager.component';

describe('StorageManagerComponent', () => {
  let component: StorageManagerComponent;
  const compact = signal(false);
  let fixture: ComponentFixture<StorageManagerComponent>;

  beforeEach(async () => {
    compact.set(false);
    await TestBed.configureTestingModule({
      providers: [{ provide: MobileLayoutService, useValue: { active: compact } }, DatePipe, provideNoopAnimations(), provideRouter([]), { provide: MAT_DIALOG_DATA, useValue: {} }, { provide: MatDialogRef, useValue: { close: () => {} } }, ...provideTestDatabase()],
      imports: [StorageManagerComponent]
    })
    .compileComponents();

    fixture = TestBed.createComponent(StorageManagerComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('hides predictions by default', () => {
    expect(component.showPredictions()).toBeFalse();
  });

  it('moves compact controls without recreating the charts or resetting the timeframe', async () => {
    await fixture.whenStable();
    const host: HTMLElement = fixture.nativeElement;
    const savingsChart = host.querySelector('app-savings-and-surplus-line-chart')!;
    const categoryChart = host.querySelector('app-category-trends-chart')!;
    component.selectedOption = '6-months';
    component.categoryTrendView = 'stacked-area';

    const expectBefore = (first: Element, second: Element) => {
      expect(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    };
    expectBefore(host.querySelector('.finance-timeframe')!, savingsChart);
    expectBefore(host.querySelector('.finance-trend-mode')!, categoryChart);

    compact.set(true);
    fixture.detectChanges();

    expect(host.querySelector('app-savings-and-surplus-line-chart')).toBe(savingsChart);
    expect(host.querySelector('app-category-trends-chart')).toBe(categoryChart);
    expect(host.querySelectorAll('.finance-timeframe')).toHaveSize(1);
    expectBefore(host.querySelector('.finance-timeframe')!, savingsChart);
    expectBefore(categoryChart, host.querySelector('.finance-trend-mode')!);
    expect(component.selectedOption).toBe('6-months');
    expect(component.categoryTrendView).toBe('stacked-area');

    compact.set(false);
    fixture.detectChanges();
    expectBefore(host.querySelector('.finance-timeframe')!, savingsChart);
    expectBefore(host.querySelector('.finance-trend-mode')!, categoryChart);
  });

  it('falls back to recorded months when custom timeframe endpoints are out of bounds', async () => {
    await fixture.whenStable();
    component.showPredictions.set(false);
    component.allMonthsData = {
      '2026-09': calculateMonth([], '2026-09', '-', () => false),
      '2026-11': calculateMonth([], '2026-11', '-', () => false),
    };
    component.selectedOption = 'custom-range';

    const cases = [
      { from: '2026-08', to: '2026-10', start: '2026-09', end: '2026-10', months: ['2026-09'] },
      { from: '2026-10', to: '2026-12', start: '2026-10', end: '2026-11', months: ['2026-11'] },
      { from: '2026-12', to: '2027-01', start: '2026-11', end: '2026-11', months: ['2026-11'] },
      { from: '2026-07', to: '2026-08', start: '2026-09', end: '2026-09', months: ['2026-09'] },
      { from: '2026-08', to: '2026-12', start: '2026-09', end: '2026-11', months: ['2026-09', '2026-11'] },
    ];
    for (const { from, to, start, end, months } of cases) {
      component.startMonth = from;
      component.endMonth = to;
      await component.onDateChanges();

      expect(component.startMonth).toBe(start);
      expect(component.endMonth).toBe(end);
      expect(component.allFilteredMonths).toEqual(months);
    }
  });

  it('updates the individual spending chart when a category is searched and selected', async () => {
    await fixture.whenStable();
    component.showPredictions.set(false);
    const categories = TestBed.inject(CategoryService);
    await categories.move(ExpenseCategory.Groceries, 0);
    component.allMonthsData = {
      '2025-01': calculateMonth([
        { id: 'rent', target: 'Rent', type: EntryType.Expense, value: 500, source: ExpenseCategory.Housing },
        { id: 'groceries', target: 'Groceries', type: EntryType.Expense, value: 80, source: ExpenseCategory.Groceries },
      ], '2025-01', '-', id => !!categories.get(id)),
    };
    await component.populateChartData(['2025-01']);
    // Category analysis finishes asynchronously after the main chart data.
    await new Promise<void>(resolve => setTimeout(resolve, 0));
    fixture.detectChanges();

    const loader = TestbedHarnessEnvironment.loader(fixture);
    const picker = await loader.getHarness(MatSelectHarness.with({ selector: '[aria-label="Spending category"]' }));
    await picker.open();
    const categoryOptions = await picker.getOptions({ text: /Groceries|Housing/ });
    expect(await categoryOptions[0].getText()).toContain('Groceries & Essentials');
    expect(await categoryOptions[1].getText()).toContain('Housing');
    await (await picker.getOptions({ text: /Housing/ }))[0].click();
    await picker.open();
    const panelId = await (await picker.host()).getAttribute('aria-controls');
    const panel = document.getElementById(panelId!);
    const search = panel!.querySelector<HTMLInputElement>('input[placeholder="Search categories…"]')!;
    search.value = 'gro';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    expect(component.categorySearch.value).toBe('gro');
    const matches = await picker.getOptions({ text: /Groceries/ });
    expect(matches.length).toBe(1);
    expect(await picker.getOptions({ text: /Housing/ })).toHaveSize(0);
    await matches[0].click();

    const chart: CategoryRegressionChartComponent = fixture.debugElement.query(By.directive(CategoryRegressionChartComponent)).componentInstance;
    expect(await picker.getValueText()).toContain('Groceries');
    expect(chart.chartData.rawValues).toEqual([80]);
    expect(chart.mergeOption.series).toEqual(jasmine.arrayContaining([
      jasmine.objectContaining({ name: 'Actual Spending', data: [[0, 80]], showSymbol: true }),
    ]));
  });

  it('excludes investments from expenses while retaining them in cash surplus and weighted savings', async () => {
    const project = (month: string, income: number, expense: number, investment = 0) => calculateMonth([
      { id: 'salary', target: 'Salary', type: EntryType.Income, value: income },
      { id: 'rent', target: 'Rent', type: EntryType.Expense, value: expense },
      { id: 'etf', target: 'ETF purchase', type: EntryType.Investment, value: investment, source: 'investments' },
    ], month, '-', id => id === 'investments');
    component.showPredictions.set(false);
    component.allMonthsData = {
      '2026-09': project('2026-09', 1000, 1000),
      '2026-10': project('2026-10', 3000, 1000, 300),
      '2026-11': project('2026-11', 4000, 1000),
    };
    await component.populateChartData(['2026-09', '2026-10']);
    expect(component.totalExpenses).toBe(2000);
    const october = component.monthlyTrendChartData().find(month => month.month === '2026-10');
    expect(october?.totalExpenses).toBe(1000);
    expect(october?.balance).toBe(1700);
    expect(october?.categories).toEqual(jasmine.arrayWithExactContents([
      { name: 'Rent', value: 1000 },
      { name: 'investments', value: 300 },
    ]));
    expect(component.periodSavings()).toEqual({
      income: 4000, investments: 300, totalSavings: 2000, savingsRate: 50,
    });
  });
});
