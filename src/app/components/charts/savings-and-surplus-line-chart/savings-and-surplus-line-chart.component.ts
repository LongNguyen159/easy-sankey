import { Component, Input, OnChanges, SimpleChanges, effect, inject, ChangeDetectionStrategy, output, LOCALE_ID, signal } from '@angular/core';
import { EChartsOption, EChartsType, number as echartsNumber, type CustomSeriesOption, type LineSeriesOption } from 'echarts';
import { NgxEchartsDirective } from 'ngx-echarts';
import { provideAppEcharts } from '../../../base-components/base-chart/echarts.provider';
import { MonthlyTrendChartData } from '../../models';
import { ScrollableChartLegendComponent } from '../../../base-components/base-chart/scrollable-chart-legend.component';
import { BaseChartComponent } from '../../../base-components/base-chart/base-chart.component';
import { CurrencyPipe } from '@angular/common';
import { CurrencyService } from '../../../services/currency.service';
import { MONTHS_TO_PREDICT } from '../../../utils/utils';

interface AxisExtent {
  min: number;
  max: number;
}

interface AxisRange {
  min: number;
  max: number;
  interval: number;
}

@Component({
    selector: 'app-savings-and-surplus-line-chart',
    imports: [NgxEchartsDirective, ScrollableChartLegendComponent],
    providers: [
        provideAppEcharts(),
        CurrencyPipe
    ],
    templateUrl: './savings-and-surplus-line-chart.component.html',
    changeDetection: ChangeDetectionStrategy.Eager,
    styleUrls: ['./savings-and-surplus-line-chart.component.scss']
})
export class SavingsAndSurplusLineChartComponent extends BaseChartComponent implements OnChanges {
  @Input() chartData: MonthlyTrendChartData[] = [];
  readonly monthSelected = output<string>();

  protected override readonly legendSelection = signal<Record<string, boolean>>({
    Invested: false,
    'Savings rate': false,
    'Cumulative cash surplus': false,
  });

  private readonly percentFormat = new Intl.NumberFormat(inject(LOCALE_ID), {
    style: 'percent',
    maximumFractionDigits: 1,
  });
  private readonly axisNumberFormat = new Intl.NumberFormat(inject(LOCALE_ID), {
    maximumFractionDigits: 2,
  });
  private hasSavingsRates = false;

  get savingsRateUnavailable(): boolean {
    return this.legendSelection()['Savings rate'] && !this.hasSavingsRates;
  }

  chartOptions: EChartsOption = this.getBaseOption()
  mergeOptions: EChartsOption = {};
  currencyPipe = inject(CurrencyPipe);
  currencyService = inject(CurrencyService);

  constructor() {
    super()
    effect(() => {
      this.updateChart();
    })
  }

  override onChartInit(chart: EChartsType): void {
    super.onChartInit(chart);
    this.bindMonthSelection(chart, index => {
      const entry = this.chartData[index];
      return entry && !entry.isPrediction && !entry.isMissing ? entry.month : undefined;
    }, month => this.monthSelected.emit(month));
  }

