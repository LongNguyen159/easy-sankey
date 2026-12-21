import { SankeyBreakdownSheetComponent, type SankeyBreakdownData } from '../charts/mobile-sankey-overview/sankey-breakdown-sheet.component';
import type { OverviewEntry } from '../charts/mobile-sankey-overview/mobile-sankey-data';
import { MobileSheetService } from '../../services/mobile-sheet.service';
import { IonicToggleComponent } from '../../base-components/ionic-toggle.component';
import { MobileLayoutService } from '../../services/mobile-layout.service';
import { GlassSwitchBarDirective } from '../../base-components/glass-switch-bar.directive';
import { A11yModule } from '@angular/cdk/a11y';
import { OverlayModule } from '@angular/cdk/overlay';
import { calculateMonth, savingsRate } from '../../utils/month-calculation';
import { CategoryService } from '../../services/category.service';
import { ChangeDetectionStrategy, Component, computed, effect, inject, input, OnInit, signal, TemplateRef, untracked, ViewEncapsulation, afterNextRender, Injector, ElementRef } from '@angular/core';
import { FormControl, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatFormFieldModule } from '@angular/material/form-field';
import { DataService } from '../../services/data.service';
import { Abnormality, AbnormalityAnalysis, AbnormalityChartData, AbnormalityConfig, AbnormalityType, ForecastData, MonthlyData, SingleMonthData, TreeNode, MonthlyTrendChartData, PieData } from '../models';
import { MatIconModule } from '@angular/material/icon';
import { CommonModule, CurrencyPipe } from '@angular/common';
import { NgxMatSelectSearchModule } from 'ngx-mat-select-search';
import { ColorService } from '../../services/color.service';
import { UiService } from '../../services/ui.service';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { ConfirmDialogData } from '../dialogs/confirm-dialog/confirm-dialog.component';
import { MatSelectModule } from '@angular/material/select';
import { detectAbnormalities, formatDateToYYYYMM, formatYYYYMMtoDate, getNextMonths, MONTHS_TO_PREDICT, parseLocaleStringToNumber } from '../../utils/utils';
import { SavingsAndSurplusLineChartComponent } from "../charts/savings-and-surplus-line-chart/savings-and-surplus-line-chart.component";
import { forkJoin, of, Subscription, takeUntil } from 'rxjs';
import { BasePageComponent } from '../../base-components/base-page/base-page.component';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { DialogsService } from '../../services/dialogs.service';
import { MatTooltipModule } from '@angular/material/tooltip';
import { CurrencyService } from '../../services/currency.service';
import { IncomeDistributionChartComponent } from '../charts/income-distribution-chart/income-distribution-chart.component';
import { MatDividerModule } from '@angular/material/divider';
import { SimpleMonthPickerComponent } from "../simple-month-picker/simple-month-picker.component";
import { CategoryTrendsChartComponent, type CategoryTrendsView, type CategoryTrendSelection } from "../charts/category-trends-chart/category-trends-chart.component";
import { IncomeSpendingTrendComponent } from "../charts/income-spending-trend/income-spending-trend.component";
import { CategoryRegressionChartComponent } from '../charts/category-regression-chart/category-regression-chart.component';
import { PredictService } from '../../services/predict.service';

