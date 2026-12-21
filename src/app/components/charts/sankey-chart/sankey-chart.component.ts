import { IonicToggleComponent } from '../../../base-components/ionic-toggle.component';
import { MatRipple } from '@angular/material/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { fromEvent } from 'rxjs';
import { Component, DOCUMENT, effect, inject, input, output, OnChanges, SimpleChanges, ChangeDetectionStrategy, ChangeDetectorRef } from '@angular/core';
import { EChartsOption, EChartsType, format } from 'echarts';
import { NgxEchartsDirective } from 'ngx-echarts';
import { provideAppEcharts } from '../../../base-components/base-chart/echarts.provider';
import { EntryType, DifferenceItem, SankeyData, SankeyNode, SavingsMetrics, UserDefinedLink } from '../../models';
import { DataService } from '../../../services/data.service';
import { ColorService } from '../../../services/color.service';
import { CommonModule, CurrencyPipe } from '@angular/common';
import { MatChipsModule } from '@angular/material/chips';
import { parseLocaleStringToNumber } from '../../../utils/utils';
import { MatButtonModule } from '@angular/material/button';
import { DialogsService } from '../../../services/dialogs.service';
import { CurrencyService } from '../../../services/currency.service';
import { BaseChartComponent } from '../../../base-components/base-chart/base-chart.component';
import { UiService } from '../../../services/ui.service';
import { MatIconModule } from '@angular/material/icon';
import { ScrollableRowComponent } from '../../../base-components/scrollable-row.component';
import { MatTooltipModule } from '@angular/material/tooltip';


@Component({
    selector: 'app-sankey-chart',
    imports: [MatRipple, IonicToggleComponent, NgxEchartsDirective, CommonModule, MatChipsModule, MatButtonModule,
        MatIconModule,
        MatTooltipModule, ScrollableRowComponent
    ],
    providers: [
        provideAppEcharts(),
        CurrencyPipe
    ],
    templateUrl: './sankey-chart.component.html',
    changeDetection: ChangeDetectionStrategy.Eager,
    styleUrl: './sankey-chart.component.scss'
})
export class SankeyChartComponent extends BaseChartComponent implements OnChanges {

  /** Chart data input */
  readonly sankeyData = input<SankeyData>();
  readonly entries = input<readonly UserDefinedLink[]>([]);
  readonly remainingBalance = input<string>('-');
  readonly savings = input<SavingsMetrics>();
  readonly surplusAfterBudgets = input<number>();
  readonly surplusAtBudgetLimits = input<number>();
  readonly totalBudgetOverspending = input<number>();
  readonly monthInsights = input<DifferenceItem[]>([]);


  /** Chart Configs input */
  readonly showResizeHandle = input(true);
  readonly chartHeight = input<string>('75dvh');
  readonly orientation = input<'horizontal' | 'vertical'>('horizontal');
  readonly showTooltip = input<boolean>(true);
  readonly allowInteractiveEdit = input<boolean>(true);
  readonly showInsights = input<boolean>(true);
  readonly highlightedCategoryId = input<string>();
  readonly highlightedExpenseNames = input<readonly string[]>([]);
  readonly highlightedEntryName = input<string>();
  readonly entryClicked = output<string>();
  readonly highlightDismissed = output<void>();
  private focusedNodeNames = new Set<string>();
  private readonly clicksOnHighlightedNodes = new WeakSet<Event>();
  private readonly dragThreshold = 4;
  private nodePress?: { node: SankeyNode; x: number; y: number; dragged: boolean };


  dataService = inject(DataService)
  dialogService = inject(DialogsService)
  currencyPipe = inject(CurrencyPipe)
  currencyService = inject(CurrencyService)
  uiService = inject(UiService)

  private readonly changeDetector = inject(ChangeDetectorRef);

  sankeyOption: EChartsOption = this.getBaseChartOptions()
  sankeyMerge: EChartsOption = {}
  fitChartHeight = 0;
  readonly minimumChartHeight = 240;
  manualChartHeight?: number;
  private chartResize?: { pointerId: number; startY: number; startHeight: number };
  private readonly nodeGap = 28;
  showEnvelopes = true;
  get displayedData(): SankeyData {
    const budgetData = this.sankeyData();
    const entryMissingFromBudget = this.highlightedEntryName()
      && !budgetData?.nodes.some(node => (node.entryName ?? node.name) === this.highlightedEntryName());
    return (!this.showEnvelopes || entryMissingFromBudget ? budgetData?.categoryView : undefined)
      ?? budgetData ?? {nodes: [], links: []};
  }
  toggleEnvelopes() { this.showEnvelopes = !this.showEnvelopes; this.updateSankeyChart(); }