  getBaseOption(
    months: string[] = [],
    showMoneyAxis = true,
    alignedRanges?: [AxisRange, AxisRange],
  ): EChartsOption {
    const showRateAxis = this.legendSelection()['Savings rate'] && this.hasSavingsRates;
    // Explicit undefined values clear fixed bounds when the legend returns to a single axis.
    const automaticRange = { min: undefined, max: undefined, interval: undefined };
    const [moneyRange, rateRange] = alignedRanges ?? [automaticRange, automaticRange];
    const splitLineStyle = {
      color: this.colorService.isDarkMode() ? '#484753' : '#E0E6F1',
    };
    return {
      tooltip: {
        ...this.getAxisTooltipStyle(),
        trigger: 'axis',
        confine: this.compact(),
        enterable: this.compact(),
        formatter: (param: any) => {
          if (!param.length) return '';
          return this.withMonthTooltipAction(this.getCustomTooltip(param), param[0].dataIndex);
        }
      },
      legend: {
        type: 'scroll',
        show: !this.compact(),
        width: this.compact() ? '94%' : 'auto',
        selected: this.legendSelection(),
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
        data: [
          'Monthly savings',
          'Cash surplus',
          { name: 'Savings rate', icon: 'roundRect', itemStyle: { opacity: 1 } },
          'Invested',
          'Cumulative cash surplus',
        ],
      },
      ...this.financePlotOptions(84, true, true, 94),
      xAxis: {
        type: 'category',
        data: months,
        axisLine: {
          onZero: true,
          onZeroAxisIndex: showMoneyAxis ? 0 : 1,
          lineStyle: {
            color: this.colorService.isDarkMode() ? '#B0B0B0' : '#9CA3AF',
            width: 2,
          },
        },
      },
      yAxis: [{
        type: 'value',
        show: showMoneyAxis,
        ...moneyRange,
        axisLabel: {
          formatter: (value: number) => this.axisNumberFormat.format(value),
        },
        splitLine: { show: true, lineStyle: splitLineStyle },
        axisLine: {
          lineStyle: {
            color: this.colorService.isDarkMode() ? '#B0B0B0' : this.colorService.lightTextPrimary,
          },
        },
      },
      {
        id: 'savings-rate-axis',
        type: 'value',
        position: 'right',
        show: showRateAxis,
        ...rateRange,
        axisLabel: { formatter: (value: number) => this.percentFormat.format(value / 100) },
        splitLine: { show: !showMoneyAxis, lineStyle: splitLineStyle },
      }],
      series: [],
    };

  }

