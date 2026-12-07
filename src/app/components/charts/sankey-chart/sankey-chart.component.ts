import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { Component, effect, inject, Input, OnChanges, SimpleChanges, ChangeDetectionStrategy } from '@angular/core';
import { EChartsOption, EChartsType, format } from 'echarts';
import { NgxEchartsDirective } from 'ngx-echarts';
import { provideAppEcharts } from '../../../base-components/base-chart/echarts.provider';
import { EntryType, DifferenceItem, SankeyData, SankeyNode, SavingsMetrics } from '../../models';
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
import { MatTooltipModule } from '@angular/material/tooltip';


@Component({
    selector: 'app-sankey-chart',
    imports: [MatSlideToggleModule, NgxEchartsDirective, CommonModule, MatChipsModule, MatButtonModule,
        MatIconModule,
        MatTooltipModule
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
  @Input() sankeyData: SankeyData
  @Input() remainingBalance: string = '-'
  @Input() savings?: SavingsMetrics;
  @Input() surplusAfterBudgets?: number;
  @Input() surplusAtBudgetLimits?: number;
  @Input() totalBudgetOverspending?: number;
  @Input() monthInsights: DifferenceItem[] = []


  /** Chart Configs input */
  @Input() chartHeight: string = '75vh'
  @Input() orientation: 'horizontal' | 'vertical' = 'horizontal'
  @Input() showTooltip: boolean = true
  @Input() allowInteractiveEdit: boolean = true
  @Input() showInsights: boolean = true
  @Input() highlightedCategoryId?: string;
  @Input() highlightedExpenseNames: readonly string[] = [];
  @Input() highlightedEntryName?: string;


  dataService = inject(DataService)
  dialogService = inject(DialogsService)
  currencyPipe = inject(CurrencyPipe)
  currencyService = inject(CurrencyService)
  uiService = inject(UiService)

  sankeyOption: EChartsOption = this.getBaseChartOptions()
  sankeyMerge: EChartsOption = {}
  fitChartHeight = 0;
  readonly minimumChartHeight = 240;
  manualChartHeight?: number;
  private chartResize?: { pointerId: number; startY: number; startHeight: number };
  private readonly nodeGap = 28;
  private highlightedOptions?: EChartsOption;
  showEnvelopes = true;
  get displayedData(): SankeyData {
    const budgetData = this.sankeyData;
    const entryMissingFromBudget = this.highlightedEntryName
      && !budgetData?.nodes.some(node => (node.entryName ?? node.name) === this.highlightedEntryName);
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

  /** Drag threshold.
   * If the mouse movement under this threshold, it will be considered as a click event.
   * 
   * Purpose: 
   * To add some 'forgiveness' to the click event. If the threshold is 0, the mouse must be perfectly still to trigger a click event,
   * which is sometimes hard to trigger the click event.
   * 
   * Set threshold higher means if user wants to drag, they must drag more than this threshold in order to register
   * a drag event. Or else it'll be considered as a click event.
   */
  dragThreshold: number = 5;

  constructor() {
    super();
    effect(() => {
      this.updateSankeyChart();
    });
  }


  override onChartInit(chart: EChartsType): void {
    super.onChartInit(chart);
    this.highlightedOptions = undefined;

    if (!this.allowInteractiveEdit) {
      return
    }
  
    let isDragging = false;
    let startX = 0;
    let startY = 0;
  
    chart.on('mousedown', (params: any) => {
      if (params.componentType === 'series' && params.seriesType === 'sankey' && params.dataType === 'node') {
        // Capture starting mouse position
        const event = params.event.event;
        startX = event.clientX;
        startY = event.clientY;
        isDragging = false;
      }
    });
  
    chart.on('mousemove', (params: any) => {
      if (params.componentType === 'series' && params.seriesType === 'sankey' && params.dataType === 'node') {
        // Check if mouse movement exceeds a threshold
        const event = params.event.event;
        const dx = Math.abs(event.clientX - startX);
        const dy = Math.abs(event.clientY - startY);
        if (dx > this.dragThreshold || dy > this.dragThreshold) {
          isDragging = true;
        }
      }
    });
  
    chart.on('mouseup', (params: any) => {
      if (
        params.componentType === 'series' &&
        params.seriesType === 'sankey' &&
        params.dataType === 'node' &&
        !isDragging
      ) {
        const node = params.data as SankeyNode;
        const entryName = node.entryName ?? node.name;
        if (!node.envelopeId && !node.categoryId && !this.dataService.nonAllowedNames.includes(entryName)) {
          const entry = this.dataService.getEntryForChart(entryName);
          this.dialogService.openInsertIntoDialog({name: entryName, value: entry?.value ?? node.value});
        } else {
          this.uiService.showSnackBar(
            `You are not allowed to modify this entry, since it's generated by the system.`,
            'Close',
            5000
          );
        }
      }
    });
  }


  getBaseChartOptions(): EChartsOption {
    return {
      animation: true,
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
    if (analysisFocusChanged && (this.highlightedCategoryId || this.highlightedExpenseNames.length)) {
      this.showEnvelopes = false;
    }

    if (changes['sankeyData'] || changes['orientation'] || analysisFocusChanged || changes['highlightedEntryName']) {
      this.updateSankeyChart();
    }
  }

  applyCategoryEmphasis(): void {
    const chart = this._chartInstance;
    if (!chart || chart.isDisposed() || !this.highlightedCategoryId || this.highlightedOptions === this.sankeyMerge) {
      return;
    }

    // Read the rendered series because the base options may finish before the data is merged.
    const series = chart.getOption()['series'] as {data?: SankeyNode[]}[] | undefined;
    const dataIndex = series?.[0]?.data?.findIndex(node =>
      (node.categoryId ?? node.name) === this.highlightedCategoryId) ?? -1;
    if (dataIndex < 0) {
      return;
    }

    this.highlightedOptions = this.sankeyMerge;
    chart.dispatchAction({type: 'highlight', seriesIndex: 0, dataType: 'node', dataIndex});
  }

  updateSankeyChart() {
    const isDarkMode = this.colorService.isDarkMode();
    const textColor = isDarkMode ? this.colorService.darkTextPrimary : this.colorService.lightTextPrimary;
    const { nodes: displayedNodes, links } = this.displayedData;
    const targetsBySource = new Map<string, string[]>();
    for (const { source, target } of links) {
      const targets = targetsBySource.get(source) ?? [];
      targets.push(target);
      targetsBySource.set(source, targets);
    }

    this.fitChartHeight = this.orientation === 'horizontal'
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

    const expenseNames = new Set(this.highlightedExpenseNames);
    const expenseBranches = new Set(displayedNodes
      .filter(node => expenseNames.has(node.entryName ?? node.name))
      .map(node => node.name));
    for (const name of expenseBranches) {
      for (const target of targetsBySource.get(name) ?? []) {
        expenseBranches.add(target);
      }
    }
    const selectedNodes = new Set(displayedNodes
      .filter(node => (node.entryName ?? node.name) === this.highlightedEntryName)
      .map(node => node.name));
    const focusedNodes = new Set(selectedNodes.size ? selectedNodes : expenseBranches);
    const hasFocusedEntries = focusedNodes.size > 0;
    const isFocusedLink = ({ source, target }: SankeyData['links'][number]) => selectedNodes.size
      ? selectedNodes.has(source) || selectedNodes.has(target)
      : expenseBranches.has(target);
    for (const link of links) {
      if (isFocusedLink(link)) {
        const { source, target } = link;
        focusedNodes.add(source);
        focusedNodes.add(target);
      }
    }

    const nodes = displayedNodes.map(node => {
      if (hasFocusedEntries && !focusedNodes.has(node.name)) {
        return { ...node, itemStyle: { color: colorsByNode.get(node.name), opacity: 0.12 }, label: { show: false } };
      }
      const color = colorsByNode.get(node.name);
      return color ? { ...node, itemStyle: { color } } : node;
    });

    const hasSelectedCategory = nodes.some(node =>
      (node.categoryId ?? node.name) === this.highlightedCategoryId);

    this.sankeyMerge = {
      ...this.getBaseChartOptions(),
      series: [
        {
          nodeAlign: 'left',
          type: 'sankey',
          // animationEasing: 'cubicOut',
          animationDuration: 650,
          data: nodes,
          links: hasFocusedEntries
            ? links.map(link => isFocusedLink(link) ? link : { ...link, lineStyle: { opacity: 0.06 } })
            : links,
          silent: hasSelectedCategory || hasFocusedEntries,
          emphasis: { focus: 'adjacency' },
          orient: this.orientation,
          label: {
            position: this.orientation === 'horizontal' ? 'right' : 'top',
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
