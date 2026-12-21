import { Component, effect, inject, Input, OnChanges, OnInit, SimpleChanges, ChangeDetectionStrategy } from '@angular/core';
import { EChartsOption, EChartsType, type TooltipComponentOption } from 'echarts';
import { NgxEchartsDirective } from 'ngx-echarts';
import { provideAppEcharts } from '../../../base-components/base-chart/echarts.provider';
import { TreeNode } from '../../models';
import { ColorService } from '../../../services/color.service';
import { MatButtonModule } from '@angular/material/button';
import { CurrencyPipe, NgTemplateOutlet } from '@angular/common';
import { CurrencyService } from '../../../services/currency.service';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { UiService } from '../../../services/ui.service';
import { BaseChartComponent } from '../../../base-components/base-chart/base-chart.component';
import { ChartViewMenuComponent } from '../../../base-components/base-chart/chart-view-menu.component';

// cspell:words globalout treemap
const TREEMAP_PINCH_SENSITIVITY = 1;
const TREEMAP_LONG_PRESS_MS = 450;
const TREEMAP_TOUCH_SLOP = 8;

export const BREAKDOWN_CHART_VIEWS = [
  { id: 'treemap', label: 'Treemap' },
  { id: 'sunburst', label: 'Sunburst' },
] as const;

interface TreemapRoamController {
  _checkTriggerMoveZoom(
    controller: TreemapRoamController,
    eventName: string,
    behavior: string | null,
    event: { pinchScale?: number },
    zoom: { scale?: number },
  ): void;
}

@Component({
    selector: 'app-treemap-chart',
    imports: [NgxEchartsDirective, NgTemplateOutlet,
        MatButtonModule,
        ChartViewMenuComponent,
        MatIconModule,
        MatTooltipModule
    ],
    providers: [
        provideAppEcharts(),
        CurrencyPipe
    ],
    templateUrl: './treemap-chart.component.html',
    changeDetection: ChangeDetectionStrategy.Eager,
    styleUrl: './treemap-chart.component.scss'
})
export class TreemapChartComponent extends BaseChartComponent implements OnInit, OnChanges {
  @Input() chartType?: 'treemap' | 'sunburst';
  @Input() plotHeight: string | null = null;
  @Input() treeData: TreeNode[] = []
  @Input() totalExpenses: number = -1
  @Input() totalNetIncome: number = -1

  currencyPipe = inject(CurrencyPipe)
  uiService = inject(UiService)
  currencyService = inject(CurrencyService)

  chartOptions: EChartsOption = this.getBaseOptions()
  mergeOptions: EChartsOption

  currentChartType: 'treemap' | 'sunburst' = 'treemap';
  protected readonly breakdownViews = BREAKDOWN_CHART_VIEWS;
  private hideTreemapHeaders = false;
  private fadingTreemapHeaders = false;
  private unbindTreemapTouch?: () => void;


  constructor() {
    super()
    effect(() => {
      this.updateChart(this.currentChartType === 'treemap' ? this.getTreemapSeries() : this.getSunburstSeries())
    })
  }

  ngOnInit(): void {
    this.updateChart(this.currentChartType === 'treemap' ? this.getTreemapSeries() : this.getSunburstSeries())
  }

  override onChartInit(chart: EChartsType): void {
    super.onChartInit(chart);
    this.dismissCompactTooltipOnScroll(chart);
    this.bindTreemapTouch(chart);

    const tunedControllers = new WeakSet<TreemapRoamController>();
    // chartInit runs before ECharts renders the treemap and registers its pinch listener.
    chart.getZr().on('pinch', () => {
      const series = chart['getModel']()?.getSeriesByType('treemap')[0];
      if (!series) return;

      const view = chart['getViewOfSeriesModel'](series) as { _controller?: TreemapRoamController } | undefined;
      const controller = view?._controller;
      if (!controller || tunedControllers.has(controller)) return;

      // ECharts has no treemap pinch sensitivity option. Replace its fixed step
      // before it applies the existing zoom limits and anchors at the pinch center.
      const triggerMoveZoom = controller._checkTriggerMoveZoom.bind(controller);
      controller._checkTriggerMoveZoom = (source, eventName, behavior, event, zoom) => {
        if (eventName === 'zoom' && behavior === null) {
          const scale = event.pinchScale ?? 1;
          if (!Number.isFinite(scale) || scale <= 0 || scale === 1) return;

          zoom.scale = scale ** TREEMAP_PINCH_SENSITIVITY;
        }
        triggerMoveZoom(source, eventName, behavior, event, zoom);
      };
      tunedControllers.add(controller);
    });
  }

