import { CompactDialogCloseDirective } from '../shared/compact-dialog-close.directive';
import { filter, firstValueFrom, map, merge, skip } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Component, ChangeDetectionStrategy, computed, DestroyRef, inject, signal } from '@angular/core';
import { CurrencyPipe, formatDate } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef, MatDialogState } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MainPageSingleMonthComponent } from "../../../pages/main-page-single-month/main-page-single-month.component";
import { SingleMonthData } from '../../models';
import { CategoryService } from '../../../services/category.service';
import { CurrencyService } from '../../../services/currency.service';
import { DataService } from '../../../services/data.service';
import { DialogsService } from '../../../services/dialogs.service';
import { MobileEntryService } from '../../../services/mobile-entry.service';
import { MobileLayoutService } from '../../../services/mobile-layout.service';
import { MobileSheetService } from '../../../services/mobile-sheet.service';
import { MobileEntryListSheetComponent } from '../mobile-entry-list-sheet/mobile-entry-list-sheet.component';
import { UiService } from '../../../services/ui.service';

export interface MainPageDialogData {
  monthData: SingleMonthData;
  categoryId?: string;
  entryId?: string;
  focusUncategorized?: boolean;
}

@Component({
    selector: 'app-main-page-dialog',
    imports: [CompactDialogCloseDirective, MatDialogModule, MatButtonModule, MatIconModule, MainPageSingleMonthComponent, CurrencyPipe],
    templateUrl: './main-page-dialog.component.html',
    changeDetection: ChangeDetectionStrategy.Eager,
    styleUrl: './main-page-dialog.component.scss'
})
export class MainPageDialogComponent {
  protected readonly categoryService = inject(CategoryService);
  protected readonly currencyService = inject(CurrencyService);
  protected readonly mobileEntries = inject(MobileEntryService);
  protected readonly compact = inject(MobileLayoutService).active;
  private readonly sheets = inject(MobileSheetService);
  private entryListSheet?: MatDialogRef<MobileEntryListSheetComponent>;
  private readonly dataService = inject(DataService);
  private readonly dialogsService = inject(DialogsService);
  private readonly uiService = inject(UiService);
  protected readonly openingEditor = signal(false);

  public readonly dialogRef = inject(MatDialogRef<MainPageDialogComponent>);
  public readonly dialogData = inject<MainPageDialogData>(MAT_DIALOG_DATA);

  protected readonly monthData = signal(this.dialogData.monthData);
  private readonly selectedEntryId = signal(this.dialogData.entryId);
  protected readonly highlightedEntryName = computed(() => {
    const id = this.selectedEntryId();
    return id ? this.monthData().rawInput.find(entry => entry.id === id)?.target : undefined;
  });
  protected readonly highlightActive = signal(!this.compact());
  protected readonly uncategorizedRoots = computed(() => this.dialogData.focusUncategorized
    ? this.monthData().treeMapData.slice(0, -1).filter(node => !this.categoryService.get(node.name))
    : []);
  protected readonly highlightedExpenseNames = computed(() => this.uncategorizedRoots().map(node => node.name));
  protected readonly uncategorizedSpending = computed(() => this.uncategorizedRoots().reduce((total, node) => total + node.value, 0));

  constructor() {
    const destroy = inject(DestroyRef);
    destroy.onDestroy(this.dataService.allowDriveRefreshInDialog(this.dialogRef.id));
    destroy.onDestroy(() => this.entryListSheet?.close());
    const month = this.dialogData.monthData.month;
    merge(
      this.dataService.getSingleMonthData().pipe(skip(1), filter(data => data.month === month)),
      this.dataService.getAllMonthsData().pipe(skip(1), map(months => months[month])),
    ).pipe(
      filter((data): data is SingleMonthData => data !== undefined),
      takeUntilDestroyed(),
    ).subscribe(data => this.monthData.set(data));
  }

  protected restoreCategoryHighlight(): void {
    const { categoryId, focusUncategorized } = this.dialogData;
    const { month, sankeyData } = this.monthData();
    const hasEntries = categoryId
      ? sankeyData.nodes.some(node => (node.categoryId ?? node.name) === categoryId)
      : focusUncategorized && this.highlightedExpenseNames().length > 0;
    if (!hasEntries) {
      const monthLabel = formatDate(`${month}-01`, 'MMMM yyyy', 'en');
      const message = categoryId
        ? `No entries for ${this.categoryService.label(categoryId)} in ${monthLabel}.`
        : `No uncategorised entries in ${monthLabel}.`;
      this.uiService.showSnackBar(message);
      return;
    }

    this.selectedEntryId.set(undefined);
    this.highlightActive.set(true);
  }

  protected async editEntries(entryId?: string): Promise<void> {
    const { month } = this.monthData();
    if (this.openingEditor()) return;
    if (entryId && this.compact()) {
      await this.mobileEntries.edit(month, entryId);
      return;
    }

    this.openingEditor.set(true);
    try {
      if (this.compact()) {
        this.entryListSheet = this.sheets.open(MobileEntryListSheetComponent, { data: this.monthData });
        await firstValueFrom(this.entryListSheet.afterClosed());
        return;
      }

      if (!await this.dataService.flushEdits() || this.dialogRef.getState() !== MatDialogState.OPEN) return;
      await this.dataService.selectMonth(month);
      if (this.dialogRef.getState() !== MatDialogState.OPEN) return;

      const editor = this.dialogsService.openInputListDialog(entryId, { revealInParentChart: true });
      const result = await firstValueFrom(editor.afterClosed());
      if (result && result !== true && this.dialogRef.getState() === MatDialogState.OPEN) {
        this.selectedEntryId.set(result.revealEntryId);
        this.highlightActive.set(true);
      }
    } catch {
      this.uiService.showSnackBar('Could not open the entry');
    } finally {
      this.entryListSheet = undefined;
      this.openingEditor.set(false);
    }
  }

  protected get categorySpending(): number {
    return this.monthData().pieData.find(item => item.name === this.dialogData.categoryId)?.value ?? 0;
  }
}