  startChartResize(event: PointerEvent, startHeight: number): void {
    if (event.button !== 0 || this.chartResize) return;

    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    this.chartResize = { pointerId: event.pointerId, startY: event.clientY, startHeight };
  }

  moveChartResize(event: PointerEvent): void {
    const resize = this.chartResize;
    if (resize?.pointerId !== event.pointerId) return;

    this.resizeChart(resize.startHeight + event.clientY - resize.startY);
  }

  endChartResize(event: PointerEvent): void {
    if (this.chartResize?.pointerId === event.pointerId) {
      this.chartResize = undefined;
    }
  }

  resizeChart(height: number): void {
    this.manualChartHeight = Math.max(this.minimumChartHeight, height);
  }

  private nodeLabel(node: SankeyNode): string {
    return node.displayName ?? this.categoryService.label(node.categoryId ?? node.name);
  }

  constructor() {
    super();
    effect(() => {
      this.updateSankeyChart();
    });

    const document = inject(DOCUMENT);
    fromEvent<MouseEvent>(document, 'mousedown', { capture: true }).pipe(takeUntilDestroyed()).subscribe(() => {
      this.nodePress = undefined;
    });
    fromEvent<MouseEvent>(document.defaultView ?? document, 'mousemove', { capture: true }).pipe(takeUntilDestroyed()).subscribe(event => {
      const press = this.nodePress;
      if (!press || press.dragged || !(event.buttons & 1)) return;

      if (Math.hypot(event.clientX - press.x, event.clientY - press.y) > this.dragThreshold) {
        press.dragged = true;
      } else {
        // Keep ZRender from moving the node while the pointer is within the click tolerance.
        event.stopPropagation();
      }
    });
    // Outside the plot, clear in capture phase so controls can set new highlights.
    fromEvent<MouseEvent>(document, 'click', { capture: true }).pipe(takeUntilDestroyed()).subscribe(event => {
      if (!this.isPlotClick(event)) this.dismissHighlight();
    });
    // Inside the plot, wait for ECharts to identify the clicked node.
    fromEvent<MouseEvent>(document, 'click').pipe(takeUntilDestroyed()).subscribe(event => {
      const press = this.nodePress;
      this.nodePress = undefined;
      if (!this.isPlotClick(event)) return;

      // ZRender can discard a click when the pointer moves or leaves the node.
      if (press && !press.dragged &&
          Math.hypot(event.clientX - press.x, event.clientY - press.y) <= this.dragThreshold) {
        this.activateNode(press.node, event);
      }
      if (!this.clicksOnHighlightedNodes.has(event)) this.dismissHighlight();
    });
  }

  private isPlotClick(event: Event): boolean {
    const plot = this._chartInstance?.getDom();
    return !!plot && event.composedPath().includes(plot);
  }

  private dismissHighlight(): void {
    if (this.highlightedEntryName() || this.highlightedCategoryId() || this.highlightedExpenseNames().length) {
      this.highlightDismissed.emit();
    }
  }

  override onChartInit(chart: EChartsType): void {
    super.onChartInit(chart);
    const nodeQuery = { seriesType: 'sankey', dataType: 'node' };
    chart.on('mousedown', nodeQuery, ({ data, event }) => {
      const mouse = event?.event;
      if (!(mouse instanceof MouseEvent) || mouse.button !== 0) return;

      this.nodePress = {
        node: data as SankeyNode,
        x: mouse.clientX,
        y: mouse.clientY,
        dragged: false,
      };
    });
    chart.on('click', nodeQuery, params => {
      if (this.nodePress?.dragged) return;
      const node = this.nodePress?.node ?? params.data as SankeyNode;
      this.nodePress = undefined;
      this.activateNode(node, params.event?.event);
    });
  }

  private activateNode(node: SankeyNode, event?: Event): void {
    if (event && this.focusedNodeNames.has(node.name)) {
      this.clicksOnHighlightedNodes.add(event);
    }

    if (!this.allowInteractiveEdit()) return;
    const entryName = node.entryName ?? node.name;
    const entry = node.envelopeId || node.categoryId || this.dataService.nonAllowedNames.includes(entryName)
      ? undefined
      : this.entries().find(item => item.target === entryName);
    if (entry) {
      this.entryClicked.emit(entry.id);
    } else {
      this.uiService.showSnackBar('This chart node does not have an editable entry.');
    }
  }