  private bindTreemapTouch(chart: EChartsType): void {
    this.unbindTreemapTouch?.();
    const listeners = new AbortController();
    const renderer = chart.getZr();
    const dom = chart.getDom();
    let touchTipVisible = false;
    const hideTip = () => {
      touchTipVisible = false;
      chart.dispatchAction({ type: 'hideTip' });
    };
    const showTip = (x: number, y: number) => {
      const series = chart['getModel']()?.getSeriesByType('treemap')[0];
      if (!series) return;

      const view = chart['getViewOfSeriesModel'](series) as {
        findTarget(x: number, y: number): { node: { dataIndex: number } } | undefined;
      } | undefined;
      const target = view?.findTarget(x, y);
      if (!target) {
        hideTip();
        return;
      }

      const position: TooltipComponentOption['position'] = (_point, _params, _element, _rect, { viewSize, contentSize }) => {
        const gap = 20;
        return [
          x + gap + contentSize[0] <= viewSize[0] ? x + gap : Math.max(0, x - gap - contentSize[0]),
          y + gap + contentSize[1] <= viewSize[1] ? y + gap : Math.max(0, y - gap - contentSize[1]),
        ];
      };
      // Showing by coordinates also updates the axis pointer, which can queue a hideTip.
      chart.dispatchAction({
        type: 'showTip',
        seriesIndex: series.seriesIndex,
        dataIndexInside: target.node.dataIndex,
        position,
      });
    };
    let press: { origin: Touch; timer: number; held: boolean } | undefined;

    const clearPress = () => {
      window.clearTimeout(press?.timer);
      press = undefined;
    };
    const moved = (touch?: Touch) => !!press && !!touch
      && Math.hypot(touch.clientX - press.origin.clientX, touch.clientY - press.origin.clientY) >= TREEMAP_TOUCH_SLOP;

    // Keep the treemap's automatic tooltip disabled so touch-generated mouse moves can't reopen it.
    renderer.on('mousemove', ({ offsetX, offsetY, zrByTouch }) => {
      if (this.currentChartType === 'treemap' && !zrByTouch) {
        touchTipVisible = false;
        showTip(offsetX, offsetY);
      }
    });
    renderer.on('globalout', () => {
      // Releasing a touch can also generate a mouse-out event.
      if (this.currentChartType === 'treemap' && !press && !touchTipVisible) hideTip();
    });
    chart.on('treemapMove', () => {
      if (press && !press.held) {
        clearPress();
        hideTip();
      }
    });

    const options = { capture: true, signal: listeners.signal };
    dom.addEventListener('touchstart', event => {
      if (this.currentChartType !== 'treemap') return;
      clearPress();
      hideTip();
      if (event.touches.length !== 1) return;

      const origin = event.touches[0];
      const timer = window.setTimeout(() => {
        if (!press || chart.isDisposed() || this.currentChartType !== 'treemap') return;
        press.held = true;
        touchTipVisible = true;
        const bounds = renderer.painter.getViewportRoot().getBoundingClientRect();
        showTip(origin.clientX - bounds.left, origin.clientY - bounds.top);
      }, TREEMAP_LONG_PRESS_MS);
      press = { origin, timer, held: false };
    }, options);
    dom.addEventListener('touchmove', event => {
      if (press && (event.touches.length !== 1 || moved(event.touches[0]))) {
        clearPress();
        hideTip();
      }
    }, options);
    dom.addEventListener('touchend', event => {
      if (this.currentChartType !== 'treemap') return;
      const finishedDrag = press && moved(event.changedTouches[0]);
      if (!press || press.held || finishedDrag || event.touches.length) {
        // ZRender can synthesize a click during touchend. Invalidate its tap eligibility
        // while letting touchend reach ZRender to release the pan and pinch handlers.
        const handler = renderer.handler as { _downPoint: [number, number] | null };
        handler._downPoint = null;
        event.preventDefault();
      }
      if (finishedDrag) hideTip();
      clearPress();
    }, options);
    dom.addEventListener('touchcancel', () => {
      if (this.currentChartType !== 'treemap') return;
      clearPress();
    }, options);
    dom.addEventListener('contextmenu', event => {
      if (press) event.preventDefault();
    }, options);

    this.unbindTreemapTouch = () => {
      clearPress();
      listeners.abort();
    };
  }

  override ngOnDestroy(): void {
    this.unbindTreemapTouch?.();
    super.ngOnDestroy();
  }

  getBaseOptions(): EChartsOption {
    return { 
      color: this.colorService.isDarkMode() 
        ? this.colorService.chartColorPaletteDark 
        : this.colorService.chartColorPaletteLight,
      tooltip: {
        ...this.getTooltipStyle(false),
        triggerOn: this.currentChartType === 'sunburst' ? 'mousemove|click|mousewheel' : 'none',
        confine: this.compact(),
        formatter: (info: any) => {
          const value = this.currencyPipe.transform(info.value, this.currencyService.getSelectedCurrency());
          const path = info.treePathInfo;
          // ECharts includes a synthetic root before the top-level categories.
          const parent = path?.length > 2 ? path.at(-2) : undefined;
          return this.formatDistributionTooltip(info.name, value, info.value, this.totalNetIncome, parent, false);
        },
      },
      series: [],
    };
  }
  
  
  
  

