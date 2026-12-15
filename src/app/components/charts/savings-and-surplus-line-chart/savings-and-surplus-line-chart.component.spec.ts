import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { DatePipe } from '@angular/common';
import { provideRouter } from '@angular/router';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { provideTestDatabase } from '../../../testing/database';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { SavingsAndSurplusLineChartComponent } from './savings-and-surplus-line-chart.component';

describe('SavingsAndSurplusLineChartComponent', () => {
  let component: SavingsAndSurplusLineChartComponent;
  let fixture: ComponentFixture<SavingsAndSurplusLineChartComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      providers: [DatePipe, provideNoopAnimations(), provideRouter([]), { provide: MAT_DIALOG_DATA, useValue: {} }, { provide: MatDialogRef, useValue: { close: () => {} } }, ...provideTestDatabase()],
      imports: [SavingsAndSurplusLineChartComponent]
    })
    .compileComponents();

    fixture = TestBed.createComponent(SavingsAndSurplusLineChartComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('plots a separate savings forecast under the same legend item as actual savings', () => {
    const actual = {
      month: '2026-10', isMissing: false, isPrediction: false, surplus: -500, balance: -500,
      totalNetIncome: 2500, totalExpenses: 3000, categories: [],
      savings: { investments: 200, totalSavings: -300, savingsRate: -12 },
    };
    component.chartData = [
      actual,
      { ...actual, month: '2026-11', isMissing: true },
      {
        ...actual, month: '2026-12', isPrediction: true,
        savings: { investments: 200, totalSavings: 400, savingsRate: 16 },
      },
    ];
    component.updateChart();

    const series = component.mergeOptions.series as Array<{ id: string; name: string; data: unknown[] }>;
    expect(series.find(item => item.id === 'savings-rate')).toEqual(jasmine.objectContaining({
      name: 'Savings rate',
      yAxisIndex: 1,
      data: [[0, -12], [1, null], [2, null]],
    }));
    expect(series.find(item => item.id === 'forecast-savings-rate')).toEqual(jasmine.objectContaining({
      name: 'Savings rate',
      yAxisIndex: 1,
      data: [[0, null], [1, null], [2, 16]],
      lineStyle: jasmine.objectContaining({ type: 'dashed' }),
    }));
    expect(series.find(item => item.id === 'monthly-savings')?.data).toEqual([
      { value: [0, -300], visualMap: false },
      { value: [1, null], visualMap: false },
      { value: [2, null], visualMap: false },
    ]);
    expect(series.find(item => item.id === 'forecast-monthly-savings')).toEqual(jasmine.objectContaining({
      name: 'Monthly savings',
      data: [
        { value: [0, -300], visualMap: false },
        { value: [2, 400], visualMap: false },
      ],
      lineStyle: jasmine.objectContaining({ type: 'dashed' }),
    }));
  });
  it('keeps undefined rates as gaps and formats recorded and forecast rates as percentages', () => {
    const actual = {
      month: '2026-07', isMissing: false, isPrediction: false, surplus: 0, balance: 0,
      totalNetIncome: 2500, totalExpenses: 2500, categories: [],
      savings: { investments: 0, totalSavings: 0, savingsRate: 0 },
    };
    component.chartData = [
      actual,
      { ...actual, month: '2026-08', totalNetIncome: 0, savings: { ...actual.savings, savingsRate: null } },
      { ...actual, month: '2026-09', totalNetIncome: -10, savings: { ...actual.savings, savingsRate: null } },
      { ...actual, month: '2026-10', savings: undefined },
      { ...actual, month: '2026-11', savings: { ...actual.savings, savingsRate: -15.5 } },
      { ...actual, month: '2026-12', isPrediction: true, savings: { ...actual.savings, savingsRate: 125 } },
    ];
    component.updateChart();

    const series = component.mergeOptions.series as Array<{ id: string; data: unknown[] }>;
    expect(series.find(item => item.id === 'savings-rate')?.data)
      .toEqual([[0, 0], [1, null], [2, null], [3, null], [4, -15.5], [5, null]]);
    expect(series.find(item => item.id === 'forecast-savings-rate')?.data)
      .toEqual([[0, null], [1, null], [2, null], [3, null], [4, -15.5], [5, 125]]);
    expect(component.mergeOptions.legend).toEqual(jasmine.objectContaining({
      selected: jasmine.objectContaining({ 'Savings rate': false }),
    }));
    expect(component.mergeOptions.yAxis).toEqual(jasmine.arrayContaining([
      jasmine.objectContaining({ position: 'right', show: false, splitLine: { show: false } }),
    ]));
    const recorded = component.getCustomTooltip([
      { seriesId: 'savings-rate', seriesName: 'Savings rate', value: [0, 0] },
      { seriesId: 'monthly-savings', seriesName: 'Monthly savings', value: [0, 0] },
    ]);
    expect(recorded).toContain('<strong>0%</strong>');
    expect(recorded.indexOf('Monthly savings')).toBeLessThan(recorded.indexOf('Savings rate'));
    expect(recorded).toContain(component.currencyPipe.transform(0, component.currencyService.getSelectedCurrency())!);

    const forecast = component.getCustomTooltip([
      { seriesId: 'forecast-savings-rate', seriesName: 'Savings rate', value: [5, 125] },
    ]);
    expect(forecast).toContain('Forecasted savings rate');
    expect(forecast).toContain('<strong>125%</strong>');
    expect(forecast).not.toContain('Invested');
  });

});
