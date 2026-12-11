import { inject, Injectable } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { MobileEntrySheetComponent, MobileEntrySheetData } from '../components/dialogs/mobile-entry-sheet/mobile-entry-sheet.component';
import { formatDateToYYYYMM } from '../utils/utils';
import { DataService } from './data.service';
import { MobileViewportService } from './mobile-viewport.service';
import { UiService } from './ui.service';

const entryPanelClass = 'app-mobile-entry-panel';

@Injectable({ providedIn: 'root' })
export class MobileEntryService {
  private readonly data = inject(DataService);
  private readonly dialog = inject(MatDialog);
  private readonly viewport = inject(MobileViewportService);
  private readonly ui = inject(UiService);
  private opening = false;
  private readonly dialogId = 'mobile-entry';

  add(): void {
    this.open({ month: formatDateToYYYYMM(new Date()) });
  }

  async edit(month: string, id: string): Promise<void> {
    if (this.opening || this.dialog.getDialogById(this.dialogId)) return;
    this.opening = true;
    try {
      if (!await this.data.flushEdits()) return;
      const entry = await this.data.readEntry(month, id);
      if (entry) this.open({ month, entry });
      else this.ui.showSnackBar('Entry no longer available');
    } catch {
      this.ui.showSnackBar('Could not open the entry');
    } finally {
      this.opening = false;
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
      position: { bottom: 'var(--entry-viewport-bottom, 0px)' },
      panelClass: entryPanelClass,
      autoFocus: data.entry ? 'dialog' : '[data-mobile-amount]',
      ariaLabel: data.entry ? 'Edit entry' : 'New entry',
      disableClose: true,
      closeOnNavigation: false,
      enterAnimationDuration: 0,
      exitAnimationDuration: 200,
    });
    const host: HTMLElement | undefined = ref.componentRef?.location.nativeElement;
    const panel = host?.closest<HTMLElement>(`.${entryPanelClass}`);
    if (panel) {
      const stopWatchingViewport = this.viewport.watch((height, bottom) => {
        panel.style.setProperty('--entry-viewport-height', height);
        panel.style.setProperty('--entry-viewport-bottom', `${bottom}px`);
      });
      ref.afterClosed().subscribe(stopWatchingViewport);
    }
    if (!data.entry) {
      // Render and focus during the original tap so mobile Safari can open the keypad.
      ref.componentRef?.changeDetectorRef.detectChanges();
      ref.componentInstance.focusAmount();
      ref.afterClosed().subscribe(month => {
        if (month) void this.data.selectMonth(month).catch(() => this.ui.showSnackBar('Entry saved. Could not open its month.'));
      });
    }
  }
}
