import { ChangeDetectionStrategy, Component, computed, inject, type Signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { CurrencyService } from '../../../services/currency.service';
import { EntryDeletionService } from '../../../services/entry-deletion.service';
import { MobileEntryService } from '../../../services/mobile-entry.service';
import { MobileEntryRowComponent } from '../../mobile-entry-row/mobile-entry-row.component';
import type { SingleMonthData } from '../../models';

@Component({
  selector: 'app-mobile-entry-list-sheet',
  imports: [MatButtonModule, MatDialogModule, MatIconModule, MobileEntryRowComponent],
  templateUrl: './mobile-entry-list-sheet.component.html',
  styles: `
    .app-sheet-toolbar { grid-template-columns: 1fr minmax(0, auto) 1fr; }
    .app-mobile-entry-list {
      --app-mobile-entry-row-radius: 0px;
      --app-swipe-row-resting-background: transparent;
      border-radius: var(--app-radius-large);
      overflow: clip;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MobileEntryListSheetComponent {
  protected readonly month = inject<Signal<SingleMonthData>>(MAT_DIALOG_DATA);
  protected readonly currency = inject(CurrencyService);
  protected readonly entryEditor = inject(MobileEntryService);
  protected readonly entryDeletion = inject(EntryDeletionService);

  protected readonly entries = computed(() => [...this.month().rawInput].sort(
    (a, b) => (b.lastEditedAt ?? 0) - (a.lastEditedAt ?? 0),
  ));
}
