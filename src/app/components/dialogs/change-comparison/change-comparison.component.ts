import { DatePipe, formatDate, NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, input, LOCALE_ID } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import type { DriveComparison, DriveComparisonField } from '../../../../../features/drive-sync/status';

type ChangeSpan = { text: string; changed: boolean };
type DiffToken = { key: string; text: string };
const words = new Intl.Segmenter(undefined, { granularity: 'word' });

function wordTokens(value: string): DiffToken[] {
  return Array.from(words.segment(value), ({ segment }) => ({ key: segment, text: segment }));
}

function highlightDifferences(left: DiffToken[], right: DiffToken[], separator = '') {
  let start = 0;
  let leftEnd = left.length;
  let rightEnd = right.length;
  while (leftEnd > start && rightEnd > start && left[leftEnd - 1].key === right[rightEnd - 1].key) {
    leftEnd--;
    rightEnd--;
  }

  while (start < leftEnd && start < rightEnd && left[start].key === right[start].key) start++;

  const result = { local: [] as ChangeSpan[], drive: [] as ChangeSpan[] };
  const append = (spans: ChangeSpan[], text: string, changed: boolean) => {
    if (!text) return;
    const previous = spans.at(-1);
    if (previous?.changed === changed) previous.text += text;
    else spans.push({ text, changed });
  };
  const appendToken = (side: keyof typeof result, tokens: DiffToken[], index: number, changed: boolean) => {
    if (index > 0) append(result[side], separator, false);
    append(result[side], tokens[index].text, changed);
  };

  for (let index = 0; index < start; index++) {
    appendToken('local', left, index, false);
    appendToken('drive', right, index, false);
  }

  const localSize = leftEnd - start;
  const driveSize = rightEnd - start;
  // Bound the work for long values while preserving their shared ends.
  if (!localSize || !driveSize || localSize * driveSize > 65_536) {
    for (let index = start; index < leftEnd; index++) appendToken('local', left, index, true);
    for (let index = start; index < rightEnd; index++) appendToken('drive', right, index, true);
  } else {
    const stride = driveSize + 1;
    const matches = new Uint32Array((localSize + 1) * stride);
    for (let l = localSize - 1; l >= 0; l--) {
      for (let r = driveSize - 1; r >= 0; r--) {
        matches[l * stride + r] = left[start + l].key === right[start + r].key
          ? 1 + matches[(l + 1) * stride + r + 1]
          : Math.max(matches[(l + 1) * stride + r], matches[l * stride + r + 1]);
      }
    }
    let l = 0;
    let r = 0;
    while (l < localSize || r < driveSize) {
      if (l < localSize && r < driveSize && left[start + l].key === right[start + r].key) {
        appendToken('local', left, start + l++, false);
        appendToken('drive', right, start + r++, false);
      } else if (l < localSize && (r === driveSize || matches[(l + 1) * stride + r] >= matches[l * stride + r + 1])) {
        appendToken('local', left, start + l++, true);
      } else {
        appendToken('drive', right, start + r++, true);
      }
    }
  }

  for (let l = leftEnd, r = rightEnd; l < left.length; l++, r++) {
    appendToken('local', left, l, false);
    appendToken('drive', right, r, false);
  }
  return result;
}

@Component({
  selector: 'app-change-comparison',
  imports: [DatePipe, NgTemplateOutlet, MatIconModule, MatTooltipModule],
  styleUrl: './change-comparison.component.scss',
  template: `
    @for (group of groups(); track group.name; let first = $first) {
      <details class="changes-group" [open]="first">
        <summary>
          <mat-icon class="group-chevron" fontSet="material-symbols-outlined" aria-hidden="true">expand_more</mat-icon>
          <span>{{ group.name }}</span>
          <span class="group-count">
            @if (group.added) {
              <span class="added" tabindex="0" matTooltip="Additions">+{{ group.added }}</span>
            }
            @if (group.removed) {
              <span class="removed" tabindex="0" matTooltip="Deletions">−{{ group.removed }}</span>
            }
            @if (group.changed) {
              <span class="changed" tabindex="0" matTooltip="Changes">~{{ group.changed }}</span>
            }
          </span>
        </summary>
        <div class="overflow-x-auto">
          <table role="table" class="comparison-table" [attr.aria-label]="group.name + ' differences'">
            <thead role="rowgroup">
              <tr role="row">
                <th role="columnheader" scope="col" class="w-1/4">Item</th>
                <th role="columnheader" scope="col">{{ beforeLabel() }}</th>
                <th role="columnheader" scope="col">{{ afterLabel() }}</th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              @for (row of group.rows; track row.key) {
                <tr role="row">
                  <th role="rowheader" scope="row">
                    <span data-sensitive-data>{{ row.name }}</span>
                    @if (row.month; as month) {
                      <span class="item-month mt-1 block" data-sensitive-data>
                        {{ month + '-01T00:00:00Z' | date:(comparison().showYear ? 'MMMM y' : 'MMMM'):'UTC' }}
                      </span>
                    }
                  </th>
                  <td role="cell" aria-colindex="2" [class.absent-addition]="!row.local && row.difference?.kind === 'added'">
                    <span class="stacked-copy-label" aria-hidden="true">{{ beforeLabel() }}</span>
                    <ng-container *ngTemplateOutlet="copy; context: { $implicit: row, side: 'local', showYear: comparison().showYear }" />
                  </td>
                  <td role="cell" aria-colindex="3" [class.absent-addition]="!row.drive && row.difference?.kind === 'added'">
                    <span class="stacked-copy-label" aria-hidden="true">{{ afterLabel() }}</span>
                    <ng-container *ngTemplateOutlet="copy; context: { $implicit: row, side: 'drive', showYear: comparison().showYear }" />
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      </details>
    } @empty {
      <p class="mt-3!">There are no differences in the compared data.</p>
    }

    <ng-template #copy let-row let-side="side" let-showYear="showYear">
      @if (row[side]) {
        <div class="grid gap-2">
          @for (field of row.fields; track field.label + (field.month ?? '')) {
            <div class="grid justify-items-start gap-0.5">
              <span class="field-label">
                {{ field.label }} @if (field.month; as month) {
                  {{ month + '-01T00:00:00Z' | date:(showYear ? 'MMMM y' : 'MMMM'):'UTC' }}
                }
              </span>
              <strong class="field-value" data-sensitive-data>
                @if (field.label === 'Icon' && field[side]) {
                  <mat-icon fontSet="material-symbols-outlined" aria-hidden="true">{{ field[side] }}</mat-icon>
                }
                @if (field.label.endsWith('colour') && field[side]) {
                  <span class="colour-swatch" [style.background-color]="field[side]" aria-hidden="true"></span>
                }
                <span>@for (part of field.highlight[side]; track $index; let first = $first) {
                  @if (!first && row.local && row.drive) {<span>{{ field.kind === 'order' ? ', ' : ' … ' }}</span>}
                  <span [class]="part.changed ? row.highlightClass[side] : ''">{{ part.text }}</span>
                } @empty {<span class="absent-copy">—</span>}</span>
              </strong>
            </div>
          }
        </div>
      } @else if (row.difference?.kind === 'deleted' && row.difference.side === side) {
        <span class="copy-badge removed">Deleted</span>
      } @else {
        <span class="absent-copy">Absent</span>
      }
    </ng-template>
  `,
})
export class ChangeComparisonComponent {
  private readonly locale = inject(LOCALE_ID);
  readonly comparison = input.required<DriveComparison>();
  readonly beforeLabel = input.required<string>();
  readonly afterLabel = input.required<string>();

