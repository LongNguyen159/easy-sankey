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

  it('handles a non-cancelable chart tap once and blocks its follow-up click', () => {
    const on = jasmine.createSpy('on');
    component.onChartInit({ on, isDisposed: () => true } as unknown as EChartsType);
    const handleClick = on.calls.mostRecent().args[2] as (event: ECElementEvent) => void;
    const touchEnd: Event = Object.assign(new Event('touchend'), {
      changedTouches: [{ clientX: 100, clientY: 200 }],
      view: window,
    });
    const selection = spyOn(component.categorySelected, 'emit');
    const chartEvent = {
      seriesType: 'bar', seriesName: 'Food', dataIndex: 0, event: { event: touchEnd },
    } as ECElementEvent;

    handleClick(chartEvent);
    handleClick(chartEvent);
    const followUpClick = new MouseEvent('click', {
      cancelable: true, detail: 1, clientX: 100, clientY: 200,
    });
    window.dispatchEvent(followUpClick);

    expect(selection).toHaveBeenCalledTimes(1);
    expect(followUpClick.defaultPrevented).toBeTrue();
  });

  it('opens the compact month only from the tooltip action', () => {
    fixture.componentRef.setInput('compact', true);
    fixture.componentRef.setInput('chartData', [{
      month: '2026-10', isMissing: false, isPrediction: false, categories: [{ name: 'Food', value: 20 }],
    }]);
    fixture.detectChanges();

    const on = jasmine.createSpy('on');
    const dispatchAction = jasmine.createSpy('dispatchAction');
    component.onChartInit({ on, dispatchAction, isDisposed: () => true } as unknown as EChartsType);
    const handleClick = on.calls.mostRecent().args[2] as (event: ECElementEvent) => void;
    const monthSelected = spyOn(component.monthSelected, 'emit');
    const categorySelected = spyOn(component.categorySelected, 'emit');
    handleClick({ seriesType: 'bar', seriesName: 'Food', dataIndex: 0 } as ECElementEvent);
    expect(monthSelected).not.toHaveBeenCalled();
    expect(categorySelected).not.toHaveBeenCalled();

    const tooltip = component.mergeOptions.tooltip as {
      formatter: (items: unknown[]) => HTMLElement;
    };
    const content = tooltip.formatter([{
      seriesType: 'bar', seriesName: 'Food', dataIndex: 0, axisValueLabel: '2026-10', value: 20,
    }, {
      seriesType: 'bar', seriesName: 'Rent', dataIndex: 0, axisValueLabel: '2026-10', value: 40,
    }]);
    const heading = content.querySelector('.app-chart-readout-heading')!;
    expect(heading.querySelector('span')?.textContent).toBe('2026-10');
    const values = content.querySelectorAll('.app-chart-readout-values > div');
    expect(values.length).toBe(1);
    expect(values[0].textContent).toContain('Total');
    expect(values[0].textContent).toContain('60');
    const button = heading.querySelector('button')!;
    expect(button.textContent).toBe('Show month');
    button.click();

    expect(monthSelected).toHaveBeenCalledOnceWith('2026-10');
    expect(dispatchAction).toHaveBeenCalledWith({ type: 'hideTip' });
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
