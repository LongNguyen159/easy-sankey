import { emptyMonth } from '../../../testing/fixtures';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { DatePipe } from '@angular/common';
import { provideRouter } from '@angular/router';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { provideTestDatabase } from '../../../testing/database';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { SankeySeriesOption } from 'echarts/charts';

import { SankeyChartComponent } from './sankey-chart.component';

describe('SankeyChartComponent', () => {
  let component: SankeyChartComponent;
  let fixture: ComponentFixture<SankeyChartComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      providers: [DatePipe, provideNoopAnimations(), provideRouter([]), { provide: MAT_DIALOG_DATA, useValue: {} }, { provide: MatDialogRef, useValue: { close: () => {} } }, ...provideTestDatabase()],
      imports: [SankeyChartComponent]
    })
    .compileComponents();

    fixture = TestBed.createComponent(SankeyChartComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('sankeyData', emptyMonth.sankeyData);
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('keeps a revealed entry and its links prominent until the reveal is cleared', () => {
    fixture.componentRef.setInput('sankeyData', {
      nodes: [{ name: 'Income', value: 12 }, { name: 'Coffee', value: 5 }, { name: 'Books', value: 7 }],
      links: [{ source: 'Income', target: 'Coffee', value: 5 }, { source: 'Income', target: 'Books', value: 7 }],
    });
    const series = () => (component.sankeyMerge.series as SankeySeriesOption[])[0];
    fixture.componentRef.setInput('highlightedEntryName', 'Coffee');
    fixture.detectChanges();

    expect(series().silent).toBeFalse();
    expect(series().emphasis?.disabled).toBeTrue();
    expect(series().data?.[2]?.itemStyle?.opacity).toBe(0.12);
    expect(series().links?.[1]?.lineStyle?.opacity).toBe(0.06);

    fixture.componentRef.setInput('highlightedEntryName', undefined);
    fixture.detectChanges();
    expect(series().silent).toBeFalse();
    expect(series().emphasis?.disabled).toBeFalse();
    expect(series().data?.[2]?.itemStyle?.opacity).toBeUndefined();
    expect(series().links?.[1]?.lineStyle?.opacity).toBeUndefined();
  });

  it('keeps category branches highlighted without disabling entry clicks', () => {
    fixture.componentRef.setInput('sankeyData', {
      nodes: [{ name: 'Income', value: 12 }, { name: 'Food', value: 5 }, { name: 'Coffee', value: 5 }, { name: 'Books', value: 7 }],
      links: [{ source: 'Income', target: 'Food', value: 5 }, { source: 'Food', target: 'Coffee', value: 5 }, { source: 'Income', target: 'Books', value: 7 }],
    });
    fixture.componentRef.setInput('highlightedCategoryId', 'Food');
    fixture.detectChanges();

    const series = () => (component.sankeyMerge.series as SankeySeriesOption[])[0];
    expect(series().silent).toBeFalse();
    expect(series().emphasis?.disabled).toBeTrue();
    expect(series().links?.[1]?.lineStyle?.opacity).toBeUndefined();
    expect(series().links?.[2]?.lineStyle?.opacity).toBe(0.06);

    fixture.componentRef.setInput('highlightedCategoryId', undefined);
    fixture.detectChanges();
    expect(series().emphasis?.disabled).toBeFalse();
    expect(series().links?.[2]?.lineStyle?.opacity).toBeUndefined();
  });

  it('sizes the horizontal canvas from the busiest column in the displayed view', () => {
    fixture.componentRef.setInput('chartHeight', '300px');
    const root = { name: 'Income', value: 40 };
    const expenses = Array.from({ length: 40 }, (_, index) => ({
      name: `Expense ${index}`,
      value: 1,
    }));
    fixture.componentRef.setInput('sankeyData', {
      nodes: [root, ...expenses],
      links: expenses.map(expense => ({ source: root.name, target: expense.name, value: expense.value })),
      categoryView: {
        nodes: [root, { name: 'Total Expenses', value: 40 }],
        links: [{ source: root.name, target: 'Total Expenses', value: 40 }],
      },
    });
    fixture.detectChanges();

    const resizeContainer = fixture.nativeElement.querySelector('.sankey-resize') as HTMLElement;
    expect(getComputedStyle(resizeContainer).height).toBe('1925px');

    component.toggleEnvelopes();
    fixture.detectChanges();
    expect(getComputedStyle(resizeContainer).height).toBe('300px');

    fixture.componentRef.setInput('orientation', 'vertical');
    fixture.detectChanges();
    expect(getComputedStyle(resizeContainer).height).toBe('300px');

    const handle = fixture.nativeElement.querySelector('.sankey-resize-handle') as HTMLButtonElement;
    for (let step = 0; step < 2; step++) {
      handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' }));
      fixture.detectChanges();
    }
    expect(getComputedStyle(resizeContainer).height).toBe('240px');
  });
});