  getBaseChartOptions(): EChartsOption {
    return {
      animation: true,
      textStyle: { fontFamily: 'Roboto, sans-serif' },
      tooltip: {
        ...this.getTooltipStyle(),
        trigger: 'item',
        position: 'top',
        triggerOn: 'mousemove',
        formatter: (params: any) => {
          if (params.dataType === 'node') {
            const nodeName = format.encodeHTML(this.nodeLabel(params.data));
            if (params.data.envelopeId) {
              return `${nodeName}: <strong>${this.currencyPipe.transform(params.data.spent, this.currencyService.getSelectedCurrency())} / ${this.currencyPipe.transform(params.data.budget, this.currencyService.getSelectedCurrency())}</strong><br>Allowance shown for planning; Cash surplus uses actual spending.`;
            }
            const investment = params.data.entryType === EntryType.Investment;
            return `${nodeName}: <strong>${this.currencyPipe.transform(params.data.value, this.currencyService.getSelectedCurrency())}</strong>${investment ? '<br>Investment contribution' : ''}`;
          } else {
            const label = (name: string) => {
              const node = this.displayedData.nodes.find(item => item.name === name);
              return format.encodeHTML(node ? this.nodeLabel(node) : this.categoryService.label(name));
            };
            const source = params.data.source ? label(params.data.source) : '';
            const target = params.data.target ? label(params.data.target) : '';
            return `${source} → ${target}: <strong>${this.currencyPipe.transform(params.data.value, this.currencyService.getSelectedCurrency())}</strong>`;
          }
        }
      },
      toolbox: {
        right: 20,
        feature: {
          saveAsImage: {
            name: `Financial Flow Sankey_${this.dataService.getTodaysDate()}`,
            backgroundColor: this.colorService.isDarkMode() ? this.colorService.darkBackgroundPrimary : this.colorService.lightBackgroundPrimary,
          },
        },
      },
      series: [
      ]
    }
  }


  ngOnChanges(changes: SimpleChanges): void {
    const analysisFocusChanged = changes['highlightedCategoryId'] || changes['highlightedExpenseNames'];
    if (analysisFocusChanged && (this.highlightedCategoryId() || this.highlightedExpenseNames().length)) {
      this.showEnvelopes = false;
    }

    if (changes['sankeyData'] || changes['orientation'] || analysisFocusChanged || changes['highlightedEntryName']) {
      this.updateSankeyChart();
    }
  }

