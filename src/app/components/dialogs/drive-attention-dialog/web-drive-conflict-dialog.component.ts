import { Component, computed, effect, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatRadioModule } from '@angular/material/radio';
import type { WebRuntime } from '../../../data/web-runtime';

@Component({
  selector: 'app-web-drive-conflict-dialog',
  imports: [MatButtonModule, MatDialogModule, MatRadioModule],
  template: `
    <h2 mat-dialog-title>{{ conflictSnapshot() ? 'Choose which data to keep' : 'Review Drive changes' }}</h2>
    <mat-dialog-content>
      @if (conflictSnapshot()) {
        <p class="mb-5!">Your web workspace and Google Drive contain different changes.</p>
        <mat-radio-group class="flex flex-col gap-4" aria-label="Copy to keep"
                         [value]="choice()" (change)="choose($event.value)" [disabled]="busy()">
          <mat-radio-button value="keep">
            <strong>Keep the web workspace</strong>
            <span class="mt-1 block text-sm">Replace the Drive backup with the saved web workspace. Browser drafts stay in this browser.</span>
          </mat-radio-button>
          <mat-radio-button value="download">
            <strong>Use Google Drive</strong>
            <span class="mt-1 block text-sm">Replace the web workspace and discard the drafts loaded in this tab. The saved workspace is backed up in Settings.</span>
          </mat-radio-button>
        </mat-radio-group>
      } @else if (runtime.reviewRequired()) {
        <p>A newer copy is available. You can compare it in another tab while keeping your draft here.</p>
      } @else {
        <p>{{ runtime.status()?.message }}</p>
      }
      @if (error()) { <p class="mt-4!" role="alert">{{ error() }}</p> }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button [disabled]="busy()" mat-dialog-close>Review later</button>
      @if (conflictSnapshot()) {
        <button mat-button [disabled]="busy()" (click)="runtime.exportBackup()">Export workspace backup</button>
        <button mat-flat-button [disabled]="busy() || !choice()" (click)="apply()">
          {{ busy() ? 'Applying…' : choice() === 'keep' ? 'Keep web workspace' : choice() === 'download' ? 'Use Google Drive' : 'Choose a copy' }}
        </button>
      } @else if (runtime.reviewRequired()) {
        <a mat-button href="/" target="_blank" rel="noopener">Open latest copy</a>
        <button mat-button (click)="runtime.discardDraft()">Discard draft and reload</button>
      }
    </mat-dialog-actions>
  `,
})
export class WebDriveConflictDialogComponent {
  protected readonly runtime = inject<WebRuntime>(MAT_DIALOG_DATA);
  protected readonly conflictSnapshot = computed(() => {
    const status = this.runtime.status();
    return status?.writable ? status.conflictSnapshot : undefined;
  });
  private reviewedSnapshot?: string;
  protected readonly choice = signal<'keep' | 'download' | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  private readonly ref = inject(MatDialogRef<WebDriveConflictDialogComponent>);

  constructor() {
    effect(() => {
      const status = this.runtime.status();
      if (!this.busy() && status?.phase === 'synced' &&
          !status.conflictSnapshot && !this.runtime.reviewRequired()) this.ref.close();
    });
  }

  protected choose(choice: 'keep' | 'download') {
    this.reviewedSnapshot = this.conflictSnapshot();
    this.choice.set(choice);
  }

  protected async apply() {
    const choice = this.choice();
    if (!choice || !this.reviewedSnapshot || this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      if (await this.runtime.syncNow(choice, this.reviewedSnapshot)) this.ref.close();
      else if (this.conflictSnapshot() || this.runtime.status()?.phase !== 'waiting') {
        this.error.set(this.runtime.notice() || 'The copy changed. Review it and try again.');
      }
    } finally {
      this.choice.set(null);
      this.busy.set(false);
    }
  }
}
