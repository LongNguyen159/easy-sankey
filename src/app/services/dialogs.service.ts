import type { MainPageDialogData } from '../components/dialogs/main-page-dialog/main-page-dialog.component';
import { inject, Injectable } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { EnvelopeDialogComponent, type EnvelopeDialogData } from '../components/dialogs/envelope-dialog/envelope-dialog.component';
import { MobileSheetService } from './mobile-sheet.service';
import { DidYouKnowDialogComponent } from '../components/dialogs/did-you-know-dialog/did-you-know-dialog.component';
import { SettingsDialogComponent } from '../components/dialogs/settings-dialog/settings-dialog.component';
import { InputListDialogComponent, type InputListDialogData, type InputListDialogResult } from '../components/dialogs/input-list-dialog/input-list-dialog.component';
import { InsightsDialogComponent } from '../components/dialogs/insights-dialog/insights-dialog.component';
import { TrackerDialogComponent } from '../components/dialogs/tracker-dialog/tracker-dialog.component';
import { TrackerSelectorDialogComponent } from '../components/dialogs/tracker-selector-dialog/tracker-selector-dialog.component';

export const largeDialogMaxHeight = 'min(var(--app-dialog-height-limit, 90dvh), var(--app-floating-dialog-max-height, calc(100dvh - 2 * max(var(--app-dialog-vertical-inset, 0px), var(--app-compact-dialog-inset, 0px)))))';

@Injectable({
  providedIn: 'root'
})
export class DialogsService {
  readonly dialog = inject(MatDialog)
  private readonly sheets = inject(MobileSheetService);
  constructor() { }



  openDidYouKnowDialog() {
    this.dialog.open(DidYouKnowDialogComponent);
  }

  openSettingsDialog(section?: 'drive') {
    if (this.dialog.getDialogById('settings')) return;
    this.dialog.open(SettingsDialogComponent, {
        id: 'settings',
        width: '45rem',
        maxWidth: '98dvw',
        maxHeight: largeDialogMaxHeight,
        data: { section },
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

  openBudgets(month: Pick<EnvelopeDialogData, 'month' | 'envelopes'>, compact: boolean, createEnvelope?: true) {
    const data: EnvelopeDialogData = { month: month.month, envelopes: month.envelopes, compact, createEnvelope };
    if (compact) return this.sheets.open(EnvelopeDialogComponent, { data });
    return this.dialog.open(EnvelopeDialogComponent, { data, width: '44rem', maxWidth: '95dvw' });
  }

  openInputListDialog(entryId?: string, data?: InputListDialogData) {
      return this.dialog.open<InputListDialogComponent, InputListDialogData, InputListDialogResult>(InputListDialogComponent, {
          data: { ...data, initialEntryId: entryId },
          autoFocus: entryId ? false : 'first-tabbable',
          panelClass: ['app-entry-editor-panel', 'app-opaque-dialog'],
          // exitAnimationDuration: 0,
          width: '75rem',
          height: '83dvh',
          maxHeight: largeDialogMaxHeight,
          maxWidth: '90dvw',
          disableClose: false
      });
  }
}
