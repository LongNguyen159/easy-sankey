import { UiService } from '../../services/ui.service';
import { afterNextRender, AnimationCallbackEvent, ChangeDetectionStrategy, Component, computed, effect, ElementRef, inject, Injector, Input, OnChanges, OnInit, SimpleChanges, signal, viewChild, ViewEncapsulation } from '@angular/core';
import { parseLocaleStringToNumber } from '../../utils/utils';
import { MatMenuModule } from '@angular/material/menu';
import { MatCardModule } from '@angular/material/card';
import { MatButtonModule } from '@angular/material/button';
import { CommonModule } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import {MatChipsModule} from '@angular/material/chips';
import { MatDividerModule } from '@angular/material/divider';
import { DataService, type RecurringEntryChoice } from '../../services/data.service';
import { DifferenceItem, EntryType, MonthlyData, SingleMonthData, TreeNode, UserDefinedLink } from '../../components/models';
import { firstValueFrom, map, takeUntil } from 'rxjs';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { MobileLayoutService } from '../../services/mobile-layout.service';
import { MobileEntryService } from '../../services/mobile-entry.service';
import { BasePageComponent } from '../../base-components/base-page/base-page.component';
import { NavbarComponent } from "../../components/navbar/navbar.component";
import { ColorService } from '../../services/color.service';
import { MonthPickerComponent } from "../../components/month-picker/month-picker.component";
import { onMonthChanges } from '../../utils/data-utils';
import { IncomeDistributionChartComponent } from '../../components/charts/income-distribution-chart/income-distribution-chart.component';
import { SankeyChartComponent } from '../../components/charts/sankey-chart/sankey-chart.component';
import { DialogsService } from '../../services/dialogs.service';
import { DateChanges } from '../../components/models';
import { BudgetRadarChartComponent } from "../../components/charts/budget-radar-chart/budget-radar-chart.component";
import { CurrencyService } from "../../services/currency.service";
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { FormsModule } from '@angular/forms';
import { MatDialog } from '@angular/material/dialog';
import { EnvelopeDialogComponent, mobileBudgetDialogOptions } from '../../components/dialogs/envelope-dialog/envelope-dialog.component';
import { calculateDifferences, formatYYYYMMtoDate, getLastMonth } from '../../utils/utils';
import { MatTooltipModule } from '@angular/material/tooltip';
import { EntryDeletionService } from '../../services/entry-deletion.service';
import { MobileEntryRowComponent } from '../../components/mobile-entry-row/mobile-entry-row.component';
import { RecurringEntryConflictDialogComponent, type RecurringEntryConflictDialogData } from '../../components/dialogs/recurring-entry-conflict-dialog/recurring-entry-conflict-dialog.component';

@Component({
    selector: 'app-main-page',
    imports: [SankeyChartComponent, IncomeDistributionChartComponent,
        MatButtonModule, MatCardModule, CommonModule, MatIconModule, MatMenuModule, MatDividerModule,
        NavbarComponent, MonthPickerComponent, RouterLink,
        MatChipsModule, BudgetRadarChartComponent,
        MatSlideToggleModule, FormsModule,
        MatTooltipModule, MobileEntryRowComponent],
    templateUrl: './main-page.component.html',
    styleUrls: [
      './main-page.component.scss',
      './main-page-mobile-overview.scss',
      './main-page-mobile.scss',
      './main-page-mobile-budgets.scss',
    ],
    encapsulation: ViewEncapsulation.None,
    changeDetection: ChangeDetectionStrategy.Eager
})
export class MainPageComponent extends BasePageComponent implements OnInit, OnChanges {
  @Input() hasMonthPicker: boolean = true;
  @Input() hasNavbar: boolean = false;
  @Input() selectedMonth: Date = new Date();

  isVerticalLayout = true;

  dataService = inject(DataService)
  colorService = inject(ColorService)
  dialogService = inject(DialogsService)

  private readonly dialog = inject(MatDialog);

