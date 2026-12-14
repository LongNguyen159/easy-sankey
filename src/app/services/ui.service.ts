import { Component, inject, Injectable, Injector } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { MAT_SNACK_BAR_DATA, MatSnackBar, MatSnackBarModule, MatSnackBarRef } from '@angular/material/snack-bar';
import { MatButtonModule } from '@angular/material/button';
import { ConfirmDialogComponent, ConfirmDialogData } from '../components/dialogs/confirm-dialog/confirm-dialog.component';

import { CategoryService } from './category.service';
import { CurrencyService } from './currency.service';
import type { BudgetEnvelope, UserDefinedLink } from '../components/models';

@Component({
  imports: [MatSnackBarModule, MatButtonModule],
  template: `
    <span matSnackBarLabel>{{ message }}</span>
    <div matSnackBarActions>
      <button mat-button matSnackBarAction type="button" (click)="ref.dismiss()">Dismiss</button>
      <button matButton="filled" matSnackBarAction type="button" (click)="ref.dismissWithAction()">Undo</button>
    </div>
  `,
  styles: `
    :host {
      display: flex;
      align-items: center;
      justify-content: space-between;
    }

    [matSnackBarLabel] {
      min-width: 0;
    }

    [matSnackBarActions] {
      display: flex;
      flex: none;
      align-items: center;
      justify-content: flex-end;
      gap: 0.5rem;
      margin: 0;
      padding: 0.5rem 0.75rem;
    }
  `,
})
class UndoSnackBarComponent {
  protected readonly message = inject<string>(MAT_SNACK_BAR_DATA);
  protected readonly ref = inject(MatSnackBarRef<UndoSnackBarComponent>);
}

@Injectable({
  providedIn: 'root'
})

/** Service that handles showing UI components like snackbar, confirm dialog, etc. to notify or prompt user. */
export class UiService {

  private _snackBar = inject(MatSnackBar);
  private _dialog = inject(MatDialog)
  constructor() { }


  showSnackBar(message: string, action: string = 'Dismiss', duration: number = 3000) {
    this._snackBar.open(message, action, {
      duration: duration
    });
  }


  showUndoSnackBar(message: string, undo: () => Promise<void>): void {
    this._snackBar.openFromComponent(UndoSnackBarComponent, {
      data: message,
      announcementMessage: message,
      duration: 20_000,
    }).onAction().subscribe(() => void undo());
  }

  /** Open confirm dialog with given data.
   * @param dialogData Data to be displayed in the dialog
   * @returns Observable<boolean> that emits true if confirmed, false if canceled.
   */
  openConfirmDialog(dialogData: ConfirmDialogData, width: string = '50dvw', height: string = '14rem') {
    const dialogRef = this._dialog.open(ConfirmDialogComponent, {
      width: width,
      height: height,
      maxWidth: dialogData.updates ? 'calc(100dvw - 2rem)' : undefined,
      maxHeight: '80dvh',
      data: dialogData
    });


    return dialogRef.afterClosed();
  }

  private readonly injector = inject(Injector);

  confirmMonthlyRecurring(
    month: Date,
    updating: boolean,
    next: readonly UserDefinedLink[],
    previous: readonly UserDefinedLink[] = [],
    budgets: readonly BudgetEnvelope[] = [],
  ) {
    const categories = this.injector.get(CategoryService);
    const currency = new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: this.injector.get(CurrencyService).getSelectedCurrency(),
    });
    const describe = (entry?: UserDefinedLink) => ({
      Amount: entry && currency.format(entry.value),
      Type: entry?.type,
      Category: entry && (entry.source ? categories.label(entry.source) : 'None'),
      Budget: entry && (budgets.find(budget => budget.id === entry.envelopeId)?.name ?? 'None'),
    });
    type ComparisonRow = NonNullable<ConfirmDialogData['updates']>['groups'][number]['rows'][number];
    const makeRow = (current: UserDefinedLink | undefined, updated: UserDefinedLink | undefined): ComparisonRow => {
      const fieldsBefore = describe(current);
      const fieldsAfter = describe(updated);
      const fields = (Object.keys(fieldsBefore) as (keyof typeof fieldsBefore)[]).map(label => ({
        label,
        local: fieldsBefore[label],
        drive: fieldsAfter[label],
      }));
      return {
        key: current ? current.id : `add-${updated!.id}`,
        name: (current ?? updated)!.target,
        local: !!current,
        drive: !!updated,
        difference: !current ? { kind: 'added', side: 'drive' }
          : !updated ? { kind: 'deleted', side: 'drive' } : undefined,
        fields,
      };
    };
    const remaining = [...previous];
    const rows: ComparisonRow[] = [];
    let added = 0;
    let changed = 0;
    for (const entry of next) {
      const index = remaining.findIndex(current => current.target === entry.target);
      const current = index < 0 ? undefined : remaining.splice(index, 1)[0];
      if (!current) {
        added++;
        rows.push(makeRow(undefined, entry));
      } else if (current.value !== entry.value || current.type !== entry.type
          || (current.source || '') !== (entry.source || '')
          || (current.envelopeId || null) !== (entry.envelopeId || null)) {
        changed++;
        rows.push(makeRow(current, entry));
      }
    }
    for (const entry of remaining) {
      rows.push(makeRow(entry, undefined));
    }
    const countLabel = (count: number, label: string) => `${count} ${label}${count === 1 ? '' : 's'}`;
    const summary = [
      countLabel(added, 'addition'),
      countLabel(changed, 'update'),
      countLabel(remaining.length, 'deletion'),
    ].join(', ');
    const monthLabel = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' }).format(month);
    return this.openConfirmDialog({
      title: updating ? 'Update monthly recurring?' : 'Apply monthly recurring?',
      message: `Apply these changes to ${monthLabel}?<br><br>${summary}.`,
      updates: { showYear: false, groups: [{ name: 'Recurring entries', rows }] },
      cancelLabel: 'Cancel',
      confirmLabel: updating ? 'Update' : 'Apply',
    }, '40rem', 'auto');
  }

  scrollToTop() {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  scrollToBottom() {
    window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' });
  }


  scrollUpBy70vh() {
    const scrollAmount = Math.min(window.innerHeight * 0.80, 800);
    window.scrollBy({ top: -scrollAmount, behavior: 'smooth' });
  }

  scrollDownBy70vh() {
    const scrollAmount = Math.min(window.innerHeight * 0.80, 800);
    window.scrollBy({ top: scrollAmount, behavior: 'smooth' });
  }
}
