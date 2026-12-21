import { CompactDialogCloseDirective } from '../shared/compact-dialog-close.directive';

import { Component, inject, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { ProgressCardComponent } from "../../progress-card/progress-card.component";
import { BasePageComponent } from '../../../base-components/base-page/base-page.component';
import { NavigationStart, Router } from '@angular/router';
import { takeUntil } from 'rxjs';

@Component({
    selector: 'app-tracker-dialog',
    imports: [CompactDialogCloseDirective, MatDialogModule, MatButtonModule, ProgressCardComponent],
    templateUrl: './tracker-dialog.component.html',
    changeDetection: ChangeDetectionStrategy.Eager,
    styleUrl: './tracker-dialog.component.scss'
})
export class TrackerDialogComponent extends BasePageComponent implements OnInit {
  router = inject(Router)
  dialogRef = inject(MatDialogRef);

  currentYear = new Date().getFullYear();

  ngOnInit(): void {
    this.router.events.pipe(takeUntil(this.componentDestroyed$)).subscribe(event => {
      if (event instanceof NavigationStart) {
        this.dialogRef.close();
      }
    });
  }

  onNavigateToSmartBudgeter(isNavigate: boolean) {
    if (!isNavigate) {
      return
    }
    this.dialogRef.close()
  }
}
