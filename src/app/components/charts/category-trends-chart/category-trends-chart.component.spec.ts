import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { DatePipe } from '@angular/common';
import type { ECElementEvent, EChartsType } from 'echarts';
import { provideRouter } from '@angular/router';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { provideTestDatabase } from '../../../testing/database';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { CategoryTrendsChartComponent } from './category-trends-chart.component';

describe('CategoryTrendsChartComponent', () => {
  let component: CategoryTrendsChartComponent;
  let fixture: ComponentFixture<CategoryTrendsChartComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      providers: [DatePipe, provideNoopAnimations(), provideRouter([]), { provide: MAT_DIALOG_DATA, useValue: {} }, { provide: MatDialogRef, useValue: { close: () => {} } }, ...provideTestDatabase()],
      imports: [CategoryTrendsChartComponent]
    })
    .compileComponents();

    fixture = TestBed.createComponent(CategoryTrendsChartComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('cancels the browser tap click before opening category details from a bar', () => {
    const on = jasmine.createSpy('on');
    component.onChartInit({ on, isDisposed: () => true } as unknown as EChartsType);
    const handleClick = on.calls.mostRecent().args[2] as (event: ECElementEvent) => void;
    const touchEnd = new Event('touchend', { cancelable: true });
    const selection = spyOn(component.categorySelected, 'emit').and.callFake(() => {
      expect(touchEnd.defaultPrevented).toBeTrue();
    });

    handleClick({
      seriesType: 'bar', seriesName: 'Food', dataIndex: 0, event: { event: touchEnd },
    } as ECElementEvent);

    expect(selection).toHaveBeenCalledOnceWith({ categoryId: 'Food', month: undefined });
  });

  it('stacks category areas and keeps forecast shading when switching views', () => {
    const actual = {
      month: '2026-10',
      isMissing: false,
      isPrediction: false,
      surplus: 0,
      balance: 0,
      totalNetIncome: 0,
      totalExpenses: 50,
      categories: [{ name: 'Food', value: 20 }, { name: 'Rent', value: 30 }],
    };
    fixture.componentRef.setInput('chartData', [
      actual,
      { ...actual, month: '2026-11', isPrediction: true, categories: [{ name: 'Rent', value: 35 }] },
      { ...actual, month: '2026-12', isPrediction: true },
    ]);
    fixture.componentRef.setInput('categoryView', 'stacked-area');
    fixture.detectChanges();

    const forecastArea = jasmine.objectContaining({
      id: 'forecast-area',
      type: 'custom',
      silent: true,
      data: [0],
      renderItem: jasmine.any(Function),
    });

    expect(component.mergeOptions.series).toEqual([
      jasmine.objectContaining({
        name: 'Rent', type: 'line', stack: 'categories', data: [30, 35, 30],
        areaStyle: jasmine.any(Object),
      }),
      jasmine.objectContaining({ name: 'Food', type: 'line', stack: 'categories', data: [20, 0, 20] }),
      forecastArea,
    ]);

    fixture.componentRef.setInput('categoryView', 'span-bars');
    fixture.detectChanges();

    expect(component.mergeOptions.series).toEqual([
      jasmine.objectContaining({ name: 'Monthly total', type: 'custom' }),
      jasmine.objectContaining({ name: 'Rent', type: 'bar', stack: '' }),
      jasmine.objectContaining({ name: 'Food', type: 'bar', stack: '' }),
      forecastArea,
    ]);
  });
});
