import { Component, effect, inject, Input, OnChanges, SimpleChanges, ChangeDetectionStrategy, output } from '@angular/core';
import { BarSeriesOption, CustomSeriesOption, EChartsOption, EChartsType, format, LineSeriesOption, SeriesOption } from 'echarts';
import { NgxEchartsDirective } from 'ngx-echarts';
import { provideAppEcharts } from '../../../base-components/base-chart/echarts.provider';
import { ScrollableChartLegendComponent } from '../../../base-components/base-chart/scrollable-chart-legend.component';
import { BaseChartComponent } from '../../../base-components/base-chart/base-chart.component';
import { MonthlyTrendChartData } from '../../models';
import { CurrencyPipe } from '@angular/common';
import { CurrencyService } from '../../../services/currency.service';

export interface CategoryTrendSelection {
  categoryId: string;
  month?: string;
}

export type CategoryTrendsView = 'stacked-bars' | 'span-bars' | 'stacked-area';

const CATEGORY_BAR_GAP_PERCENT = 24;

@Component({
    selector: 'app-category-trends-chart',
    imports: [NgxEchartsDirective, ScrollableChartLegendComponent],
    providers: [
        provideAppEcharts(),
        CurrencyPipe
    ],
    templateUrl: './category-trends-chart.component.html',
    changeDetection: ChangeDetectionStrategy.Eager
})
export class CategoryTrendsChartComponent extends BaseChartComponent implements OnChanges {
  @Input() chartData: Pick<MonthlyTrendChartData, 'month' | 'isPrediction' | 'isMissing' | 'categories'>[] = [];
  readonly monthSelected = output<string>();
  readonly categorySelected = output<CategoryTrendSelection>();

  @Input() categoryView: CategoryTrendsView = 'stacked-bars';

  chartOptions: EChartsOption = this.getBaseOptions()
  mergeOptions: EChartsOption
  currencyPipe = inject(CurrencyPipe)
  currencyService = inject(CurrencyService)


  xAxisData: string[] = []

  constructor() {
    super()
    effect(() => {
      this.updateChart(false);
    })
  }

  override onChartInit(chart: EChartsType): void {
    super.onChartInit(chart);
    this.dismissCompactTooltipOnScroll(chart);
    this.bindMonthTooltipAction(chart, index => this.compact() ? this.chartData[index]?.month : undefined,
      month => this.monthSelected.emit(month));
    const handledEvents = new WeakSet<Event>();
    chart.on('click', 'series', ({ seriesType, seriesName, dataIndex, event }) => {
      if (this.compact() || (seriesType !== 'bar' && seriesType !== 'line') || seriesName === undefined) return;

      // Area clicks identify the series but have no data index.
      const monthIndex = dataIndex ?? (event && chart.convertFromPixel({ xAxisIndex: 0 }, event.offsetX));
      const month = typeof monthIndex === 'number' ? this.chartData[monthIndex]?.month : undefined;
      const nativeEvent = event?.event;
      if (nativeEvent) {
        if (handledEvents.has(nativeEvent)) return;
        handledEvents.add(nativeEvent);
      }

      if (nativeEvent?.type === 'touchend') this.preventTapClickThrough(nativeEvent as TouchEvent);
      this.categorySelected.emit({ categoryId: seriesName, month });
    });
  }

  private preventTapClickThrough(event: TouchEvent): void {
    // ZRender can select a series during touchend, before the browser sends its click.
    event.preventDefault();
    const touch = event.changedTouches?.[0];
    const view = event.view;
    if (event.defaultPrevented || !touch || !view) return;

    // A non-cancelable touchend can still produce a click on the newly opened overlay.
    const guard = new AbortController();
    const stop = () => guard.abort();
    view.setTimeout(stop, 500);
    view.addEventListener('touchstart', stop, { capture: true, once: true, signal: guard.signal });
    view.addEventListener('click', click => {
      if (click.detail === 0 || Math.hypot(click.clientX - touch.clientX, click.clientY - touch.clientY) > 25) return;
      click.preventDefault();
      click.stopImmediatePropagation();
      stop();
    }, { capture: true, signal: guard.signal });
  }

  getBaseOptions(): EChartsOption {
    return {
      series: [],
    };
  }


  ngOnChanges(changes: SimpleChanges): void {
    if (changes) {
      this.updateChart(!!(changes['chartData'] || changes['categoryView']));
    }
  }


