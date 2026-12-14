import { Component, computed, input, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import type { DriveComparison } from '../../../../../features/drive-sync/status';
import { ChangeComparisonComponent } from '../change-comparison/change-comparison.component';

@Component({
  selector: 'app-drive-changes',
  imports: [ChangeComparisonComponent, MatButtonModule, MatIconModule],
  styles: `:host { display: block; }`,
  template: `
    <div class="my-5 grid gap-3">
      <button mat-stroked-button class="justify-self-start" type="button" [disabled]="loading()" [attr.aria-expanded]="shown()"
              (click)="toggle()">
        <mat-icon fontSet="material-symbols-outlined" aria-hidden="true">difference</mat-icon>
        {{ loading() ? 'Loading changes…' : shown() ? 'Hide changes' : 'View changes' }}
      </button>
      @if (error()) { <p class="mt-2!" role="alert">{{ error() }}</p> }
      @if (shown() && comparison(); as result) {
        @if (hasUnclassifiedItems()) {
          <p>Some items are only in one copy. The last shared sync is unavailable, so their addition or deletion cannot be determined.</p>
        }
        <app-change-comparison [comparison]="result" beforeLabel="Keep local copy" afterLabel="Keep Google Drive" />
      }
    </div>
  `,
})
export class DriveChangesComponent {
  readonly load = input.required<() => Promise<DriveComparison>>();
  protected readonly shown = signal(false);
  protected readonly loading = signal(false);
  protected readonly error = signal('');
  protected readonly comparison = signal<DriveComparison | null>(null);

  protected readonly hasUnclassifiedItems = computed(() => this.comparison()?.groups.some(group =>
    group.rows.some(row => row.local !== row.drive && !row.difference)));

  protected async toggle() {
    if (this.shown()) {
      this.shown.set(false);
      return;
    }
    if (this.comparison()) {
      this.shown.set(true);
      return;
    }
    await this.refresh(this.load());
  }

  async refresh(load: () => Promise<DriveComparison>): Promise<boolean> {
    if (this.loading()) return false;
    this.loading.set(true);
    this.error.set('');
    try {
      this.comparison.set(await load());
      this.shown.set(true);
      return true;
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'Could not load the changes.');
      return false;
    } finally {
      this.loading.set(false);
    }
  }
}
