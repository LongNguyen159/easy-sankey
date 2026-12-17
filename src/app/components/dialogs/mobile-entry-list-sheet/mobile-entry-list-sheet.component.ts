import { ChangeDetectionStrategy, Component, computed, inject, type Signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { CurrencyService } from '../../../services/currency.service';
import { MobileEntryListComponent, mostRecentlyEditedEntries } from '../../mobile-entry-list/mobile-entry-list.component';
import type { SingleMonthData } from '../../models';

@Component({
  selector: 'app-mobile-entry-list-sheet',
  imports: [MatButtonModule, MatDialogModule, MatIconModule, MobileEntryListComponent],
  templateUrl: './mobile-entry-list-sheet.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MobileEntryListSheetComponent {
  protected readonly month = inject<Signal<SingleMonthData>>(MAT_DIALOG_DATA);
  protected readonly currency = inject(CurrencyService);

  protected readonly entries = computed(() => mostRecentlyEditedEntries(this.month().rawInput));
}
