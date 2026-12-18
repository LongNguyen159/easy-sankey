import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { DatePipe } from '@angular/common';
import { provideRouter } from '@angular/router';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { provideTestDatabase } from '../../../testing/database';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { init } from 'echarts';

import { TreemapChartComponent } from './treemap-chart.component';

// cspell:words treemap
describe('TreemapChartComponent', () => {
  let component: TreemapChartComponent;
  let fixture: ComponentFixture<TreemapChartComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      providers: [DatePipe, provideNoopAnimations(), provideRouter([]), { provide: MAT_DIALOG_DATA, useValue: {} }, { provide: MatDialogRef, useValue: { close: () => {} } }, ...provideTestDatabase()],
      imports: [TreemapChartComponent]
    })
    .compileComponents();

    fixture = TestBed.createComponent(TreemapChartComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('scales treemap pinch zoom by finger movement and keeps the wheel zoom step', () => {
    const chart = init(document.createElement('div'), undefined, { renderer: 'svg', width: 400, height: 400 });
    try {
      component.onChartInit(chart);
      chart.setOption({
        animation: false,
        series: { type: 'treemap', width: 300, height: 300, data: [{ value: 100 }] },
      });

      const widths: number[] = [];
      chart.on('treemapRender', event => {
        widths.push((event as { rootRect: { width: number } }).rootRect.width);
      });
      const renderer = chart.getZr();
      const touchEvent = new Event('touchmove');
      renderer.trigger('pinch', { event: touchEvent, pinchX: 200, pinchY: 200, pinchScale: 1 });
      expect(widths).toEqual([]);

      renderer.trigger('pinch', { event: touchEvent, pinchX: 200, pinchY: 200, pinchScale: 1.04 });
      expect(widths[0]).toBeCloseTo(300 * Math.sqrt(1.04));

      renderer.trigger('pinch', { event: touchEvent, pinchX: 200, pinchY: 200, pinchScale: 1 / 1.04 });
      expect(widths[1]).toBeCloseTo(300);

      renderer.trigger('mousewheel', { event: new Event('wheel'), offsetX: 200, offsetY: 200, wheelDelta: 1 });
      expect(widths[2]).toBeCloseTo(330);
    } finally {
      chart.dispose();
    }
  });

  it('restores category headers after the treemap transition finishes', async () => {
    component.toggleChartType();
    expect(component.mergeOptions.series).toEqual(jasmine.objectContaining({ type: 'sunburst' }));

    component.toggleChartType();
    expect(component.currentChartType).toBe('treemap');
    expect(component.mergeOptions.series).toEqual(jasmine.objectContaining({
      type: 'treemap',
      upperLabel: jasmine.objectContaining({ show: true, opacity: 0 }),
    }));

    component.onChartFinished();
    await Promise.resolve();
    expect(component.mergeOptions.series).toEqual(jasmine.objectContaining({
      type: 'treemap',
      upperLabel: jasmine.objectContaining({ show: true, opacity: 1 }),
    }));
  });
});
