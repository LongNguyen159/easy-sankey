import { add, bignumber } from 'mathjs';
import { AnimateContentHeightDirective } from '../../../directives/animate-content-height.directive';
import { AsyncPipe, CurrencyPipe, formatCurrency, NgTemplateOutlet, TitleCasePipe } from '@angular/common';
import { ChangeDetectorRef, Component, computed, DestroyRef, ElementRef, inject, LOCALE_ID, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatExpansionModule } from '@angular/material/expansion';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatMenuModule } from '@angular/material/menu';
import { MatInputModule } from '@angular/material/input';
import { MatSelect, MatSelectModule } from '@angular/material/select';
import { GlassSwitchBarDirective } from '../../../base-components/glass-switch-bar.directive';
import { provideNativeDateAdapter } from '@angular/material/core';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatDividerModule } from '@angular/material/divider';
import { MatIconModule } from '@angular/material/icon';
import { catchError, filter, firstValueFrom, merge, of, startWith, Subject, switchMap, timer } from 'rxjs';
import { v4 as uuid } from 'uuid';
import { DATABASE_CLIENT } from '../../../data/database';
import { webRuntime } from '../../../data/web-runtime';
import { WebDriveConflictDialogComponent } from '../drive-attention-dialog/web-drive-conflict-dialog.component';
import { CategoryService } from '../../../services/category.service';
import { ColorService } from '../../../services/color.service';
import { CurrencyService } from '../../../services/currency.service';
import { DataService, DuplicateEntryError } from '../../../services/data.service';
import { DialogsService } from '../../../services/dialogs.service';
import { LogsService } from '../../../services/logs.service';
import { UiService } from '../../../services/ui.service';
import { monthlyLimit } from '../../../utils/budget-limits';
import { formatYearMonthToLongDate, processStringAmountToNumber } from '../../../utils/utils';
import { EntryType, isCashOutflow, UserDefinedLink } from '../../models';

export interface RecurringEntrySheetOptions {
  types: readonly EntryType[];
  save: (entry: UserDefinedLink) => Promise<void>;
}

export interface MobileEntrySheetData {
  month: string;
  entry?: UserDefinedLink;
  recurring?: RecurringEntrySheetOptions;
}

export function parseMobileAmount(text: string): number | null {
  const value = text.trim();
  const amount = /^(?:\d+(?:[.,]\d+)?|[.,]\d+)$/.test(value)
    ? Number(value.replace(',', '.'))
    : processStringAmountToNumber(value.replace(/(^|[+\s-])([.,])(?=\d)/g, (_, prefix, separator) => `${prefix}0${separator}`));
  return amount !== null && Number.isFinite(amount) && amount >= 0 ? amount : null;
}

