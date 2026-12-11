import type { TemplateRef } from '@angular/core';
import type { MainPageDialogData } from '../components/dialogs/main-page-dialog/main-page-dialog.component';
import { inject, Injectable } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { DidYouKnowDialogComponent } from '../components/dialogs/did-you-know-dialog/did-you-know-dialog.component';
import { SettingsDialogComponent } from '../components/dialogs/settings-dialog/settings-dialog.component';
import { InputListDialogComponent, type InputListDialogData, type InputListDialogResult } from '../components/dialogs/input-list-dialog/input-list-dialog.component';
import { InsightsDialogComponent } from '../components/dialogs/insights-dialog/insights-dialog.component';
import { TrackerDialogComponent } from '../components/dialogs/tracker-dialog/tracker-dialog.component';
import { TrackerSelectorDialogComponent } from '../components/dialogs/tracker-selector-dialog/tracker-selector-dialog.component';

export const largeDialogMaxHeight = 'min(90dvh, calc(100dvh - 2 * var(--app-dialog-vertical-inset, 0px)))';

@Injectable({
  providedIn: 'root'
})
export class DialogsService {
  readonly dialog = inject(MatDialog)
  constructor() { }



  openDidYouKnowDialog() {
    this.dialog.open(DidYouKnowDialogComponent);
  }

  openSettingsDialog(section?: 'drive', navigation?: TemplateRef<unknown>) {
    if (this.dialog.getDialogById('settings')) return;
    this.dialog.open(SettingsDialogComponent, {
        id: 'settings',
        width: '45rem',
        maxWidth: '98dvw',
        maxHeight: largeDialogMaxHeight,
        data: { section, navigation },
        ...(section === 'drive' ? { autoFocus: '#settings-drive' } : {}),
    })
  }


  openTrackerSelectorDialog() {
    const dialogRef = this.dialog.open(TrackerSelectorDialogComponent, {
      width: '75rem',
      height: '83dvh',
      maxHeight: largeDialogMaxHeight,
      maxWidth: '98dvw',
    })

    return dialogRef.afterClosed();
  }

  /** Open Tracker dialog, content are the current progress vs target year spending, defined by 
   * the smart budgeter.
   */
  openTrackerDialog() {
    this.dialog.open(TrackerDialogComponent, {
      width: '75rem',
      height: '83dvh',
      maxHeight: largeDialogMaxHeight,
      maxWidth: '98dvw',
    })
  }

  openInsightsDialog() {
    this.dialog.open(InsightsDialogComponent, {
      width: '55rem',
        maxWidth: '70dvw',
        height: '35rem',
        maxHeight: largeDialogMaxHeight,
    })
  }

  


  async openMainPageDialog(data: MainPageDialogData) {
    const { MainPageDialogComponent } = await import('../components/dialogs/main-page-dialog/main-page-dialog.component');
    this.dialog.open(MainPageDialogComponent, {
      data,
      width: '75rem',
      height: '90dvh',
      maxWidth: 'calc(100dvw - 32px)',
      maxHeight: largeDialogMaxHeight,
    });
  }

  openInputListDialog(entryId?: string, data?: InputListDialogData) {
      return this.dialog.open<InputListDialogComponent, InputListDialogData, InputListDialogResult>(InputListDialogComponent, {
          data: { ...data, initialEntryId: entryId },
          autoFocus: entryId ? false : 'first-tabbable',
          panelClass: 'app-entry-editor-panel',
          // exitAnimationDuration: 0,
          width: '75rem',
          height: '83dvh',
          maxHeight: largeDialogMaxHeight,
          maxWidth: '90dvw',
          disableClose: false
      });
  }
}
