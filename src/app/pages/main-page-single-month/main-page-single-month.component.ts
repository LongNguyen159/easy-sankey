import { Component, inject, Input, output, OnChanges, signal, SimpleChanges, ChangeDetectionStrategy } from '@angular/core';
import { SankeyChartComponent } from "../../components/charts/sankey-chart/sankey-chart.component";
import { IncomeDistributionChartComponent } from "../../components/charts/income-distribution-chart/income-distribution-chart.component";
import { MobileLayoutService } from '../../services/mobile-layout.service';
import { ColorService } from '../../services/color.service';
import { MatDividerModule } from '@angular/material/divider';
import { PieData, SingleMonthData, TreeNode } from '../../components/models';
import { CommonModule } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { MatButtonModule } from '@angular/material/button';

@Component({
    selector: 'app-main-page-single-month',
    imports: [SankeyChartComponent, IncomeDistributionChartComponent,
        MatDividerModule, CommonModule,
        MatIconModule,
        MatButtonModule
    ],
    templateUrl: './main-page-single-month.component.html',
    changeDetection: ChangeDetectionStrategy.Eager,
    styleUrl: './main-page-single-month.component.scss'
})
export class MainPageSingleMonthComponent implements OnChanges {
  @Input() chartData: SingleMonthData
  @Input() highlightedCategoryId?: string;
  @Input() highlightedEntryName?: string;
  @Input() allowInteractiveEdit = false;
  readonly highlightDismissed = output<void>();
  readonly entryClicked = output<string>();
  @Input() highlightedExpenseNames: readonly string[] = [];

  protected readonly compact = inject(MobileLayoutService).active;
  protected readonly isSankeyVertical = signal(false);

  colorService = inject(ColorService)


  totalExpenses: number = -1
  totalGrossIncome: number = -1
  totalNetIncome: number = -1
  showGrossIncomePieChart: boolean = false /** Only shown when tax is given and > 0 */

  pieChartDataBrutto: PieData[] = []
  pieChartDataNetto: PieData[] = []

  treeMapData: TreeNode[] = []


  ngOnChanges(changes: SimpleChanges): void {
    if (changes && changes['chartData']) {
      this.populateChartData()
    }
  }


  populateChartData() {
    this.pieChartDataNetto = this.chartData.pieData
    this.totalExpenses = this.chartData.totalExpenses
    this.totalGrossIncome = this.chartData.totalGrossIncome
    this.totalNetIncome = this.chartData.totalUsableIncome
    this.treeMapData = this.chartData.treeMapData
  
  
    if (this.chartData.totalTax == 0) {
      this.showGrossIncomePieChart = false

      this.pieChartDataBrutto = this.pieChartDataNetto
    } else {
      this.showGrossIncomePieChart = true

      this.pieChartDataBrutto = [
        ...this.pieChartDataNetto,
        {name: 'Taxes', value: this.chartData.totalTax}
      ]
      this.totalGrossIncome = this.chartData.totalGrossIncome
    }
  }
}
