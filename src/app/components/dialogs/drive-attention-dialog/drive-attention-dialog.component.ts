import { Component, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatRadioModule } from '@angular/material/radio';
import type { DriveStatus } from '../../../../../features/drive-sync/status';

@Component({
  selector: 'app-drive-attention-dialog',
  imports: [MatButtonModule, MatDialogModule, MatRadioModule],
  template: `
    <h2 mat-dialog-title [class]="canChoose ? 'px-6! pt-6! sm:px-8! sm:pt-8!' : ''">{{ title }}</h2>
    <mat-dialog-content [class]="canChoose ? 'px-6! pb-5! sm:px-8! sm:pb-6!' : ''">
      @if (canChoose) {
        <p class="mb-5! leading-relaxed">Drive and this device have different data. Choose which copy to keep.</p>
        <mat-radio-group class="flex flex-col gap-4 sm:gap-5" aria-label="Copy to keep"
                         [value]="choice()" (change)="choice.set($event.value)" [disabled]="busy()">
          <mat-radio-button value="drive">
            <strong>Use Drive data</strong>
            <span class="mt-1 block text-sm leading-relaxed">Replace the data on this device with the copy from Google Drive.</span>
          </mat-radio-button>
          <mat-radio-button value="local">
            <strong>Use this device’s data</strong>
            <span class="mt-1 block text-sm leading-relaxed">Replace the copy in Google Drive. Other devices will sync with the data from this device.</span>
          </mat-radio-button>
        </mat-radio-group>
      } @else if (status().phase === 'missing') {
        <p>Recreate the backup from this device to resume syncing.</p>
      } @else {
        <p>{{ status().message }}</p>
      }
      @if (error()) { <p role="alert">{{ error() }}</p> }
    </mat-dialog-content>
    <mat-dialog-actions align="end" [class]="canChoose ? 'gap-2 px-6! pb-6! sm:px-8! sm:pb-8!' : ''">
      <button mat-button [disabled]="busy()" (click)="act(true)">Ignore and pause sync</button>
      @if (canChoose || status().phase === 'missing' || status().phase === 'invalid' || status().phase === 'auth') {
        <button mat-flat-button [disabled]="busy() || (canChoose && !choice())" (click)="act(false)">
          {{ canChoose ? 'Continue' : status().phase === 'missing' ? 'Recreate backup' : status().phase === 'auth' ? 'Reconnect' : 'Try again' }}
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
      width: this.canChooseCopy(status) ? '38rem' : '30rem',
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

  readonly choice = signal<'drive' | 'local' | null>(null);
  readonly busy = signal(false);
  readonly error = signal('');
  private readonly ref = inject(MatDialogRef<DriveAttentionDialogComponent>);

  async act(ignore: boolean): Promise<void> {
    const drive = window.electronAPI?.database.drive;
    if (!drive || this.busy()) return;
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
        if (this.choice() === 'drive') await drive.download({ id, revision });
        else if (this.choice() === 'local') await drive.keepLocal({ id, revision });
      }
      const current = await drive.status();
      if (!DriveAttentionDialogComponent.needsReview(current)) {
        this.ref.close();
      } else if (current.phase !== this.status().phase || current.snapshots[0]?.id !== this.status().snapshots[0]?.id ||
          current.revision !== this.status().revision) {
        this.status.set(current);
        this.choice.set(null);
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
