import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';

// cspell:words menuitemradio
@Component({
  selector: 'app-chart-view-menu',
  imports: [MatButtonModule, MatIconModule, MatMenuModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button matButton type="button" [class.w-36]="compact()" [matMenuTriggerFor]="menu"
        [attr.aria-label]="'Chart type: ' + label()">
      {{ label() }}
      <mat-icon iconPositionEnd fontSet="material-symbols-outlined">expand_more</mat-icon>
    </button>
    <mat-menu #menu="matMenu" class="app-menu">
      @for (view of views(); track view.id) {
        <button mat-menu-item role="menuitemradio" type="button" [attr.aria-checked]="value() === view.id"
            (click)="viewSelected.emit(view.id)">
          {{ view.label }}
        </button>
      }
    </mat-menu>
  `,
})
export class ChartViewMenuComponent<View extends string> {
  readonly views = input.required<readonly { id: View; label: string }[]>();
  readonly value = input.required<View>();
  readonly compact = input(false);
  readonly viewSelected = output<View>();

  protected readonly label = computed(() => this.views().find(view => view.id === this.value())?.label ?? this.value());
}
