import { CompactDialogCloseDirective } from '../shared/compact-dialog-close.directive';
import { webRuntime } from '../../../data/web-runtime';
import { GlassSwitchBarDirective } from '../../../base-components/glass-switch-bar.directive';
import {DATABASE_CLIENT} from '../../../data/database';
import { SessionStore } from '../../../services/session.service';
import { Component, computed, DestroyRef, ElementRef, inject, OnInit, signal, viewChild, ChangeDetectionStrategy } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatSelectModule } from '@angular/material/select';
import { CommonModule } from '@angular/common';
import { ColorService, Theme } from '../../../services/color.service';
import { MatMenuModule } from '@angular/material/menu';
import { MatIconModule } from '@angular/material/icon';
import { Router, RouterModule } from '@angular/router';
import { SyncStatusService } from '../../../services/sync-status.service';
import { UiService } from '../../../services/ui.service';
import { ConfirmDialogData } from '../confirm-dialog/confirm-dialog.component';
import { RestartDialogComponent } from '../restart-dialog/restart-dialog.component';
import { CurrencyService } from '../../../services/currency.service';
import { RoutePath } from '../../models';
import { firstValueFrom } from 'rxjs';
import type { DriveStatus } from '../../../../../features/drive-sync/status';
import { DriveAttentionDialogComponent } from '../drive-attention-dialog/drive-attention-dialog.component';
import { readBackup } from '../../../utils/data-transfer';


@Component({
    selector: 'app-settings-dialog',
    imports: [CompactDialogCloseDirective, MatButtonModule, MatDialogModule, MatButtonToggleModule, GlassSwitchBarDirective, MatSelectModule,
        CommonModule, MatIconModule, MatMenuModule,
        RouterModule
    ],
    templateUrl: './settings-dialog.component.html',
    styleUrl: './settings-dialog.component.scss',
    changeDetection: ChangeDetectionStrategy.Eager
})
export class SettingsDialogComponent implements OnInit{
  private readonly database = inject(DATABASE_CLIENT);
  private readonly sessionStore = inject(SessionStore);
  colorService = inject(ColorService)
  currencyService = inject(CurrencyService)
  readonly router = inject(Router)
  dialogRef = inject(MatDialogRef);
  readonly dialog = inject(MatDialog)
  readonly selectedTheme = computed(() => {
    if (!this.colorService.isManualThemeSet()) return Theme.System;
    return this.colorService.isDarkMode() ? Theme.Dark : Theme.Light;
  });
  readonly themeOptions = [
    { value: Theme.Light, label: 'Light', icon: 'light_mode' },
    { value: Theme.Dark, label: 'Dark', icon: 'dark_mode' },
    { value: Theme.System, label: 'System', icon: 'routine' },
  ];
  uiService = inject(UiService)

  selectedCurrency = ''
  availableCurrencies: string[] = ['USD', 'EUR', 'VND'];
  importing = false;
  readonly web = webRuntime();
  protected readonly webSyncStatus = inject(SyncStatusService).indicator;
  protected readonly webSyncing = signal(false);
  protected readonly signingOut = signal(false);

  protected async syncWebNow(): Promise<void> {
    const runtime = this.web;
    if (!runtime || this.webSyncing() || this.signingOut()) return;

    this.webSyncing.set(true);
    try {
      await runtime.syncNow();
    } finally {
      this.webSyncing.set(false);
    }
  }

  protected async confirmSignOut(): Promise<void> {
    const runtime = this.web;
    if (!runtime || this.signingOut()) return;

    this.signingOut.set(true);
    try {
      const hasDrafts = runtime.hasDrafts();
      const confirmed = await firstValueFrom(this.uiService.openConfirmDialog({
        title: 'Sign out?',
        message: hasDrafts
          ? 'This will discard unsaved editor drafts in this browser. You can stay signed in to save or retry.'
          : 'You can sign back in to access your data.',
        confirmLabel: hasDrafts ? 'Discard drafts and sign out' : 'Sign out',
        confirmColor: 'warn',
        cancelLabel: hasDrafts ? 'Stay signed in' : 'Cancel',
      }, 'min(26rem, calc(100dvw - 2rem))', 'auto'));

      if (confirmed) await runtime.signOut(hasDrafts);
    } catch (error) {
      this.uiService.showSnackBar(error instanceof Error ? error.message : 'Could not sign out.');
    } finally {
      this.signingOut.set(false);
    }
  }

  readonly recoveryError = signal('');
  async downloadRecovery(id: string) {
    this.recoveryError.set('');
    try { await this.web?.downloadRecovery(id); }
    catch (error) { this.recoveryError.set((error as Error).message); }
  }
  readonly drive = window.electronAPI?.database?.drive;
  readonly driveStatus = signal<DriveStatus | undefined>(undefined);
  readonly driveBusy = signal(false);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly data = inject<{ section?: 'drive' }>(MAT_DIALOG_DATA, { optional: true });
  private readonly driveSection = viewChild('driveSection', { read: ElementRef<HTMLElement> });

