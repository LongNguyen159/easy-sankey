import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import type { EChartsOption } from 'echarts';

@Component({
  selector: 'app-scrollable-chart-legend',
  imports: [NgTemplateOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (items().length) {
      <div class="legend" role="group" aria-label="Chart legend">
        @for (item of items(); track item.name) {
          @if (interactive()) {
            <button type="button" class="item" [attr.aria-pressed]="isSelected(item.name)"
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
            {{ item.label }}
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

    .legend {
      display: flex;
      justify-content: safe center;
      gap: 0.25rem;
      overflow-x: auto;
      -webkit-user-select: none;
      user-select: none;
      padding-inline: 0.5rem;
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
      width: 0.75rem;
      height: 0.25rem;
      border-radius: 1rem;
    }
  `,
})
export class ScrollableChartLegendComponent {
  readonly options = input<EChartsOption>();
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

  protected readonly items = computed(() => {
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
