import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AfterViewInit, ChangeDetectorRef, Component, DestroyRef, ElementRef, inject } from '@angular/core';
import { formatDate, NgTemplateOutlet } from '@angular/common';
import { FormArray, FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialog, MatDialogConfig, MatDialogModule, MatDialogRef, MatDialogState } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { MatInputModule } from '@angular/material/input';
import { v4 as uuid } from 'uuid';
import { BudgetEnvelope, SingleMonthData } from '../../models';
import { DataService } from '../../../services/data.service';
import { MobileViewportService } from '../../../services/mobile-viewport.service';
import { UiService } from '../../../services/ui.service';
import { MatDividerModule } from '@angular/material/divider';
import { changeRecurringLimit } from '../../../utils/budget-limits';
import { formatDateToYYYYMM } from '../../../utils/utils';

enum LimitScope {
  Month,
  Recurring,
}

export type EnvelopeDialogData = Pick<SingleMonthData, 'month' | 'envelopes'> & {
  createEnvelope?: true | 'draft';
  compact?: boolean;
};

export const mobileBudgetDialogOptions = {
  width: '32rem',
  maxWidth: '100dvw',
  maxHeight: 'calc(100dvh - 0.75rem)',
  position: {bottom: '0px'},
  panelClass: ['app-mobile-budget-panel', 'app-touch-sheet', 'app-sheet-slide-in'],
  autoFocus: 'dialog',
  exitAnimationDuration: 250,
} satisfies MatDialogConfig<EnvelopeDialogData>;

