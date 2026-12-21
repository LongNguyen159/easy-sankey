import { MatRipple } from '@angular/material/core';
import { CurrencyPipe, NgTemplateOutlet } from '@angular/common';
import { Component, computed, ElementRef, inject, input, linkedSignal, output, signal, viewChild } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { MatAutocompleteModule, MatAutocompleteOrigin } from '@angular/material/autocomplete';
import { MatIconModule } from '@angular/material/icon';
import { Router } from '@angular/router';
import { catchError, map, of, startWith, switchMap, timer } from 'rxjs';
import { DATABASE_CLIENT, EntrySearchResult } from '../../data/database';
import { AnimateContentHeightDirective } from '../../directives/animate-content-height.directive';
import { CategoryService } from '../../services/category.service';
import { CurrencyService } from '../../services/currency.service';
import { DataService } from '../../services/data.service';
import { DialogsService } from '../../services/dialogs.service';
import { UiService } from '../../services/ui.service';
import { formatYearMonthToLongDate } from '../../utils/utils';
import { RoutePath } from '../models';

@Component({
  selector: 'app-navbar-search',
  imports: [MatRipple, AnimateContentHeightDirective, CurrencyPipe, MatAutocompleteModule, MatIconModule, NgTemplateOutlet],
  template: `
    @if (mobile()) {
      <div class="app-mobile-search-row">
        <div class="app-mobile-search-field app-glass w-full gap-2 px-3 focus-within:outline-2 focus-within:outline-(--mat-sys-primary)">
          <ng-container *ngTemplateOutlet="searchIcon" />
          <input #searchInput class="min-w-0 w-full bg-transparent text-(--mat-sys-on-surface) outline-none"
            aria-label="Search all entries" placeholder="Search" type="search"
            [attr.enterkeyhint]="firstMobileResult() ? 'go' : 'done'" autocomplete="off" [value]="query()"
            (keydown.enter)="finishMobileSearch($event, searchInput)" (blur)="closeEmptyMobileSearch($event, searchInput)"
            (input)="onInput($event, searchInput.value)" (compositionend)="query.set(searchInput.value)">
          <ng-container *ngTemplateOutlet="clearButton" />
        </div>
        <ng-content />
      </div>
      @let results = mobileDisplayState();
      <div class="app-mobile-search-results-wrapper">
        @if (results.status !== 'idle') {
          <div class="app-mobile-search-results" appAnimateContentHeight>
            <div class="app-mobile-search-results-content" role="region" aria-label="Search results"
              [attr.aria-busy]="searchState().status === 'loading'">
              @switch (results.status) {
                @case ('ready') {
                  @if (localResults().length) {
                    <div class="app-mobile-search-heading font-semibold text-(--mat-sys-on-surface)">{{ localHeading() }}</div>
                    @for (entry of localResults(); track entry.id) {
                      <ng-container *ngTemplateOutlet="mobileResult; context: { $implicit: entry }" />
                    }
                  }
                  @if (collapseOtherMonths() && !localResults().length && otherResults().length) {
                    <p class="app-mobile-search-heading" role="status">No matching entries in the selected month</p>
                  }
                  @if (otherResults().length) {
                    <div class="app-mobile-search-heading"
                      [class.app-search-section-break]="collapseOtherMonths() || localResults().length > 0">
                      @if (collapseOtherMonths()) {
                        <button matRipple type="button" class="flex w-full cursor-pointer items-center justify-between gap-2 text-start"
                          [attr.aria-expanded]="otherMonthsExpanded()" aria-controls="mobile-search-other-months"
                          (mousedown)="$event.preventDefault()" (click)="otherMonthsExpanded.update(value => !value)">
                          Other months
                          <mat-icon fontSet="material-symbols-outlined" aria-hidden="true">expand_more</mat-icon>
                        </button>
                      } @else {
                        Other months
                      }
                    </div>
                    <div id="mobile-search-other-months" [hidden]="collapseOtherMonths() && !otherMonthsExpanded()">
                      @for (entry of otherResults(); track entry.month + ':' + entry.id) {
                        <ng-container *ngTemplateOutlet="mobileResult; context: { $implicit: entry }" />
                      }
                    </div>
                  }
                  @if (!results.entries.length) {
                    <p class="app-mobile-search-heading" role="status">No matching entries</p>
                  }
                }
                @case ('loading') {
                  <p class="app-mobile-search-heading" role="status">Searching entries…</p>
                }
                @case ('error') {
                  <p class="app-mobile-search-heading" role="status">Could not search entries</p>
                }
              }
            </div>
          </div>
        }
      </div>
    } @else {
      <div class="app-navbar-island w-full gap-2 px-3 max-[34rem]:gap-1 max-[34rem]:px-2 focus-within:outline-2 focus-within:outline-(--mat-sys-primary)">
        <ng-container *ngTemplateOutlet="searchIcon" />
        <input #searchInput #searchTrigger="matAutocompleteTrigger"
          class="min-w-0 w-full bg-transparent text-(--mat-sys-on-surface) outline-none placeholder:text-(--mat-sys-on-surface-variant) placeholder:opacity-75"
          aria-label="Search all entries" placeholder="Search" autocomplete="off"
          [matAutocomplete]="resultsPanel" [matAutocompleteConnectedTo]="origin()!" [value]="query()"
          (input)="onInput($event, searchInput.value)" (compositionend)="query.set(searchInput.value)">
        <ng-container *ngTemplateOutlet="clearButton; context: { closePanel: searchTrigger }" />
      </div>
      <mat-autocomplete #resultsPanel="matAutocomplete" autoActiveFirstOption panelWidth="min(24rem, calc(100dvw - 2rem))"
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
            <mat-optgroup label="Other months" class="app-search-section-break">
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
    }

    <ng-template #searchIcon>
      <mat-icon fontSet="material-symbols-outlined" class="shrink-0" [class]="query() ? 'max-[34rem]:hidden' : ''">search</mat-icon>
    </ng-template>
    <ng-template #clearButton let-trigger="closePanel">
      @if (query()) {
        <button type="button" aria-label="Clear search"
          class="grid size-6 shrink-0 self-center cursor-pointer place-items-center rounded-full text-(--mat-sys-on-surface-variant) hover:bg-(--mat-sys-surface-container-highest)"
          (mousedown)="$event.preventDefault()" (click)="resetQuery(); focusInput(); trigger?.closePanel()">
          <mat-icon fontSet="material-symbols-outlined" class="size-4! text-[16px]! leading-none! text-inherit!">close</mat-icon>
        </button>
      }
    </ng-template>
    <ng-template #mobileResult let-entry>
      <button matRipple type="button" class="app-mobile-search-result"
        [class.app-mobile-search-result-active]="entry === firstMobileResult()"
        [attr.aria-disabled]="!mobileResultsCurrent()"
        (mousedown)="$event.preventDefault()" (click)="openEntry(entry)">
        <ng-container *ngTemplateOutlet="entryLabel; context: { $implicit: entry }" />
      </button>
    </ng-template>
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
  readonly mobile = input(false);
  readonly entrySelected = output<EntrySearchResult>();
  readonly searchCancelled = output<void>();
  readonly origin = input<MatAutocompleteOrigin>();
  readonly preferredMonth = input<string>();
  readonly collapseOtherMonths = input(false);
  protected readonly query = signal('');
  protected readonly otherMonthsExpanded = signal(false);
  protected readonly categories = inject(CategoryService);
  protected readonly currency = inject(CurrencyService);
  protected readonly monthLabel = formatYearMonthToLongDate;
  protected readonly emptyInput = () => '';

  private readonly searchInput = viewChild.required<ElementRef<HTMLInputElement>>('searchInput');

  focusInput(): void {
    this.searchInput().nativeElement.focus({ preventScroll: true });
  }

  protected finishMobileSearch(event: Event, field: HTMLInputElement): void {
    if (event instanceof KeyboardEvent && event.isComposing) return;
    event.preventDefault();
    if (!field.value.trim()) {
      this.searchCancelled.emit();
      return;
    }

    const firstResult = this.firstMobileResult();
    if (firstResult) {
      void this.openEntry(firstResult);
      return;
    }
    field.blur();
  }

  protected closeEmptyMobileSearch(event: Event, field: HTMLInputElement): void {
    const dialog = field.closest('dialog');
    const next = event instanceof FocusEvent ? event.relatedTarget : null;
    // Some mobile keyboards dismiss through blur without sending Enter.
    if (dialog?.open && !field.value.trim() && !(next instanceof Node && dialog.contains(next))) {
      this.searchCancelled.emit();
    }
  }

  resetQuery(): void {
    this.query.set('');
    this.otherMonthsExpanded.set(false);
    this.searchInput().nativeElement.value = '';
  }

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
        map(entries => ({ status: 'ready' as const, entries, request })),
        catchError(() => of({ status: 'error' as const, entries: [] })),
        startWith({ status: 'loading' as const, entries: [] }),
      )),
  ), { initialValue: { status: 'idle', entries: [] } });
  protected readonly mobileDisplayState = linkedSignal({
    source: this.searchState,
    computation: (state, previous): ReturnType<typeof this.searchState> =>
      state.status === 'loading' && previous?.value.status === 'ready' ? previous.value : state,
  });
  protected readonly mobileResultsCurrent = computed(() => {
    const state = this.searchState();
    return state.status === 'ready' && state.request === this.searchRequest();
  });
  private readonly displayedEntries = computed(() => (this.mobile() ? this.mobileDisplayState() : this.searchState()).entries);
  protected readonly localHeading = computed(() => {
    const month = this.preferredMonth();
    return month ? (this.mobile() && !this.collapseOtherMonths() ? 'This month · ' : 'Viewing month · ') + this.monthLabel(month) : '';
  });
  protected readonly localResults = computed(() => this.displayedEntries().filter(entry => entry.month === this.preferredMonth()));
  protected readonly otherResults = computed(() => this.displayedEntries().filter(entry => entry.month !== this.preferredMonth()));
  protected readonly firstMobileResult = computed(() => {
    if (!this.mobileResultsCurrent()) return undefined;
    return this.localResults()[0] ??
      (this.collapseOtherMonths() && !this.otherMonthsExpanded() ? undefined : this.otherResults()[0]);
  });

  protected onInput(event: Event, value: string): void {
    if (!(event instanceof InputEvent && event.isComposing)) this.query.set(value);
  }

  protected async openEntry(entry: EntrySearchResult): Promise<void> {
    if (this.mobile()) {
      if (this.mobileResultsCurrent()) this.entrySelected.emit(entry);
      return;
    }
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
