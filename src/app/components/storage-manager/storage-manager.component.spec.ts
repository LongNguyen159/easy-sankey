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
import { MatMenuHarness } from '@angular/material/menu/testing';
import { MatSelectHarness } from '@angular/material/select/testing';
import { By } from '@angular/platform-browser';
import { CategoryService } from '../../services/category.service';
import { CategoryRegressionChartComponent } from '../charts/category-regression-chart/category-regression-chart.component';
import { CategoryTrendsChartComponent } from '../charts/category-trends-chart/category-trends-chart.component';
import { IncomeDistributionChartComponent } from '../charts/income-distribution-chart/income-distribution-chart.component';

import { StorageManagerComponent } from './storage-manager.component';

// cspell:words treemap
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
    const distribution = host.querySelector('app-income-distribution-chart')!;
    const groupButton = (label: string) => [...distribution.querySelectorAll<HTMLButtonElement>('mat-button-toggle button')]
      .find(button => button.textContent?.trim() === label)!;
    groupButton('Pie').click();
    fixture.detectChanges();
    expect(distribution.querySelector('[aria-label="Chart type: Total bars"]')).toBeNull();
    groupButton('Breakdown').click();
    fixture.detectChanges();
    const plot = distribution.querySelector('[echarts]')!;
    component.selectedOption = '6-months';
    component.categoryTrendView = 'stacked-area';

    const expectBefore = (first: Element, second: Element) => {
      expect(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    };
    expectBefore(host.querySelector('.finance-timeframe')!, savingsChart);
    expectBefore(host.querySelector('.finance-trend-mode')!, categoryChart);
    expectBefore(distribution.querySelector('[aria-label="Chart type: Treemap"]')!, plot);

    compact.set(true);
    fixture.detectChanges();

    expect(host.querySelector('app-savings-and-surplus-line-chart')).toBe(savingsChart);
    expect(host.querySelector('app-category-trends-chart')).toBe(categoryChart);
    expect(host.querySelectorAll('.finance-timeframe')).toHaveSize(1);
    expectBefore(host.querySelector('.finance-timeframe')!, savingsChart);
    expectBefore(categoryChart, host.querySelector('.finance-trend-mode')!);
    expect(component.selectedOption).toBe('6-months');
    expect(component.categoryTrendView).toBe('stacked-area');
    expect(distribution.querySelector('[echarts]')).toBe(plot);
    expect(distribution.querySelector('.scroll-button')).toBeNull();
    const chartType = distribution.querySelector('[aria-label="Chart type: Treemap"]')!;
    const resetZoom = [...distribution.querySelectorAll('button')].find(button => button.textContent?.trim() === 'Reset Zoom')!;
    expectBefore(plot, resetZoom);
    expectBefore(resetZoom, chartType);

    const menu = await TestbedHarnessEnvironment.loader(fixture).getHarness(
      MatMenuHarness.with({ selector: '[aria-label="Chart type: Treemap"]' }),
    );
    await menu.clickItem({ text: 'Sunburst' });
    expect(plot.classList.contains('treemap-roam')).toBeFalse();
    expect(distribution.querySelector('[aria-label="Chart type: Sunburst"]')).not.toBeNull();

    compact.set(false);
    fixture.detectChanges();
    expectBefore(host.querySelector('.finance-timeframe')!, savingsChart);
    expectBefore(host.querySelector('.finance-trend-mode')!, categoryChart);
    expectBefore(distribution.querySelector('[aria-label="Chart type: Sunburst"]')!, plot);

    compact.set(true);
    fixture.detectChanges();
    await TestbedHarnessEnvironment.loader(fixture)
      .getHarness(MatMenuHarness.with({ selector: '[aria-label="Chart type: Sunburst"]' }))
      .then(menu => menu.clickItem({ text: 'Pie' }));
    expect(distribution.querySelector('[aria-label="Chart type: Pie"]')).not.toBeNull();
    await TestbedHarnessEnvironment.loader(fixture)
      .getHarness(MatMenuHarness.with({ selector: '[aria-label="Chart type: Pie"]' }))
      .then(menu => menu.clickItem({ text: 'Stacked bars' }));
    expect(distribution.querySelector('[aria-label="Chart type: Stacked bars"]')).not.toBeNull();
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

  it('groups uncategorized trends and distributes recorded net income across expenses, investments and surplus', async () => {
    await fixture.whenStable();
    const categories = TestBed.inject(CategoryService);
    const project = (month: string, income: number, expense: number, investment = 0) => calculateMonth([
      { id: 'salary', target: 'Salary', type: EntryType.Income, value: income },
      { id: 'rent', target: 'Rent', type: EntryType.Expense, value: expense },
      { id: 'snacks', target: 'Snacks', type: EntryType.Expense, value: 30 },
      { id: 'groceries', target: 'Groceries', type: EntryType.Expense, value: 70, source: ExpenseCategory.Groceries },
      { id: 'etf', target: 'ETF purchase', type: EntryType.Investment, value: investment },
    ], month, '-', id => !!categories.get(id));
    component.showPredictions.set(false);
    component.allMonthsData = {
      '2026-09': project('2026-09', 1000, 900),
      '2026-10': project('2026-10', 3000, 900, 300),
      '2026-11': project('2026-11', 4000, 900),
    };
    component.allFilteredMonths = ['2026-09', '2026-10'];
    await component.populateChartData(component.allFilteredMonths);
    fixture.detectChanges();
    expect(component.totalExpenses).toBe(2000);
    const october = component.monthlyTrendChartData().find(month => month.month === '2026-10');
    expect(october?.totalExpenses).toBe(1000);
    expect(october?.balance).toBe(1700);
    const trend: CategoryTrendsChartComponent = fixture.debugElement.query(By.directive(CategoryTrendsChartComponent)).componentInstance;
    const trendModes = fixture.nativeElement.querySelectorAll('.finance-trend-mode mat-button-toggle button') as NodeListOf<HTMLButtonElement>;
    expect(trendModes).toHaveSize(3);
    for (const mode of trendModes) {
      mode.click();
      fixture.detectChanges();
      expect(trend.mergeOptions.series).toEqual(jasmine.arrayContaining([
        jasmine.objectContaining({ name: component.uncategorizedId, data: [930, 1230] }),
        jasmine.objectContaining({ name: ExpenseCategory.Groceries, data: [70, 70] }),
      ]));
    }

    const distribution: IncomeDistributionChartComponent =
      fixture.debugElement.query(By.directive(IncomeDistributionChartComponent)).componentInstance;
    expect(distribution.totalIncome).toBe(4000);
    expect(distribution.totalExpenses).toBe(2300);
    expect(distribution.pieChartData).toEqual(jasmine.arrayWithExactContents([
      { name: 'Rent', value: 1800 },
      { name: 'Snacks', value: 60 },
      { name: ExpenseCategory.Groceries, value: 140 },
      { name: 'ETF purchase', value: 300 },
      { name: 'Surplus', value: 1700 },
    ]));
    distribution.setExpenseDistribution(true);
    expect(distribution.barLegend.map(({ name }) => name)).toEqual(['Rent', ExpenseCategory.Groceries, 'Snacks']);
    expect(component.periodSavings()).toEqual({
      income: 4000, investments: 300, totalSavings: 2000, savingsRate: 50,
    });
  });
});