@Component({
  selector: 'app-mobile-entry-sheet',
  imports: [
    AnimateContentHeightDirective,
    AsyncPipe, CurrencyPipe, FormsModule, GlassSwitchBarDirective, MatAutocompleteModule, MatButtonModule, MatButtonToggleModule, MatDialogModule,
    MatDividerModule, MatExpansionModule, MatFormFieldModule, MatIconModule, MatInputModule, MatMenuModule, MatSelectModule,
    NgTemplateOutlet, TitleCasePipe,
  ],
  providers: [provideNativeDateAdapter()],
  templateUrl: './mobile-entry-sheet.component.html',
  styleUrl: './mobile-entry-sheet.component.scss',
})
export class MobileEntrySheetComponent {
  private readonly changeDetector = inject(ChangeDetectorRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly ref = inject(MatDialogRef<MobileEntrySheetComponent, string>);
  private readonly data = inject<MobileEntrySheetData>(MAT_DIALOG_DATA);
  private readonly database = inject(DATABASE_CLIENT);
  private readonly locale = inject(LOCALE_ID);
  protected readonly currency = inject(CurrencyService);
  private readonly service = inject(DataService);
  protected readonly logs = inject(LogsService);
  private readonly dialog = inject(MatDialog);
  private readonly dialogs = inject(DialogsService);
  protected readonly web = webRuntime;
  private readonly ui = inject(UiService);
  private readonly destroy = inject(DestroyRef);
  private readonly amountInput = viewChild<ElementRef<HTMLInputElement>>('amountInput');
  private readonly editNameButton = viewChild('editNameButton', { read: ElementRef<HTMLButtonElement> });
  protected readonly categories = inject(CategoryService);
  protected readonly theme = inject(ColorService);
  protected readonly original = this.data.entry;
  protected readonly recurring = this.data.recurring;
  private readonly id = this.original?.id ?? uuid();
  private createdAt?: number;
  private pendingAddition?: { month: string; input: UserDefinedLink; existing: UserDefinedLink; updated: UserDefinedLink; expression: string };
  private readonly initialAmount = this.original?.value?.toLocaleString('en-US', {
    useGrouping: false, maximumSignificantDigits: 21,
  }) ?? '';

  protected readonly amount = signal(this.initialAmount);
  protected readonly calculatedAmount = computed(() => parseMobileAmount(this.amount()));
  protected readonly showAmountTotal = computed(() => /[+\s-]/.test(this.amount().trim()) && this.calculatedAmount() !== null);
  protected readonly amountOperators = [
    { value: '+', icon: 'add', label: 'Insert plus' },
    { value: '-', icon: 'remove', label: 'Insert minus' },
  ] as const;
  protected readonly name = signal(this.original?.target ?? '');
  private readonly suggestingNames = signal(false);
  private readonly nameQuery = new Subject<{ month: string; prefix: string } | null>();
  private readonly earlierNames = toSignal(this.nameQuery.pipe(
    switchMap(query => query ? timer(180).pipe(
      switchMap(() => this.database.api.entries.suggestNames(query)),
      catchError(() => of([])),
      startWith([]),
    ) : of([])),
  ), { initialValue: [] });
  private readonly initialType = this.original?.type || this.recurring?.types[0] || EntryType.Expense;
  protected readonly type = signal(this.initialType);
  protected readonly category = signal(this.original?.source ?? '');
  protected readonly selectedCategory = computed(() => this.categories.get(this.category()));
  protected readonly budget = signal(this.original?.envelopeId ?? '');
  protected readonly month = this.data.month;
  protected readonly monthLabel = formatYearMonthToLongDate;
  protected readonly typeOptions = this.recurring?.types
    ?? [EntryType.Expense, EntryType.Income, EntryType.Investment, EntryType.Tax];
  protected readonly primaryTypes: readonly EntryType[] = this.typeOptions
    .filter(option => option === EntryType.Expense || option === EntryType.Income);
  protected readonly additionalTypes = this.typeOptions.filter(option => !this.primaryTypes.includes(option));
  protected readonly additionalType = signal<EntryType | undefined>(
    this.additionalTypes.includes(this.initialType) ? this.initialType : undefined,
  );
  protected readonly selectedTypeSegment = computed(() => this.additionalType() === this.type() ? 'additional' : this.type());
  protected readonly eligible = computed(() => isCashOutflow(this.type()));
  protected readonly legacyParent = computed(() => {
    const source = this.original?.source;
    return source && !this.categories.get(source) ? source : '';
  });
  private readonly months = toSignal(this.service.getAllMonthsData());
  protected readonly nameSuggestions = computed(() => {
    const query = this.name().trim().toLowerCase();
    if (!this.suggestingNames() || Array.from(query).length < 2 || this.service.isDemo()) return [];
    const type = this.type();
    const currentNames = (this.months()?.[this.month]?.rawInput ?? [])
      .filter(entry => entry.id !== this.id)
      .map(entry => ({ name: entry.target, type: entry.type }));
    const matches = new Map<string, string>();
    for (const candidate of [...currentNames, ...this.earlierNames()]) {
      const normalized = candidate.name.trim().toLowerCase();
      if (candidate.type === type && normalized.includes(query) && !matches.has(normalized)) {
        matches.set(normalized, candidate.name);
      }
    }
    return [...matches.values()].slice(0, 8);
  });
  protected readonly budgetSections = computed(() => {
    if (this.recurring) {
      const budgets = this.service.globalEnvelopes();
      return budgets.length ? [{ label: 'Recurring', budgets }] : [];
    }
    const month = this.month;
    const local = this.months()?.[month]?.envelopes?.filter(budget => !budget.isGlobal) ?? [];
    const recurring = this.service.globalEnvelopes().filter(budget => !budget.startsIn || budget.startsIn <= month);
    return [
      { label: 'This month only', budgets: local },
      { label: 'Recurring', budgets: recurring.map(budget => ({ ...budget, budget: monthlyLimit(budget, month) })) },
    ].filter(section => section.budgets.length);
  });
  private readonly budgets = computed(() => this.budgetSections().flatMap(section => section.budgets));
  protected readonly selectedBudgetName = computed(() => this.budgets().find(budget => budget.id === this.budget())?.name);
  protected readonly editingName = signal(false);
  protected readonly saving = signal(false);
  protected readonly error = signal('');
  private confirming = false;

  private readonly dirty = computed(() => this.amount() !== this.initialAmount
    || this.name() !== (this.original?.target ?? '')
    || this.type() !== this.initialType
    || this.category() !== (this.original?.source ?? '')
    || this.budget() !== (this.original?.envelopeId ?? ''));

  constructor() {
    merge(
      this.ref.backdropClick(),
      this.ref.keydownEvents().pipe(filter(event => {
        if (event.key !== 'Escape' || event.defaultPrevented) return false;
        event.preventDefault();
        if (this.editingName() && !this.saving()) {
          this.cancelNameEdit();
          return false;
        }
        return true;
      })),
    ).pipe(takeUntilDestroyed(this.destroy)).subscribe(() => void this.dismiss());

    // Refreshes can run while the form is open. The save checks the original entry.
    this.destroy.onDestroy(this.service.allowDriveRefreshInDialog(this.ref.id));
  }

  private focusAmount(): void {
    this.amountInput()?.nativeElement.focus({ preventScroll: true });
  }

  protected insertAmountOperator(field: HTMLInputElement, operator: string): void {
    field.focus({ preventScroll: true });
    let start = field.selectionStart ?? field.value.length;
    let end = field.selectionEnd ?? start;
    // Include adjacent operators, with or without spaces around the caret.
    start -= field.value.slice(0, start).match(/[+-][+-\s]*$/)?.[0].length ?? 0;
    end += field.value.slice(end).match(/^\s*[+-][+-\s]*/)?.[0].length ?? 0;
    field.setRangeText(operator, start, end, 'end');
    field.dispatchEvent(new Event('input', { bubbles: true }));
  }

  protected advanceFromAmount(event: Event): void {
    if (this.original) return;
    event.preventDefault();
    this.focusName();
  }

  protected editName(): void {
    if (this.original && !this.editingName()) {
      this.editingName.set(true);
      // Focus during the tap so mobile Safari can open the keyboard.
      this.changeDetector.detectChanges();
    }
    this.focusName();
  }

  private focusName(): void {
    this.host.nativeElement.querySelector<HTMLInputElement>('[data-mobile-name]')?.focus({ preventScroll: true });
  }

  protected cancelNameEdit(): void {
    if (!this.original || this.saving()) return;
    this.selectName(this.original.target);
    this.editingName.set(false);
    this.changeDetector.detectChanges();
    this.editNameButton()?.nativeElement.focus({ preventScroll: true });
  }

  protected suggestNames(input: HTMLInputElement, event: Event): void {
    if (this.recurring || (event instanceof InputEvent && event.isComposing)) return;
    this.suggestingNames.set(true);
    const prefix = input.value.trim();
    this.nameQuery.next(Array.from(prefix).length >= 2 && !this.service.isDemo()
      ? { month: this.month, prefix }
      : null);
  }

  protected selectName(name: string): void {
    this.name.set(name);
    this.suggestingNames.set(false);
    this.nameQuery.next(null);
  }

  protected selectType(type: EntryType): void {
    if (this.additionalTypes.includes(type)) this.additionalType.set(type);
    this.type.set(type);
  }

  protected selectTypeSegment(segment: EntryType | 'additional'): void {
    const type = segment === 'additional' ? this.additionalType() : segment;
    if (type !== undefined) this.selectType(type);
  }

  protected selectBudget(value: string | null, select: MatSelect): void {
    if (value === null) {
      select.value = this.budget();
      this.manageBudgets();
    } else {
      this.budget.set(value);
    }
  }

  protected manageBudgets(): void {
    const envelopes = this.months()?.[this.month]?.envelopes ?? [];
    this.dialogs.openBudgets({ month: this.month, envelopes }, true);
  }

  canDismiss(): boolean {
    return !this.saving() && !this.confirming;
  }

  async dismiss(result?: 'reveal-in-list'): Promise<void> {
    if (!this.canDismiss()) return;
    if (this.dirty()) {
      this.confirming = true;
      try {
        const discard = await firstValueFrom(this.ui.openConfirmDialog({
          title: 'Discard changes?',
          message: 'Your changes to this entry have not been saved.',
          confirmLabel: 'Discard',
          cancelLabel: 'Keep editing',
        }, 'min(24rem, calc(100dvw - 2rem))', 'auto'));
        if (!discard) return;
      } finally {
        this.confirming = false;
      }
    }
    this.ref.close(result);
  }

  protected reviewDrive(): void {
    const runtime = this.web();
    if (runtime) WebDriveConflictDialogComponent.open(this.dialog, runtime);
  }

  protected async save(): Promise<void> {
    if (this.saving() || this.confirming) return;
    this.error.set('');
    const value = this.calculatedAmount();
    const target = this.name().trim();
    if (value === null) {
      this.error.set('Enter a non-negative amount or calculation, such as 12.50 + 3 - 1.');
      this.focusAmount();
      return;
    }
    if (!target) {
      this.error.set('Enter a name for this entry.');
      this.editName();
      return;
    }
    const envelopeId = this.budget();
    if (this.eligible() && envelopeId && !this.budgets().some(budget => budget.id === envelopeId)) {
      this.budget.set('');
      this.error.set('This budget is no longer available. Choose another budget or save without one.');
      return;
    }

    const entry: UserDefinedLink = {
      ...this.original,
      id: this.id,
      value,
      target,
      type: this.type(),
      source: this.eligible() ? this.category() : '',
      envelopeId: this.eligible() ? envelopeId || null : null,
    };
    if (!this.original) entry.lastEditedAt = this.createdAt ??= Date.now();

    this.saving.set(true);
    try {
      if (this.recurring) await this.recurring.save({ ...entry, isFixCost: true });
      else if (!await this.saveEntry(entry)) return;
      this.ref.close(this.month);
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (message.includes('Entry changed')) {
        this.error.set('This entry changed elsewhere. Close and reopen it to see the latest values.');
      } else if (message.includes('Missing envelope')) {
        this.budget.set('');
        this.error.set('This budget is no longer available. Save without it or choose another budget.');
      } else {
        this.error.set(message || 'Could not save this entry. Try again.');
      }
    } finally {
      this.saving.set(false);
    }
  }

  private async saveEntry(entry: UserDefinedLink): Promise<boolean> {
    const month = this.month;
    const pending = this.pendingAddition;
    if (pending && pending.month === month && pending.input.target === entry.target
      && pending.input.type === entry.type && pending.input.value === entry.value) {
      await this.saveAddition(pending);
      return true;
    }
    this.pendingAddition = undefined;

    try {
      await this.service.saveSingleEntry(month, entry, this.original, this.amount().trim());
    } catch (error) {
      if (!(error instanceof DuplicateEntryError) || this.original || error.existing.type !== entry.type
        || (entry.type !== EntryType.Expense && entry.type !== EntryType.Income)) throw error;

      const existing = error.existing;
      const currency = this.currency.getSelectedCurrency();
      const symbol = this.currency.getCurrencySymbol(currency) || currency;
      const current = formatCurrency(existing.value, this.locale, symbol, currency);
      const addition = formatCurrency(entry.value, this.locale, symbol, currency);
      const combinedValue = Number(add(bignumber(existing.value.toString()), bignumber(entry.value.toString())).toString());
      const confirmed = await firstValueFrom(this.ui.openConfirmDialog({
        title: `${existing.target} already exists`,
        message: `Combine ${current} and ${addition}? The existing entry’s category and budget will be kept.`,
        confirmLabel: 'Combine values',
        confirmTotal: formatCurrency(combinedValue, this.locale, symbol, currency),
        cancelLabel: 'Keep editing',
      }, 'min(24rem, calc(100dvw - 2rem))', 'auto'));
      if (!confirmed) return false;

      this.pendingAddition = {
        month,
        input: entry,
        existing,
        updated: { ...existing, value: combinedValue, lastEditedAt: Date.now() },
        expression: `${existing.value} + ${entry.value}`,
      };
      await this.saveAddition(this.pendingAddition);
    }
    return true;
  }

  private async saveAddition(addition: NonNullable<MobileEntrySheetComponent['pendingAddition']>): Promise<void> {
    try {
      // Retry the confirmed total against the same snapshot if refreshing after the write failed.
      await this.service.saveSingleEntry(addition.month, addition.updated, addition.existing, addition.expression);
    } catch (error) {
      if (error instanceof Error && /Entry changed|entry was deleted/i.test(error.message)) {
        this.pendingAddition = undefined;
        throw new Error('The existing entry has changed. Tap Save to check its current amount.');
      }
      throw error;
    }
  }
}