@Component({
    selector: 'app-storage-manager',
    imports: [A11yModule, OverlayModule, FormsModule, MatFormFieldModule, MatIconModule, CommonModule, ReactiveFormsModule, NgxMatSelectSearchModule,
        MatSelectModule, SavingsAndSurplusLineChartComponent, MatButtonModule, MatButtonToggleModule, GlassSwitchBarDirective, MatDialogModule,
        IonicToggleComponent,
        MatTooltipModule,
        IncomeDistributionChartComponent,
        MatDividerModule,
        SimpleMonthPickerComponent, IncomeSpendingTrendComponent, CategoryTrendsChartComponent, CategoryRegressionChartComponent],
    providers: [
        CurrencyPipe,
    ],
    templateUrl: './storage-manager.component.html',
    styleUrl: './storage-manager.component.scss',
    encapsulation: ViewEncapsulation.None,
    changeDetection: ChangeDetectionStrategy.Eager
})
export class StorageManagerComponent extends BasePageComponent implements OnInit {
  protected readonly compact = inject(MobileLayoutService).active;
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  private readonly closeMovedTimeframe = effect(() => {
    this.compact();
    untracked(() => {
      if (!this.customRangeOpen()) return;
      void this.closeCustomRange();
      afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>('.finance-timeframe mat-select')?.focus(),
        { injector: this.injector });
    });
  });

  readonly uncategorizedId = 'Uncategorized';
  readonly navbarTemplate = input<TemplateRef<{
    $implicit: TemplateRef<unknown>;
    periodDates: TemplateRef<unknown>;
    hasPeriod: boolean;
    timeframeSelector: TemplateRef<unknown>;
  }>>();

  private readonly minimumForecastMonths = 11;
  dataService = inject(DataService);
  colorService = inject(ColorService);
  uiService = inject(UiService);
  dialog = inject(MatDialog);
  private readonly mobileSheet = inject(MobileSheetService);
  private readonly dialogsService = inject(DialogsService);
  currencyPipe = inject(CurrencyPipe);
  currencyService = inject(CurrencyService);
  predictionService = inject(PredictService)

  /** Months data stored in local storage */
  allMonthsData: MonthlyData = {};

  /** Extract stored months */
  storedMonths: string[] = [];

  readonly customRangeOpen = signal(false);
  selectedOption: string = '3-months'; // Default selection for the dropdown

  categoryTrendView: CategoryTrendsView = 'stacked-bars';

  /** Available time frame options for the dropdown menu */
  readonly availableOptions: { value: string, label: string }[] = [
    { value: '3-months', label: 'Last 3 months' },
    { value: '6-months', label: 'Last 6 months' },
    { value: '12-months', label: 'Last 12 months' },
    { value: 'whole-year', label: 'This Year' },
    { value: '2-years', label: '2 Years' },
    { value: 'custom-range', label: 'Custom' },
    { value: 'show-all', label: 'All time' },
  ];

  /** Start Month: The start of selected range.
   * End Month: The end of selected range.
   * All in YYYY-MM format.
   */
  startMonth: string = '';
  endMonth: string = '';

  /** Start Month and End Month (YYYY-MM) converted to Date object. 
   * For Calendar Picker to use.
  */
  startMonthDate: Date = new Date();
  endMonthDate: Date = new Date();

  /** Get today's Date */
  currentDate = new Date();
  
  filteredMonthsByYear: { [key: string]: string[] } = {};

  /** Store filtered month strings in YYYY-MM format */
  allFilteredMonths: string[] = [];

  /** Chart data to plot the surplus and balance of each month  */
  readonly recordedChartData = signal<MonthlyTrendChartData[]>([]);
  private readonly forecastChartData = signal<MonthlyTrendChartData[]>([]);
  readonly showPredictions = signal(false);
  readonly monthlyTrendChartData = computed(() => {
    const data = this.recordedChartData();
    return this.showPredictions() ? [...data, ...this.forecastChartData()] : data;
  });
  readonly categoryTrendChartData = computed(() => this.monthlyTrendChartData().map(month => ({
    ...month,
    categories: this.groupCategorySpending(month.categories),
  })));
  readonly periodSavings = computed(() => {
    const totals = this.recordedChartData().reduce((totals, month) => {
      if (month.isMissing) return totals;
      return {
        income: totals.income + month.totalNetIncome,
        investments: totals.investments + (month.savings?.investments ?? 0),
        totalSavings: totals.totalSavings + (month.savings?.totalSavings ?? month.surplus),
      };
    }, { income: 0, investments: 0, totalSavings: 0 });
    return { ...totals, savingsRate: savingsRate(totals.totalSavings, totals.income) };
  });
  private chartDataRequest = 0;
  private projectionsSubscription: Subscription | null = null;

  MONTHS_IN_ADVANCE_TO_PREDICT = MONTHS_TO_PREDICT;


  treeMapData: TreeNode[] = [];
  regularExpenseTree: TreeNode[] = [];
  distributionData: PieData[] = [];

  totalNetIncome: number = 0;
  totalExpenses: number = 0;
  totalOutflows: number = 0;

  /** Anomalies Report, used Machine Learning and Statistic to detect Spikes and predict future values */
  private readonly anomalyReports = signal<AbnormalityAnalysis[]>([]);
  readonly categoryReports = computed(() => {
    const showPredictions = this.showPredictions();
    const categoryOrder = new Map(this.categoryService.categories().map(({ value }, index) => [value, index]));
    const position = (id: string) => categoryOrder.get(id) ?? categoryOrder.size;
    return [...this.anomalyReports()]
      .sort((left, right) => position(left.categoryName) - position(right.categoryName))
      .map(category => ({
        ...category,
        chartData: {
          categoryName: category.name,
          categoryColors: category.categoryConfig,
          rawValues: category.rawValues,
          xAxisData: category.xAxisData,
          spikeMonths: category.abnormalities
            .filter(finding => finding.type === AbnormalityType.Spike)
            .flatMap(finding => finding.month ? [finding.month] : []),
          details: {
            ...category.detailedAnalysis,
            predictedValues: showPredictions ? category.detailedAnalysis.predictedValues : null,
          },
        } satisfies AbnormalityChartData,
      }));
  });


  readonly categorySearch = new FormControl('', { nonNullable: true });
  private readonly categorySearchValue = toSignal(this.categorySearch.valueChanges, { initialValue: '' });
  readonly selectedCategoryId = signal('');
  readonly filteredCategoryReports = computed(() => {
    const query = this.categorySearchValue().trim().toLocaleLowerCase();
    return this.categoryReports().filter(category => category.name.toLocaleLowerCase().includes(query));
  });
  readonly selectedCategoryReport = computed(() => {
    const reports = this.categoryReports();
    return this.getCategoryReport(this.selectedCategoryId()) ?? reports[0];
  });
  private readonly categoryAnalysisMonths = signal<MonthlyTrendChartData[]>([]);
  readonly hasUncategorizedSpending = computed(() => this.categoryAnalysisMonths().some(month =>
    month.categories.some(category => category.name === this.uncategorizedId && category.value !== 0)));

  readonly categoryChanges = computed(() => {
    const [previous, latest] = this.categoryAnalysisMonths().slice(-2);
    if (!previous || !latest) return undefined;

    const amounts = new Map(previous.categories.map(({ name, value }) => [name, -value]));
    for (const { name, value } of latest.categories) {
      amounts.set(name, (amounts.get(name) ?? 0) + value);
    }
    const items = Array.from(amounts, ([id, amount]) => ({
      id,
      label: this.categoryService.label(id),
      amount: Math.round(amount * 100) / 100,
    }))
      .filter(change => change.id !== this.uncategorizedId && change.amount !== 0)
      .sort((left, right) => Math.abs(right.amount) - Math.abs(left.amount))
      .slice(0, 3);

    return { latest: latest.month, previous: previous.month, items };
  });

  private readonly categoryService = inject(CategoryService);

  async ngOnInit(): Promise<void> {
    /** Get all months data and refresh data if input changes */
    this.dataService.getAllMonthsData().pipe(takeUntil(this.componentDestroyed$)).subscribe(async data => {
      this.allMonthsData = data;
      this.refreshData();
      await this.filterMonths();
    })
    
    this.refreshData();
    await this.filterMonths(); // Initially filter based on the default option
  }


  //#region Retrieve Data
  /** Refresh data by get stored months again. */
  refreshData() {
    this.storedMonths = Object.keys(this.allMonthsData);
  }

  getStoredMonths(): { [key: string]: string[] } {
    const monthsByYear: { [key: string]: string[] } = {};
    // Iterate over the months stored in localStorageData
    for (const month in this.allMonthsData) {
      const year = month.split('-')[0];

      // Initialize the year key if it doesn't exist
      if (!monthsByYear[year]) {
        monthsByYear[year] = [];
      }

      // Push the month to the respective year array
      monthsByYear[year].push(month);
    }

    // Sort each year's months in reverse chronological order (newest first)
    for (const year in monthsByYear) {
      monthsByYear[year].sort((a, b) => new Date(b).getTime() - new Date(a).getTime());
    }

    return monthsByYear;
  }
  //#endregion


  //#region Filtering
  /** This method filters the months based on the selected time frame or custom range */
  async filterMonths() {
    const currentYear = this.currentDate.getFullYear();
    const currentMonth = this.currentDate.getMonth() + 1; // 1-based
    const storedMonths = Object.keys(this.allMonthsData);
    if (this.selectedOption === 'custom-range' && storedMonths.length) {
      this.applyCustomRangeFallback(storedMonths);
    }
  
    this.filteredMonthsByYear = storedMonths.reduce((acc, monthKey) => {
      /** Since monthKey is in YYYY-MM format, we can split them using '-' here to get the year and the month. */
      const [year, monthStr] = monthKey.split('-').map(Number);

      /** Convert month into a sequential number, calculated by year * 12 (to get year value) and plus month value.
       * This way we can compare the differences in time linearly with time complexity of O(1).
       * 
       * For example, 
       * 2021-01 will be converted to 2021 * 12 + 1 = 24253.
       * 2021-02 will be converted to 2021 * 12 + 2 = 24254.
       * 
       * So difference between 2021-01 and 2021-02 will be 24254 - 24253 = 1 (month).
       * 
       */
      const monthNumber = year * 12 + monthStr;
      const currentMonthNumber = currentYear * 12 + currentMonth;
  
      let includeMonth = false;
  
      if (this.selectedOption === 'show-all') {
        includeMonth = true; // Include all months without any filtering
      } else if (this.selectedOption === 'whole-year') {
        includeMonth = year === currentYear; // Include all months from the current year
        
      } else if (this.selectedOption === '2-years') {
        includeMonth = year === currentYear || year === currentYear - 1;
      }
      else if (this.selectedOption === 'custom-range') {
        const startMonthNumber = this._convertToMonthNumber(this.startMonth);
        const endMonthNumber = this._convertToMonthNumber(this.endMonth);
        includeMonth = monthNumber >= startMonthNumber && monthNumber <= endMonthNumber;
      } else {
        const monthsToShow = this._getMonthsToShow();
        const diff = currentMonthNumber - monthNumber;
        includeMonth = diff >= 0 && diff < monthsToShow; // Include only months within the range
      }
  
      if (includeMonth) {
        const yearStr = year.toString();
        acc[yearStr] = acc[yearStr] || [];
        acc[yearStr].push(monthKey);
      }
  
      return acc;
    }, {} as { [key: string]: string[] });

    for (let year in this.filteredMonthsByYear) {
      this.filteredMonthsByYear[year].sort((a, b) => {
        const [yearA, monthA] = a.split('-').map(Number);
        const [yearB, monthB] = b.split('-').map(Number);
        // Sort by month value in descending order (larger months should come first)
        return monthB - monthA; 
      });
    }
  
    this.allFilteredMonths = Object.values(this.filteredMonthsByYear).flat();

    if (!this.allFilteredMonths.length && this.storedMonths.length &&
        this.selectedOption !== 'show-all' && !this.customRangeOpen()) {
      this.selectedOption = 'show-all';
      this.uiService.showSnackBar('No data found for the selected range. Showing available range instead.');
      await this.filterMonths();
      return;
    }

    await this.populateChartData(this.allFilteredMonths);
  }

  filterMonthlyData(
    monthlyData: MonthlyData,
    keysToKeep: string[]
  ): MonthlyData {
    // Use Object.entries to filter and then reconstruct the object
    const filteredEntries = Object.entries(monthlyData).filter(([key]) =>
      keysToKeep.includes(key)
    );
  
    // Convert the filtered entries back into an object
    return Object.fromEntries(filteredEntries);
  }

  private applyCustomRangeFallback(storedMonths: string[]) {
    const sortedMonths = [...storedMonths].sort();
    const earliestMonth = sortedMonths[0];
    const latestMonth = sortedMonths[sortedMonths.length - 1];
    const clampMonth = (month: string) => {
      if (month < earliestMonth) return earliestMonth;
      if (month > latestMonth) return latestMonth;
      return month;
    };

    const startMonth = clampMonth(this.startMonth);
    const endMonth = clampMonth(this.endMonth);
    if (startMonth === this.startMonth && endMonth === this.endMonth) return;

    this.startMonth = startMonth;
    this.endMonth = endMonth;
    this.uiService.showSnackBar('No data found for the selected range. Showing available range instead.');
  }

  /** Helper Function for `filterMonths()` 
   * Returns the number of months to show based on the selected option */
  private _getMonthsToShow(): number {
    switch (this.selectedOption) {
      case '3-months': return 3;
      case '6-months': return 6;
      case '12-months': return 12;
      default: return 0;
    }
  }

  /** Helper function to convert YYYY-MM to a sequential month number */
  private _convertToMonthNumber(month: string): number {
    const [year, monthStr] = month.split('-').map(Number);
    return year * 12 + monthStr;
  }

  /** Trigger filtering when a new option is selected from the dropdown */
  async onOptionSelected() {
    if (this.selectedOption === 'custom-range') {
      const currentMonth = formatDateToYYYYMM(this.currentDate);
      this.startMonth ||= currentMonth;
      this.endMonth ||= currentMonth;
    } else {
      this.startMonth = '';
      this.endMonth = '';
    }
    await this.filterMonths();
  }

  async onDateChanges() {
    await this.filterMonths();
  }

  async closeCustomRange() {
    this.customRangeOpen.set(false);
    if (!this.allFilteredMonths.length) {
      await this.filterMonths();
    }
  }

  //#endregion

  //#region Chart Data
  /** After filtering, we need to re-populate the chart data.
   * Populate Chart data: surplus line chart, tree map,
   * trend line chart, and anomalies detection.
   */
  async populateChartData(allMonths: string[] = []) {
    const request = ++this.chartDataRequest;
    this.projectionsSubscription?.unsubscribe();
    // Filter and process data
    const filteredData = this.filterMonthlyData(this.allMonthsData, allMonths);
    for (const [month, data] of Object.entries(filteredData)) {
      if (!data.treeMapData || !data.regularExpenseTree || !data.savings) {
        filteredData[month] = calculateMonth(data.rawInput, month, data.lastUpdated, id => !!this.categoryService.get(id), data.envelopes);
      }
    }
    const sortedData = this.prepareSortedTrendsData(filteredData);
    const historicalData = this.computeSurplusChartData(sortedData);
    const analysisMonths = historicalData.map(month => ({
      ...month,
      categories: this.groupCategorySpending(this.expenseCategories(filteredData[month.month])),
    }));
    this.categoryAnalysisMonths.set(analysisMonths);


    this.updateDistribution(Object.values(filteredData));

    // Handle and validate date range
    this.updateDateRange(sortedData);

    // Include missing months in the chart data
    this.includeMissingMonths(historicalData);
    this.recordedChartData.set(historicalData);
    this.forecastChartData.set([]);
    let predictionErrorShown = false;
    const onPredictionError = (error: unknown) => {
      if (request !== this.chartDataRequest || predictionErrorShown) return;

      predictionErrorShown = true;
      console.error('Forecast request failed:', error);
      this.uiService.showSnackBar('Could not calculate a forecast.', 'OK', 8000);
    };

    const recordedMonths = historicalData.filter(month => !month.isMissing);
    const canForecast = this.showPredictions() && recordedMonths.length >= this.minimumForecastMonths;
    if (canForecast) {
      this.gatherCalculatedMetrics(filteredData, onPredictionError);
    } else if (this.showPredictions() && recordedMonths.length > 0) {
      this.uiService.showSnackBar(
        `Forecasts need at least ${this.minimumForecastMonths} months of data. The selected period has ${recordedMonths.length}.`,
        'OK',
        8000
      );
    }

    const sortedArray = allMonths.sort((a, b) => {
      const dateA = new Date(a + '-01'); // Append a dummy day to ensure valid date
      const dateB = new Date(b + '-01');
      
      return dateA.getTime() - dateB.getTime();
    });


    /** Get Anomalies Detection. Filter out months with missing data (no input from users) to ensure prediction accuracy. */
    ;detectAbnormalities(analysisMonths, sortedArray, this.currencyService.getCurrencySymbol(this.currencyService.getSelectedCurrency()), canForecast ? this.predictionService : null, onPredictionError, name => this.categoryService.label(name))
      .then(insights => {
        if (request !== this.chartDataRequest) return;

        /** Add configs (colour, icons, etc.) for display purposes */
        this.anomalyReports.set(insights.map(category => {
          const categoryDetails = this.categoryService.get(category.categoryName);
          
          // Add category-specific icon and color at root level
          return {
            ...category,
            categoryConfig: {
              label: categoryDetails?.label || category.name,  // Fallback label
              value: categoryDetails?.value || category.categoryName,  // Fallback value
              icon: categoryDetails?.icon || 'category',  // Fallback icon
              colorLight: categoryDetails?.colorLight || '#757575',  // Fallback color
              colorDark: categoryDetails?.colorDark || '#BDBDBD',  // Fallback color
            },
            abnormalities: category.abnormalities.map((abnormality: Abnormality) => ({
              ...abnormality,
              config: this.getAnomaliesConfig(abnormality.type),  // Keep anomaly type-related icon and color logic
            })),
          };
        }));
      });
  }


  setShowPredictions(enabled: boolean): void {
    this.showPredictions.set(enabled);
    void this.populateChartData(this.allFilteredMonths);
  }

  override ngOnDestroy(): void {
    this.chartDataRequest++;
    this.projectionsSubscription?.unsubscribe();
    super.ngOnDestroy();
  }

  private gatherCalculatedMetrics(filteredData: MonthlyData, onPredictionError: (error: unknown) => void) {
    // const avgMonthlyIncome = this.totalNetIncome / this.allFilteredMonths.length;
    // const avgMonthlyExpense = this.totalExpenses / this.allFilteredMonths.length;
    // const avgMonthlySurplus = avgMonthlyIncome - avgMonthlyExpense;
  
    // const avgSpendOnShopping = this.anomalyReports().find(category => category.categoryName === ExpenseCategory.Shopping)?.averageSpending || 0;
  
    const monthlyIncomeData = this.recordedChartData().map(entry => entry.totalNetIncome);
    const monthlyExpensesData = this.recordedChartData().map(entry => entry.totalExpenses);
    const monthlyInvestments = this.recordedChartData().map(entry => entry.savings?.investments ?? 0);
  
    // Fetch projections for income and expenses
    const incomeProjection$ = this.predictionService.getPrediction(monthlyIncomeData, this.MONTHS_IN_ADVANCE_TO_PREDICT);
    const expenseProjection$ = this.predictionService.getPrediction(monthlyExpensesData, this.MONTHS_IN_ADVANCE_TO_PREDICT);
  
    const investmentProjection$ = monthlyInvestments.some(value => value !== 0)
      ? this.predictionService.getPrediction(monthlyInvestments, this.MONTHS_IN_ADVANCE_TO_PREDICT)
      : of({ forecast: [[]] });

    const categoryTotals = new Map<string, { expenses: number; investments: number }>();
    for (const month of this.recordedChartData()) {
      if (month.isMissing) continue;
      const expensesByCategory = new Map(
        this.expenseCategories(filteredData[month.month]).map(({ name, value }) => [name, value])
      );
      for (const { name, value } of month.categories) {
        const totals = categoryTotals.get(name) ?? { expenses: 0, investments: 0 };
        const expenses = expensesByCategory.get(name) ?? 0;
        totals.expenses += expenses;
        totals.investments += value - expenses;
        categoryTotals.set(name, totals);
      }
    }
    const historicalExpenses = monthlyExpensesData.reduce((sum, value) => sum + value, 0);
    const historicalInvestments = monthlyInvestments.reduce((sum, value) => sum + value, 0);

    // Synchronize projections using forkJoin
    this.projectionsSubscription = forkJoin([incomeProjection$, expenseProjection$, investmentProjection$]).subscribe({
      next: ([incomeData, expenseData, investmentData]) => {
        const incomeForecast = incomeData.forecast[0];
        const expenseForecast = expenseData.forecast[0];

        const nextMonths = getNextMonths(this.endMonth, this.MONTHS_IN_ADVANCE_TO_PREDICT);

        const projectedData: MonthlyTrendChartData[] = nextMonths.map((month, index): MonthlyTrendChartData | null => {
          // Avoid duplicate entries
          if (this.recordedChartData().some(data => data.month === month)) {
            return null
          }

          const totalNetIncome = incomeForecast[index] || 0;
          const totalExpenses = expenseForecast[index] || 0;

          // Calculate projected surplus
          const investments = investmentData.forecast[0][index] || 0;
          const totalSavings = totalNetIncome - totalExpenses;
          const surplus = totalSavings - investments;

          return {
            month,
            totalNetIncome,
            totalExpenses,
            isPrediction: true,
            isMissing: false,
            balance: 0, // Placeholder value
            surplus,
            savings: { investments, totalSavings, savingsRate: savingsRate(totalSavings, totalNetIncome) },
            categories: Array.from(categoryTotals, ([name, totals]) => ({
              name,
              value: (historicalExpenses ? totalExpenses * totals.expenses / historicalExpenses : 0)
                + (historicalInvestments ? investments * totals.investments / historicalInvestments : 0),
            })),
          };
        }).filter((entry): entry is MonthlyTrendChartData => entry !== null);
        // Get the last balance from the existing data
        const lastBalance = this.recordedChartData().at(-1)?.balance ?? 0;

        // Compute the balance for each month
        for (let i = 0; i < projectedData.length; i++) {
          if (i === 0) {
            // For the first month, balance is the last balance + the current surplus
            projectedData[i].balance = lastBalance + projectedData[i].surplus;
          } else {
            // For subsequent months, balance is the previous month's balance + current month's surplus
            projectedData[i].balance = projectedData[i - 1].balance + projectedData[i].surplus;
          }
        }


        this.forecastChartData.set(projectedData);
      },
      error: onPredictionError,
    });
  }

  protected regularExpenses(month: SingleMonthData): number {
    return month.totalExpenses - (month.savings?.investments ?? 0);
  }

  private expenseCategories(month: SingleMonthData) {
    return (month.regularExpenseTree ?? month.treeMapData.slice(0, -1))
      .map(({ name, value }) => ({ name, value }));
  }

  private groupCategorySpending(categories: PieData[]): PieData[] {
    const totals = new Map<string, number>();
    for (const { name, value } of categories) {
      const categoryId = this.categoryService.get(name) ? name : this.uncategorizedId;
      totals.set(categoryId, (totals.get(categoryId) ?? 0) + value);
    }
    return Array.from(totals, ([name, value]) => ({ name, value }));
  }

  private updateDistribution(months: SingleMonthData[]) {
    const { totalNetIncome, totalExpenses, totalOutflows } = months.reduce(
      (totals, month) => ({
        totalNetIncome: totals.totalNetIncome + month.totalUsableIncome,
        totalExpenses: totals.totalExpenses + this.regularExpenses(month),
        totalOutflows: totals.totalOutflows + month.totalExpenses,
      }),
      { totalNetIncome: 0, totalExpenses: 0, totalOutflows: 0 }
    );

    this.totalNetIncome = totalNetIncome;
    this.totalExpenses = totalExpenses;
    this.totalOutflows = totalOutflows;
    this.treeMapData = this._mergeTrees(months.map(month => month.treeMapData));
    this.regularExpenseTree = this._mergeTrees(months.map(month => month.regularExpenseTree ?? []));
    this.distributionData = this.treeMapData.map(({ name, value }) => ({ name, value }));
  }

  /** Helper function: Prepare sorted surplus data */
  private prepareSortedTrendsData(filteredData: Record<string, SingleMonthData>) {
    return Object.entries(filteredData).map(([month, value]) => ({
      month,
      totalNetIncome: value.totalUsableIncome,
      totalExpenses: this.regularExpenses(value),
      savings: value.savings,
      surplus: parseLocaleStringToNumber(value.remainingBalance) || 0,
      // The final tree node is cash surplus, which is already tracked separately.
      categories: value.treeMapData.slice(0, -1).map(({ name, value }) => ({ name, value }))
    }))
    .sort((a, b) => new Date(a.month).getTime() - new Date(b.month).getTime());
  }

  /** Helper function: Update start and end months based on sorted data */
  private updateDateRange(sortedData: Array<{ month: string }>) {
    if (this.selectedOption !== 'custom-range') {
      this.startMonth = sortedData[0]?.month ?? '';
      this.endMonth = sortedData.at(-1)?.month ?? '';
    }
    this.startMonthDate = formatYYYYMMtoDate(this.startMonth);
    this.endMonthDate = formatYYYYMMtoDate(this.endMonth);
  }

  /** Helper function: Compute surplus chart data (cumulative balance) */
  private computeSurplusChartData(sortedData: ReturnType<StorageManagerComponent['prepareSortedTrendsData']>): MonthlyTrendChartData[] {
    let previousBalance = 0;
    return sortedData.map(entry => {
      const balance = Math.round((previousBalance + entry.surplus) * 100) / 100;
      previousBalance = balance;
      return { ...entry, balance, isMissing: false, isPrediction: false };
    });
  }

  /** Helper function to find the missing months in the selected time frame. If found missing, 
   * set all values to 0 and flag them isMissing = true.
   */
  private includeMissingMonths(chartData: MonthlyTrendChartData[]) {
    const allMonthsSet = new Set(this.allFilteredMonths);
    const startDate = new Date(this.startMonthDate.getFullYear(), this.startMonthDate.getMonth(), 1);
    const endDate = new Date(this.endMonthDate.getFullYear(), this.endMonthDate.getMonth(), 1);
    const missingMonths: string[] = [];
  
    for (let date = new Date(startDate); date <= endDate; date.setMonth(date.getMonth() + 1)) {
      const monthStr = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
      if (!allMonthsSet.has(monthStr)) {
        missingMonths.push(monthStr);
      }
    }
  
    missingMonths.forEach(month => {
      chartData.push({
        month,
        totalNetIncome: 0,
        totalExpenses: 0,
        surplus: 0,
        balance: 0,
        categories: [],
        isPrediction: false,
        isMissing: true
      });
    });

    // Sort the chart data to ensure missing months are in the correct order
    chartData.sort((a, b) => new Date(a.month).getTime() - new Date(b.month).getTime());
  }

  private _mergeTrees(trees: TreeNode[][]): TreeNode[] {
    const result: TreeNode[] = [];
  
    // Helper function to merge a single node into the result tree
    function mergeNode(node: TreeNode, target: TreeNode[]) {
      const existingNode = target.find(n => n.name.toLowerCase() === node.name.toLowerCase());
      if (existingNode) {
        // If node exists, aggregate values and merge children
        existingNode.value += node.value;
        for (const child of node.children) {
          mergeNode(child, existingNode.children);
        }
      } else {
        // If node does not exist, add a deep copy to target
        target.push({ ...node, children: [] });
        const newNode = target[target.length - 1];
        for (const child of node.children) {
          mergeNode(child, newNode.children);
        }
      }
    }
  
    // Loop through all monthly trees and merge them
    for (const monthlyTree of trees) {
      for (const node of monthlyTree) {
        mergeNode(node, result);
      }
    }
  
    return result;
  }
  
  //#region Surplus Calculation
  /** For Calculating all time balance based on selected time frame. */
  calculateTotalSurplusAllTimeFiltered(): string {
    let totalSurplus = 0;

    for (const year in this.filteredMonthsByYear) {
        const months = this.filteredMonthsByYear[year];

        if (months) {
            for (const month of months) {
                const balanceString: string = this.allMonthsData[month].remainingBalance || '0';
                const numericBalance: number = parseLocaleStringToNumber(balanceString);
                totalSurplus += isNaN(numericBalance) ? 0 : numericBalance;
            }
        }
    }

    return this.currencyPipe.transform(totalSurplus, this.currencyService.getSelectedCurrency()) || totalSurplus.toLocaleString('en-US');
  }

  /** Calculating all time balance literally, independent from time frame. (NOT IMPLEMENTED) */
  calculateTotalSurplusAllTime(): string {
    let totalSurplus = 0;

    for (const month in this.allMonthsData) {
        const balanceString: string = this.allMonthsData[month].remainingBalance || '0';
        const numericBalance: number = parseLocaleStringToNumber(balanceString);
        totalSurplus += isNaN(numericBalance) ? 0 : numericBalance;
    }

    return totalSurplus.toLocaleString('en-US');
  }
  //#endregion



  /** [NOT IMPLEMENTED]: Remove whole month from local storage. Earlier this page was used as Storage Manager,
   * but later changed to Finance Manger. So, this feature is not implemented anymore.
   */
  removeItem(key: string) {
    const dialogData: ConfirmDialogData = {
      title: `Are you sure you want to delete ${key}?`,
      message: `This action cannot be undone.`,
      confirmLabel: 'Delete',
      cancelLabel: 'Cancel',
      confirmColor: 'warn'
    }

    this.uiService.openConfirmDialog(dialogData).subscribe(async (confirmed: boolean | undefined) => {
      if (confirmed) {
        await this.dataService.removeMonth(key);
        this.uiService.showSnackBar(`"${key}" removed from local storage`);
        this.refreshData();
        await this.filterMonths(); // Re-filter after removal
      }
    })
  }


  getCategoryReport(categoryId: string) {
    return this.categoryReports().find(category => category.categoryName === categoryId);
  }

  getCategoryLabel(categoryId: string): string {
    return this.categoryService.label(categoryId);
  }

  openCategoryTrendSheet(month: string) {
    const point = this.categoryTrendChartData().find(point => point.month === month);
    if (!point) return;

    const monthData = this.allMonthsData[month];
    const roots = monthData?.regularExpenseTree ?? monthData?.treeMapData.slice(0, -1) ?? [];
    const entriesByCategory = new Map<string, OverviewEntry[]>();
    const collectEntries = (node: TreeNode, entries: OverviewEntry[]) => {
      const value = node.value - node.children.reduce((total, child) => total + child.value, 0);
      if (value !== 0) entries.push({ id: String(entries.length), label: node.name, amount: value });
      for (const child of node.children) collectEntries(child, entries);
    };

    for (const root of roots) {
      const categoryId = this.categoryService.get(root.name) ? root.name : this.uncategorizedId;
      const entries = entriesByCategory.get(categoryId) ?? [];
      collectEntries(root, entries);
      entriesByCategory.set(categoryId, entries);
    }

    const categories = point.categories.filter(category => category.value !== 0)
      .map(({ name, value }) => ({
        id: name,
        label: this.categoryService.label(name),
        amount: value,
        entries: entriesByCategory.get(name) ?? [],
      }));
    if (!categories.length) return;

    this.mobileSheet.open<SankeyBreakdownSheetComponent, SankeyBreakdownData>(SankeyBreakdownSheetComponent, {
      ariaLabel: 'Category trends',
      data: {
        month,
        group: signal({
          id: month,
          label: month,
          amount: categories.reduce((total, category) => total + category.amount, 0),
          groups: categories,
        }),
        emptyEntriesMessage: point.isPrediction ? 'No entries for projected spending.' : 'No entries available.',
      },
    });
  }

  openCategoryDetail(template: TemplateRef<{ $implicit: CategoryTrendSelection }>, selection: CategoryTrendSelection) {
    const categoryId = this.categoryService.get(selection.categoryId) ? selection.categoryId : this.uncategorizedId;
    if (selection.month && !this.getCategoryReport(categoryId)) {
      this.getMonthsDetails(selection.month, categoryId);
      return;
    }
    this.dialog.open(template, { data: { ...selection, categoryId }, width: '900px', maxWidth: '95dvw' });
  }

  /** This function is used to get details of the corresponding month. It opens the main page dialog.
   * @param month: string in YYYY-MM format.
   */
  getMonthsDetails(month: string, categoryId?: string) {
    const monthData = this.allMonthsData[month];
    if (!monthData) {
      return;
    }
    return this.dialogsService.openMainPageDialog(categoryId === this.uncategorizedId
      ? {monthData, focusUncategorized: true}
      : {monthData, categoryId});
  }

  //#region Getters

  getAnomaliesConfig(type: AbnormalityType) {
    return AbnormalityConfig[type];
  }

  isPositiveBalance(): boolean {
    const balanceNumber = parseLocaleStringToNumber(this.calculateTotalSurplusAllTimeFiltered());
    return balanceNumber >= 0;
  }

  parseLocaleStringToNumber(value: string): number {
    return parseLocaleStringToNumber(value);
  }

  getBalanceClass(): string {
    return this.isPositiveBalance() ? 'positive-balance' : 'negative-balance';
  }

  //#endregion
}
