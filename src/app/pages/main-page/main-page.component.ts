import { UiService } from '../../services/ui.service';
import { afterRenderEffect, AnimationCallbackEvent, ChangeDetectionStrategy, Component, computed, ElementRef, inject, Input, OnChanges, OnInit, SimpleChanges, signal, viewChild, viewChildren, ViewEncapsulation } from '@angular/core';
import { parseLocaleStringToNumber } from '../../utils/utils';
import { MatMenuModule } from '@angular/material/menu';
import { MobileMonthSummaryComponent } from '../../components/mobile-month-summary/mobile-month-summary.component';
import { MatButtonModule } from '@angular/material/button';
import { CommonModule } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import {MatChipsModule} from '@angular/material/chips';
import { DataService } from '../../services/data.service';
import { EntryType, MonthlyData, SingleMonthData, UserDefinedLink } from '../../components/models';
import { map, takeUntil } from 'rxjs';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { MobileLayoutService } from '../../services/mobile-layout.service';
import { MobileEntryService } from '../../services/mobile-entry.service';
import { BasePageComponent } from '../../base-components/base-page/base-page.component';
import { NavbarComponent } from "../../components/navbar/navbar.component";
import { MonthPickerComponent } from "../../components/month-picker/month-picker.component";
import { onMonthChanges } from '../../utils/data-utils';
import { DialogsService } from '../../services/dialogs.service';
import { DateChanges } from '../../components/models';
import { MonthlyBudgetsComponent, monthlyBudgetItems } from "../../components/monthly-budgets/monthly-budgets.component";
import { CurrencyService } from "../../services/currency.service";
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { FormsModule } from '@angular/forms';
import { MainPageSingleMonthComponent } from '../main-page-single-month/main-page-single-month.component';
import { MatTooltipModule } from '@angular/material/tooltip';
import { EntryDeletionService } from '../../services/entry-deletion.service';
import { MobileEntryRowComponent } from '../../components/mobile-entry-row/mobile-entry-row.component';

const recentEntryLimit = 3;

@Component({
    selector: 'app-main-page',
    imports: [MainPageSingleMonthComponent,
        MatButtonModule, MobileMonthSummaryComponent, CommonModule, MatIconModule, MatMenuModule,
        NavbarComponent, MonthPickerComponent, RouterLink,
        MatChipsModule, MonthlyBudgetsComponent,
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
  dialogService = inject(DialogsService)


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
    });

    this.dataService.getSingleMonthData().pipe(takeUntil(this.componentDestroyed$)).subscribe(data => {
      if (data && Object.keys(data).length > 0) this.entriesOfOneMonth = data;
    });
  }

  readonly envelopeBudgets = computed(() => {
    return monthlyBudgetItems(this.monthData(), this.mobile() && !this.showSankey());
  });

  protected openChartEntry(id: string): void {
    if (this.mobile()) void this.mobileEntries.edit(this.entriesOfOneMonth.month, id);
    else this.dialogService.openInputListDialog(id);
  }

  protected manageBudgets(createEnvelope?: true): void {
    const month = this.monthData();
    if (month?.month) this.dialogService.openBudgets(month, this.mobile(), createEnvelope);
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