  protected readonly mobile = inject(MobileLayoutService).active;
  protected readonly entryDeletion = inject(EntryDeletionService);
  protected readonly mobileEntries = inject(MobileEntryService);
  protected readonly selectedView = toSignal(inject(ActivatedRoute).queryParamMap.pipe(
    map(params => params.get('view')),
  ), { initialValue: null });
  protected readonly showSankey = computed(() => this.selectedView() === 'sankey');
  protected readonly showBudgets = computed(() => this.selectedView() === 'budgets');
  protected readonly recentEntries = computed(() => {
    const entries = this.monthData()?.rawInput ?? [];
    return this.dataService.isDemo() ? [] : [...entries].sort((a, b) => (b.lastEditedAt ?? 0) - (a.lastEditedAt ?? 0));
  });

  private readonly ui = inject(UiService);
  protected readonly applyingRecurring = signal(false);
  protected readonly isRecurringEntry = (entry: UserDefinedLink) => !!entry.isFixCost;

  protected async applyMonthlyRecurring(month: string): Promise<void> {
    if (this.applyingRecurring()) return;
    this.applyingRecurring.set(true);
    try {
      await this.dataService.applyMonthlyRecurring(month, conflicts => firstValueFrom(
        this.dialog.open<RecurringEntryConflictDialogComponent, RecurringEntryConflictDialogData, ReadonlyMap<string, RecurringEntryChoice>>(
          RecurringEntryConflictDialogComponent, {
            width: '30rem',
            maxWidth: 'calc(100vw - 2rem)',
            maxHeight: 'calc(100dvh - 2rem)',
            autoFocus: 'dialog',
            data: {
              month: formatYYYYMMtoDate(month),
              conflicts,
              budgets: [...(this.monthData()?.envelopes ?? []), ...this.dataService.globalEnvelopes()],
            },
          },
        ).afterClosed(),
      ));
    } catch (error) {
      this.ui.showSnackBar(error instanceof Error ? error.message : 'Could not apply recurring amounts', 'Dismiss');
    } finally {
      this.applyingRecurring.set(false);
    }
  }

  protected readonly showAllMobileEntries = signal(false);
  protected hideLeavingMobileView(event: AnimationCallbackEvent): void {
    // Entry-row animations can keep the outgoing view in the DOM during navigation.
    (event.target as HTMLElement).hidden = true;
    event.animationComplete();
  }

  protected readonly entryType = EntryType;

  protected readonly parseCashSurplus = parseLocaleStringToNumber;
  protected readonly currencyService = inject(CurrencyService);
  private readonly monthData = signal<SingleMonthData>(undefined!);
  private readonly injector = inject(Injector);
  private readonly sankeySection = viewChild<ElementRef<HTMLElement>>('sankeySection');
  protected readonly revealedEntryName = computed(() => {
    const reveal = this.dataService.chartEntryReveal();
    const data = this.monthData();
    return reveal && data?.month === reveal.month
      ? data.rawInput.find(entry => entry.id === reveal.id)?.target
      : undefined;
  });

  get entriesOfOneMonth(): SingleMonthData {
    return this.monthData();
  }

  set entriesOfOneMonth(data: SingleMonthData) {
    this.monthData.set(data);
  }
  monthlyData: MonthlyData = {};
  readonly highlightMonths = signal<string[]>([]);


  totalExpenses: number = -1
  totalGrossIncome: number = -1
  totalNetIncome: number = -1
  showGrossIncomePieChart: boolean = false /** Only shown when tax is given and > 0 */

  pieChartDataBrutto: {name: string, value: number}[] = []
  pieChartDataNetto: {name: string, value: number}[] = []


  monthInsights: DifferenceItem[] = []

  treeMapData: TreeNode[] = []


  isSankeyVertical: boolean = false
  isShowInsights: boolean = true


