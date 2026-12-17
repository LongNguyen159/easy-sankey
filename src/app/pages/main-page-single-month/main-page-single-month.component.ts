import { NgClass, NgTemplateOutlet } from '@angular/common';
import { afterRenderEffect, ChangeDetectionStrategy, Component, computed, effect, ElementRef, inject, input, output, signal, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDividerModule } from '@angular/material/divider';
import { MatIconModule } from '@angular/material/icon';
import { IncomeDistributionChartComponent } from '../../components/charts/income-distribution-chart/income-distribution-chart.component';
import { MobileSankeyOverviewComponent } from '../../components/charts/mobile-sankey-overview/mobile-sankey-overview.component';
import { SankeyChartComponent } from '../../components/charts/sankey-chart/sankey-chart.component';
import type { SingleMonthData } from '../../components/models';
import { MonthlyBudgetsComponent, monthlyBudgetItems } from '../../components/monthly-budgets/monthly-budgets.component';
import { ColorService } from '../../services/color.service';
import { DataService } from '../../services/data.service';
import { DialogsService } from '../../services/dialogs.service';
import { MobileLayoutService } from '../../services/mobile-layout.service';
import { calculateDifferences, getLastMonth } from '../../utils/utils';

@Component({
  selector: 'app-main-page-single-month',
  imports: [
    SankeyChartComponent, MobileSankeyOverviewComponent, IncomeDistributionChartComponent,
    MonthlyBudgetsComponent, MatDividerModule, MatIconModule, MatButtonModule, NgClass, NgTemplateOutlet,
  ],
  templateUrl: './main-page-single-month.component.html',
  host: { class: 'block min-w-0' },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MainPageSingleMonthComponent {
  readonly chartData = input.required<SingleMonthData>();
  readonly highlightedCategoryId = input<string>();
  readonly highlightedEntryName = input<string>();
  readonly highlightedExpenseNames = input<readonly string[]>([]);
  readonly highlightDismissed = output<void>();
  readonly entryClicked = output<string>();
  readonly createEntry = output<void>();

  protected readonly compact = inject(MobileLayoutService).active;
  protected readonly dialogs = inject(DialogsService);
  protected readonly colorService = inject(ColorService);
  protected readonly isSankeyVertical = signal(false);
  protected readonly showInsights = signal(true);
  protected readonly fullSankey = signal(false);
  protected readonly hasHighlight = computed(() => Boolean(
    this.highlightedEntryName() || this.highlightedCategoryId() || this.highlightedExpenseNames().length,
  ));

  private readonly sankeySection = viewChild<ElementRef<HTMLElement>>('sankeySection');
  private readonly months = toSignal(inject(DataService).getAllMonthsData());
  protected readonly budgets = computed(() => monthlyBudgetItems(this.chartData()));
  protected readonly grossDistribution = computed(() => [
    ...this.chartData().pieData,
    { name: 'Taxes', value: this.chartData().totalTax },
  ]);
  protected readonly monthInsights = computed(() => {
    const current = this.chartData();
    const previousMonth = getLastMonth(current.month);
    const previous = previousMonth ? this.months()?.[previousMonth] : undefined;
    return current.pieData.length && previous?.pieData.length
      ? calculateDifferences(current.pieData, previous.pieData)
      : [];
  });

  constructor() {
    effect(() => {
      if (this.compact() && this.hasHighlight()) this.fullSankey.set(true);
    });
    afterRenderEffect({
      read: () => {
        if (this.highlightedEntryName()) this.sankeySection()?.nativeElement.scrollIntoView();
      },
    });
  }

  protected showOverview(): void {
    this.highlightDismissed.emit();
    this.fullSankey.set(false);
  }
}
