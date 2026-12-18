import { MatRipple } from '@angular/material/core';
import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import type { EChartsOption } from 'echarts';
import { ScrollableRowComponent } from '../scrollable-row.component';

export interface ChartLegendItem {
  name: string;
  label: string;
  color?: string;
}

@Component({
  selector: 'app-scrollable-chart-legend',
  imports: [MatRipple, NgTemplateOutlet, ScrollableRowComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (items().length) {
      <div appScrollableRow role="group" [attr.aria-label]="label()">
        @for (item of items(); track item.name) {
          @if (interactive()) {
            <button matRipple type="button" class="item" [attr.aria-pressed]="isSelected(item.name)"
              (click)="itemToggled.emit(item.name)">
              <ng-container [ngTemplateOutlet]="label" />
            </button>
          } @else {
            <span class="item" [class.inactive]="!isSelected(item.name)">
              <ng-container [ngTemplateOutlet]="label" />
            </span>
          }
          <ng-template #label>
            @if (item.color) {
              <span class="swatch" aria-hidden="true" [style.background-color]="item.color"></span>
            }
            <span [attr.data-sensitive-data]="sensitiveLabels() ? '' : null">{{ item.label }}</span>
          </ng-template>
        }
      </div>
    }
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }

    [appScrollableRow] {
      padding-block-end: 0.5rem;
    }

    .item {
      display: inline-flex;
      flex: none;
      align-items: center;
      gap: 0.375rem;
      min-height: 44px;
      padding-inline: 0.625rem;
      white-space: nowrap;
      font-size: 0.875rem;
      border-radius: 999px;
    }

    button {
      cursor: pointer;
    }

    button[aria-pressed='false'], .inactive {
      opacity: 0.65;
    }

    button:focus-visible {
      outline: 2px solid currentColor;
      outline-offset: -3px;
      border-radius: 0.5rem;
    }

    .swatch {
      width: 1rem;
      height: 0.375rem;
      border-radius: 1rem;
    }
  `,
})
export class ScrollableChartLegendComponent {
  readonly options = input<EChartsOption>();
  readonly legendItems = input<readonly ChartLegendItem[]>();
  readonly label = input('Chart legend');
  readonly sensitiveLabels = input(false);
  readonly selection = input<Record<string, boolean>>({});
  readonly itemToggled = output<string>();

  private readonly legend = computed(() => {
    const legend = this.options()?.legend;
    return Array.isArray(legend) ? undefined : legend;
  });
  protected readonly interactive = computed(() => this.legend()?.selectedMode !== false);

  protected isSelected(name: string): boolean {
    return (this.selection()[name] ?? this.legend()?.selected?.[name]) !== false;
  }

  protected readonly items = computed<readonly ChartLegendItem[]>(() => {
    const explicitItems = this.legendItems();
    if (explicitItems) return explicitItems;
    const legend = this.legend();
    const series = this.options()?.series;
    if (!legend || !Array.isArray(series)) return [];

    const seriesByName = new Map(series.map(entry => [entry.name, entry]));
    return (legend.data ?? []).flatMap(entry => {
      const name = typeof entry === 'string' ? entry : entry.name;
      if (typeof name !== 'string') return [];
      const matchingSeries = seriesByName.get(name);
      const color = matchingSeries && 'itemStyle' in matchingSeries ? matchingSeries.itemStyle?.color : undefined;

      return [{
        name,
        label: typeof legend.formatter === 'function' ? legend.formatter(name) : name,
        color: typeof color === 'string' && (typeof entry === 'string' || entry.icon !== 'none') ? color : undefined,
      }];
    });
  });
}
