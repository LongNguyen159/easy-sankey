import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { DatePipe } from '@angular/common';
import { By } from '@angular/platform-browser';
import { init } from 'echarts';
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
      data: [
        { value: [0, -12], visualMap: false },
        { value: [1, null], visualMap: false },
        { value: [2, null], visualMap: false },
      ],
    }));
    expect(series.find(item => item.id === 'forecast-savings-rate')).toEqual(jasmine.objectContaining({
      name: 'Savings rate',
      yAxisIndex: 1,
      data: [
        { value: [0, null], visualMap: false },
        { value: [1, null], visualMap: false },
        { value: [2, 16], visualMap: false },
      ],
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
      .toEqual([[0, 0], [1, null], [2, null], [3, null], [4, -15.5], [5, null]]
        .map(value => ({ value, visualMap: false })));
    expect(series.find(item => item.id === 'forecast-savings-rate')?.data)
      .toEqual([[0, null], [1, null], [2, null], [3, null], [4, -15.5], [5, 125]]
        .map(value => ({ value, visualMap: false })));
    expect(component.mergeOptions.legend).toEqual(jasmine.objectContaining({
      selected: jasmine.objectContaining({ 'Savings rate': false }),
      data: jasmine.arrayContaining([
        { name: 'Savings rate', icon: 'roundRect', itemStyle: { opacity: 1 } },
      ]),
    }));
    expect(component.mergeOptions.yAxis).toEqual(jasmine.arrayContaining([
      jasmine.objectContaining({ position: 'right', show: false, splitLine: jasmine.objectContaining({ show: false }) }),
    ]));
    const recorded = component.getCustomTooltip([
      { seriesId: 'savings-rate', seriesName: 'Savings rate', value: [0, 0] },
      { seriesId: 'monthly-savings', seriesName: 'Monthly savings', value: [0, 0] },
      { seriesId: 'invested', seriesName: 'Invested', value: [0, 0] },
    ]);
    expect(recorded).toContain('<strong>0%</strong>');
    expect(recorded).not.toContain('Invested');
    expect(recorded.indexOf('Monthly savings')).toBeLessThan(recorded.indexOf('Savings rate'));
    expect(recorded).toContain(component.currencyPipe.transform(0, component.currencyService.getSelectedCurrency())!);

    const forecast = component.getCustomTooltip([
      { seriesId: 'forecast-savings-rate', seriesName: 'Savings rate', value: [5, 125] },
    ]);
    expect(forecast).toContain('Forecasted savings rate');
    expect(forecast).toContain('<strong>125%</strong>');
    expect(forecast).not.toContain('Invested');

    fixture.componentRef.setInput('compact', true);
    const compact = component.getCustomTooltip([
      { seriesId: 'savings-rate', seriesName: 'Savings rate', value: [0, 8] },
      { seriesId: 'monthly-savings', seriesName: 'Monthly savings', value: [0, 200] },
      { seriesId: 'cash-surplus', seriesName: 'Cash surplus', value: [0, 100] },
      { seriesId: 'invested', seriesName: 'Invested', value: [0, 100] },
    ]);
    expect(compact.indexOf('Invested')).toBeLessThan(compact.indexOf('Monthly savings'));
    expect(compact).toContain('1 more…');
  });

  it('aligns the zero lines and keeps an isolated rate visible after hiding the money series', () => {
    const actual = {
      month: '2026-10', isMissing: false, isPrediction: false, surplus: -500, balance: -500,
      totalNetIncome: 2500, totalExpenses: 3000, categories: [],
      savings: { investments: 200, totalSavings: -300, savingsRate: -12 },
    };
    component.chartData = [
      actual,
      { ...actual, month: '2026-11', savings: undefined, surplus: 2000, balance: 1500 },
    ];
    const chart = init(null, undefined, { renderer: 'svg', ssr: true, width: 800, height: 400 });
    const chartElement = fixture.debugElement.query(By.css('[echarts]'));
    try {
      chartElement.triggerEventHandler('chartLegendSelectChanged', {
        selected: { 'Savings rate': true, Invested: false, 'Cumulative cash surplus': false },
      });
      component.updateChart();
      chart.setOption(component.mergeOptions);
      expect(chart.convertToPixel({ yAxisIndex: 0 }, 0))
        .toBeCloseTo(chart.convertToPixel({ yAxisIndex: 1 }, 0) as number, 6);

      chartElement.triggerEventHandler('chartLegendSelectChanged', {
        selected: {
          'Savings rate': true, 'Cash surplus': false, 'Monthly savings': false,
          Invested: false, 'Cumulative cash surplus': false,
        },
      });
      component.updateChart();
      chart.setOption(component.mergeOptions);
      expect(component.mergeOptions.yAxis).toEqual([
        jasmine.objectContaining({ show: false }),
        jasmine.objectContaining({ show: true }),
      ]);
      expect(chart.convertToPixel({ yAxisIndex: 1 }, -12) as number)
        .toBeGreaterThan(chart.convertToPixel({ yAxisIndex: 1 }, 0) as number);
      expect(chart.getVisual({ seriesId: 'savings-rate', dataIndex: 0 }, 'symbol')).toBe('none');
      const series = component.mergeOptions.series as Array<{ id: string; data: unknown[] }>;
      const isolatedIndex = series.findIndex(item => item.id === 'isolated-savings-rate');
      expect(series[isolatedIndex].data).toEqual([[0, -12, 0]]);
      expect(chart.renderToSVGString()).toContain(`ecmeta_series_index="${isolatedIndex}"`);
    } finally {
      chart.dispose();
    }
  });

});
