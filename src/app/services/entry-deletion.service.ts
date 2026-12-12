import { firstValueFrom } from 'rxjs';
import { inject, Injectable } from '@angular/core';
import { DataService } from './data.service';
import { UiService } from './ui.service';

@Injectable({ providedIn: 'root' })
export class EntryDeletionService {
  private readonly data = inject(DataService);
  private readonly ui = inject(UiService);
  private deleting = false;

  async delete(month: string, id: string): Promise<void> {
    if (this.deleting) return;
    this.deleting = true;
    try {
      const confirmed = await firstValueFrom(this.ui.openConfirmDialog({
        title: 'Delete entry?',
        message: 'Are you sure you want to delete this entry? This cannot be undone.',
        cancelLabel: 'Cancel',
        confirmLabel: 'Delete',
        confirmColor: 'warn',
      }, '28rem', 'auto'));
      if (confirmed !== true || !await this.data.flushEdits() || !await this.data.readEntry(month, id)) return;
      await this.data.importMonth(month, { entries: [], categories: [] }, new Set([id]));
    } catch {
      this.ui.showSnackBar('Could not delete the entry. Try again.');
    } finally {
      this.deleting = false;
    }
  }
}
