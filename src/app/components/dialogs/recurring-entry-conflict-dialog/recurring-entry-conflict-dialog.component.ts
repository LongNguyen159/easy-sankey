import { CurrencyPipe, DatePipe, TitleCasePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatRadioModule } from '@angular/material/radio';
import { CategoryService } from '../../../services/category.service';
import { CurrencyService } from '../../../services/currency.service';
import type { RecurringEntryChoice, RecurringEntryConflict } from '../../../services/data.service';
import type { BudgetEnvelope, UserDefinedLink } from '../../models';

export interface RecurringEntryConflictDialogData {
  month: Date;
  conflicts: RecurringEntryConflict[];
  budgets: BudgetEnvelope[];
}

@Component({
  selector: 'app-recurring-entry-conflict-dialog',
  imports: [CurrencyPipe, DatePipe, TitleCasePipe, MatButtonModule, MatDialogModule, MatRadioModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 mat-dialog-title>Review monthly recurring entries</h2>
    <mat-dialog-content>
      <p>Choose which entry to use for {{ data.month | date:'MMMM yyyy' }}. Recurring entries with new names will be added when you apply.</p>
      @for (conflict of data.conflicts; track conflict.current.id; let index = $index) {
        <section>
          <h3 [id]="'recurring-conflict-' + index" data-sensitive-data>{{ conflict.current.target }}</h3>
          <mat-radio-group [attr.aria-labelledby]="'recurring-conflict-' + index"
              [value]="choices().get(conflict.current.id) ?? 'keep'"
              (change)="choose(conflict.current.id, $event.value)">
            @for (entry of [conflict.current, conflict.recurring]; track $index; let useRecurring = $index) {
              <mat-radio-button [value]="useRecurring === 1 ? 'replace' : 'keep'">
                <strong>{{ useRecurring === 1 ? 'Use recurring entry' : 'Keep month’s entry' }}</strong>
                <span class="detail" data-sensitive-data>
                  {{ entry.value | currency:currency }} · {{ entry.type | titlecase }}
                </span>
                <span class="detail" data-sensitive-data>Category · {{ category(entry) }}</span>
                <span class="detail" data-sensitive-data>Budget · {{ budget(entry) }}</span>
              </mat-radio-button>
            }
            @if (conflict.combinedAmount !== undefined) {
              <mat-radio-button value="sum">
                <strong>Sum both amounts</strong>
                <span class="detail" data-sensitive-data>
                  {{ conflict.combinedAmount | currency:currency }}
                </span>
                <span class="detail">Keeps the month’s category and budget.</span>
              </mat-radio-button>
            }
          </mat-radio-group>
        </section>
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button mat-dialog-close>Cancel</button>
      <button mat-flat-button (click)="apply()">Apply monthly recurring</button>
    </mat-dialog-actions>
  `,
  styles: `
    p { margin: 0 0 1rem; }
    section { padding-block: .875rem; border-top: 1px solid var(--mat-sys-outline-variant); }
    h3 { margin: 0 0 .25rem; font-size: 1rem; overflow-wrap: anywhere; }
    mat-radio-group { display: grid; gap: .375rem; }
    .detail { display: block; color: var(--mat-sys-on-surface-variant); overflow-wrap: anywhere; }
  `,
})
export class RecurringEntryConflictDialogComponent {
  protected readonly data = inject<RecurringEntryConflictDialogData>(MAT_DIALOG_DATA);
  protected readonly choices = signal(new Map<string, RecurringEntryChoice>());
  protected readonly currency = inject(CurrencyService).getSelectedCurrency();
  private readonly categories = inject(CategoryService);
  private readonly dialog = inject(MatDialogRef<RecurringEntryConflictDialogComponent, ReadonlyMap<string, RecurringEntryChoice>>);

  protected category(entry: UserDefinedLink): string {
    return entry.source ? this.categories.label(entry.source) : 'None';
  }

  protected budget(entry: UserDefinedLink): string {
    return this.data.budgets.find(budget => budget.id === entry.envelopeId)?.name ?? 'None';
  }

  protected choose(id: string, choice: RecurringEntryChoice): void {
    this.choices.update(choices => new Map(choices).set(id, choice));
  }

  protected apply(): void {
    this.dialog.close(this.choices());
  }
}
