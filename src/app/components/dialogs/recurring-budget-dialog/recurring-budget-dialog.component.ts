import { DatePipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { v4 as uuid } from 'uuid';
import type { BudgetEnvelope } from '../../models';
import { SimpleMonthPickerComponent } from '../../simple-month-picker/simple-month-picker.component';
import { DataService } from '../../../services/data.service';
import { changeRecurringLimit, recurringLimit } from '../../../utils/budget-limits';
import { formatDateToYYYYMM, formatYYYYMMtoDate } from '../../../utils/utils';

@Component({
  selector: 'app-recurring-budget-dialog',
  imports: [DatePipe, ReactiveFormsModule, MatDialogModule, MatButtonModule, MatFormFieldModule, MatInputModule, SimpleMonthPickerComponent],
  template: `
    <h2 mat-dialog-title>{{ budget ? 'Edit recurring budget' : 'Add recurring budget' }}</h2>
    <form [formGroup]="form" (ngSubmit)="save()">
      <mat-dialog-content class="editor">
        <div class="budget-fields">
          <mat-form-field appearance="outline" subscriptSizing="dynamic">
            <mat-label>Name</mat-label>
            <input matInput formControlName="name" maxlength="100" cdkFocusInitial>
          </mat-form-field>
          <mat-form-field appearance="outline" subscriptSizing="dynamic">
            <mat-label>Monthly limit</mat-label>
            <input matInput data-sensitive-data formControlName="amount" type="number" min="0.01" step="0.01">
          </mat-form-field>
        </div>
        @if (budget) {
          <div class="start-month">
            <span>Apply new value from</span>
            <app-simple-month-picker label="Starts in" [dateValue]="form.controls.month.value"
              [minMonth]="firstMonth" (selectedMonth)="selectMonth($event)" />
          </div>
          @if (nextChange; as next) {
            <p class="hint">The next scheduled limit starts in <span data-sensitive-data>{{ next | date:'MMM yyyy' }}</span>.</p>
          }
        }
        @if (error()) { <p class="error" role="alert" data-sensitive-data>{{ error() }}</p> }
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" mat-dialog-close [disabled]="saving()">Cancel</button>
        <button mat-flat-button type="submit" [disabled]="form.invalid || !hasChanges || saving()">
          {{ saving() ? 'Saving…' : budget ? 'Save changes' : 'Add budget' }}
        </button>
      </mat-dialog-actions>
    </form>
  `,
  styles: `
    .editor { display:grid; gap:1rem; }
    .budget-fields { display:flex; flex-wrap:wrap; gap:.75rem; }
    .budget-fields mat-form-field { min-width:8rem; flex:1 1 0; }
    .start-month { display:flex; justify-content:space-start; align-items:center; flex-wrap:wrap; gap: 5px; }
    .hint, .error { margin:0; font-size:.875rem; color:var(--mat-sys-on-surface-variant); }
    .error { color:var(--mat-sys-error); }
  `,
})
export class RecurringBudgetDialogComponent {
  protected readonly budget = inject<BudgetEnvelope | null>(MAT_DIALOG_DATA);
  private readonly service = inject(DataService);
  private readonly ref = inject(MatDialogRef<RecurringBudgetDialogComponent, boolean>);
  private readonly base = this.service.globalEnvelopes();
  private readonly currentMonth = formatDateToYYYYMM(new Date());
  protected readonly firstMonth = this.budget?.startsIn && this.budget.startsIn > this.currentMonth
    ? this.budget.startsIn : this.currentMonth;
  protected readonly saving = signal(false);
  protected readonly error = signal('');
  protected readonly form = inject(FormBuilder).nonNullable.group({
    name: [this.budget?.name ?? '', [Validators.required, Validators.pattern(/\S/)]],
    amount: [this.budget ? recurringLimit(this.budget, this.firstMonth) : 500, [Validators.required, Validators.min(0.01)]],
    month: this.firstMonth,
  });

  protected get hasChanges(): boolean {
    const {name, amount, month} = this.form.getRawValue();
    return !this.budget || this.budget.name !== name.trim() || recurringLimit(this.budget, month) !== amount;
  }

  protected get nextChange(): Date | undefined {
    const month = this.form.controls.month.value;
    const next = Object.keys(this.budget?.limitChanges ?? {}).filter(start => start > month).sort()[0];
    return next ? formatYYYYMMtoDate(next) : undefined;
  }

  protected selectMonth(month: string): void {
    if (this.saving()) return;
    this.form.controls.month.setValue(month);
    if (this.budget && !this.form.controls.amount.dirty) {
      this.form.controls.amount.setValue(recurringLimit(this.budget, month));
    }
  }

  protected async save(): Promise<void> {
    if (this.form.invalid || !this.hasChanges || this.saving()) return;
    const {name: rawName, amount, month} = this.form.getRawValue();
    const name = rawName.trim();
    if (this.base.some(item => item.id !== this.budget?.id && item.name.toLowerCase() === name.toLowerCase())) {
      this.error.set('Choose a different name for each budget.');
      return;
    }
    if (month < formatDateToYYYYMM(new Date())) {
      this.error.set('Choose the current month or a future month.');
      return;
    }
    const original = this.budget;
    const changedBudget = original && amount !== recurringLimit(original, month)
      ? changeRecurringLimit(original, month, amount) : original;
    const items = changedBudget
      ? this.base.map(item => item.id === changedBudget.id ? {...changedBudget, name} : item)
      : [...this.base, {id:uuid(), name, budget:amount, isGlobal:true, startsIn:month}];

    this.saving.set(true);
    this.error.set('');
    this.ref.disableClose = true;
    try {
      await this.service.saveGlobalEnvelopes(items, this.base);
      this.ref.close(true);
    } catch {
      this.error.set('Could not save the budget. Your changes are still here.');
    } finally {
      this.ref.disableClose = false;
      this.saving.set(false);
    }
  }
}