  private async refreshDriveStatus(): Promise<void> {
    try {
      if (this.drive) this.driveStatus.set(await this.drive.status());
    } catch {
      this.driveStatus.set(undefined);
    }
  }

  async driveAction(action: 'connect' | 'disconnect' | 'now' | 'review' | 'recreate' | 'export', id?: string): Promise<void> {
    if (!this.drive || this.driveBusy()) return;
    this.driveBusy.set(true);
    try {
      if (action === 'review' || action === 'recreate') {
        await DriveAttentionDialogComponent.open(this.dialog);
      } else if (action === 'disconnect') {
        const confirmed = await firstValueFrom(this.uiService.openConfirmDialog({
          title: 'Disconnect Google Drive?',
          message: 'This device will stop syncing. Its data and the Drive backup will still be available.',
          confirmLabel: 'Disconnect',
          cancelLabel: 'Cancel',
        }, 'min(30rem, 90dvw)', 'auto'));
        if (confirmed) await this.drive.disconnect();
      } else if (action === 'export' && id) {
        await this.drive.export({ id });
      } else if (action === 'connect' || action === 'now') {
        await this.drive[action]();
      }
    } catch {
      this.uiService.showSnackBar('Could not complete the Google Drive action.');
    } finally {
      this.driveBusy.set(false);
      await this.refreshDriveStatus();
    }
  }

  ngOnInit(): void {
    void this.web?.loadRecoveryBackups().catch(error => this.recoveryError.set(error.message));
    if (this.data?.section === 'drive') {
      this.dialogRef.afterOpened().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
        this.driveSection()?.nativeElement.scrollIntoView({ block: 'start', inline: 'nearest' });
      });
    }

    if (this.drive) {
      void this.refreshDriveStatus();
      const timer = setInterval(() => void this.refreshDriveStatus(), 1000);
      this.destroyRef.onDestroy(() => clearInterval(timer));
    }
    this.selectedCurrency = this.currencyService.getSelectedCurrency();
  }

  /** On selection change, call apply theme */
  async applySelectedTheme(theme: Theme) {
    await this.colorService.applyTheme(theme);
  }


  async applySelectedCurrency(currency: string): Promise<void> {
    this.selectedCurrency = currency;
    await this.currencyService.setSelectedCurrency(currency);
  }

  navigateToDataManager() {
    if (this.router.url === RoutePath.FinanceManagerPage) {
      this.uiService.showSnackBar('Already in Finance Manager', 'Dismiss', 3000)
      return;
    }
    this.router.navigate([RoutePath.FinanceManagerPage]);
    this.dialogRef.close()
  }

  async exportData(): Promise<void> {
    const desktop=window.electronAPI?.database?.state;
    if(desktop?.exportFile) {
      try {
        if (await desktop.exportFile()) {
          this.uiService.showSnackBar('Backup saved.');
        }
      }
      catch { this.uiService.showSnackBar('Could not export the backup.'); }
      return;
    }
    let json: string;
    try {
      json = (await this.database.exportBackup());
    } catch {
      this.uiService.showSnackBar('Could not create the backup.');
      return;
    }

    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    const timestamp = new Date().toISOString().slice(0, 19).replace('T', '-at-').replace(/:/g, '-');
    link.download = `easy-sankey-backup-${timestamp}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    this.uiService.showSnackBar('Backup download started.');
  }

  async importData(input: HTMLInputElement): Promise<void> {
    const file = input.files?.[0];
    input.value = '';
    if (!file || this.importing) return;
    this.importing = true;

    try {
      let backup: string;
      try {
        backup = await file.text();
        readBackup(backup);
      } catch {
        this.uiService.showSnackBar('Choose a valid Easy Sankey full backup JSON file.');
        return;
      }

      const confirmed = await firstValueFrom(this.uiService.openConfirmDialog({
        title: 'Replace all app data?',
        message: 'Importing this backup will overwrite all your current months, budgets, categories, recurring amounts, and settings. This cannot be undone. Are you sure?',
        confirmLabel: 'Replace all data',
        confirmColor: 'warn',
        cancelLabel: 'Cancel'
      }, 'min(30rem, 90dvw)', 'auto'));
      if (!confirmed) return;

      try {
        await this.database.restore(backup);
      } catch {
        this.uiService.showSnackBar('Could not restore the backup.');
        return;
      }

      this.sessionStore.delete('copiedLinks');
      this.sessionStore.write('backupRestored', true);
      if (location.protocol === 'file:') {
        location.replace(new URL('index.html', document.baseURI));
      } else {
        location.reload();
      }
    } finally {
      this.importing = false;
    }
  }

  clearLocalStorage() {
    const dialogData: ConfirmDialogData = {
      title: 'Are you sure you want to erase all app data?',
      message: 'This will erase all your data. You will see the welcome screen next time you open the app.',
      confirmLabel: 'Delete',
      confirmColor: 'warn',
      cancelLabel: 'Cancel'
    }
    this.uiService.openConfirmDialog(dialogData).subscribe(async (confirmed: boolean | undefined) => {
      if (confirmed) {
        await this.database.reset();
        this.sessionStore.clear();
        location.replace(new URL('index.html', document.baseURI));
      }
    })
  }
}