  protected readonly groups = computed(() => this.comparison().groups.map(group => {
    const added = group.rows.filter(row => row.difference?.kind === 'added').length;
    const removed = group.rows.filter(row => row.difference?.kind === 'deleted').length;
    const rows = group.rows.map(row => ({
      ...row,
      highlightClass: {
        local: this.highlightClass(row, 'local'),
        drive: this.highlightClass(row, 'drive'),
      },
      fields: row.fields.flatMap(field => {
        const highlighted = this.highlight(field);
        if (!row.local || !row.drive) return [highlighted];

        const local = highlighted.highlight.local.filter(part => part.changed);
        const drive = highlighted.highlight.drive.filter(part => part.changed);
        return local.length || drive.length
          ? [{ ...highlighted, highlight: { local, drive } }]
          : [];
      }),
    }));
    return { ...group, rows, added, removed, changed: group.rows.filter(row => row.local && row.drive).length };
  }));

  private highlightClass(row: DriveComparison['groups'][number]['rows'][number], side: 'local' | 'drive') {
    if (row.difference?.kind === 'added' && row.difference.side === side) return 'added';
    if (row.editedSides?.[side] ?? (row.local && row.drive)) return 'changed';
    return '';
  }

  private highlight(field: DriveComparisonField) {
    if (field.kind === 'order') {
      const tokens = (items: typeof field.local) => items.map(({ ID, Name }) => ({ key: ID, text: Name }));
      const highlight = highlightDifferences(tokens(field.local), tokens(field.drive), ', ');
      if (!field.local.length) highlight.local = [{ text: 'None', changed: false }];
      if (!field.drive.length) highlight.drive = [{ text: 'None', changed: false }];
      return {
        ...field,
        highlight,
      };
    }

    const formatMonth = (month: string | undefined) =>
      month ? formatDate(month + '-01T00:00:00Z', 'MMMM y', this.locale, 'UTC') : '—';
    const local = field.kind === 'month' ? formatMonth(field.local) : this.display(field.local);
    const drive = field.kind === 'month' ? formatMonth(field.drive) : this.display(field.drive);
    const present = (value: unknown) => value !== undefined && value !== null && value !== '';
    const hasLocal = present(field.local);
    const hasDrive = present(field.drive);
    const wholeField = field.kind === undefined && field.highlightWhole;
    const highlight = hasLocal && hasDrive && !wholeField
      ? highlightDifferences(wordTokens(local), wordTokens(drive))
      : {
        local: [{ text: local, changed: hasLocal && (!hasDrive || local !== drive) }],
        drive: [{ text: drive, changed: hasDrive && (!hasLocal || local !== drive) }],
      };
    return { ...field, highlight };
  }

  protected display(value: unknown): string {
    if (value === undefined || value === null || value === '') return '—';
    if (typeof value === 'boolean') return value ? 'Yes' : 'No';
    if (Array.isArray(value)) return value.length ? value.map(item => this.display(item)).join(', ') : 'None';
    if (typeof value === 'object') {
      if ('Name' in value && 'ID' in value) return String(value.Name);
      const fields = Object.entries(value);
      return fields.length ? fields.map(([key, item]) => `${key} ${this.display(item)}`).join(', ') : 'None';
    }
    return String(value);
  }
}
