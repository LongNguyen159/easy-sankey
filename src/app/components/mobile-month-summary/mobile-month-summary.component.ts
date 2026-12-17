import { CurrencyPipe, PercentPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { CurrencyService } from '../../services/currency.service';
import type { SavingsMetrics } from '../models';

@Component({
  selector: 'app-mobile-month-summary',
  imports: [CurrencyPipe, PercentPipe],
  templateUrl: './mobile-month-summary.component.html',
  styleUrl: './mobile-month-summary.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MobileMonthSummaryComponent {
  readonly balance = input.required<number>();
  readonly savings = input<SavingsMetrics>();
  protected readonly currency = inject(CurrencyService);
}
