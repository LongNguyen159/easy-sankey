import { SyncStatusService } from '../../../services/sync-status.service';
import { DriveChangesComponent } from './drive-changes.component';
import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import type { DriveStatus } from '../../../../../features/drive-sync/status';

@Component({
  selector: 'app-drive-attention-dialog',
  imports: [MatButtonModule, MatDialogModule, DriveChangesComponent],
  styleUrl: './drive-conflict-dialog.scss',
  template: `
    <h2 mat-dialog-title class="conflict-title">{{ title }}</h2>
    @if (staleNotice(); as notice) {
      <div class="conflict-refresh">
        <span role="status">{{ notice }}</span>
        <button mat-stroked-button [disabled]="busy()" (click)="refreshChanges()">Refresh</button>
      </div>
    }
    <mat-dialog-content class="conflict-content">
      @if (canChoose) {
        <p class="conflict-description">Your choice applies to the whole copy. The chosen copy replaces the other one.</p>
        <app-drive-changes localLabel="Local" [load]="loadChanges" />
      } @else if (status().phase === 'missing') {
        <p>Recreate the backup from this device to resume syncing.</p>
      } @else {
        <p>{{ status().message }}</p>
      }
      @if (error()) { <p role="alert">{{ error() }}</p> }
    </mat-dialog-content>
    <mat-dialog-actions align="end" class="conflict-actions">
      <button mat-button [disabled]="busy()" (click)="act(true)">Ignore and pause sync</button>
      @if (canChoose) {
        <button mat-stroked-button [disabled]="busy() || !!staleNotice()" (click)="act(false, 'local')">Keep local copy</button>
        <button mat-stroked-button [disabled]="busy() || !!staleNotice()" (click)="act(false, 'drive')">Keep Google Drive</button>
      } @else if (status().phase === 'missing' || status().phase === 'invalid' || status().phase === 'auth') {
        <button mat-flat-button [disabled]="busy()" (click)="act(false)">
          {{ status().phase === 'missing' ? 'Recreate backup' : status().phase === 'auth' ? 'Reconnect' : 'Try again' }}
        </button>
      }
      @if (status().phase === 'conflict') {
        <p class="w-full text-right text-xs leading-relaxed">
          If you ignore and pause sync, you can resume it later in Settings.
        </p>
      }
    </mat-dialog-actions>
  `,
})
export class DriveAttentionDialogComponent {
  private static needsReview(status: DriveStatus): boolean {
    return ['setup', 'conflict', 'missing', 'invalid'].includes(status.phase) ||
      (status.phase === 'auth' && !!status.email);
  }

  private static canChooseCopy({ phase, snapshots }: DriveStatus): boolean {
    return (phase === 'setup' || phase === 'conflict') && snapshots.length === 1;
  }

  static async open(dialog: MatDialog): Promise<void> {
    const status = await window.electronAPI?.database.drive.status();
    if (!status || !this.needsReview(status) ||
        dialog.getDialogById('drive-attention')) return;
    dialog.open(DriveAttentionDialogComponent, {
      id: 'drive-attention',
      data: status,
      width: this.canChooseCopy(status) ? '56rem' : '30rem',
      maxWidth: 'calc(100vw - 32px)',
      autoFocus: 'dialog',
      disableClose: true,
    });
  }

  readonly status = signal(inject<DriveStatus>(MAT_DIALOG_DATA));

  get canChoose(): boolean {
    return DriveAttentionDialogComponent.canChooseCopy(this.status());
  }

  get title(): string {
    return this.canChoose ? 'Choose which data to keep'
      : this.status().phase === 'missing' ? 'Your Drive backup was removed' : 'Google Drive sync needs attention';
  }

  readonly busy = signal(false);
  readonly error = signal('');
  private readonly ref = inject(MatDialogRef<DriveAttentionDialogComponent>);

  private readonly changes = viewChild(DriveChangesComponent);
  private readonly latestStatus = inject(SyncStatusService).desktopStatus;
  protected readonly staleNotice = computed(() => {
    const latest = this.latestStatus();
    const reviewed = this.status();
    if (!latest || !DriveAttentionDialogComponent.canChooseCopy(latest) ||
        !DriveAttentionDialogComponent.canChooseCopy(reviewed)) return '';
    if (latest.snapshots[0].id !== reviewed.snapshots[0].id) return 'Data on Google Drive has changed';
    return latest.revision !== reviewed.revision ? 'Local data has changed' : '';
  });

  private compare(status: DriveStatus) {
    const { snapshots, revision } = status;
    const drive = window.electronAPI?.database.drive;
    if (!drive || revision === undefined || !snapshots[0]) {
      return Promise.reject(new Error('Open the latest conflict to compare the copies.'));
    }
    return drive.compare({ id: snapshots[0].id, revision });
  }

  protected readonly loadChanges = () => this.compare(this.status());

  protected async refreshChanges() {
    const latest = this.latestStatus();
    if (!latest || !this.staleNotice() || this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      if (await this.changes()?.refresh(() => this.compare(latest))) this.status.set(latest);
    } finally {
      this.busy.set(false);
    }
  }

  async act(ignore: boolean, choice?: 'drive' | 'local'): Promise<void> {
    const drive = window.electronAPI?.database.drive;
    if (!drive || this.busy() || (choice && this.staleNotice())) return;
    this.busy.set(true);
    this.error.set('');
    try {
      if (ignore) await drive.ignore();
      else if (this.status().phase === 'missing') await drive.recreate();
      else if (this.status().phase === 'auth') await drive.connect();
      else if (this.status().phase === 'invalid') await drive.now();
      else if (this.canChoose) {
        const id = this.status().snapshots[0].id;
        const revision = this.status().revision;
        if (revision === undefined) return;
        if (choice === 'drive') await drive.download({ id, revision });
        else if (choice === 'local') await drive.keepLocal({ id, revision });
      }
      const current = await drive.status();
      if (!DriveAttentionDialogComponent.needsReview(current)) {
        this.ref.close();
      } else if (current.phase !== this.status().phase || current.snapshots[0]?.id !== this.status().snapshots[0]?.id ||
          current.revision !== this.status().revision) {
        if (!choice || !DriveAttentionDialogComponent.canChooseCopy(current)) this.status.set(current);
      } else {
        this.error.set(current.message);
      }
    } catch {
      this.error.set('Could not complete the Google Drive action. Try again.');
    } finally {
      this.busy.set(false);
    }
  }
}
