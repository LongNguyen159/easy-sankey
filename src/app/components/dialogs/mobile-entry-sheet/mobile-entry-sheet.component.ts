import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectorRef, Component, computed, DestroyRef, ElementRef, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatExpansionModule } from '@angular/material/expansion';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { GlassSwitchBarDirective } from '../../../base-components/glass-switch-bar.directive';
import { provideNativeDateAdapter } from '@angular/material/core';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { filter, firstValueFrom, merge } from 'rxjs';
import { v4 as uuid } from 'uuid';
import { webRuntime } from '../../../data/web-runtime';
import { WebDriveConflictDialogComponent } from '../drive-attention-dialog/web-drive-conflict-dialog.component';
import { CategoryService } from '../../../services/category.service';
import { ColorService } from '../../../services/color.service';
import { DataService } from '../../../services/data.service';
import { UiService } from '../../../services/ui.service';
import { formatDateToYYYYMM, formatYearMonthToLongDate, formatYYYYMMtoDate } from '../../../utils/utils';
import { EntryType, isCashOutflow, UserDefinedLink } from '../../models';
import { MonthCalendarComponent } from '../../month-calendar/month-calendar.component';

export interface MobileEntrySheetData {
  month: string;
  entry?: UserDefinedLink;
}

export function parseMobileAmount(text: string): number | null {
  const value = text.trim();
  if (!/^(?:\d+(?:[.,]\d+)?|[.,]\d+)$/.test(value)) return null;
  const amount = Number(value.replace(',', '.'));
  return Number.isFinite(amount) ? amount : null;
}

@Component({
  selector: 'app-mobile-entry-sheet',
  imports: [
    FormsModule, GlassSwitchBarDirective, MatButtonModule, MatButtonToggleModule, MatDialogModule,
    MatExpansionModule, MatFormFieldModule, MatIconModule, MatInputModule, MatMenuModule, MatSelectModule,
    MonthCalendarComponent, NgTemplateOutlet,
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
  private readonly service = inject(DataService);
  private readonly dialog = inject(MatDialog);
  protected readonly web = webRuntime;
  private readonly ui = inject(UiService);
  private readonly destroy = inject(DestroyRef);
  private readonly amountInput = viewChild<ElementRef<HTMLInputElement>>('amountInput');
  private readonly editNameButton = viewChild('editNameButton', { read: ElementRef<HTMLButtonElement> });
  protected readonly categories = inject(CategoryService);
  protected readonly theme = inject(ColorService);
  protected readonly original = this.data.entry;
  private readonly id = this.original?.id ?? uuid();
  private createdAt?: number;
  private readonly initialAmount = this.original?.value.toLocaleString('en-US', {
    useGrouping: false, maximumSignificantDigits: 21,
  }) ?? '';

  protected readonly amount = signal(this.initialAmount);
  protected readonly name = signal(this.original?.target ?? '');
  protected readonly type = signal(this.original?.type ?? EntryType.Expense);
  protected readonly category = signal(this.original?.source ?? '');
  protected readonly selectedCategory = computed(() => this.categories.get(this.category()));
  protected readonly budget = signal(this.original?.envelopeId ?? '');
  protected readonly month = signal(this.data.month);
  protected readonly monthDate = computed(() => formatYYYYMMtoDate(this.month()));
  protected readonly monthLabel = formatYearMonthToLongDate;
  protected readonly entryType = EntryType;
  protected readonly eligible = computed(() => isCashOutflow(this.type()));
  protected readonly legacyParent = computed(() => {
    const source = this.original?.source;
    return source && !this.categories.get(source) ? source : '';
  });
  private readonly months = toSignal(this.service.getAllMonthsData());
  protected readonly budgetSections = computed(() => {
    const month = this.month();
    const local = this.months()?.[month]?.envelopes?.filter(budget => !budget.isGlobal) ?? [];
    const recurring = this.service.globalEnvelopes().filter(budget => !budget.startsIn || budget.startsIn <= month);
    return [
      { label: 'Recurring', budgets: recurring },
      { label: 'This month only', budgets: local },
    ].filter(section => section.budgets.length);
  });
  private readonly budgets = computed(() => this.budgetSections().flatMap(section => section.budgets));
  protected readonly editingName = signal(false);
  protected readonly saving = signal(false);
  protected readonly error = signal('');
  private confirming = false;

  private readonly dirty = computed(() => this.amount() !== this.initialAmount
    || this.name() !== (this.original?.target ?? '')
    || this.type() !== (this.original?.type ?? EntryType.Expense)
    || this.category() !== (this.original?.source ?? '')
    || this.budget() !== (this.original?.envelopeId ?? '')
    || this.month() !== this.data.month);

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

  focusAmount(): void {
    this.amountInput()?.nativeElement.focus({ preventScroll: true });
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
    this.name.set(this.original.target);
    this.editingName.set(false);
    this.changeDetector.detectChanges();
    this.editNameButton()?.nativeElement.focus({ preventScroll: true });
  }

  protected selectType(type: EntryType): void {
    this.type.set(type);
  }

  protected selectMonth(date: Date): void {
    this.month.set(formatDateToYYYYMM(date));
    if (!this.budgets().some(budget => budget.id === this.budget())) this.budget.set('');
  }

  protected async dismiss(): Promise<void> {
    if (this.saving() || this.confirming) return;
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
    this.ref.close();
  }

  protected reviewDrive(): void {
    const runtime = this.web();
    if (runtime) WebDriveConflictDialogComponent.open(this.dialog, runtime);
  }

  protected async save(): Promise<void> {
    if (this.saving() || this.confirming) return;
    this.error.set('');
    const value = parseMobileAmount(this.amount());
    const target = this.name().trim();
    if (value === null) {
      this.error.set('Enter an amount like 12.50 or 12,50.');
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
      await this.service.saveSingleEntry(this.month(), entry, this.original);
      this.ref.close(this.month());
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
}
