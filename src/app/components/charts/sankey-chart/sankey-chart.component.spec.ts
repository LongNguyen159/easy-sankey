import { emptyMonth } from '../../../testing/fixtures';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { DatePipe } from '@angular/common';
import { provideRouter } from '@angular/router';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { provideTestDatabase } from '../../../testing/database';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { init, type EChartsType } from 'echarts';
import { EntryType, SankeyNode } from '../../models';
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

  it('renders a revealed income without links with finite SVG coordinates', () => {
    fixture.componentRef.setInput('sankeyData', { nodes: [{ name: 'Salary', value: 2500 }], links: [] });
    fixture.componentRef.setInput('highlightedEntryName', 'Salary');

    const chart = init(null, undefined, { renderer: 'svg', ssr: true, width: 800, height: 641 });
    try {
      for (const orientation of ['horizontal', 'vertical']) {
        fixture.componentRef.setInput('orientation', orientation);
        fixture.detectChanges();
        chart.setOption(component.sankeyMerge);
        const svg = chart.renderToSVGString();
        expect(svg).toContain('Salary');
        expect(svg).not.toContain('NaN');
      }
    } finally {
      chart.dispose();
    }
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

  it('dismisses the highlight on blank space or another node and keeps it when the highlighted entry opens', () => {
    const coffee = { name: 'Coffee', value: 5 };
    const books = { name: 'Books', value: 7 };
    fixture.componentRef.setInput('sankeyData', { nodes: [coffee, books], links: [] });
    fixture.componentRef.setInput('entries', [
      { id: 'coffee', type: EntryType.Expense, target: 'Coffee', value: 5 },
      { id: 'books', type: EntryType.Expense, target: 'Books', value: 7 },
    ]);
    fixture.componentRef.setInput('highlightedEntryName', 'Coffee');
    fixture.detectChanges();

    const plot: HTMLElement = fixture.nativeElement;
    const on = jasmine.createSpy('on');
    component.onChartInit({ getDom: () => plot, on } as unknown as EChartsType);
    const handleChartClick = on.calls.mostRecent().args[2] as
      (params: { data: SankeyNode; event: { event: Event } }) => void;
    const dismissed = jasmine.createSpy('dismissed');
    const edit = jasmine.createSpy('edit');
    component.highlightDismissed.subscribe(dismissed);
    component.entryClicked.subscribe(edit);

    const clickNode = (node: SankeyNode) => {
      plot.addEventListener('click', event => handleChartClick({ data: node, event: { event } }), { once: true });
      plot.click();
    };
    clickNode(coffee);
    expect(edit).toHaveBeenCalledOnceWith('coffee');
    expect(dismissed).not.toHaveBeenCalled();

    clickNode(books);
    expect(edit).toHaveBeenCalledWith('books');
    expect(dismissed).toHaveBeenCalledTimes(1);

    plot.click();
    expect(dismissed).toHaveBeenCalledTimes(2);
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
