import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { DatePipe } from '@angular/common';
import { provideRouter } from '@angular/router';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { provideTestDatabase } from '../../../testing/database';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { init } from 'echarts';

import { TreemapChartComponent } from './treemap-chart.component';

// cspell:words globalout treemap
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

  it('reserves touch taps for category zoom and long presses for details', () => {
    jasmine.clock().withMock(() => {
      const dom = document.createElement('div');
      dom.style.cssText = 'position: fixed; top: 0; left: 0; width: 400px; height: 400px';
      document.body.append(dom);
      const chart = init(dom, undefined, { renderer: 'svg', width: 400, height: 400 });
      try {
        component.onChartInit(chart);
        chart.setOption({
          ...component.getBaseOptions(),
          animation: false,
          series: { type: 'treemap', width: 300, height: 300, data: [{ name: 'Food', value: 100 }] },
        });
        const zoom = jasmine.createSpy('category zoom');
        chart.on('treemapZoomToNode', zoom);
        const actions = spyOn(chart, 'dispatchAction').and.callThrough();

        const renderer = chart.getZr();
        const viewport = renderer.painter.getViewportRoot();
        const bounds = dom.getBoundingClientRect();
        const finger = (identifier: number, clientX = 200) => new Touch({
          identifier, clientX: bounds.left + clientX, clientY: bounds.top + 200, target: viewport,
        });
        const touch = (type: string, touches: Touch[], changedTouches = touches) => {
          const event = new TouchEvent(type, { bubbles: true, cancelable: true, touches, changedTouches });
          viewport.dispatchEvent(event);
          return event;
        };
        // Drive ZRender's click eligibility even when headless Chrome has native touch disabled.
        const press = () => {
          touch('touchstart', [finger(1)]);
          renderer.handler.dispatch('mousedown', { zrX: 200, zrY: 200 });
        };
        const release = () => {
          const event = touch('touchend', [], [finger(1)]);
          renderer.handler.dispatch('mouseup', { zrX: 200, zrY: 200 });
          renderer.handler.dispatch('click', { zrX: 200, zrY: 200 });
          return event;
        };

        press();
        expect(release().defaultPrevented).toBeFalse();
        expect(zoom).toHaveBeenCalledTimes(1);
        expect(actions).not.toHaveBeenCalledWith(jasmine.objectContaining({ type: 'showTip' }));

        press();
        jasmine.clock().tick(450);
        expect(actions).toHaveBeenCalledWith(jasmine.objectContaining({ type: 'showTip', seriesIndex: 0, dataIndexInside: 1 }));
        expect(dom.querySelector('.app-chart-tooltip')?.textContent).toContain('Food');
        expect(release().defaultPrevented).toBeTrue();
        expect(zoom).toHaveBeenCalledTimes(1);

        const tooltip = dom.querySelector<HTMLElement>('.app-chart-tooltip')!;
        actions.calls.reset();
        renderer.handler.dispatch('mouseout', { zrEventControl: 'only_globalout' });
        jasmine.clock().tick(250);
        expect(actions).not.toHaveBeenCalledWith(jasmine.objectContaining({ type: 'hideTip' }));
        expect(getComputedStyle(tooltip).visibility).toBe('visible');

        press();
        expect(actions).toHaveBeenCalledWith(jasmine.objectContaining({ type: 'hideTip' }));
        touch('touchmove', [finger(1, 225)]);
        touch('touchmove', [finger(1)]);
        jasmine.clock().tick(450);
        expect(release().defaultPrevented).toBeTrue();
        expect(zoom).toHaveBeenCalledTimes(1);
        renderer.trigger('mousemove', { offsetX: 200, offsetY: 200, zrByTouch: true });
        expect(actions).not.toHaveBeenCalledWith(jasmine.objectContaining({ type: 'showTip' }));

        press();
        touch('touchstart', [finger(1), finger(2, 220)]);
        touch('touchend', [finger(1)], [finger(2, 220)]);
        jasmine.clock().tick(450);
        expect(release().defaultPrevented).toBeTrue();
        expect(zoom).toHaveBeenCalledTimes(1);
        expect(actions).not.toHaveBeenCalledWith(jasmine.objectContaining({ type: 'showTip' }));

        renderer.trigger('mousemove', { offsetX: 200, offsetY: 200, zrByTouch: false });
        expect(actions).toHaveBeenCalledWith(jasmine.objectContaining({ type: 'showTip', seriesIndex: 0, dataIndexInside: 1 }));
      } finally {
        chart.dispose();
        dom.remove();
      }
    });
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
      expect(widths[0]).toBeCloseTo(300 * 1.04);

      renderer.trigger('pinch', { event: touchEvent, pinchX: 200, pinchY: 200, pinchScale: 1 / 1.04 });
      expect(widths[1]).toBeCloseTo(300);

      renderer.trigger('mousewheel', { event: new Event('wheel'), offsetX: 200, offsetY: 200, wheelDelta: 1 });
      expect(widths[2]).toBeCloseTo(330);
    } finally {
      chart.dispose();
    }
  });

  it('restores category headers after the treemap transition finishes', async () => {
    component.selectChartType('sunburst');
    expect(component.mergeOptions.series).toEqual(jasmine.objectContaining({ type: 'sunburst' }));

    component.selectChartType('treemap');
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
