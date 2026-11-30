import { CurrencyPipe, DatePipe } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Component, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatDialog } from '@angular/material/dialog';
import { recurringLimit } from '../../utils/budget-limits';
import { formatDateToYYYYMM, formatYYYYMMtoDate } from '../../utils/utils';
import { RecurringBudgetDialogComponent } from '../dialogs/recurring-budget-dialog/recurring-budget-dialog.component';
import type { BudgetEnvelope } from '../models';
import { DataService } from '../../services/data.service';
import { CurrencyService } from '../../services/currency.service';
import { UiService } from '../../services/ui.service';

@Component({
  selector: 'app-global-envelope-manager',
  imports: [CurrencyPipe, DatePipe, MatButtonModule, MatIconModule],
  template: `
    <section aria-labelledby="recurring-budgets-heading">
      <header class="app-navbar-surface sticky top-[var(--recurring-toolbar-top,0px)] z-40 mb-2 flex flex-wrap items-center justify-between gap-3 py-2">
        <h1 id="recurring-budgets-heading" class="m-0! text-2xl font-bold">Recurring budgets</h1>
        <button mat-flat-button type="button" class="ml-auto" [disabled]="loading() || deleting()" (click)="openEditor()">
          <mat-icon fontSet="material-symbols-outlined">add</mat-icon>
          Add budget
        </button>
      </header>
      @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
      @if (loading()) { <p>Loading budgets…</p> }
      @else {
        <ul class="budget-list">
          @for (budget of budgets(); track budget.id) {
            @let limit = displayLimit(budget);
            <li class="budget-card rounded-2xl bg-(--app-summary-card-background)">
              <div class="card-header">
                <h2 data-sensitive-data>{{ budget.name }}</h2>
                <button mat-icon-button type="button" class="app-button-warn" [disabled]="deleting()"
                  [attr.aria-label]="'Delete ' + budget.name" (click)="remove(budget)">
                  <mat-icon fontSet="material-symbols-outlined">delete_outline</mat-icon>
                </button>
              </div>
              <p class="monthly-limit">
                <strong data-sensitive-data>{{ limit.amount | currency: currency.getSelectedCurrency() }}</strong>
                <span> / month</span>
              </p>
              @if (limit.starts; as starts) {
                <div class="schedule">Starts in <span data-sensitive-data>{{ starts | date:'MMM yyyy' }}</span></div>
              } @else if (limit.next; as next) {
                <div class="schedule">
                  <span data-sensitive-data>{{ next.amount | currency: currency.getSelectedCurrency() }}</span>
                  from <span data-sensitive-data>{{ next.date | date:'MMM yyyy' }}</span>
                </div>
              }
              <button mat-button type="button" class="edit-action" [disabled]="deleting()"
                [attr.aria-label]="'Edit ' + budget.name" (click)="openEditor(budget)">
                <mat-icon fontSet="material-symbols-outlined">edit</mat-icon>
                Edit budget
              </button>
            </li>
          } @empty {
            <li class="py-4">No recurring budgets yet.</li>
          }
        </ul>
      }
    </section>
  `,
  styles: `
    .budget-list {
      display:grid; grid-template-columns:repeat(auto-fill, minmax(min(100%, 16rem), 1fr));
      gap:1rem; margin:0; padding:0; list-style:none;
    }
    .budget-card {
      display:flex; flex-direction:column; gap:.75rem; padding:1rem 1.125rem;
      min-width:0;
    }
    .card-header { display:flex; align-items:center; justify-content:space-between; gap:.5rem; }
    .card-header button { flex:none; margin-inline-end:-.5rem; }
    h2 { margin:0; font-size:1rem; font-weight:600; overflow-wrap:anywhere; }
    .monthly-limit { margin:0; display:flex; flex-wrap:wrap; align-items:baseline; gap:.25rem; }
    .monthly-limit strong {
      font-size:clamp(1.75rem, 4vw, 2.25rem); font-weight:700; line-height:1.1;
      font-variant-numeric:tabular-nums; overflow-wrap:anywhere;
    }
    .monthly-limit span, .schedule { font-size:.875rem; color:var(--mat-sys-on-surface-variant); }
    .edit-action { align-self:flex-start; margin-top:auto; }
    .error { color:var(--mat-sys-error); }
  `,
})
export class GlobalEnvelopeManagerComponent implements OnInit {
  private readonly service = inject(DataService);
  private readonly uiService = inject(UiService);
  private readonly dialog = inject(MatDialog);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly currency = inject(CurrencyService);
  protected readonly budgets = this.service.globalEnvelopes;
  protected readonly loading = signal(true);
  protected readonly deleting = signal(false);
  protected readonly error = signal('');

  async ngOnInit(): Promise<void> {
    try {
      await this.service.ready;
    } catch {
      this.error.set('Could not load recurring budgets.');
    } finally {
      this.loading.set(false);
    }
  }

  protected displayLimit(budget: BudgetEnvelope) {
    const month = formatDateToYYYYMM(new Date());
    if (budget.startsIn && budget.startsIn > month) {
      return {amount:recurringLimit(budget, budget.startsIn), starts:formatYYYYMMtoDate(budget.startsIn)};
    }
    const next = Object.keys(budget.limitChanges ?? {}).filter(start => start > month).sort()[0];
    return {
      amount:recurringLimit(budget, month),
      next:next ? {amount:recurringLimit(budget, next), date:formatYYYYMMtoDate(next)} : undefined,
    };
  }

  protected openEditor(budget: BudgetEnvelope | null = null): void {
    this.dialog.open(RecurringBudgetDialogComponent, {data:budget, width:'32rem', maxWidth:'95vw'});
  }

  protected remove(budget: BudgetEnvelope): void {
    const base = this.budgets();
    this.uiService.openConfirmDialog({
      title: `Delete “${budget.name}”?`,
      message: 'This budget will be deleted from every month.',
      cancelLabel: 'Cancel',
      confirmLabel: 'Delete',
      confirmColor: 'warn',
    }, '440px', 'auto').pipe(takeUntilDestroyed(this.destroyRef)).subscribe(async confirmed => {
      if (confirmed !== true || this.deleting()) return;
      this.deleting.set(true);
      this.error.set('');
      try {
        await this.service.saveGlobalEnvelopes(base.filter(item => item.id !== budget.id), base);
      } catch {
        this.error.set('Could not delete the budget. Try again.');
      } finally {
        this.deleting.set(false);
      }
    });
  }

}
