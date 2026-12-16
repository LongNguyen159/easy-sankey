import { UiService } from '../../services/ui.service';
import { afterRenderEffect, AnimationCallbackEvent, ChangeDetectionStrategy, Component, computed, effect, ElementRef, inject, Input, linkedSignal, OnChanges, OnInit, SimpleChanges, signal, viewChild, viewChildren, ViewEncapsulation } from '@angular/core';
import { parseLocaleStringToNumber } from '../../utils/utils';
import { MatMenuModule } from '@angular/material/menu';
import { MatCardModule } from '@angular/material/card';
import { MatButtonModule } from '@angular/material/button';
import { CommonModule } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import {MatChipsModule} from '@angular/material/chips';
import { MatDividerModule } from '@angular/material/divider';
import { DataService } from '../../services/data.service';
import { DifferenceItem, EntryType, MonthlyData, SingleMonthData, TreeNode, UserDefinedLink } from '../../components/models';
import { map, takeUntil } from 'rxjs';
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
import { MobileSankeyOverviewComponent } from '../../components/charts/mobile-sankey-overview/mobile-sankey-overview.component';
import { SankeyChartComponent } from '../../components/charts/sankey-chart/sankey-chart.component';
import { DialogsService } from '../../services/dialogs.service';
import { DateChanges } from '../../components/models';
import { BudgetRadarChartComponent } from "../../components/charts/budget-radar-chart/budget-radar-chart.component";
import { CurrencyService } from "../../services/currency.service";
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { FormsModule } from '@angular/forms';
import { MatDialog } from '@angular/material/dialog';
import { EnvelopeDialogComponent } from '../../components/dialogs/envelope-dialog/envelope-dialog.component';
import { MobileSheetService } from '../../services/mobile-sheet.service';
import { calculateDifferences, getLastMonth } from '../../utils/utils';
import { MatTooltipModule } from '@angular/material/tooltip';
import { EntryDeletionService } from '../../services/entry-deletion.service';
import { MobileEntryRowComponent } from '../../components/mobile-entry-row/mobile-entry-row.component';

const recentEntryLimit = 3;

