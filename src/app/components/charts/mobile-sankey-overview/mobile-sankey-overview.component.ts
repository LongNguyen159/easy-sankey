import { CurrencyPipe, PercentPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, DestroyRef, effect, inject, input, linkedSignal, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import type { MatDialogRef } from '@angular/material/dialog';
import { MatCardModule } from '@angular/material/card';
import type { ECElementEvent, EChartsOption } from 'echarts';
import { NgxEchartsDirective } from 'ngx-echarts';
import { appChartInitOptions, provideAppEcharts } from '../../../base-components/base-chart/echarts.provider';
import { CategoryService } from '../../../services/category.service';
import { ColorService } from '../../../services/color.service';
import { CurrencyService } from '../../../services/currency.service';
import { MobileSheetService } from '../../../services/mobile-sheet.service';
import { SankeyBreakdownSheetComponent } from './sankey-breakdown-sheet.component';
import type { SankeyBreakdownData } from './sankey-breakdown-sheet.component';
import type { SingleMonthData } from '../../models';
import { projectMobileSankey } from './mobile-sankey-data';

@Component({
  selector: 'app-mobile-sankey-overview',
  imports: [CurrencyPipe, PercentPipe, NgxEchartsDirective, MatButtonModule, MatCardModule],
  providers: [provideAppEcharts()],
  templateUrl: './mobile-sankey-overview.component.html',
  styleUrl: './mobile-sankey-overview.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MobileSankeyOverviewComponent {
  readonly month = input.required<SingleMonthData>();
  readonly entryClicked = output<string>();
  readonly createEntry = output<void>();
  readonly fullChartRequested = output<void>();

  private readonly sheets = inject(MobileSheetService);
  private readonly destroyRef = inject(DestroyRef);
  private breakdown?: MatDialogRef<SankeyBreakdownSheetComponent>;
  private breakdownMonth?: string;
  private browsing = false;
  private readonly categories = inject(CategoryService);
  private readonly colorService = inject(ColorService);
  protected readonly currency = inject(CurrencyService);
  protected readonly chartInitOptions = appChartInitOptions;
  protected readonly flow = computed(() => projectMobileSankey(this.month(), id => this.categories.get(id)?.label));
  protected readonly selection = linkedSignal({
    source: () => ({ month: this.month().month, groups: this.flow().groups }),
    computation: ({ month, groups }, previous): string | null =>
      previous?.source.month === month && groups.some(group => group.id === previous.value)
        ? previous.value : null,
  });
  protected readonly selectedGroup = computed(() => this.flow().groups.find(group => group.id === this.selection()));

  protected readonly colors = computed(() => {
    const dark = this.colorService.isDarkMode();
    const palette = dark ? this.colorService.chartColorPaletteDark : this.colorService.chartColorPaletteLight;
    const specialColors: Record<string, string> = {
      'net-income': palette[0],
      'cash-surplus': dark ? this.colorService.greenDarkMode : this.colorService.greenLightMode,
      shortfall: dark ? this.colorService.redDarkMode : this.colorService.redLightMode,
      investments: palette[7],
    };
    return new Map(this.flow().groups.map((group, index) => [
      group.id,
      specialColors[group.id]
        ?? (group.categoryId ? this.categories.color(group.categoryId, dark) : undefined)
        ?? palette[index % palette.length],
    ]));
  });

  protected readonly options = computed<EChartsOption>(() => {
    const { groups, links, sourceIds } = this.flow();
    const active = this.selection();
    const diagramIds = new Set(links.flatMap(link => [link.source, link.target]));
    const matchingLinks = links.filter(link => link.source === active || link.target === active);
    const focused = new Set(matchingLinks.flatMap(link => [link.source, link.target]));
    const incomeDepth = sourceIds.length ? 1 : 0;
    const hasFundingStage = diagramIds.has('funding');
    const destinationDepth = incomeDepth + (hasFundingStage ? 2 : 1);
    const colors = this.colors();

    return {
      animation: false,
      textStyle: { fontFamily: 'Roboto, sans-serif' },
      series: [{
        type: 'sankey',
        orient: 'vertical',
        draggable: false,
        emphasis: { disabled: true },
        layoutIterations: 0,
        top: 22, bottom: 4, left: '2%', right: '2%',
        nodeWidth: 18,
        nodeGap: 8,
        lineStyle: { color: 'gradient', curveness: 0.6 },
        label: {
          show: true,
          position: 'top',
          distance: 4,
          fontSize: 11,
          color: this.colorService.isDarkMode() ? this.colorService.darkTextPrimary : this.colorService.lightTextPrimary,
          overflow: 'truncate',
          ellipsis: '…',
        },
        labelLayout: ({ rect }) => ({
          hideOverlap: true,
          width: rect.width < 28 ? 0 : Math.min(rect.width, 160),
        }),
        data: groups.filter(group => diagramIds.has(group.id)).map(group => ({
          name: group.id,
          label: { formatter: () => group.label },
          depth: sourceIds.includes(group.id) ? 0
            : group.id === 'net-income' || group.id === 'shortfall' ? incomeDepth
            : group.id === 'funding' ? incomeDepth + 1 : destinationDepth,
          itemStyle: {
            color: colors.get(group.id),
            opacity: focused.size && !focused.has(group.id) ? 0.23 : 1,
          },
        })),
        links: links.map(link => ({
          ...link,
          lineStyle: {
            opacity: !focused.size || matchingLinks.includes(link) ? 0.30 : 0.09,
          },
        })),
      }],
    };
  });

  constructor() {
    effect(() => {
      const month = this.month().month;
      const group = this.selectedGroup();
      if (month !== this.breakdownMonth || (!this.browsing && !group)) this.breakdown?.close();
    });
    this.destroyRef.onDestroy(() => {
      this.breakdown?.close();
    });
  }

  protected openBreakdown(groupId?: string): void {
    if (this.breakdown) return;

    const month = this.month().month;
    this.breakdownMonth = month;
    this.browsing = groupId === undefined;
    this.selection.set(groupId ?? null);
    this.breakdown = this.sheets.open<SankeyBreakdownSheetComponent, SankeyBreakdownData>(
      SankeyBreakdownSheetComponent,
      {
        data: {
          group: this.selectedGroup,
          groups: this.browsing ? computed(() => this.flow().groups) : undefined,
          editEntry: id => this.entryClicked.emit(id),
          selectGroup: id => this.selection.set(id),
        },
      },
    );
    this.breakdown.afterClosed().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      this.breakdown = undefined;
      this.selection.set(null);
    });
  }

  protected selectNode(event: ECElementEvent): void {
    if (event.dataType !== 'node' || !this.flow().groups.some(group => group.id === event.name)) return;

    const nativeEvent = event.event?.event;
    if (nativeEvent?.type === 'touchend') {
      // ECharts can emit chartClick before the browser dispatches its tap-generated click.
      // Cancel that click before the new sheet backdrop can receive it.
      nativeEvent.preventDefault();
    }

    this.openBreakdown(event.name);
  }
}