  /** Map the color to series. This function helps persist color between the same series when switching
   * between treemap and sunburst charts. 
   * 
   * A good side-effect: It also helps matching the color in the Basic pie chart.
   */
  private generateColorMapping(data: TreeNode[], parentColor?: string): TreeNode[] {
    const isDarkMode = this.colorService.isDarkMode();
    const palette = isDarkMode ? this.colorService.chartColorPaletteDark : this.colorService.chartColorPaletteLight;

    return data.map((node, index) => {
      const color = this.categoryService.color(node.name, isDarkMode) ?? parentColor
        ?? palette[(index + Math.floor(index / palette.length)) % palette.length];

      return {
        ...node,
        itemStyle: { ...node.itemStyle, color },
        children: this.generateColorMapping(node.children, color),
      };
    });
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['chartType'] && this.chartType) {
      this.setChartType(this.chartType);
    }
    if (changes['treeData'] || changes['chartType'] || changes['compact']) {
      this.updateChart(this.currentChartType === 'treemap' ? this.getTreemapSeries() : this.getSunburstSeries())
    }
  }


  private getTreemapSeries(): EChartsOption['series'] {
    return {
      type: 'treemap',
      id: 'treemap-sunburst-transition',
      animationDurationUpdate: 600,
      roam: true,
      scaleLimit: { max: 10 },
      left: 12,
      right: 12,
      top: 12,
      bottom: 12,
      width: '95%',
      height: '95%',
      universalTransition: true,
      label: {
        show: true,
        formatter: params => this.categoryService.label(params.name),
      },
      upperLabel: {
        show: true,
        opacity: this.hideTreemapHeaders ? 0 : 1,
        formatter: (params: any) => this.categoryService.label(params.name),
        color: this.colorService.isDarkMode()
          ? this.colorService.darkTextPrimary
          : this.colorService.lightTextPrimary,
      },
      itemStyle: {
        borderWidth: 1,
        borderColor: this.colorService.isDarkMode() ? '#404040' : '#e5e5e5',
      },
      data: this.generateColorMapping(this.treeData),
      breadcrumb: {
        show: false,
      },
    };
  }

  private getSunburstSeries(): EChartsOption['series'] {
    return {
      type: 'sunburst',
      id: 'treemap-sunburst-transition',
      radius: ['20%', '90%'],
      animationDurationUpdate: 600,
      universalTransition: true,
      itemStyle: {
        borderWidth: 1,
        borderColor: this.colorService.isDarkMode() ? '#404040' : '#e5e5e5',
      },
      label: {
        show: false,
      },
      data: this.generateColorMapping(this.treeData),
    };
  }

  updateChart(series: EChartsOption['series']) {
    this.mergeOptions = {
      ...this.getBaseOptions(),
      series: series
    }
  }

  /** Reset zoom on treemap. */
  resetZoom(chartInstance: any): void {
    if (this.currentChartType === 'treemap') {
      chartInstance.dispatchAction({
        type: 'treemapZoomToNode',
        targetNodeId: 0 // Assuming root node has ID 0
      });
    } else if (this.currentChartType === 'sunburst') {
      // No built-in zoom reset for sunburst, but you can re-apply options
      this.updateChart(this.getSunburstSeries());
    }
  }

  selectChartType(chartType: 'treemap' | 'sunburst'): void {
    if (chartType === this.currentChartType) return;
    this.setChartType(chartType);
    this.updateChart(chartType === 'treemap' ? this.getTreemapSeries() : this.getSunburstSeries());
  }

  onChartFinished(): void {
    if (!this.hideTreemapHeaders) return;

    const finishedOptions = this.mergeOptions;
    // ECharts can emit finished synchronously while Angular is applying the options.
    queueMicrotask(() => {
      if (this.mergeOptions !== finishedOptions || !this.hideTreemapHeaders) return;

      if (!this.fadingTreemapHeaders) {
        // Treemap attaches upper labels to rectangles with a separate header layout.
        this._chartInstance?.getZr().storage.traverse(element => {
          const label = element.textConfig?.layoutRect && element.getTextContent();
          if (label && label.style.text && label.style.opacity === 0 && !label.ignore) {
            this.fadingTreemapHeaders = true;
            label.animateTo({ style: { opacity: 1 } }, { duration: 180, easing: 'quadraticOut' }, { style: true });
          }
        });
        if (this.fadingTreemapHeaders) return;
      }

      this.hideTreemapHeaders = false;
      this.fadingTreemapHeaders = false;
      this.updateChart(this.getTreemapSeries());
    });
  }

  private setChartType(chartType: 'treemap' | 'sunburst'): void {
    if (chartType === this.currentChartType) return;

    this.fadingTreemapHeaders = false;
    this.hideTreemapHeaders = this.currentChartType === 'sunburst' && chartType === 'treemap';
    this.currentChartType = chartType;
  }
}
