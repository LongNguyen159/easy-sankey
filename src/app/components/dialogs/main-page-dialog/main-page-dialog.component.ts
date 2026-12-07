import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { fromEvent, take } from 'rxjs';
import { Component, ChangeDetectionStrategy, DOCUMENT, inject, signal } from '@angular/core';
import { CurrencyPipe } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MainPageSingleMonthComponent } from "../../../pages/main-page-single-month/main-page-single-month.component";
import { SingleMonthData } from '../../models';
import { CategoryService } from '../../../services/category.service';
import { CurrencyService } from '../../../services/currency.service';

export interface MainPageDialogData {
  monthData: SingleMonthData;
  categoryId?: string;
  entryId?: string;
  focusUncategorized?: boolean;
}

@Component({
    selector: 'app-main-page-dialog',
    imports: [MatDialogModule, MatButtonModule, MatIconModule, MainPageSingleMonthComponent, CurrencyPipe],
    templateUrl: './main-page-dialog.component.html',
    changeDetection: ChangeDetectionStrategy.Eager,
    styleUrl: './main-page-dialog.component.scss'
})
export class MainPageDialogComponent {
  protected readonly categoryService = inject(CategoryService);
  protected readonly currencyService = inject(CurrencyService);

  public readonly dialogRef = inject(MatDialogRef<MainPageDialogComponent>);
  public readonly dialogData = inject<MainPageDialogData>(MAT_DIALOG_DATA);

  protected readonly highlightedEntryName = signal(this.dialogData.entryId
    ? this.dialogData.monthData.rawInput.find(entry => entry.id === this.dialogData.entryId)?.target
    : undefined);

  constructor() {
    if (this.highlightedEntryName()) {
      fromEvent(inject(DOCUMENT), 'click', { capture: true }).pipe(
        take(1),
        takeUntilDestroyed(),
      ).subscribe(() => this.highlightedEntryName.set(undefined));
    }
  }

  protected readonly uncategorizedRoots = this.dialogData.focusUncategorized
    ? this.dialogData.monthData.treeMapData.slice(0, -1).filter(node => !this.categoryService.get(node.name))
    : [];
  protected readonly highlightedExpenseNames = this.uncategorizedRoots.map(node => node.name);
  protected readonly uncategorizedSpending = this.uncategorizedRoots.reduce((total, node) => total + node.value, 0);

  protected get categorySpending(): number {
    return this.dialogData.monthData.pieData.find(item => item.name === this.dialogData.categoryId)?.value ?? 0;
  }
}
