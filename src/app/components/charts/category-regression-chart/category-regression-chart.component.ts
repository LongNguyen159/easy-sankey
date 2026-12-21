import { Component, effect, inject, Input, OnChanges, SimpleChanges, ChangeDetectionStrategy, output, LOCALE_ID } from '@angular/core';
import { EChartsOption, EChartsType } from 'echarts';
import { NgxEchartsDirective } from 'ngx-echarts';
import { provideAppEcharts } from '../../../base-components/base-chart/echarts.provider';
import { AbnormalityChartData } from '../../models';
import { CurrencyPipe } from '@angular/common';
import { CurrencyService } from '../../../services/currency.service';
import { evaluateMetrics, getNextMonths } from '../../../utils/utils';
import { MatButtonModule } from '@angular/material/button';
import { ScrollableChartLegendComponent } from '../../../base-components/base-chart/scrollable-chart-legend.component';
import { BaseChartComponent } from '../../../base-components/base-chart/base-chart.component';

@Component({
    selector: 'app-category-regression-chart',
    imports: [NgxEchartsDirective, ScrollableChartLegendComponent,
        MatButtonModule
    ],
    providers: [
        provideAppEcharts(),
        CurrencyPipe
    ],
    templateUrl: './category-regression-chart.component.html',
    changeDetection: ChangeDetectionStrategy.Eager,
    styleUrl: './category-regression-chart.component.scss'
})
export class CategoryRegressionChartComponent extends BaseChartComponent implements OnChanges {
  @Input() chartData: AbnormalityChartData
  @Input() highlightedMonth?: string;
  @Input() showInsights = true;
  readonly monthSelected = output<string>();

  currencyService = inject(CurrencyService)
  currencyPipe = inject(CurrencyPipe)
  private readonly axisNumberFormat = new Intl.NumberFormat(inject(LOCALE_ID), { maximumFractionDigits: 2 });

  chartOption: EChartsOption = this.getBaseOption()
  mergeOption: EChartsOption

  insights: string = ''
  isBoundSelected: boolean = false;

  constructor() {
    super()
    effect(() => {
      this.updateChart()
    })
  }

  override onChartInit(chart: EChartsType): void {
    super.onChartInit(chart);
    this.bindMonthSelection(chart, index => this.chartData.xAxisData[index],
      month => this.monthSelected.emit(month));
  }

  private get categoryColor(): string {
    const colors = this.chartData?.categoryColors;
    return this.colorService.isDarkMode()
      ? colors?.colorDark ?? '#ff7f50'
      : colors?.colorLight ?? '#ff6f00';
  }

