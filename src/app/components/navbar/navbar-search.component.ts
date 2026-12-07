import { CurrencyPipe, NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, input, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { MatAutocompleteModule, MatAutocompleteOrigin } from '@angular/material/autocomplete';
import { MatIconModule } from '@angular/material/icon';
import { Router } from '@angular/router';
import { catchError, map, of, startWith, switchMap, timer } from 'rxjs';
import { DATABASE_CLIENT, EntrySearchResult } from '../../data/database';
import { CategoryService } from '../../services/category.service';
import { CurrencyService } from '../../services/currency.service';
import { DataService } from '../../services/data.service';
import { DialogsService } from '../../services/dialogs.service';
import { UiService } from '../../services/ui.service';
import { formatYearMonthToLongDate } from '../../utils/utils';
import { RoutePath } from '../models';

@Component({
  selector: 'app-navbar-search',
  imports: [CurrencyPipe, MatAutocompleteModule, MatIconModule, NgTemplateOutlet],
  template: `
    <div class="app-navbar-island w-full gap-2 px-3 max-[34rem]:gap-1 max-[34rem]:px-2 focus-within:outline-2 focus-within:outline-(--mat-sys-primary)">
      <mat-icon fontSet="material-symbols-outlined" class="shrink-0" [class]="query() ? 'max-[34rem]:hidden' : ''">search</mat-icon>
      <input #searchInput #searchTrigger="matAutocompleteTrigger"
        class="min-w-0 w-full bg-transparent text-(--mat-sys-on-surface) outline-none placeholder:text-(--mat-sys-on-surface-variant) placeholder:opacity-75"
        aria-label="Search all entries" placeholder="Search" autocomplete="off"
        [matAutocomplete]="resultsPanel" [matAutocompleteConnectedTo]="origin()" [value]="query()"
        (input)="onInput($event, searchInput.value)" (compositionend)="query.set(searchInput.value)">
      @if (query()) {
        <button type="button" aria-label="Clear search"
          class="grid size-6 shrink-0 self-center cursor-pointer place-items-center rounded-full text-(--mat-sys-on-surface-variant) hover:bg-(--mat-sys-surface-container-highest)"
          (click)="query.set(''); searchInput.value = ''; searchInput.focus(); searchTrigger.closePanel()">
          <mat-icon fontSet="material-symbols-outlined" class="size-4! text-[16px]! leading-none! text-inherit!">close</mat-icon>
        </button>
      }
    </div>
    <mat-autocomplete #resultsPanel="matAutocomplete" [panelWidth]="'min(24rem, calc(100vw - 2rem))'"
      [displayWith]="emptyInput" (optionSelected)="openEntry($event.option.value)">
      @let results = searchState();
      @if (results.status === 'ready') {
        @if (localResults().length) {
          <mat-optgroup [label]="localHeading()">
            @for (entry of localResults(); track entry.id) {
              <mat-option [value]="entry"><ng-container *ngTemplateOutlet="entryLabel; context: { $implicit: entry }" /></mat-option>
            }
          </mat-optgroup>
        }
        @if (localResults().length && otherResults().length) {
          <mat-optgroup label="Other months">
            @for (entry of otherResults(); track entry.month + ':' + entry.id) {
              <mat-option [value]="entry"><ng-container *ngTemplateOutlet="entryLabel; context: { $implicit: entry }" /></mat-option>
            }
          </mat-optgroup>
        } @else {
          @for (entry of otherResults(); track entry.month + ':' + entry.id) {
            <mat-option [value]="entry"><ng-container *ngTemplateOutlet="entryLabel; context: { $implicit: entry }" /></mat-option>
          }
        }
        @if (!results.entries.length) {
          <mat-option disabled>No matching entries</mat-option>
        }
      } @else if (results.status === 'loading') {
        <mat-option disabled>Searching entries…</mat-option>
      } @else if (results.status === 'error') {
        <mat-option disabled>Could not search entries</mat-option>
      }
    </mat-autocomplete>

    <ng-template #entryLabel let-entry>
      <span class="block break-words" data-sensitive-data>{{ entry.name }}</span>
      <span class="block text-xs text-(--mat-sys-on-surface-variant)" data-sensitive-data>
        {{ monthLabel(entry.month) }} · {{ entry.amount | currency: currency.getSelectedCurrency() }}
        @if (entry.categoryId; as categoryId) {
          <span> · {{ categories.label(categoryId) }}</span>
        }
      </span>
    </ng-template>
  `,
})
export class NavbarSearchComponent {
  readonly origin = input.required<MatAutocompleteOrigin>();
  readonly preferredMonth = input<string>();
  protected readonly query = signal('');
  protected readonly categories = inject(CategoryService);
  protected readonly currency = inject(CurrencyService);
  protected readonly monthLabel = formatYearMonthToLongDate;
  protected readonly emptyInput = () => '';

  private readonly database = inject(DATABASE_CLIENT);
  private readonly data = inject(DataService);
  private readonly router = inject(Router);
  private readonly dialogs = inject(DialogsService);
  private readonly ui = inject(UiService);
  private opening = false;

  private readonly searchRequest = computed(() => ({
    query: this.query().trim(),
    preferredMonth: this.preferredMonth(),
  }));
  protected readonly searchState = toSignal(toObservable(this.searchRequest).pipe(
    switchMap(request => Array.from(request.query).length < 2
      ? of({ status: 'idle' as const, entries: [] })
      : timer(180).pipe(
        switchMap(() => this.database.api.entries.search(request)),
        map(entries => ({ status: 'ready' as const, entries })),
        catchError(() => of({ status: 'error' as const, entries: [] })),
        startWith({ status: 'loading' as const, entries: [] }),
      )),
  ), { initialValue: { status: 'idle', entries: [] } });
  protected readonly localHeading = computed(() => {
    const month = this.preferredMonth();
    return month ? 'Viewing month · ' + this.monthLabel(month) : '';
  });
  protected readonly localResults = computed(() => this.searchState().entries.filter(entry => entry.month === this.preferredMonth()));
  protected readonly otherResults = computed(() => this.searchState().entries.filter(entry => entry.month !== this.preferredMonth()));

  protected onInput(event: Event, value: string): void {
    if (!(event instanceof InputEvent && event.isComposing)) this.query.set(value);
  }

  protected async openEntry(entry: EntrySearchResult): Promise<void> {
    this.query.set('');
    if (this.opening) return;
    this.opening = true;
    try {
      if (!await this.data.flushEdits()) return;
      if (this.router.url.split(/[?#]/)[0] === RoutePath.MainPage) {
        await this.data.selectMonth(entry.month);
        this.dialogs.openInputListDialog(entry.id);
        return;
      }

      await this.data.ready;
      const monthData = await this.data.loadSingleMonth(entry.month);
      if (!monthData || !monthData.rawInput.some(item => item.id === entry.id)) {
        this.ui.showSnackBar('Entry no longer available');
        return;
      }
      await this.dialogs.openMainPageDialog({ monthData, entryId: entry.id });
    } catch {
      this.ui.showSnackBar('Could not open the entry');
    } finally {
      this.opening = false;
    }
  }
}