  getCustomTooltip(params: any): string {
    const order = ['Invested', 'Monthly savings', 'Cash surplus'];
    const rows = params
      .filter((item: any) => item.value?.[1] != null)
      .filter((item: any) => item.seriesName !== 'Invested' || item.value[1] !== 0)
      .filter((item: any) => !item.seriesId.startsWith('forecast-') || this.chartData[item.value[0]]?.isPrediction)
      .map((item: any) => ({
        ...item,
        isRate: item.seriesName === 'Savings rate',
        seriesName: item.seriesId.startsWith('forecast-') ? `Forecasted ${item.seriesName.toLowerCase()}` : item.seriesName,
      }));
    const index = rows[0]?.value[0];
    const month = this.chartData[index];
    if (month?.savings?.investments && !month.isMissing && !month.isPrediction &&
        rows.some((item: any) => !item.isRate) && !rows.some((item: any) => item.seriesName === 'Invested')) {
      rows.push({ marker: '', seriesName: 'Invested', value: [index, month.savings.investments] });
    }
    rows.sort((a: any, b: any) =>
      (order.includes(a.seriesName) ? order.indexOf(a.seriesName) : order.length) -
      (order.includes(b.seriesName) ? order.indexOf(b.seriesName) : order.length));

    if (this.compact()) {
      const currency = this.currencyService.getSelectedCurrency();
      return this.formatAxisReadout(params[0]?.axisValueLabel ?? '', rows.map((item: any) => ({
        label: item.seriesName,
        value: item.isRate ? this.percentFormat.format(item.value[1] / 100)
          : this.currencyPipe.transform(item.value[1], currency),
        marker: item.marker,
      })), 3);
    }
    
    let tooltip = `${params[0]?.axisValueLabel ?? ''}<br>`;
    tooltip += rows.map((item: any) => `
      <div style="display: flex; flex-direction: row; justify-content: space-between; align-items: center;">
        <div style="flex: 1; display: flex; align-items: center;">
          ${item.marker} ${item.seriesName}:
        </div>
        <div style="width: 22px;"></div>
        <div style="flex: 1; text-align: right;">
          <strong>${item.isRate ? this.percentFormat.format(item.value[1] / 100)
            : this.currencyPipe.transform(item.value[1], this.currencyService.getSelectedCurrency())}</strong>
        </div>
      </div>`).join('');
  
    return tooltip;
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes && (changes['chartData'] || changes['compact'])) {
      this.updateChart();
    }
  }

  updateChart() {
    const colors = this.colorService.isDarkMode()
      ? { cashSurplus: '#ff7f50', cumulativeCashSurplus: '#1e90ff', investments: '#e879f9', totalSavings: '#86efac' }
      : { cashSurplus: '#ff6f00', cumulativeCashSurplus: '#4682b4', investments: '#a21caf', totalSavings: '#15803d' };

    const months = this.chartData.map(data => data.month);
    const surplusValues = this.chartData.map(data => data.surplus);
    const balanceValues = this.chartData.map(data => data.balance);


    // Split the data into actual and predicted segments
    const {
      actualSurplusValues,
      predictedSurplusValues,
      actualBalance,
      predictedBalance,
      missingMonths,
    } = this.chartData.reduce(
      (acc, data, index) => {
        if (data.isPrediction) {
          // Pad the prediction series with the last actual value
          if (!acc.hasPredictionStarted && acc.actualSurplusValues.length > 0) {
            const lastActualIndex = acc.actualSurplusValues.at(-1)![0];
            const lastActualSurplus = acc.actualSurplusValues.at(-1)![1];
            const lastActualBalance = acc.actualBalance.at(-1)![1];
  
            acc.predictedSurplusValues.push([lastActualIndex, lastActualSurplus]);
            acc.predictedBalance.push([lastActualIndex, lastActualBalance]);
            acc.hasPredictionStarted = true;
          }
          acc.predictedSurplusValues.push([index, surplusValues[index]]);
          acc.predictedBalance.push([index, balanceValues[index]]);
        } else {
          acc.actualSurplusValues.push([index, surplusValues[index]]);
          acc.actualBalance.push([index, balanceValues[index]]);

          if (data.isMissing) {
            acc.missingMonths.push(index);
          }
        }
        return acc;
      },
      {
        actualSurplusValues: [] as [number, number][],
        predictedSurplusValues: [] as [number, number][],
        actualBalance: [] as [number, number][],
        predictedBalance: [] as [number, number][],
        missingMonths: [] as number[],
        hasPredictionStarted: false,
      }
    );
  

    // const markAreas: any = missingMonths.map(index => (
    //   [
    //     {
    //       xAxis: months[index - 1]
    //     },
    //     {
    //       xAxis: months[index + 1]
    //     }
    //   ]
    // ));

    const markLine: any = missingMonths.map(i => ({
      xAxis: months[i],
    }))

    const predictedSavingsValues: [number, number][] = this.chartData.flatMap(
      (month, index): [number, number][] =>
        month.isPrediction && month.savings ? [[index, month.savings.totalSavings]] : []
    );
    if (predictedSavingsValues.length) {
      for (let index = predictedSavingsValues[0][0] - 1; index >= 0; index--) {
        const month = this.chartData[index];
        if (!month.isPrediction && !month.isMissing && month.savings) {
          predictedSavingsValues.unshift([index, month.savings.totalSavings]);
          break;
        }
      }
    }

    const rates = this.chartData.map(month => month.isMissing ? null : month.savings?.savingsRate ?? null);
    this.hasSavingsRates = rates.some(rate => rate !== null);
    const rateColor = this.colorService.isDarkMode() ? '#67e8f9' : '#0e7490';

    const series = [
      {
        id: 'cash-surplus',
        name: 'Cash surplus',
        type: 'line',
        data: this.getAreaLineData(actualSurplusValues.map(([x, y]) => [x, Math.round(y * 100) / 100])),
        areaStyle: { origin: 0, opacity: 0.16 },
        showSymbol: false,
        itemStyle: {
          color: colors.cashSurplus,
        },
        lineStyle: {
          width: 2,
          color: colors.cashSurplus,
        },

        markLine: {
          symbol: 'none',
          label: {
            formatter: 'Missing',
            color: this.colorService.isDarkMode() ? this.colorService.darkTextPrimary : this.colorService.lightTextPrimary,
          },
          lineStyle: {
            type: 'dashed',
            cap: 'round',
            width: 2,
            color: '#a3a3a3',
          },
          data: markLine
        }
      },
      {
        id: 'cumulative-cash-surplus',
        name: 'Cumulative cash surplus',
        type: 'line',
        data: actualBalance.map(([x, y]) => [x, Math.round(y * 100) / 100]),
        showSymbol: false,
        itemStyle: {
          color: colors.cumulativeCashSurplus,
        },
        lineStyle: {
          width: 2,
          color: colors.cumulativeCashSurplus,
        },
      },
      {
        id: 'forecast-cumulative-cash-surplus',
        name: 'Cumulative cash surplus',
        type: 'line',
        data: predictedBalance.map(([x, y]) => [x, Math.round(y * 100) / 100]),
        showSymbol: false,
        itemStyle: {
          color: colors.cumulativeCashSurplus,
        },
        lineStyle: {
          width: 2,
          type: 'dashed',
          color: colors.cumulativeCashSurplus,
        },
      },

      {
        id: 'forecast-cash-surplus',
        name: 'Cash surplus',
        type: 'line',
        data: this.getAreaLineData(predictedSurplusValues.map(([x, y]) => [x, Math.round(y * 100) / 100])),
        areaStyle: { origin: 0, opacity: 0.16 },
        showSymbol: false,
        itemStyle: {
          color: colors.cashSurplus,
        },
        lineStyle: {
          width: 2,
          type: 'dashed',
          color: colors.cashSurplus,
        },
      },
      ...([
        { name: 'Invested', key: 'investments', color: colors.investments },
        { name: 'Monthly savings', key: 'totalSavings', color: colors.totalSavings },
      ] as const).map(({ name, key, color }) => ({
        id: key === 'totalSavings' ? 'monthly-savings' : 'invested',
        name,
        itemStyle: { color },
        lineStyle: { color, width: key === 'totalSavings' ? 3 : 2 },
        z: key === 'totalSavings' ? 3 : 2,
        type: 'line' as const,
        showSymbol: false,
        areaStyle: key === 'totalSavings' ? { origin: 0, opacity: 0.16 } : undefined,
        data: this.chartData.map((month, index) => {
          const value: [number, number | null] =
            [index, month.isMissing || month.isPrediction ? null : month.savings?.[key] ?? null];
          return key === 'totalSavings' ? this.getAreaLinePoint(value) : value;
        }),
      })),
      {
        id: 'forecast-monthly-savings',
        name: 'Monthly savings',
        type: 'line',
        data: this.getAreaLineData(predictedSavingsValues),
        areaStyle: { origin: 0, opacity: 0.16 },
        showSymbol: false,
        itemStyle: { color: colors.totalSavings },
        lineStyle: { color: colors.totalSavings, width: 3, type: 'dashed' },
        z: 3,
      },
      ...[false, true].map(forecast => ({
        id: forecast ? 'forecast-savings-rate' : 'savings-rate',
        name: 'Savings rate',
        type: 'line' as const,
        yAxisIndex: 1,
        connectNulls: false,
        symbol: 'none',
        areaStyle: { origin: 0, opacity: 0.16 },
        itemStyle: { color: rateColor },
        lineStyle: { color: rateColor, width: 2, type: forecast ? 'dashed' as const : 'solid' as const },
        data: this.chartData.map((month, index) => {
          const forecastBridge = forecast && !month.isPrediction &&
            this.chartData[index + 1]?.isPrediction && rates[index + 1] !== null;
          return this.getAreaLinePoint([index, month.isPrediction === forecast || forecastBridge ? rates[index] : null]);
        }),
      })),
    ] satisfies LineSeriesOption[];

    const selection = this.legendSelection();
    const moneySeries = series.filter(item => item.name !== 'Savings rate' && selection[item.name] !== false);
    const showRateAxis = selection['Savings rate'] && this.hasSavingsRates;
    const showMoneyAxis = moneySeries.length > 0 || !showRateAxis;
    const alignedRanges = showMoneyAxis && showRateAxis
      ? this.getAlignedAxisRanges(
          this.getExtent(moneySeries.flatMap(item => item.data.map(point =>
            (Array.isArray(point) ? point : point.value)[1]))),
          this.getExtent(rates),
        )
      : undefined;

    this.mergeOptions = {
      ...this.getBaseOption(months, showMoneyAxis, alignedRanges),
      visualMap: [
        this.getNegativeAreaMap(['cash-surplus', 'forecast-cash-surplus'], colors.cashSurplus),
        this.getNegativeAreaMap(['monthly-savings', 'forecast-monthly-savings'], colors.totalSavings),
        this.getNegativeAreaMap(['savings-rate', 'forecast-savings-rate'], rateColor),
      ],
      series: [
        ...series,
        this.getIsolatedRateSeries(rates, rateColor),
        this.getForecastAreaSeries(
          this.chartData.some(month => month.isPrediction)
            ? months[months.length - (MONTHS_TO_PREDICT + 1)] : undefined,
          months.at(-1),
        ),
      ],
    };
  }

  private getIsolatedRateSeries(rates: (number | null)[], color: string): CustomSeriesOption {
    // A one-point segment has no line to stroke. Draw a short line only where neither neighbor connects.
    const data = rates.flatMap((rate, index) => {
      if (rate == null || rates[index - 1] != null || rates[index + 1] != null) return [];
      return [[index, rate, Number(this.chartData[index].isPrediction)]];
    });

    return {
      id: 'isolated-savings-rate',
      name: 'Savings rate',
      type: 'custom',
      yAxisIndex: 1,
      silent: true,
      clip: true,
      itemStyle: { color },
      tooltip: { show: false, trigger: 'none' },
      encode: { x: 0, y: 1 },
      data,
      renderItem: (_params, api) => {
        const [x, y] = api.coord([api.value(0), api.value(1)]);
        return {
          type: 'line',
          shape: { x1: x - 5, y1: y, x2: x + 5, y2: y },
          style: { stroke: color, lineWidth: 2, lineDash: api.value(2) ? [2, 2] : undefined },
        };
      },
    };
  }

  private getExtent(values: (number | null)[]): AxisExtent {
    const extent = { min: 0, max: 0 };
    for (const value of values) {
      if (value !== null) {
        extent.min = Math.min(extent.min, value);
        extent.max = Math.max(extent.max, value);
      }
    }
    return extent;
  }

  private getAlignedAxisRanges(money: AxisExtent, rate: AxisExtent): [AxisRange, AxisRange] {
    // Give both axes the same number of intervals on either side of zero, with steps in their own units.
    const negativeShare = ({ min, max }: AxisExtent) =>
      max > min ? -min / (max - min) : 0;
    const shares = [money, rate].filter(({ min, max }) => max > min).map(negativeShare);
    const averageShare = shares.reduce((sum, share) => sum + share, 0) / (shares.length || 1);
    const negativeTicks = Math.max(
      averageShare > 0 ? 1 : 0,
      Math.min(averageShare < 1 ? 4 : 5, Math.round(averageShare * 5)),
    );
    const positiveTicks = 5 - negativeTicks;
    const toRange = ({ min, max }: AxisExtent, minimumInterval: number): AxisRange => {
      const interval = echartsNumber.nice(Math.max(
        -min / (negativeTicks || 1), max / (positiveTicks || 1), minimumInterval,
      ), false);
      return { min: negativeTicks ? -negativeTicks * interval : 0, max: positiveTicks * interval, interval };
    };
    return [toRange(money, 0.01), toRange(rate, 0.1)];
  }

  private getNegativeAreaMap(seriesId: string[], color: string) {
    return {
      type: 'piecewise' as const,
      show: false,
      seriesId,
      dimension: 1,
      pieces: [
        // A finite interval gives ECharts distinct stops to orient the gradient on the y-axis.
        { lt: -1, color },
        { gte: -1, lt: 0, color },
        { value: 0, color: 'rgba(0,0,0,0)' },
        { gt: 0, color: 'rgba(0,0,0,0)' },
      ],
    };
  }

  private getAreaLineData(values: [number, number][]) {
    return values.map(value => this.getAreaLinePoint(value));
  }

  private getAreaLinePoint(value: [number, number | null]) {
    // Use the visual map for the area gradient, while keeping tooltip markers in the series color.
    return { value, visualMap: false };
  }
}