@Component({
  selector: 'app-envelope-dialog',
  host: {'[class.compact-budget-editor]': 'data.compact'},
  imports: [NgTemplateOutlet, MatSelectModule, ReactiveFormsModule, MatDialogModule, MatButtonModule, MatIconModule, MatFormFieldModule, MatInputModule, MatDividerModule],
  template: `
    @if (data.compact) {
      <header class="app-sheet-toolbar">
        <button mat-icon-button disableRipple class="app-sheet-dismiss" type="button" mat-dialog-close
          aria-label="Cancel" [disabled]="saving">
          <mat-icon fontSet="material-symbols-outlined">close</mat-icon>
        </button>
        <ng-container [ngTemplateOutlet]="title" />
        <ng-container [ngTemplateOutlet]="saveAction" />
      </header>
    } @else {
      <ng-container [ngTemplateOutlet]="title" />
    }
    <ng-template #title>
      <h2 mat-dialog-title>{{ data.createEnvelope ? 'New budget' : 'Budgets' }} @if (!data.createEnvelope) { <span data-sensitive-data>for {{ monthLabel }}</span> }</h2>
    </ng-template>
    <mat-dialog-content>
      @if (data.createEnvelope) {
        @for (row of rows.controls; track row) {
          @if (row.controls.id.value === newEnvelopeId) {
            <ng-container *ngTemplateOutlet="budgetFields; context: {$implicit: row}"></ng-container>
          }
        }
      } @else {
        @for (scope of scopes; track scope.global) {
          <section [attr.aria-label]="scope.label" class="envelope-group py-3">
            <h3 class="mb-2 text-lg font-bold">{{ scope.label }}</h3>
            @for (row of rowsForScope(scope.global); track row) {
              <ng-container *ngTemplateOutlet="budgetFields; context: {$implicit: row}"></ng-container>
            } @empty {
              <p class="envelope-empty">No budgets yet.</p>
            }
          </section>
          @if (!data.compact) { <mat-divider></mat-divider> }
        }
      }
      <ng-template #budgetFields let-row>
        <div class="envelope-row" [formGroup]="row">
          <div class="envelope-fields">
            <mat-form-field [appearance]="data.compact ? 'fill' : 'outline'" subscriptSizing="dynamic">
              <mat-label>Name</mat-label>
              <input matInput formControlName="name" [maxLength]="100" [readonly]="row.controls.isGlobal.value && !isNew(row.controls.id.value)">
            </mat-form-field>
            <mat-form-field [appearance]="data.compact ? 'fill' : 'outline'" subscriptSizing="dynamic">
              <mat-label>Amount</mat-label>
              <input matInput data-sensitive-data type="number" inputmode="decimal" formControlName="budget" min="0.01" step="0.01">
            </mat-form-field>
            @if (!data.createEnvelope) {
              <button mat-icon-button [disableRipple]="data.compact ?? false" type="button" class="app-button-warn" [disabled]="saving" (click)="remove(row)"
                [attr.aria-label]="'Delete ' + row.controls.name.value">
                <mat-icon fontSet="material-symbols-outlined">delete_outline</mat-icon>
              </button>
            }
          </div>
          @if (hasLimitChange(row)) {
            @if (canChangeRecurringLimit()) {
              <mat-form-field [appearance]="data.compact ? 'fill' : 'outline'" subscriptSizing="dynamic">
                <mat-label>Applies to</mat-label>
                <mat-select formControlName="scope">
                  <mat-option [value]="limitScope.Month">{{ monthLabel }} only</mat-option>
                  <mat-option [value]="limitScope.Recurring">From {{ monthLabel }} onward</mat-option>
                </mat-select>
                @if (row.controls.scope.value === limitScope.Recurring && nextChangeLabel(row.controls.id.value); as next) {
                  <mat-hint>Next scheduled limit starts in {{ next }}.</mat-hint>
                }
              </mat-form-field>
            } @else {
              <p class="envelope-empty">Applies to {{ monthLabel }} only.</p>
            }
          }
          @if (data.createEnvelope) {
            <mat-form-field [appearance]="data.compact ? 'fill' : 'outline'" subscriptSizing="dynamic">
              <mat-label>Applies to</mat-label>
              <mat-select formControlName="isGlobal">
                <mat-option [value]="false">This month only</mat-option>
                <mat-option [value]="true">Recurring from {{ monthLabel }}</mat-option>
              </mat-select>
            </mat-form-field>
          }
        </div>
      </ng-template>
      @if (!data.createEnvelope) {
        <button matButton type="button" class="mt-2" [disabled]="saving" (click)="add()">
          <mat-icon fontSet="material-symbols-outlined">add</mat-icon>Add budget
        </button>
      }
      @if (error) { <p role="alert" data-sensitive-data>{{ error }}</p> }
    </mat-dialog-content>
    @if (!data.compact) {
      <mat-dialog-actions align="end">
        <button mat-button mat-dialog-close [disabled]="saving">Cancel</button>
        <ng-container [ngTemplateOutlet]="saveAction" />
      </mat-dialog-actions>
    }
    <ng-template #saveAction>
      <button mat-flat-button type="button" [disableRipple]="data.compact ?? false"
        [class.app-button-primary]="data.compact" [disabled]="saving || rows.invalid" (click)="save()">
        {{ saving ? 'Saving…' : data.compact ? 'Save' : isDraft ? 'Add budget' : data.createEnvelope ? 'Create budget' : 'Save' }}
      </button>
    </ng-template>
  `,
  styles: `
    .envelope-row { display:flex; flex-direction:column; gap:.75rem; padding-block:.75rem 1rem; }
    .envelope-fields { display:flex; align-items:center; gap:.75rem; }
    mat-form-field { min-width:0; flex:1 1 0; }
    .envelope-empty { margin-block:.75rem; color:var(--mat-sys-on-surface-variant); }
    :host(.compact-budget-editor) {
      mat-dialog-content {
        padding: 0.5rem 1rem var(--app-sheet-bottom-padding);
        max-height: none;
        overscroll-behavior: contain;
      }

      .envelope-group {
        padding-block: 0.25rem 0.5rem;

        h3 {
          font-size: 0.875rem;
          color: var(--mat-sys-on-surface-variant);
          margin-block-end: 0.25rem;
        }
      }

      .envelope-group + .envelope-group {
        margin-block-start: 0.5rem;
        padding-block-start: 0.75rem;
        border-block-start: 1px solid color-mix(in srgb, CanvasText 14%, transparent);
      }

      .envelope-row {
        gap: 0.5rem;
        padding-block: 0.375rem;
      }

      .envelope-fields {
        display: grid;
        grid-template-columns: minmax(0, 3fr) minmax(0, 2fr) auto;
        gap: 0.375rem;
      }

    }

    @media(max-width:480px) {
      .envelope-fields { flex-wrap:wrap; }
      mat-form-field { flex-basis:calc(50% - 2rem); }
    }
  `,
})
export class EnvelopeDialogComponent implements AfterViewInit {
  readonly data = inject<EnvelopeDialogData>(MAT_DIALOG_DATA);
  protected readonly isDraft = this.data.createEnvelope === 'draft';
  readonly monthLabel = 'month' in this.data ? formatDate(`${this.data.month}-01T12:00:00`, 'MMMM yyyy', 'en-US') : '';
  private readonly fb = inject(FormBuilder).nonNullable;
  private readonly service = inject(DataService);
  private globalBase = this.service.globalEnvelopes();
  protected readonly limitScope = LimitScope;
  private readonly uiService = inject(UiService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly changeDetector = inject(ChangeDetectorRef);
  private readonly dialog = inject(MatDialog);
  private readonly ref = inject(MatDialogRef<EnvelopeDialogComponent>);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly viewport = inject(MobileViewportService);

  ngAfterViewInit(): void {
    if (!this.data.compact) return;
    const panel = this.host.nativeElement.closest<HTMLElement>('.app-mobile-budget-panel');
    const content = this.host.nativeElement.querySelector<HTMLElement>('mat-dialog-content');
    if (panel && content) {
      this.destroyRef.onDestroy(this.viewport.keepSheetFieldVisible(panel, content, {
        enabled: () => !this.saving && !this.ref.disableClose && this.ref.getState() === MatDialogState.OPEN,
        dismiss: () => {
          this.ref.close();
          return true;
        },
      }));
    }
  }
  private group(envelope: BudgetEnvelope) {
    return this.fb.group({id: envelope.id, isGlobal: envelope.isGlobal ?? false, name: [envelope.name, [Validators.required, Validators.pattern(/\S/)]],
      budget: [envelope.budget, [Validators.required, Validators.min(0.01)]], scope: LimitScope.Month});
  }
  protected readonly newEnvelopeId = this.data.createEnvelope ? uuid() : undefined;
  private base = this.data.envelopes ?? [];
  readonly rows = new FormArray([
    ...(this.isDraft ? [] : this.base),
    ...(this.newEnvelopeId ? [{id: this.newEnvelopeId, name: '', budget: 500, isGlobal: false}] : []),
  ].map(envelope => this.group(envelope)));
  readonly scopes = [
    {global:false, label:'This month only'},
    {global:true, label:'Recurring budgets'},
  ];
  rowsForScope(isGlobal: boolean) { return this.rows.controls.filter(row => row.controls.isGlobal.value === isGlobal); }
  isNew(id: string) { return !this.base.some(row => row.id === id); }
  protected hasLimitChange(row: ReturnType<EnvelopeDialogComponent['group']>): boolean {
    const {id, isGlobal, budget} = row.getRawValue();
    return isGlobal && !this.isNew(id) && this.base.find(item => item.id === id)?.budget !== budget;
  }
  protected canChangeRecurringLimit(): boolean {
    return 'month' in this.data && this.data.month >= formatDateToYYYYMM(new Date());
  }
  protected nextChangeLabel(id: string): string {
    if (!('month' in this.data)) return '';
    const {month} = this.data;
    const schedule = this.globalBase.find(item => item.id === id)?.limitChanges ?? {};
    const next = Object.keys(schedule).filter(start => start > month).sort()[0];
    return next ? formatDate(`${next}-01T12:00:00`, 'MMMM yyyy', 'en-US') : '';
  }
  saving = false;
  error = '';
  add(): void {
    if (this.data.createEnvelope) return;
    this.dialog.open<EnvelopeDialogComponent, typeof this.data, BudgetEnvelope>(EnvelopeDialogComponent, {
      data: {...this.data, envelopes: this.rows.getRawValue(), createEnvelope: 'draft'},
      ...(this.data.compact ? mobileBudgetDialogOptions : {width: '32rem', maxWidth: '95dvw'}),
    }).afterClosed().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(budget => {
      if (!budget) return;
      this.rows.push(this.group(budget));
      this.error = '';
      this.changeDetector.markForCheck();
    });
  }
  protected remove(row: ReturnType<EnvelopeDialogComponent['group']>): void {
    if (this.saving || this.data.createEnvelope) return;
    const {month} = this.data;
    const id = row.controls.id.value;
    const removeRow = () => {
      const index = this.rows.controls.indexOf(row);
      if (index >= 0) {
        this.rows.removeAt(index);
        this.changeDetector.markForCheck();
      }
    };
    if (this.isNew(id)) {
      removeRow();
      return;
    }

    this.uiService.openConfirmDialog({
      title: `Delete “${row.controls.name.value.trim() || 'Untitled budget'}”?`,
      message: row.controls.isGlobal.value
        ? 'This budget will be deleted from every month.'
        : `This budget will be deleted from ${this.monthLabel}.`,
      cancelLabel: 'Cancel',
      confirmLabel: 'Delete',
      confirmColor: 'warn',
    }, '440px', 'auto').pipe(takeUntilDestroyed(this.destroyRef)).subscribe(async confirmed => {
      if (confirmed !== true || this.saving || !this.rows.controls.includes(row)) return;
      this.saving = true;
      this.error = '';
      this.rows.disable();
      this.ref.disableClose = true;
      this.changeDetector.markForCheck();
      try {
        if (row.controls.isGlobal.value) {
          await this.service.saveGlobalEnvelopes(this.globalBase.filter(item => item.id !== id), this.globalBase);
          this.globalBase = this.service.globalEnvelopes();
        } else {
          await this.service.deleteLocalEnvelope(month, id);
        }
        this.base = this.base.filter(item => item.id !== id);
        removeRow();
      } catch {
        this.error = 'Could not delete the budget. Try again.';
      } finally {
        this.saving = false;
        this.rows.enable();
        this.ref.disableClose = false;
        this.changeDetector.markForCheck();
      }
    });
  }
  async save() {
    if (this.rows.invalid || this.saving) return;
    const rows = this.rows.getRawValue();
    const envelopes = rows.map(({scope, ...row}) => ({...row, name: row.name.trim()}));
    if (this.data.createEnvelope === 'draft') {
      const [budget] = envelopes;
      if (this.base.some(row => !!row.isGlobal === budget.isGlobal
          && row.name.trim().toLowerCase() === budget.name.toLowerCase())) {
        this.error = 'Choose a different name for each budget.';
        return;
      }
      this.ref.close(budget);
      return;
    }
    if (new Set(envelopes.map(row => `${row.isGlobal}:${row.name.toLowerCase()}`)).size !== envelopes.length) {
      this.error = 'Choose a different name for each budget.'; return;
    }
    const {month} = this.data;
    const created = envelopes.find(row => row.id === this.newEnvelopeId);
    const globals = [...this.globalBase];
    let globalsChanged = false;
    for (const [index, envelope] of envelopes.entries()) {
      if (!envelope.isGlobal) continue;
      const position = globals.findIndex(item => item.id === envelope.id);
      if (position === -1) {
        globals.push({...envelope, startsIn: month});
      } else {
        if (this.base.find(item => item.id === envelope.id)?.budget === envelope.budget) continue;
        const previous = globals[position];
        if (rows[index].scope === LimitScope.Recurring && this.canChangeRecurringLimit()) {
          const monthlyOverrides = {...previous.monthlyOverrides};
          delete monthlyOverrides[month];
          globals[position] = changeRecurringLimit({...previous, monthlyOverrides}, month, envelope.budget);
        } else {
          globals[position] = {...previous, monthlyOverrides: {...previous.monthlyOverrides, [month]: envelope.budget}};
        }
      }
      globalsChanged = true;
    }
    this.saving = true; this.error = ''; this.rows.disable(); this.ref.disableClose = true;
    try { await this.service.saveEnvelopes(month,
      envelopes.filter(row => !row.isGlobal).map(({isGlobal, ...row}) => row),
      globalsChanged ? globals : undefined,
      globalsChanged ? this.globalBase : undefined);
      this.ref.close(created ? {envelopeId: created.id} : true); }
    catch { this.error = 'Could not save budgets. Your changes are still here; try again.'; }
    finally {
      this.saving = false;
      this.rows.enable();
      this.ref.disableClose = false;
      this.changeDetector.markForCheck();
    }
  }
}