  updateChart(resetSeries = true) {
    const months = this.chartData.map(data => data.month);
    const categories = this.getSortedCategories();
    this.xAxisData = months;
    if (resetSeries) this.clearSeries();

    const finalOptions: EChartsOption = {
      color: this.colorService.isDarkMode() ? this.colorService.chartColorPaletteDark : this.colorService.chartColorPaletteLight,
      tooltip: {
        ...this.getTooltipStyle(),
        trigger: 'axis',
        confine: this.compact(),
        enterable: this.compact(),
        axisPointer: {
          type: this.categoryView !== 'stacked-area' ? 'shadow' : 'line',
        },
        formatter: (params: any) => {
          if (!params.length) return "";
          const items = params.filter((item: { seriesType: string }) => item.seriesType !== 'custom');
          if (!items.length) return '';
          return this.compact()
            ? this.withMonthTooltipAction(this.getCompactTooltip(items), items[0].dataIndex)
            : this.getCustomTooltip(items);
        },
      },
      legend: {
        type: 'scroll',
        show: !this.compact(),
        icon: this.categoryView === 'stacked-area' ? 'roundRect' : undefined,
        itemGap: 22, // Space between legend items
        width: '80%',
        padding: 12,
        lineStyle: {
          width: 10,
          inactiveWidth: 8,
          cap: 'round',
        },
        textStyle: {
          padding: 8,
          color: this.colorService.isDarkMode()
            ? this.colorService.darkTextPrimary
            : this.colorService.lightTextPrimary,
        },
        pageIconColor: this.colorService.isDarkMode() ? '#ffffff' : '#000000', // Arrows color
        pageIconInactiveColor: this.colorService.isDarkMode() ? '#555555' : '#cccccc', // Inactive arrow color
        pageTextStyle: {
          color: this.colorService.isDarkMode()
            ? this.colorService.darkTextPrimary
            : this.colorService.lightTextSecondary,
          fontSize: 12,
        },
        formatter: (name: string) => this.categoryService.label(name),
        ...this.financeLegendPosition(),
        data: categories,
      },
      xAxis: {
        type: 'category',
        boundaryGap: true,
        data: months,
        axisLine: {
          lineStyle: {
            color: this.colorService.isDarkMode() ? '#B0B0B0' : this.colorService.lightTextSecondary,
          },
        },
      },
      yAxis: {
        type: 'value',
        splitLine: {
          show: true,
          lineStyle: {
            color: this.colorService.isDarkMode() ? '#484753' : '#E0E6F1',
          }
        },
        axisLine: {
          lineStyle: {
            color: this.colorService.isDarkMode() ? '#B0B0B0' : this.colorService.lightTextPrimary,
          },
        },
      },
      ...this.financePlotOptions(65, false, true),
      series: [
        ...this.getCategorySeries(categories),
        this.getCategoryForecastSeries(),
      ],
    };

    this.mergeOptions = finalOptions;
  }

  private getCategoryForecastSeries(): CustomSeriesOption {
    const forecastIndices = this.chartData.flatMap((month, index) => month.isPrediction ? [index] : []);
    const start = forecastIndices[0];
    const end = forecastIndices.at(-1);
    const darkMode = this.colorService.isDarkMode();

    return {
      id: 'forecast-area',
      type: 'custom',
      silent: true,
      tooltip: { show: false },
      encode: { x: -1, y: -1 },
      data: forecastIndices.length ? [0] : [],
      renderItem: ({ coordSys }, api) => {
        if (coordSys.type !== 'cartesian2d' || end === undefined) return;

        const grid = coordSys as { type: 'cartesian2d'; x: number; y: number; width: number; height: number };
        const band = api.size?.([1, 0], [start, 0]);
        if (!Array.isArray(band)) return;

        const [startCenter] = api.coord([start, 0]);
        const [endCenter] = api.coord([end, 0]);
        // Category coordinates are centered in their bands.
        const halfBand = band[0] / 2;
        const left = Math.max(grid.x, startCenter - halfBand);
        const right = Math.min(grid.x + grid.width, endCenter + halfBand);
        if (right <= left) return;

        return {
          type: 'rect',
          shape: { x: left, y: grid.y, width: right - left, height: grid.height },
          style: { fill: darkMode ? 'rgba(225, 225, 225, 0.1)' : 'rgba(100, 100, 100, 0.1)' },
          textConfig: { position: 'top' },
          textContent: {
            type: 'text',
            style: {
              text: 'Forecast',
              fill: darkMode ? this.colorService.darkTextPrimary : this.colorService.lightTextPrimary,
            },
          },
        };
      },
    };
  }

  private getCompactTooltip(items: { axisValueLabel: string; seriesName: string; value: number }[]): string {
    const categories = items.filter(item => item.value !== 0).sort((a, b) => b.value - a.value);
    const total = categories.reduce((sum, item) => sum + item.value, 0);
    const currency = this.currencyService.getSelectedCurrency();
    const rows = categories.slice(0, 3).map(item =>
      `${format.encodeHTML(this.categoryService.label(item.seriesName))} <strong>${this.currencyPipe.transform(item.value, currency)}</strong>`);
    const remaining = categories.length - rows.length;
    if (remaining > 0) rows.push(`+${remaining} more`);

    return [
      `<strong>${format.encodeHTML(items[0].axisValueLabel)}</strong>`,
      ...rows,
      `Total <strong>${this.currencyPipe.transform(total, currency)}</strong>`,
    ].join('<br>');
  }

