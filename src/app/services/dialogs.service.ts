import type { MainPageDialogData } from '../components/dialogs/main-page-dialog/main-page-dialog.component';
import { inject, Injectable } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { DidYouKnowDialogComponent } from '../components/dialogs/did-you-know-dialog/did-you-know-dialog.component';
import { SettingsDialogComponent } from '../components/dialogs/settings-dialog/settings-dialog.component';
import { InputListDialogComponent } from '../components/dialogs/input-list-dialog/input-list-dialog.component';
import { InsertExpenseDialogComponent } from '../components/dialogs/insert-expense-dialog/insert-expense-dialog.component';
import { InsightsDialogComponent } from '../components/dialogs/insights-dialog/insights-dialog.component';
import { TrackerDialogComponent } from '../components/dialogs/tracker-dialog/tracker-dialog.component';
import { TrackerSelectorDialogComponent } from '../components/dialogs/tracker-selector-dialog/tracker-selector-dialog.component';

@Injectable({
  providedIn: 'root'
})
export class DialogsService {
  readonly dialog = inject(MatDialog)
  constructor() { }



  openDidYouKnowDialog() {
    this.dialog.open(DidYouKnowDialogComponent);
  }

  openSettingsDialog() {
    this.dialog.open(SettingsDialogComponent, {
        width: '45rem',
        maxWidth: '98vw',
        height: '35rem',
        maxHeight: '90vh',
    })
  }


  openInsertIntoDialog(entryToModify: {name: string, value: number} ) {
    this.dialog.open(InsertExpenseDialogComponent, {
        width: '40rem',
        maxWidth: '90vw',
        // minHeight: '23rem',
        // height: '27rem',
        // maxHeight: '90vh',
        data: entryToModify
    })
  }

  openTrackerSelectorDialog() {
    const dialogRef = this.dialog.open(TrackerSelectorDialogComponent, {
      width: '75rem',
      height: '83vh',
      maxHeight: '90vh',
      maxWidth: '98vw',
    })

    return dialogRef.afterClosed();
  }

  /** Open Tracker dialog, content are the current progress vs target year spending, defined by 
   * the smart budgeter.
   */
  openTrackerDialog() {
    this.dialog.open(TrackerDialogComponent, {
      width: '75rem',
      height: '83vh',
      maxHeight: '90vh',
      maxWidth: '98vw',
    })
  }

  openInsightsDialog() {
    this.dialog.open(InsightsDialogComponent, {
      width: '55rem',
        maxWidth: '70vw',
        height: '35rem',
        maxHeight: '90vh',
    })
  }

  


  async openMainPageDialog(data: MainPageDialogData) {
    const { MainPageDialogComponent } = await import('../components/dialogs/main-page-dialog/main-page-dialog.component');
    this.dialog.open(MainPageDialogComponent, {
      data,
      width: '95%',
      height: '95vh',
      maxWidth: '100vw',
      maxHeight: '95vh',
    });
  }

  openInputListDialog(entryId?: string) {
      const dialogRef = this.dialog.open(InputListDialogComponent, {
          width: '75rem',
          height: '83vh',
          maxHeight: '90vh',
          maxWidth: '90vw',
          disableClose: false
      });
      if (entryId) {
        dialogRef.afterOpened().subscribe(() => dialogRef.componentInstance.revealEntry(entryId));
      }
  }
}
