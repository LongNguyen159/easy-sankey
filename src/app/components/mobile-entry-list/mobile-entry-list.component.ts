import { ChangeDetectionStrategy, Component, ElementRef, inject, input, viewChildren } from '@angular/core';
import { EntryDeletionService } from '../../services/entry-deletion.service';
import { MobileEntryService } from '../../services/mobile-entry.service';
import { MobileEntryRowComponent } from '../mobile-entry-row/mobile-entry-row.component';
import type { UserDefinedLink } from '../models';

export function mostRecentlyEditedEntries(entries: readonly UserDefinedLink[]): UserDefinedLink[] {
  return [...entries].sort((a, b) => (b.lastEditedAt ?? 0) - (a.lastEditedAt ?? 0));
}

@Component({
  selector: 'ul[appMobileEntryList]',
  imports: [MobileEntryRowComponent],
  host: {
    class: 'app-mobile-entry-list',
    '[class.mobile-entry-list-revealing]': 'revealing()',
  },
  templateUrl: './mobile-entry-list.component.html',
  styleUrl: './mobile-entry-list.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MobileEntryListComponent {
  readonly entries = input.required<readonly UserDefinedLink[]>();
  readonly month = input.required<string>();
  readonly currency = input.required<string>();
  readonly highlightedId = input<string>();
  readonly revealing = input(false);

  protected readonly entryEditor = inject(MobileEntryService);
  protected readonly entryDeletion = inject(EntryDeletionService);
  private readonly rows = viewChildren<ElementRef<HTMLLIElement>>('row');

  findRow(entryId: string): HTMLLIElement | undefined {
    return this.rows().find(({ nativeElement }) => nativeElement.dataset['entryId'] === entryId)?.nativeElement;
  }
}
