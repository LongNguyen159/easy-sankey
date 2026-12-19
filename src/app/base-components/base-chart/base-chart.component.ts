import { CategoryService } from '../../services/category.service';

import { Component, inject, input, OnDestroy, ChangeDetectionStrategy, DestroyRef, signal } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { BreakpointObserver } from '@angular/cdk/layout';
import { toSignal } from '@angular/core/rxjs-interop';
import { map } from 'rxjs';
import { EChartsOption, EChartsType, format, type LineSeriesOption, type TooltipComponentOption } from 'echarts';
import { NgxEchartsDirective } from 'ngx-echarts';
import { appChartInitOptions, provideAppEcharts } from './echarts.provider';
import { ColorService } from '../../services/color.service';

@Component({
    selector: 'app-base-chart',
    imports: [NgxEchartsDirective],
    providers: [
        provideAppEcharts(),
    ],
    templateUrl: './base-chart.component.html',
    changeDetection: ChangeDetectionStrategy.Eager,
    styleUrl: './base-chart.component.scss'
})
export class BaseChartComponent implements OnDestroy {
  readonly compact = input(false);
  private readonly chartDocument = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);
  private readonly narrowPortrait = toSignal(inject(BreakpointObserver)
    .observe('(width < 600px) and (orientation: portrait)')
    .pipe(map(state => state.matches)), { requireSync: true });

  protected get compactTouch(): boolean {
    return this.compact() && !!this.chartDocument.defaultView?.matchMedia('(pointer: coarse)').matches;
  }

  protected readonly legendSelection = signal<Record<string, boolean>>({});

  protected toggleLegendItem(name: string): void {
    this._chartInstance?.dispatchAction({ type: 'legendToggleSelect', name });
  }

  protected financePlotOptions(desktopTop = 65, containLabel = false, htmlLegend = false): EChartsOption {
    const legendSpace = htmlLegend && this.compact() ? 44 : 0;
    return {
      grid: this.compact()
        ? { left: 8, right: 8, top: 32, bottom: (this.compactTouch ? 100 : 68) - legendSpace, containLabel: true }
        : { left: '15%', right: '10%', top: desktopTop, bottom: 80, containLabel },
      dataZoom: [
        {
          type: 'inside',
          disabled: this.compact() && this.narrowPortrait(),
          moveOnMouseMove: !this.compactTouch,
        },
        {
          type: 'slider', show: this.compactTouch, height: 24, bottom: Math.max(4, 43 - legendSpace),
          left: 24, right: 24, showDetail: false, showDataShadow: false,
          brushSelect: false,
        },
      ],
    };
  }

  protected financeLegendPosition() {
    return this.compact() ? { top: 'auto', bottom: 0, width: '94%', itemGap: 12, pageIconSize: 18 }
      : { top: 'auto', bottom: 15, pageIconSize: 15 };
  }

  protected readonly chartInitOptions = appChartInitOptions;
  protected colorService = inject(ColorService)
  protected readonly categoryService = inject(CategoryService);
  protected _chartInstance?: EChartsType

  protected getForecastAreaSeries(startMonth?: string, endMonth?: string): LineSeriesOption {
    const darkMode = this.colorService.isDarkMode();
    return {
      id: 'forecast-area',
      type: 'line',
      data: [],
      silent: true,
      tooltip: { show: false },
      markArea: {
        silent: true,
        itemStyle: {
          color: darkMode ? 'rgba(225, 225, 225, 0.1)' : 'rgba(100, 100, 100, 0.1)',
        },
        label: {
          show: true,
          position: 'top',
          color: darkMode ? this.colorService.darkTextPrimary : this.colorService.lightTextPrimary,
        },
        data: startMonth && endMonth ? [[
          { name: 'Forecast', xAxis: startMonth },
          { xAxis: endMonth },
        ]] : [],
      },
    };
  }

  protected dismissCompactTooltipOnScroll(chart: EChartsType): void {
    const hideTooltip = () => {
      if (this.compact() && !chart.isDisposed()) chart.dispatchAction({ type: 'hideTip' });
    };
    this.chartDocument.addEventListener('scroll', hideTooltip, { capture: true, passive: true });
    this.destroyRef.onDestroy(() => this.chartDocument.removeEventListener('scroll', hideTooltip, true));
  }

  /** On chart init, assign chart instance. */
  onChartInit(chart: EChartsType) {
    this._chartInstance = chart;
  }

  protected getTooltipStyle(): TooltipComponentOption {
    const dark = this.colorService.isDarkMode();
    const background = dark ? this.colorService.darkBackgroundSecondary : this.colorService.lightBackgroundPrimary;

    return {
      renderMode: 'html',
      className: 'app-chart-tooltip',
      backgroundColor: `color-mix(in srgb, ${background} var(--app-overlay-opacity), transparent)`,
      borderColor: dark ? '#484753' : '#E0E6F1',
      borderWidth: 2,
      borderRadius: 16,
      textStyle: {
        color: dark ? this.colorService.darkTextPrimary : this.colorService.lightTextPrimary,
      },
    };
  }

  protected formatDistributionTooltip(
    name: string,
    formattedValue: string | null,
    value: number,
    total: number,
    parent?: { name: string; value: number }
  ): string {
    const share = (denominator: number) =>
      denominator ? `${(value / denominator * 100).toFixed(2)}%` : '—';
    const row = (label: string, content: string) =>
      `<div style="display: flex; justify-content: space-between; gap: 8px;">
        <span>${label}</span><strong>${content}</strong>
      </div>`;

    return `<div style="text-align: left; font-size: 14px; line-height: 1.5;">
      <strong>${format.encodeHTML(this.categoryService.label(name) || 'Total')}</strong>
      ${row('Value:', format.encodeHTML(formattedValue ?? ''))}
      ${row('Share of Total:', share(total))}
      ${parent ? row(`Share of ${format.encodeHTML(this.categoryService.label(parent.name))}:`, share(parent.value)) : ''}
    </div>`;
  }

  private monthTooltipAction?: (html: string, index: number) => string | HTMLElement;

  protected withMonthTooltipAction(html: string, index: number): string | HTMLElement {
    return this.monthTooltipAction?.(html, index) ?? html;
  }

  protected bindMonthTooltipAction(
    chart: EChartsType,
    monthAt: (index: number) => string | undefined,
    selectMonth: (month: string) => void
  ): void {
    this.monthTooltipAction = (html, index) => {
      const month = monthAt(index);
      if (!month || !html) return html;

      const content = this.chartDocument.createElement('div');
      content.innerHTML = html;
      const button = this.chartDocument.createElement('button');
      button.type = 'button';
      button.className = 'app-chart-tooltip-action';
      button.textContent = 'Show month';
      button.addEventListener('click', event => {
        event.stopPropagation();
        chart.dispatchAction({ type: 'hideTip' });
        selectMonth(month);
      });
      content.append(button);
      return content;
    };
  }

  protected bindMonthSelection(
    chart: EChartsType,
    monthAt: (index: number) => string | undefined,
    selectMonth: (month: string) => void
  ): void {
    this.dismissCompactTooltipOnScroll(chart);
    this.bindMonthTooltipAction(chart, index => this.compactTouch ? monthAt(index) : undefined, selectMonth);

    const renderer = chart.getZr();
    const monthAtPoint = (x: number, y: number) => {
      if (!chart.containPixel({gridIndex: 0}, [x, y])) {
        return undefined;
      }
      const index = chart.convertFromPixel({xAxisIndex: 0}, x);
      return typeof index === 'number' ? monthAt(index) : undefined;
    };

    renderer.on('mousemove', ({offsetX, offsetY}) => {
      if (monthAtPoint(offsetX, offsetY)) {
        renderer.setCursorStyle('pointer');
      }
    });
    renderer.on('click', ({offsetX, offsetY, event}) => {
      if (this.compactTouch) return;
      const month = monthAtPoint(offsetX, offsetY);
      if (month) {
        if (event?.type === 'touchend') event.preventDefault();
        selectMonth(month);
      }
    });
  }

  ngOnDestroy(): void {
  }
}