  getCustomTooltip(params: any): string {
    const visibleParams = params.filter((item: { value: number }) => item.value !== 0);
    let tooltip = `${params[0].axisValueLabel}<br>`;

    const total = this.categoryView !== 'span-bars'
      ? visibleParams.reduce((sum: number, item: any) => sum + item.value, 0)
      : this.chartData[params[0].dataIndex].categories.reduce((sum, category) => sum + category.value, 0);

    // Show the largest category amounts first.
    visibleParams.sort((a: { value: number }, b: { value: number }) => b.value - a.value);
    tooltip += visibleParams.map((item: any) => `
      <div style="display: flex; flex-direction: row; justify-content: space-between; align-items: center;">
        <div style="flex: 1; display: flex; align-items: center;">
          ${item.marker} ${format.encodeHTML(this.categoryService.label(item.seriesName))}:
        </div>
        <div style="width: 16px;"></div>
        <div style="flex: 1; text-align: right;">
          <strong>${Math.round(item.value * 100) / 100}</strong>
        </div>
      </div>`).join('');

    // Add a divider before the total
    tooltip += `<hr style="margin: 8px 0; border: 0; border-top: 1px solid #ccc;">`;

    // Add total at the bottom
    tooltip += `
      <div style="display: flex; flex-direction: row; justify-content: space-between; align-items: center;">
        <div style="flex: 1; display: flex; align-items: center;">
          <strong>Total:</strong>
        </div>
        <div style="width: 16px;"></div>
        <div style="flex: 1; text-align: right;">
          <strong>${this.currencyPipe.transform(total, this.currencyService.getSelectedCurrency())}</strong>
        </div>
      </div>`;

    return tooltip;
  }

  /** Clear Chart series and data zoom */
  private clearSeries(): void {
    const options = this._chartInstance?.getOption();
    if (options) {
      this._chartInstance?.setOption({ ...options, series: [], dataZoom: [] }, true);
    }
  }



  /** Get Category Expenses data */
  private getSortedCategories(): string[] {
    const totals = new Map<string, number>();
    for (const month of this.chartData) {
      for (const { name, value } of month.categories) {
        totals.set(name, (totals.get(name) ?? 0) + (month.isPrediction ? 0 : value));
      }
    }
    return [...totals.entries()]
      .sort(([nameA, totalA], [nameB, totalB]) => totalB - totalA || nameA.localeCompare(nameB))
      .map(([name]) => name);
  }

  private getCategorySeries(allCategories: string[]): SeriesOption[] {
    const isSpan = this.categoryView === 'span-bars';
    const categorySeries = allCategories.map((category): BarSeriesOption | LineSeriesOption => {
      const color = this.categoryService.color(category, this.colorService.isDarkMode());
      const data = this.chartData.map(month => {
        const value = month.categories.find(item => item.name === category)?.value ?? 0;
        return Math.round(value * 100) / 100;
      });

      if (this.categoryView === 'stacked-area') {
        return {
          name: category,
          type: 'line',
          triggerEvent: true,
          stack: 'categories',
          showSymbol: false,
          itemStyle: { color },
          lineStyle: { color, width: 1 },
          areaStyle: { color, opacity: 0.75 },
          data,
        };
      }

      return {
        name: category,
        type: 'bar',
        itemStyle: { color, opacity: 0.9 },
        stack: isSpan ? '' : 'categories',
        barCategoryGap: `${CATEGORY_BAR_GAP_PERCENT}%`,
        data,
      };
    });

    if (this.categoryView === 'stacked-area' || !categorySeries.length) return categorySeries;

    const totalSeries: CustomSeriesOption = {
      name: 'Monthly total',
      type: 'custom',
      z: 0,
      silent: true,
      clip: true,
      tooltip: { show: false },
      encode: { x: 0, y: 1 },
      data: this.chartData.map((month, index) => [
        index, month.categories.reduce((sum, category) => sum + category.value, 0),
      ]),
      renderItem: (_params, api) => {
        const [center, top] = api.coord([api.value(0), api.value(1)]);
        const [, baseline] = api.coord([api.value(0), 0]);
        const band = api.size?.([1, 0], [api.value(0), 0]);
        const width = (Array.isArray(band) ? band[0] : 0) * (1 - CATEGORY_BAR_GAP_PERCENT / 100);
        return {
          type: 'rect',
          shape: { x: center - width / 2, y: Math.min(top, baseline), width, height: Math.abs(baseline - top) },
          style: { fill: this.colorService.isDarkMode() ? '#45454f' : '#dedee4' },
        };
      },
    };
    return [totalSeries, ...categorySeries];
  }
}