  constructor() {
    super();
    effect(() => {
      if (!this.revealedEntryName()) return;
      afterNextRender(() => {
        if (this.revealedEntryName()) this.sankeySection()?.nativeElement.scrollIntoView();
      }, { injector: this.injector });
    });
  }
  ngOnInit(): void {
    /** Get all months data to show the orange dot under the months that has entries.
     *
     * TODO: Optimise this, reading all months data might not be efficient.
     * Maybe all months of one year? Then as user navigates through years, get the data for that year.
     */
    this.dataService.getAllMonthsData().pipe(takeUntil(this.componentDestroyed$)).subscribe(data => {
      const filteredMonthlyData = Object.keys(data).reduce((result, month) => {
        const dataEntry = data[month];
        // Check if the data contains meaningful entries
        if (dataEntry.rawInput.length > 0 || dataEntry.totalGrossIncome > 0 || dataEntry.totalExpenses > 0) {
            result[month] = dataEntry; // Keep non-empty months
        }
          return result;
      }, {} as MonthlyData);

      this.monthlyData = filteredMonthlyData;
      this.highlightMonths.set(Object.keys(filteredMonthlyData));
      const currentMonth = this.entriesOfOneMonth?.month;
      if (currentMonth) this.getMonthInsights(currentMonth, getLastMonth(currentMonth));
    })

    this.dataService.getSingleMonthData().pipe(takeUntil(this.componentDestroyed$)).subscribe((data: SingleMonthData) => {
      if (data && Object.keys(data).length > 0) {
        this.entriesOfOneMonth = data
        this.pieChartDataNetto = data.pieData
        this.totalExpenses = data.totalExpenses
        this.totalGrossIncome = data.totalGrossIncome
        this.totalNetIncome = data.totalUsableIncome
        this.treeMapData = data.treeMapData


        this.getMonthInsights(data.month, getLastMonth(data.month))

        if (this.entriesOfOneMonth.totalTax == 0) {
          this.showGrossIncomePieChart = false

          this.pieChartDataBrutto = this.pieChartDataNetto
        } else {
          this.showGrossIncomePieChart = true

          this.pieChartDataBrutto = [
            ...this.pieChartDataNetto,
            {name: 'Taxes', value: this.entriesOfOneMonth.totalTax}
          ]
          this.totalGrossIncome = this.entriesOfOneMonth.totalGrossIncome
        }
      }
    })
  }

  /** Get insights of current month compared to last month to show the differences in percentages in template */
  getMonthInsights(currentMonth: string, previousMonth: string = '') {
    if (!previousMonth || !currentMonth || !this.monthlyData[previousMonth] || !this.monthlyData[currentMonth]) {
      this.monthInsights = calculateDifferences([], [])
      return
    }
    this.monthInsights = calculateDifferences(this.monthlyData[currentMonth].pieData, this.monthlyData[previousMonth].pieData)
  }


  readonly envelopeBudgets = computed(() => {
    const month = this.monthData();
    return (month?.envelopes ?? []).map(envelope => ({...envelope,
      spent: month.sankeyData.nodes.find(node => node.envelopeId === envelope.id)?.spent ?? 0,
    })).filter(envelope => this.mobile() || envelope.spent > 0);
  });

  protected openChartEntry(id: string): void {
    if (this.mobile()) void this.mobileEntries.edit(this.entriesOfOneMonth.month, id);
    else this.dialogService.openInputListDialog(id);
  }

  protected manageBudgets(createEnvelope?: true): void {
    const month = this.monthData();
    if (!month?.month) return;
    const compact = this.mobile();
    const options = compact ? mobileBudgetDialogOptions : {width: '44rem', maxWidth: '95dvw'};
    this.dialog.open(EnvelopeDialogComponent, {
      ...options,
      data: {month: month.month, envelopes: month.envelopes, compact, createEnvelope},
    });
  }



  ngOnChanges(changes: SimpleChanges): void {
    if (changes && changes['selectedMonth']) {
      // this.onMonthChanges(this.selectedMonth)
    }
  }


  async onMonthChanges(selectedMonth: DateChanges) {
    this.showAllMobileEntries.set(false);
    await onMonthChanges(selectedMonth.currentMonth, this.monthlyData, this.entriesOfOneMonth, this.dataService);
  }

  override ngOnDestroy(): void {
    this.dataService.chartEntryReveal.set(null);
    super.ngOnDestroy();
  }

  toggleLayout() {
    this.isVerticalLayout = !this.isVerticalLayout;
  }

}