  getBaseOption(): EChartsOption {
    return {
      tooltip: {
        ...this.getAxisTooltipStyle(),
        trigger: 'axis',
        confine: this.compact(),
        enterable: this.compact(),
        formatter: (params: any) => {
          if (!params.length) return '';
          const monthIndex = this.chartData.xAxisData.indexOf(params[0].axisValue);
          return this.withMonthTooltipAction(this.getCustomTooltip(params), monthIndex);
        },
      },
      
      legend: {
        type: this.compact() ? 'scroll' : 'plain',
        show: !this.compact(),
        itemGap: 22,
        textStyle: {
          padding: 8,
          color: this.colorService.isDarkMode() ? this.colorService.darkTextPrimary : this.colorService.lightTextPrimary,
        },
        itemStyle: {
          opacity: 0,
        },
        lineStyle: {
          width: 10,
          inactiveWidth: 8,
          cap: 'round',
        },
        ...this.financeLegendPosition(),
        data: [{
          name: 'Actual Spending',
          itemStyle: {
            color: this.categoryColor,
          },
        }, {
          name: 'Forecast',
          lineStyle: {
            opacity: 1,
            width: 4,
            color: 'inherit',
          }

        }, {
          name: 'Upper & Lower Bound',
          lineStyle: {
            opacity: 1,
            width: 4,
            color: this.colorService.isDarkMode() ? '#1e90ff' : '#4682b4', // Blue for both dark and light modes
          }
        },
      ].filter(item => this.chartData?.details.predictedValues?.forecast[0]?.length || item.name === 'Actual Spending')
      },
      xAxis: {
        type: 'category',
        data: [],
        axisLine: {
          lineStyle: {
            color: this.colorService.isDarkMode() ? '#B0B0B0' : this.colorService.lightTextSecondary,
          },
        },
      },
      yAxis: {
        type: 'value',
        axisLabel: {
          color: this.colorService.isDarkMode() ? this.colorService.darkTextPrimary : this.colorService.lightTextPrimary,
          formatter: (value: number) => this.axisNumberFormat.format(value),
        },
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
      series: []
    };
  }

  getCustomTooltip(params: any): string {
    if (this.compact()) {
      const currency = this.currencyService.getSelectedCurrency();
      const rows = params
        .filter((item: any) => item.seriesName !== 'Upper & Lower Bound' && item.value?.[1] != null)
        .map((item: any) => ({
          label: item.seriesName,
          value: this.currencyPipe.transform(item.value[1], currency),
          marker: item.marker,
        }));
      return this.formatAxisReadout(params[0].axisValueLabel, rows);
    }

    // Filter out items with value 0
    const visibleParams = params.filter((item: any) => item.seriesName !== 'Upper & Lower Bound');
    
    // If series type is bar chart, calculate total
    let tooltip = `${params[0].axisValueLabel}<br>`;
    tooltip += visibleParams.map((item: any) => `
      <div style="display: flex; flex-direction: row; justify-content: space-between; align-items: center;">
        <div style="flex: 1; display: flex; align-items: center;">
          ${item.marker} ${item.seriesName}:
        </div>
        <div style="width: 16px;"></div>
        <div style="flex: 1; text-align: right;">
          <strong>${this.currencyPipe.transform(item.value[1], this.currencyService.getSelectedCurrency())}</strong>
        </div>
      </div>`).join('');
  
    return tooltip;
  }


  ngOnChanges(changes: SimpleChanges): void {
    if (changes) {
      this.updateChart()
      this.getTrendDetails()
    }
  }

  getTrendDetails() {
    this.insights = evaluateMetrics(this.chartData.categoryName, this.chartData.details.growthRate, this.chartData.details.trend, this.chartData.details.strength)
  }

  updateChart() {  
    const forecast = this.chartData.details.predictedValues?.forecast[0] ?? [];
    const actualMonths = this.chartData.xAxisData;
    const nextMonths = forecast.length > 0 ? getNextMonths(actualMonths[actualMonths.length - 1], forecast.length) : [];
    const xAxisData = [...actualMonths, ...nextMonths];
    const highlightedMonthIndex = this.highlightedMonth === undefined ? -1 : xAxisData.indexOf(this.highlightedMonth);
    const highlightColor = this.categoryColor;
  
    /** Map data to [index, value] pairs:
     * Because we want the "prediction" line to start from the last point of the raw data.
     */
    const rawDataMapped: number[][] = this.chartData.rawValues.map((value, index) => [index, value]);
    // const fittedValuesMapped = this.chartData.details.fittedValues.map((value, index) => [index, value]);

    const positiveForecast: number[] = forecast.map((value) => Math.max(0, value));

    const errors: number[] = this.chartData.details.predictedValues?.forecast[1] || [];


    const errorScaleFactor = 10;
    const scaledErrors = errors.map((error) => error / errorScaleFactor);

    /** Only take positive values */
    const upperBound: number[] = forecast.map((val, i) => Math.max(0, val + scaledErrors[i]));
    const lowerBound: number[] = forecast.map((val, i) => Math.max(0, val - scaledErrors[i]));
  
    // Map predicted data to [index, value] pairs, starting from the next index after the raw data
    const predictedDataMapped: number[][] = [
      [this.chartData.rawValues.length - 1, this.chartData.rawValues[this.chartData.rawValues.length - 1]],
      ...positiveForecast.map((value, index) => [this.chartData.rawValues.length + index, value]),
    ];

    const mappedUpperBound: number[][] = [
      [this.chartData.rawValues.length - 1, this.chartData.rawValues[this.chartData.rawValues.length - 1]],
      ...upperBound.map((value, index) => [this.chartData.rawValues.length + index, value]),
    ];

    const mappedLowerBound: number[][] = [
      [this.chartData.rawValues.length - 1, this.chartData.rawValues[this.chartData.rawValues.length - 1]],
      ...lowerBound.map((value, index) => [this.chartData.rawValues.length + index, value]),
    ];


    // Update chart options with the mapped data
    const baseOption = this.getBaseOption();
    this.mergeOption = {
      ...baseOption,
      xAxis: {
        type: 'category',
        data: xAxisData,
        axisLine: {
          lineStyle: {
            color: this.colorService.isDarkMode() ? '#B0B0B0' : this.colorService.lightTextSecondary,
          },
        },
      },
      legend: {
        ...baseOption.legend,
        selectedMode: false,
        selected: {
          'Upper Bound': this.isBoundSelected,
          'Lower Bound': this.isBoundSelected,
          'Upper & Lower Bound': this.isBoundSelected,
          'Actual Spending': true,  // Assuming it's always visible
          'Forecast': true,      // Assuming it's always visible
        },
      },
      series: [
        {
          name: `Actual Spending`,
          type: 'line',
          data: rawDataMapped,
          showSymbol: rawDataMapped.length === 1,
          markPoint: {
            symbol: 'circle',
            symbolSize: 9,
            silent: true,
            label: { show: false },
            itemStyle: { color: this.categoryColor },
            data: (this.chartData.spikeMonths ?? []).flatMap(month => {
              const index = actualMonths.indexOf(month);
              return index < 0 ? [] : [{ name: 'Unusual spike', coord: [month, this.chartData.rawValues[index]] }];
            }),
          },
          itemStyle: {
            color: this.categoryColor,
          },
          lineStyle: {
            width: 2,
            color: this.categoryColor,
          },
        },
        // {
        //   name: `Trend`,
        //   type: 'line',
        //   data: fittedValues.map((value, index) => [index, value]),
        //   showSymbol: false,
        //   itemStyle: {
        //     color: this.colorService.isDarkMode() ? '#1e90ff' : '#4682b4', // Blue for both dark and light modes
        //   },
        //   lineStyle: {
        //     type: 'dashed',
        //     color: this.colorService.isDarkMode() ? '#1e90ff' : '#4682b4', // Blue for both dark and light modes
        //   },
        // },
        {
          name: 'Upper Bound',
          type: 'line',
          clip: true,
          lineStyle: {
            type: 'solid',
            opacity: 0,
            color: this.colorService.isDarkMode() ? '#1e90ff' : '#4682b4', // Blue for both dark and light modes
          },
          itemStyle: {
            color: this.colorService.isDarkMode() ? '#1e90ff' : '#4682b4', // Blue for both dark and light modes
          },
          smooth: true,
          data: forecast.length ? mappedUpperBound : [],
          showSymbol: false,
          z: -1,
        },

        {
          name: 'Upper & Lower Bound',
          type: 'line',
          clip: true,
          smooth: true,
          showSymbol: false,
          data: forecast.length ? [
            ...mappedUpperBound, // Upper Bound in normal order
            ...mappedLowerBound.reverse(), // Lower Bound in reverse order
          ] : [],
          areaStyle: {
            color: this.colorService.isDarkMode()
              ? 'rgba(30,144,255)'
              : 'rgba(70,130,180)', // Light blue with transparency
            opacity: 0.2,
          },
          itemStyle: {
            opacity: 1,
            color: this.colorService.isDarkMode()
              ? 'rgba(30,144,255)'
              : 'rgba(70,130,180)', // Light blue with transparency
          },
          lineStyle: {
            opacity: 0,
          },
          silent: true,
          z: -2, // Ensure it is behind the other series
        },

        {
          name: `Forecast`,
          type: 'line',
          data: forecast.length ? predictedDataMapped : [],
          showSymbol: false,
          itemStyle: {
            borderType: 'dashed',
            color: this.categoryColor,
          },
          lineStyle: {
            width: 2,
            type: 'dashed',
            color: this.categoryColor,
          },
        },


        {
          name: 'Lower Bound',
          type: 'line',
          clip: true,
          smooth: true,
          lineStyle: {
            type: 'solid',
            opacity: 0,
            color: this.colorService.isDarkMode() ? '#1e90ff' : '#4682b4', // Blue for both dark and light modes
          },
          itemStyle: {
            color: this.colorService.isDarkMode() ? '#1e90ff' : '#4682b4', // Blue for both dark and light modes
          },
          data: forecast.length ? mappedLowerBound : [],
          showSymbol: false,
          z: -1
        },
        {
          id: 'selected-month-area',
          type: 'custom',
          silent: true,
          z: 0,
          tooltip: { show: false },
          encode: { x: -1, y: -1 },
          data: highlightedMonthIndex < 0 ? [] : [highlightedMonthIndex],
          renderItem: ({ coordSys }, api) => {
            if (coordSys.type !== 'cartesian2d') return;

            const grid = coordSys as { type: 'cartesian2d'; x: number; y: number; width: number; height: number };
            const monthIndex = api.value(0);
            const band = api.size?.([1, 0], [monthIndex, 0]);
            if (!Array.isArray(band)) return;

            const [center] = api.coord([monthIndex, 0]);
            const left = Math.max(grid.x, center - band[0] / 2);
            const right = Math.min(grid.x + grid.width, center + band[0] / 2);
            if (right <= left) return;
            return {
              type: 'rect',
              shape: { x: left, y: grid.y, width: right - left, height: grid.height },
              style: { fill: highlightColor, opacity: 0.18 },
            };
          },
        },
        this.getForecastAreaSeries(
          nextMonths.length ? actualMonths.at(-1) : undefined,
          nextMonths.at(-1),
        ),
      ]
    }
  }
}
