import { CompactDialogCloseDirective } from '../shared/compact-dialog-close.directive';
import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, OnInit, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { CdkContextMenuTrigger } from '@angular/cdk/menu';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef, MatDialogState } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { firstValueFrom, takeUntil } from 'rxjs';
import { InputListComponent } from '../../input-list/input-list.component';
import { DataService } from '../../../services/data.service';
import { BasePageComponent } from '../../../base-components/base-page/base-page.component';
import {formatYearMonthToLongDate } from '../../../utils/utils';
import { NavigationStart, Router } from '@angular/router';
import { UiService } from '../../../services/ui.service';

import { RoutePath } from '../../models';

export interface InputListDialogData {
  revealInParentChart?: boolean;
  initialEntryId?: string;
}

export type InputListDialogResult = true | { revealEntryId: string };

@Component({
    selector: 'app-input-list-dialog',
    imports: [CompactDialogCloseDirective, CdkContextMenuTrigger, MatButtonModule, MatDialogModule, MatIconModule, InputListComponent],
    templateUrl: './input-list-dialog.component.html',
    styleUrl: './input-list-dialog.component.scss',
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class InputListDialogComponent extends BasePageComponent implements OnInit {
  dataService = inject(DataService)
  router = inject(Router)
  dialogRef = inject<MatDialogRef<InputListDialogComponent, InputListDialogResult>>(MatDialogRef)
  protected readonly dialogData = inject<InputListDialogData | null>(MAT_DIALOG_DATA);
  uiService = inject(UiService)
  private readonly entries = viewChild.required(InputListComponent);
  private revealingInChart = false;

  protected async revealInChart(id: string): Promise<void> {
    const month = this.entries().dataMonth;
    if (!id || !month || this.revealingInChart) return;

    this.revealingInChart = true;
    try {
      if (!await this.dataService.flushEdits()) return;
      await this.dataService.selectMonth(month);
      if (this.dialogRef.getState() !== MatDialogState.OPEN) return;
      const monthData = this.monthData();
      const entry = monthData.rawInput.find(item => item.id === id);
      if (monthData.month !== month || !entry) {
        this.uiService.showSnackBar('Entry no longer available');
        return;
      }

      if (this.dialogData?.revealInParentChart) {
        this.dialogRef.close({ revealEntryId: id });
        return;
      }

      const closed = firstValueFrom(this.dialogRef.afterClosed());
      if (this.router.url.split(/[?#]/)[0] === RoutePath.MainPage) {
        this.dialogRef.close();
      } else if (!await this.router.navigate([RoutePath.MainPage])) {
        return;
      }
      await closed;
      this.dataService.chartEntryReveal.set({ month, id });
    } catch {
      this.uiService.showSnackBar('Could not reveal the entry in the chart');
    } finally {
      this.revealingInChart = false;
    }
  }

  private readonly monthData = toSignal(this.dataService.getSingleMonthData(), {requireSync: true});
  readonly monthString = computed(() => {
    const month = this.monthData().month;
    return month ? formatYearMonthToLongDate(month) : '';
  });


  constructor() {
    super();
    inject(DestroyRef).onDestroy(this.dataService.allowDriveRefreshInDialog(this.dialogRef.id));
  }

  ngOnInit(): void {
    this.router.events.pipe(takeUntil(this.componentDestroyed$)).subscribe(event => {
      if (event instanceof NavigationStart) {
        this.dialogRef.close();
      }
    });


    this.dataService.getNavigateFixCostState().pipe(takeUntil(this.componentDestroyed$)).subscribe((navigating: boolean) => {
        if (navigating && this.router.url === RoutePath.FixCostsPage) {
          this.dialogRef.close();
          this.uiService.showSnackBar('You’re already on the Monthly Recurring page')
        }
    })
  }
}