@Component({
    selector: 'app-main-page',
    imports: [SankeyChartComponent, MobileSankeyOverviewComponent, IncomeDistributionChartComponent,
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
  private readonly sheets = inject(MobileSheetService);

  protected readonly mobile = inject(MobileLayoutService).active;
  protected readonly mobileMonthPicker = viewChild<MonthPickerComponent>('mobilePicker');
  protected readonly mobileMonthPickerElement = viewChild('mobilePicker', { read: ElementRef<HTMLElement> });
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
      await this.dataService.applyMonthlyRecurring(month);
    } catch (error) {
      this.ui.showSnackBar(error instanceof Error ? error.message : 'Could not apply recurring amounts', 'Dismiss');
    } finally {
      this.applyingRecurring.set(false);
    }
  }

  private readonly mobileEntriesExpanded = signal(false);
  private readonly mobileEntryRows = viewChildren<ElementRef<HTMLLIElement>>('mobileEntryRow');
  protected readonly mobileListRevealIndex = computed(() => {
    const reveal = this.mobileEntries.listReveal();
    if (!reveal || !this.mobile() || this.showSankey() || this.showBudgets()
      || this.monthData()?.month !== reveal.month) return null;
    return this.recentEntries().findIndex(entry => entry.id === reveal.id);
  });
  protected readonly showAllMobileEntries = computed(() =>
    this.mobileEntriesExpanded() || (this.mobileListRevealIndex() ?? -1) >= recentEntryLimit
  );
  protected readonly canExpandMobileEntries = computed(() => this.recentEntries().length > recentEntryLimit);
  protected readonly visibleMobileEntries = computed(() =>
    this.showAllMobileEntries() ? this.recentEntries() : this.recentEntries().slice(0, recentEntryLimit)
  );

  protected toggleMobileEntries(): void {
    this.mobileEntriesExpanded.set(!this.showAllMobileEntries());
  }

  private readonly highlightedMobileEntry = signal<{ month: string; id: string } | null>(null);
  protected readonly mobileEntryHighlightId = computed(() => {
    const highlight = this.highlightedMobileEntry();
    return highlight?.month === this.monthData()?.month ? highlight?.id : undefined;
  });
  protected hideLeavingMobileView(event: AnimationCallbackEvent): void {
    // Entry-row animations can keep the outgoing view in the DOM during navigation.
    (event.target as HTMLElement).hidden = true;
    event.animationComplete();
  }

  protected readonly entryType = EntryType;

  protected readonly parseCashSurplus = parseLocaleStringToNumber;
  protected readonly currencyService = inject(CurrencyService);
  private readonly monthData = signal<SingleMonthData>(undefined!);
  protected readonly fullSankey = linkedSignal({
    source: this.showSankey,
    computation: () => false,
  });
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
    afterRenderEffect({
      read: onCleanup => {
        const reveal = this.mobileEntries.listReveal();
        const index = this.mobileListRevealIndex();
        if (!reveal || index === null) return;
        if (index < 0) {
          this.mobileEntries.listReveal.set(null);
          this.ui.showSnackBar('Entry no longer available');
          return;
        }

        const row = this.mobileEntryRows().find(({ nativeElement }) => nativeElement.dataset['entryId'] === reveal.id);
        if (!row) return;

        const element = row.nativeElement;
        // Wait for the browser to lay out the expanded list, including its Ionic rows.
        const observer = new ResizeObserver(([layout]) => {
          if (!layout.contentRect.height || !element.isConnected || this.mobileEntries.listReveal() !== reveal) return;
          observer.disconnect();

          element.scrollIntoView({ behavior: 'instant', block: 'center', inline: 'nearest' });
          if (index >= recentEntryLimit) this.mobileEntriesExpanded.set(true);
          this.highlightedMobileEntry.set(reveal);
          this.mobileEntries.listReveal.set(null);
          setTimeout(() => {
            if (this.highlightedMobileEntry() === reveal) this.highlightedMobileEntry.set(null);
          }, 3000);
        });
        observer.observe(element);
        onCleanup(() => observer.disconnect());
      },
    });
    effect(() => {
      if (this.showSankey() && this.revealedEntryName()) this.fullSankey.set(true);
    });
    afterRenderEffect({
      read: () => {
        if (this.revealedEntryName()) this.sankeySection()?.nativeElement.scrollIntoView();
      },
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
    const budgets = (month?.envelopes ?? []).map(envelope => ({...envelope,
      spent: month.sankeyData.nodes.find(node => node.envelopeId === envelope.id)?.spent ?? 0,
    }));
    return this.mobile() && !this.showSankey()
      ? budgets.sort((a, b) => Number(b.spent > 0) - Number(a.spent > 0))
      : budgets.filter(envelope => envelope.spent > 0);
  });

  protected showSankeyOverview(): void {
    this.dataService.chartEntryReveal.set(null);
    this.fullSankey.set(false);
  }

  protected openChartEntry(id: string): void {
    if (this.mobile()) void this.mobileEntries.edit(this.entriesOfOneMonth.month, id);
    else this.dialogService.openInputListDialog(id);
  }

  protected manageBudgets(createEnvelope?: true): void {
    const month = this.monthData();
    if (!month?.month) return;
    const compact = this.mobile();
    const data = {month: month.month, envelopes: month.envelopes, compact, createEnvelope};
    if (compact) this.sheets.open(EnvelopeDialogComponent, {data});
    else this.dialog.open(EnvelopeDialogComponent, {data, width: '44rem', maxWidth: '95dvw'});
  }



  ngOnChanges(changes: SimpleChanges): void {
    if (changes && changes['selectedMonth']) {
      // this.onMonthChanges(this.selectedMonth)
    }
  }


  async onMonthChanges(selectedMonth: DateChanges) {
    this.mobileEntriesExpanded.set(false);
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
