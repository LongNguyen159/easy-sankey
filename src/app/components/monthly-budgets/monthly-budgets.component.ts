import { CurrencyPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { CurrencyService } from '../../services/currency.service';
import { BudgetRadarChartComponent } from '../charts/budget-radar-chart/budget-radar-chart.component';
import type { BudgetEnvelope, SingleMonthData } from '../models';

type MonthlyBudgetItem = BudgetEnvelope & { spent: number };

export function monthlyBudgetItems(month?: SingleMonthData, includeUnused = false): MonthlyBudgetItem[] {
  const budgets = (month?.envelopes ?? []).map(envelope => ({
    ...envelope,
    spent: month?.sankeyData.nodes.find(node => node.envelopeId === envelope.id)?.spent ?? 0,
  }));
  return includeUnused
    ? budgets.sort((a, b) => Number(b.spent > 0) - Number(a.spent > 0))
    : budgets.filter(budget => budget.spent > 0);
}

@Component({
  selector: 'app-monthly-budgets',
  imports: [CurrencyPipe, BudgetRadarChartComponent],
  templateUrl: './monthly-budgets.component.html',
  styleUrl: './monthly-budgets.component.scss',
  host: { '[class.monthly-budgets-dedicated]': 'dedicatedView()' },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MonthlyBudgetsComponent {
  readonly month = input.required<SingleMonthData>();
  readonly items = input.required<readonly MonthlyBudgetItem[]>();
  readonly compact = input(false);
  readonly dedicatedView = input(false);

  protected readonly currencyService = inject(CurrencyService);
}
