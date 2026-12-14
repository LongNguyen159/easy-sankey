import { DestroyRef, inject, Injectable, signal } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { MobileEntrySheetComponent, type MobileEntrySheetData, type RecurringEntrySheetOptions } from '../components/dialogs/mobile-entry-sheet/mobile-entry-sheet.component';
import { Router } from '@angular/router';
import { RoutePath, type UserDefinedLink } from '../components/models';
import { formatDateToYYYYMM } from '../utils/utils';
import { DataService } from './data.service';
import { UiService } from './ui.service';

const entryPanelClass = 'app-mobile-entry-panel';

@Injectable({ providedIn: 'root' })
export class MobileEntryService {
  private readonly destroyRef = inject(DestroyRef);
  private readonly data = inject(DataService);
  private readonly dialog = inject(MatDialog);
  private readonly ui = inject(UiService);
  private readonly router = inject(Router);
  readonly listReveal = signal<{ month: string; id: string } | null>(null);
  private opening = false;
  private readonly dialogId = 'mobile-entry';

  add(): void {
    this.open({ month: formatDateToYYYYMM(this.data.selectedActiveDate) });
  }

  async edit(month: string, id: string): Promise<void> {
    if (this.opening || this.dialog.getDialogById(this.dialogId)) return;
    this.opening = true;
    try {
      if (!await this.data.flushEdits() || this.destroyRef.destroyed) return;
      const entry = await this.data.readEntry(month, id);
      if (this.destroyRef.destroyed) return;
      if (entry) {
        if (!this.data.monthlyData[month]) await this.data.loadSingleMonth(month);
        if (!this.destroyRef.destroyed) this.open({ month, entry });
      }
      else this.ui.showSnackBar('Entry no longer available');
    } catch {
      if (!this.destroyRef.destroyed) this.ui.showSnackBar('Could not open the entry');
    } finally {
      this.opening = false;
    }
  }

  openRecurring(recurring: RecurringEntrySheetOptions, entry?: UserDefinedLink): void {
    this.open({ recurring, entry, month: formatDateToYYYYMM(this.data.selectedActiveDate) });
  }

  private async revealInList(month: string, id: string): Promise<void> {
    try {
      if (month !== formatDateToYYYYMM(this.data.selectedActiveDate)) await this.data.selectMonth(month);
      if (this.router.url !== RoutePath.MainPage && !await this.router.navigateByUrl(RoutePath.MainPage)) return;
      if (!this.destroyRef.destroyed) this.listReveal.set({ month, id });
    } catch {
      if (!this.destroyRef.destroyed) this.ui.showSnackBar('Could not reveal the entry');
    }
  }

  private open(data: MobileEntrySheetData): void {
    if (this.dialog.getDialogById(this.dialogId)) return;
    const ref = this.dialog.open<MobileEntrySheetComponent, MobileEntrySheetData, string>(MobileEntrySheetComponent, {
      id: this.dialogId,
      data,
      width: '32rem',
      maxWidth: '100dvw',
      maxHeight: 'none',
      position: { bottom: '0px' },
      panelClass: [entryPanelClass, 'app-touch-sheet', ...(data.entry ? ['app-sheet-slide-in'] : [])],
      autoFocus: data.entry ? 'dialog' : '[data-mobile-amount]',
      ariaLabel: (data.entry ? 'Edit' : 'New') + (data.recurring ? ' recurring entry' : ' entry'),
      disableClose: true,
      closeOnNavigation: false,
      enterAnimationDuration: 0,
      exitAnimationDuration: 140,
    });
    if (data.entry && !data.recurring) {
      const { month, entry } = data;
      ref.afterClosed().subscribe(result => {
        if (result === 'reveal-in-list') void this.revealInList(month, entry.id);
      });
    }
    if (!data.entry) {
      // Render and focus during the original tap so mobile Safari can open the keypad.
      ref.componentRef?.changeDetectorRef.detectChanges();
      ref.componentInstance.focusAmount();
    }
  }
}