  updateSankeyChart() {
    this.changeDetector.markForCheck();
    const isDarkMode = this.colorService.isDarkMode();
    const textColor = isDarkMode ? this.colorService.darkTextPrimary : this.colorService.lightTextPrimary;
    const { nodes: displayedNodes, links } = this.displayedData;
    const targetsBySource = new Map<string, string[]>();
    for (const { source, target } of links) {
      const targets = targetsBySource.get(source) ?? [];
      targets.push(target);
      targetsBySource.set(source, targets);
    }

    this.fitChartHeight = this.orientation() === 'horizontal'
      ? this.getFitChartHeight(displayedNodes, links, targetsBySource)
      : 0;

    const colorsByNode = new Map<string, string>();
    for (const node of displayedNodes) {
      const color = this.categoryService.color(node.categoryId ?? node.name, isDarkMode);
      if (color) colorsByNode.set(node.name, color);
    }

    // Follow the displayed flows so nested entries inherit their category in either view.
    for (const [source, color] of colorsByNode) {
      for (const target of targetsBySource.get(source) ?? []) {
        if (!colorsByNode.has(target)) colorsByNode.set(target, color);
      }
    }

    const expenseNames = new Set(this.highlightedExpenseNames());
    const focusedBranches = new Set(displayedNodes
      .filter(node => (node.categoryId ?? node.name) === this.highlightedCategoryId()
        || expenseNames.has(node.entryName ?? node.name))
      .map(node => node.name));
    for (const name of focusedBranches) {
      for (const target of targetsBySource.get(name) ?? []) {
        focusedBranches.add(target);
      }
    }
    const selectedNodes = new Set(displayedNodes
      .filter(node => (node.entryName ?? node.name) === this.highlightedEntryName())
      .map(node => node.name));
    const focusedNodes = new Set(selectedNodes.size ? selectedNodes : focusedBranches);
    const hasFocusedEntries = focusedNodes.size > 0;
    const isFocusedLink = ({ source, target }: SankeyData['links'][number]) => selectedNodes.size
      ? selectedNodes.has(source) || selectedNodes.has(target)
      : focusedBranches.has(target);
    for (const link of links) {
      if (isFocusedLink(link)) {
        const { source, target } = link;
        focusedNodes.add(source);
        focusedNodes.add(target);
      }
    }

    this.focusedNodeNames = focusedNodes;

    const nodes = displayedNodes.map(node => {
      if (hasFocusedEntries && !focusedNodes.has(node.name)) {
        return { ...node, itemStyle: { color: colorsByNode.get(node.name), opacity: 0.12 }, label: { show: false } };
      }
      const color = colorsByNode.get(node.name);
      return color ? { ...node, itemStyle: { color } } : node;
    });

    const hasLinks = links.length > 0;
    // ECharts divides by the maximum depth, which is zero for a graph without links.
    // Use one explicit column and leave room for its labels.
    const chartNodes = hasLinks ? nodes
      : nodes.some(node => node.value > 0) ? nodes.map(node => ({ ...node, depth: 1 }))
      : [];

    this.sankeyMerge = {
      ...this.getBaseChartOptions(),
      series: [
        {
          nodeAlign: 'left',
          type: 'sankey',
          // animationEasing: 'cubicOut',
          animationDuration: 650,
          data: chartNodes,
          right: !hasLinks && this.orientation() === 'horizontal' ? '50%' : '20%',
          bottom: !hasLinks && this.orientation() === 'vertical' ? '50%' : '5%',
          links: hasFocusedEntries
            ? links.map(link => isFocusedLink(link) ? link : { ...link, lineStyle: { opacity: 0.06 } })
            : links,
          silent: !this.allowInteractiveEdit() && hasFocusedEntries,
          emphasis: { focus: 'adjacency', disabled: hasFocusedEntries },
          orient: this.orientation(),
          label: {
            position: this.orientation() === 'horizontal' ? 'right' : 'top',
            fontSize: 12,
            color: textColor,
            // Use rich text for formatting
            rich: {
              bold: {
                fontWeight: 'bold',
                fontSize: 12,
                color: isDarkMode ? this.colorService.darkTextPrimary : this.colorService.lightTextPrimary,
              },
              normal: {
                fontSize: 12,
                color: isDarkMode ? this.colorService.darkTextPrimary : this.colorService.lightTextPrimary,
              }
            },
            formatter: (params: any) => {
              const nodeName = this.nodeLabel(params.data);
              const valueLabel = params.data.envelopeId
                ? `${params.data.spent.toLocaleString('en-US')} / ${params.data.budget.toLocaleString('en-US')}`
                : params.data.value.toLocaleString('en-US');
              return [
                `{bold|${nodeName}}`, // Bold name
                `{normal|${valueLabel}}`, // Normal value
              ].join('\n'); // Join with a newline
            }
          },
          labelLayout: {
            hideOverlap: true,
          },
          nodeGap: this.nodeGap,
          lineStyle: { color: 'gradient', curveness: 0.6 }
        }
      ]
    }
  }

  private getFitChartHeight(
    nodes: SankeyNode[],
    links: SankeyData['links'],
    targetsBySource: Map<string, string[]>,
  ): number {
    const incoming = new Map(nodes.map(node => [node.name, 0]));
    for (const { target } of links) {
      incoming.set(target, (incoming.get(target) ?? 0) + 1);
    }

    // With left alignment, ECharts places a node after all of its sources.
    let column = nodes.filter(node => incoming.get(node.name) === 0).map(node => node.name);
    let largestColumn = 0;
    while (column.length > 0) {
      largestColumn = Math.max(largestColumn, column.length);
      const nextColumn: string[] = [];
      for (const source of column) {
        for (const target of targetsBySource.get(source) ?? []) {
          const remaining = incoming.get(target)! - 1;
          incoming.set(target, remaining);
          if (remaining === 0) {
            nextColumn.push(target);
          }
        }
      }
      column = nextColumn;
    }
  
    const nodeSpace = 16;
    const plotHeight = largestColumn * nodeSpace + Math.max(0, largestColumn - 1) * this.nodeGap;
    // ECharts reserves 5% at both the top and bottom of the canvas.
    return Math.ceil(plotHeight / 0.9);
  }


  //#region Helper Functions
  parseLocaleStringToNumber(value: string): number {
    return parseLocaleStringToNumber(value);
  }

  categoryLabel(name: string): string {
    return this.categoryService.label(name)
  }
  //#endregion
}
