import { DriveChangesComponent } from './drive-changes.component';
import { Component, computed, effect, inject, signal, viewChild } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import type { WebRuntime } from '../../../data/web-runtime';

@Component({
  selector: 'app-web-drive-conflict-dialog',
  imports: [MatButtonModule, MatDialogModule, DriveChangesComponent],
  styleUrl: './drive-conflict-dialog.scss',
  template: `
    <h2 mat-dialog-title class="conflict-title">{{ conflictSnapshot() ? 'Choose which data to keep' : 'Review Drive changes' }}</h2>
    @if (staleNotice(); as notice) {
      <div class="conflict-refresh">
        <span role="status">{{ notice }}</span>
        <button mat-stroked-button [disabled]="busy()" (click)="refreshChanges()">Refresh</button>
      </div>
    }
    <mat-dialog-content class="conflict-content">
      @if (conflictSnapshot()) {
        <p class="conflict-description">Your choice applies to the whole saved copy. Keeping Google Drive backs up the saved workspace and discards the drafts loaded in this tab.</p>
        <app-drive-changes [load]="loadChanges" />
      } @else if (runtime.reviewRequired()) {
        <p>A newer copy is available. You can compare it in another tab while keeping your draft here.</p>
      } @else {
        <p>{{ runtime.status()?.message }}</p>
      }
      @if (error()) { <p class="mt-4!" role="alert">{{ error() }}</p> }
    </mat-dialog-content>
    <mat-dialog-actions align="end" class="conflict-actions">
      <button mat-button [disabled]="busy()" mat-dialog-close>Review later</button>
      @if (conflictSnapshot()) {
        <button mat-button [disabled]="busy()" (click)="runtime.exportBackup()">Export workspace backup</button>
        <button mat-stroked-button [disabled]="busy() || !!staleNotice()" (click)="apply('keep')">Keep local copy</button>
        <button mat-stroked-button [disabled]="busy() || !!staleNotice()" (click)="apply('download')">Keep Google Drive</button>
      } @else if (runtime.reviewRequired()) {
        <a mat-button href="/" target="_blank" rel="noopener">Open latest copy</a>
        <button mat-button (click)="runtime.discardDraft()">Discard draft and reload</button>
      }
    </mat-dialog-actions>
  `,
})
export class WebDriveConflictDialogComponent {
  static open(dialog: MatDialog, runtime: WebRuntime): void {
    const id = 'web-drive-conflict';
    if (dialog.getDialogById(id)) return;
    dialog.open(WebDriveConflictDialogComponent, {
      id, data: runtime, width: '56rem',
      maxWidth: 'calc(100dvw - 32px)', autoFocus: 'dialog', disableClose: true,
    });
  }

  protected readonly runtime = inject<WebRuntime>(MAT_DIALOG_DATA);
  private readonly changes = viewChild(DriveChangesComponent);
  private readonly latest = computed(() => {
    const status = this.runtime.status();
    return status?.writable && status.conflictSnapshot && status.snapshot
      ? { snapshot: status.conflictSnapshot, expected: status.snapshot } : undefined;
  });
  private readonly reviewed = signal(this.latest());
  protected readonly conflictSnapshot = computed(() => this.reviewed()?.snapshot);
  protected readonly staleNotice = computed(() => {
    const latest = this.latest();
    const reviewed = this.reviewed();
    if (!latest || !reviewed) return '';
    if (latest.snapshot !== reviewed.snapshot) return 'Data on Google Drive has changed';
    return latest.expected !== reviewed.expected ? 'Local data has changed' : '';
  });
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  private readonly ref = inject(MatDialogRef<WebDriveConflictDialogComponent>);

  constructor() {
    effect(() => {
      const status = this.runtime.status();
      if (!this.reviewed() && this.latest()) this.reviewed.set(this.latest());
      if (!this.busy() && status?.phase === 'synced' &&
          !status.conflictSnapshot && !this.runtime.reviewRequired()) this.ref.close();
    });
  }

  protected readonly loadChanges = () => {
    const reviewed = this.reviewed();
    if (!reviewed) return Promise.reject(new Error('Open the latest conflict to compare the copies.'));
    return this.runtime.compareDrive(reviewed.snapshot, reviewed.expected);
  };

  protected async refreshChanges() {
    const latest = this.latest();
    if (!latest || !this.staleNotice() || this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      if (await this.changes()?.refresh(() => this.runtime.compareDrive(latest.snapshot, latest.expected))) {
        this.reviewed.set(latest);
      }
    } finally {
      this.busy.set(false);
    }
  }

  protected async apply(choice: 'keep' | 'download') {
    const reviewed = this.reviewed();
    if (!reviewed || this.staleNotice() || this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      if (await this.runtime.syncNow(choice, reviewed)) this.ref.close();
      else if (this.conflictSnapshot() || this.runtime.status()?.phase !== 'waiting') {
        this.error.set(this.runtime.notice() || 'The copy changed. Review it and try again.');
      }
    } finally {
      this.busy.set(false);
    }
  }
}
