import { filter, firstValueFrom, fromEvent, skip, take } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Component, ChangeDetectionStrategy, computed, DOCUMENT, ElementRef, inject, signal, viewChild } from '@angular/core';
import { CurrencyPipe } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef, MatDialogState } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MainPageSingleMonthComponent } from "../../../pages/main-page-single-month/main-page-single-month.component";
import { SingleMonthData } from '../../models';
import { CategoryService } from '../../../services/category.service';
import { CurrencyService } from '../../../services/currency.service';
import { DataService } from '../../../services/data.service';
import { DialogsService } from '../../../services/dialogs.service';
import { UiService } from '../../../services/ui.service';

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
  private readonly dataService = inject(DataService);
  private readonly dialogsService = inject(DialogsService);
  private readonly uiService = inject(UiService);
  protected readonly openingEditor = signal(false);

  public readonly dialogRef = inject(MatDialogRef<MainPageDialogComponent>);
  public readonly dialogData = inject<MainPageDialogData>(MAT_DIALOG_DATA);

  private readonly editEntryButton = viewChild<ElementRef<HTMLButtonElement>>('editEntryButton');
  protected readonly monthData = signal(this.dialogData.monthData);
  protected readonly highlightedEntryName = computed(() => this.dialogData.entryId
    ? this.monthData().rawInput.find(entry => entry.id === this.dialogData.entryId)?.target
    : undefined);
  protected readonly highlightActive = signal(true);
  protected readonly uncategorizedRoots = computed(() => this.dialogData.focusUncategorized
    ? this.monthData().treeMapData.slice(0, -1).filter(node => !this.categoryService.get(node.name))
    : []);
  protected readonly highlightedExpenseNames = computed(() => this.uncategorizedRoots().map(node => node.name));
  protected readonly uncategorizedSpending = computed(() => this.uncategorizedRoots().reduce((total, node) => total + node.value, 0));

  constructor() {
    this.dataService.getSingleMonthData().pipe(
      skip(1),
      filter(data => data.month === this.dialogData.monthData.month),
      takeUntilDestroyed(),
    ).subscribe(data => this.monthData.set(data));


    if (this.highlightedEntryName() || this.dialogData.categoryId || this.highlightedExpenseNames().length) {
      fromEvent<MouseEvent>(inject(DOCUMENT), 'click', { capture: true }).pipe(
        filter(event => {
          const editButton = this.editEntryButton()?.nativeElement;
          return !this.openingEditor() && (!editButton || !event.composedPath().includes(editButton));
        }),
        take(1),
        takeUntilDestroyed(),
      ).subscribe(() => this.highlightActive.set(false));
    }
  }

  protected async editEntry(entryId = this.dialogData.entryId): Promise<void> {
    const { monthData } = this.dialogData;
    if (!entryId || this.openingEditor()) return;

    this.openingEditor.set(true);
    try {
      if (!await this.dataService.flushEdits() || this.dialogRef.getState() !== MatDialogState.OPEN) return;
      await this.dataService.selectMonth(monthData.month);
      if (this.dialogRef.getState() !== MatDialogState.OPEN) return;

      const editor = this.dialogsService.openInputListDialog(entryId);
      await firstValueFrom(editor.afterClosed());
    } catch {
      this.uiService.showSnackBar('Could not open the entry');
    } finally {
      this.openingEditor.set(false);
    }
  }

  protected get categorySpending(): number {
    return this.monthData().pieData.find(item => item.name === this.dialogData.categoryId)?.value ?? 0;
  }
}
