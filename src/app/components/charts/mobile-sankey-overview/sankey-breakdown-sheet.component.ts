import { MatRipple } from '@angular/material/core';
import { CurrencyPipe, DatePipe, NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import type { Signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { MatExpansionModule } from '@angular/material/expansion';
import { MatIconModule } from '@angular/material/icon';
import { CurrencyService } from '../../../services/currency.service';
import type { OverviewGroup } from './mobile-sankey-data';

export interface SankeyBreakdownData {
  group: Signal<OverviewGroup | undefined>;
  groups?: Signal<OverviewGroup[]>;
  month?: string;
  emptyEntriesMessage?: string;
  editEntry?: (id: string) => void;
  selectGroup?: (id: string | null) => void;
}

const byAmount = (a: { amount: number }, b: { amount: number }) => b.amount - a.amount;

@Component({
  selector: 'app-sankey-breakdown-sheet',
  imports: [MatRipple, CurrencyPipe, DatePipe, NgTemplateOutlet, MatButtonModule, MatDialogModule, MatExpansionModule, MatIconModule],
  templateUrl: './sankey-breakdown-sheet.component.html',
  styleUrl: './sankey-breakdown-sheet.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SankeyBreakdownSheetComponent {
  protected readonly data = inject<SankeyBreakdownData>(MAT_DIALOG_DATA);
  protected readonly sortedGroups = computed(() => this.data.groups?.().slice().sort(byAmount));
  protected readonly sortedGroup = computed(() => {
    const group = this.data.group();
    return group && {
      ...group,
      entries: group.entries?.slice().sort(byAmount),
      groups: group.groups?.slice().sort(byAmount).map(child => ({
        ...child,
        entries: child.entries?.slice().sort(byAmount),
      })),
    };
  });
  protected readonly currency = inject(CurrencyService);
}
