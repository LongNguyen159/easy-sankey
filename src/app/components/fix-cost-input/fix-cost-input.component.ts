import { MatRipple } from '@angular/material/core';
import { webRuntime } from '../../data/web-runtime';
import {FixedCostService} from '../../services/fixed-cost.service';
import { Component, ChangeDetectionStrategy, computed, inject, signal } from '@angular/core';
import { CdkDrag, CdkDragHandle, CdkDropList } from '@angular/cdk/drag-drop';
import { InputListComponent } from '../input-list/input-list.component';
import { FormBuilder, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { MatIconModule } from '@angular/material/icon';
import { CommonModule } from '@angular/common';
import { MatInputModule } from '@angular/material/input';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { GlassSwitchBarDirective } from '../../base-components/glass-switch-bar.directive';
import { CategorySelectComponent } from '../category-select/category-select.component';
import { MatDividerModule } from '@angular/material/divider';
import { MatMenuModule } from '@angular/material/menu';
import { MatTabsModule } from '@angular/material/tabs';
import { EntryType, UserDefinedLink } from '../models';
import { debounceTime, takeUntil, tap } from 'rxjs';
import { ErrorCardComponent } from "../error-card/error-card.component";
import { MatTooltipModule } from '@angular/material/tooltip';
import { AmountSortComponent } from '../amount-sort/amount-sort.component';
import { amountSortLabels, amountSortOptions, resolveAmountSort, sortByAmount, type AmountSort } from '../../utils/amount-sort';
import { MobileEntryRowComponent } from '../mobile-entry-row/mobile-entry-row.component';
import { MobileEntryService } from '../../services/mobile-entry.service';
import { MobileLayoutService } from '../../services/mobile-layout.service';


@Component({
    selector: 'app-fix-cost-input',
    imports: [MatRipple, MatButtonModule,
        MatButtonToggleModule,
        GlassSwitchBarDirective,
        ReactiveFormsModule,
        CommonModule,
        MatInputModule,
        MatFormFieldModule,
        MatSelectModule,
        MatIconModule,
        CategorySelectComponent,
        ErrorCardComponent,
        MatTooltipModule,
        MatDividerModule,
        MatMenuModule,
        MatTabsModule,
        CdkDrag,
        CdkDragHandle,
        CdkDropList,
        AmountSortComponent,
        MobileEntryRowComponent
    ],
    templateUrl: './fix-cost-input.component.html',
    changeDetection: ChangeDetectionStrategy.Eager,
    styleUrl: './fix-cost-input.component.scss'
})
export class FixCostInputComponent extends InputListComponent {
  protected readonly recurringTypes = this.linkTypes.filter(type => type !== EntryType.Investment);
  private fixedCosts=inject(FixedCostService);
  protected readonly globalBudgets = this.dataService.globalEnvelopes;
  protected readonly saveStatus = signal<'Saving…' | 'Saved' | ''>('');
  protected readonly templateEditorStatus = computed(() => webRuntime() ? this.saveStatus() : this.syncStatus.editorStatus(this.saveStatus()));
  protected readonly section = signal<'fixed' | 'investments'>('fixed');
  protected readonly mobile = inject(MobileLayoutService).active;
  protected readonly reordering = signal(false);
  protected readonly mobileHelpOpen = signal(false);
  protected readonly sortOptions = amountSortOptions;
  protected readonly sortLabels = amountSortLabels;
  private readonly mobileEntries = inject(MobileEntryService);
  private saveVersion = 0;
  private applyingMobileChange = false;
  private unregisterTemplates?: () => unknown;
  protected sortOrder = resolveAmountSort(this.preferences.read('fixCostSort'));
  protected editingAmount?: { row: FormGroup; value: number };
  fixCostsInfoTooltip = 'Use "Apply Monthly Recurring" or "Update Monthly Recurring" in Edit Input to apply these templates to a month.'

  constructor(fb: FormBuilder) {
    super(fb); // Pass FormBuilder to the parent constructor
  }

  override ngOnInit() {
    if (this.entryView === 'budget') this.entryView = 'costType';
    this.loadTemplates();
    this.unregisterTemplates = this.dataService.registerEditor(async () => {
      if (this.applyingMobileChange || (this.mobile() && this.saveStatus() === 'Saving…')) return false;
      if (!this.templatesChanged()) return true;
      if (!this.linkForm.valid) return false;
      await this.saveTemplates();
      return true;
    }, () => this.saveStatus() !== 'Saving…' && !this.templatesChanged());
    this.dataService.driveRefreshed$.pipe(takeUntil(this.componentDestroyed$)).subscribe(() => {
      if (this.saveStatus() === 'Saving…' || this.templatesChanged()) return;
      this.loadTemplates();
      this.changeDetector.markForCheck();
    });

    this.linkForm.valueChanges.pipe(
      tap(() => {
        this.saveVersion++;
        this.web()?.storeDraft('recurring', this.linkArray.getRawValue());
        this.saveStatus.set('');
      }),
      takeUntil(this.componentDestroyed$),
      debounceTime(250),
    ).subscribe(async () => {
     
      if (this.linkForm.valid && this.templatesChanged()) {
        await this.saveTemplates();
      }
    })    
  }

  private loadTemplates(): void {
    const links = this.dataService.isDemo()
      ? this.dataService.demoLinks.filter(item => item.isFixCost)
      : this.dataService.retrieveFixCostsLinks();
    this.linkArray.clear({ emitEvent: false });
    this.newEntries.clear();
    for (const link of links) {
      this.linkArray.push(this._createLinkGroup({ ...link, isFixCost: true }), { emitEvent: false });
    }
    this.initialFormState = this.linkArray.getRawValue() as UserDefinedLink[];
    const draft = this.web()?.draft<UserDefinedLink>('recurring');
    if (draft) {
      this.linkArray.clear({ emitEvent: false });
      for (const link of draft) {
        this.linkArray.push(this._createLinkGroup(link), { emitEvent: false });
      }
      this.web()?.storeDraft('recurring', this.linkArray.getRawValue());
    }
    this.linkForm.markAsPristine();
    this.taxNodeExists = this._hasTaxNode(this.linkArray.getRawValue() as UserDefinedLink[]);
    this.editingAmount = undefined;
    this.saveStatus.set('');
  }

  private templatesChanged(): boolean {
    return JSON.stringify(this.linkArray.getRawValue()) !== JSON.stringify(this.initialFormState);
  }

  override addLink(): FormGroup {
    this.groupCompletedDrafts();
    return super.addLink(this.section() === 'investments' ? EntryType.Investment : undefined);
  }

  protected selectMobileSection(section: 'fixed' | 'investments'): void {
    this.section.set(section);
    this.reordering.set(false);
  }

  protected canReorderMobileSection(): boolean {
    if (this.entryView === 'category') {
      return this.draftEntries.length > 1 || this.entryGroups.some(group => group.rows.length > 1);
    }
    return this.visibleEntries().length > 1;
  }

  protected openMobileTemplate(row?: FormGroup): void {
    const entry = row?.getRawValue() as UserDefinedLink | undefined;
    const types = this.section() === 'investments'
      ? [EntryType.Investment]
      : [EntryType.Expense, EntryType.Income, EntryType.Tax].filter(type =>
        type !== EntryType.Tax || !this.hasOtherTaxEntry(row));
    this.mobileEntries.openRecurring({ types, save: updated => this.saveMobileTemplate(updated, entry) }, entry);
  }

  private hasOtherTaxEntry(row?: FormGroup): boolean {
    return this.linkArray.controls.some(other => other !== row && other.get('type')?.value === EntryType.Tax);
  }

  private async saveMobileTemplate(entry: UserDefinedLink, original?: UserDefinedLink): Promise<void> {
    const index = original ? this.linkArray.controls.findIndex(row => row.get('id')?.value === original.id) : -1;
    const row = index < 0 ? undefined : this.linkArray.at(index);
    if (original && JSON.stringify(row?.getRawValue()) !== JSON.stringify(original)) {
      throw new Error('This recurring entry changed elsewhere. Close and reopen it to see the latest values.');
    }
    const others = this.linkArray.controls.filter(other => other !== row);
    if (others.some(other => other.invalid)) {
      throw new Error('Complete or delete the other unfinished recurring entries first.');
    }
    const name = entry.target.toLowerCase();
    if (this.dataService.nonAllowedNames.includes(entry.target)) throw new Error('This name is reserved.');
    if (others.some(other => other.get('target')?.value.trim().toLowerCase() === name)) {
      throw new Error('A recurring entry with this name already exists.');
    }
    if (entry.source?.toLowerCase() === name) throw new Error('An entry cannot use itself as a parent.');
    if (entry.type === EntryType.Tax && this.hasOtherTaxEntry(row)) {
      throw new Error('A recurring tax entry already exists.');
    }

    const current = this.linkArray.getRawValue() as UserDefinedLink[];
    if (row) current[index] = entry;
    else current.unshift(entry);

    await this.saveTemplates(current, () => {
      const replacement = this._createLinkGroup(entry);
      if (row) {
        this.newEntries.delete(row);
        this.linkArray.setControl(index, replacement, { emitEvent: false });
      } else {
        this.linkArray.insert(0, replacement, { emitEvent: false });
      }
    });
  }

  protected toggleCategoryView(): Promise<void> {
    this.groupCompletedDrafts();
    return this.setEntryView(this.groupedEntries ? 'costType' : 'category');
  }

  private groupCompletedDrafts(): void {
    for (const row of this.newEntries) {
      if (row.valid) this.newEntries.delete(row);
    }
  }

  protected override async saveEntryOrder(): Promise<void> {
    await this.saveTemplates();
  }

  protected override async updateSavedFormValuesOnFormChanges(): Promise<void> {
    await this.saveTemplates();
  }

  protected budgetName(id: string | null): string | undefined {
    return this.globalBudgets().find(budget => budget.id === id)?.name;
  }

  protected setBudget(row: FormGroup, id: string | null): void {
    row.get('envelopeId')?.setValue(id);
  }

  protected async setSort(order: AmountSort): Promise<void> {
    this.sortOrder = order;
    if (order !== 'manual') this.reordering.set(false);
    await this.preferences.write('fixCostSort', order);
  }

  protected override visibleEntries(isFixCost?: boolean): FormGroup[] {
    const investment = this.section() === 'investments';
    const rows = super.visibleEntries(isFixCost).filter(row => (row.get('type')?.value === EntryType.Investment) === investment);
    return sortByAmount(rows, this.sortOrder, row =>
      row === this.editingAmount?.row ? this.editingAmount.value : Number(row.get('value')?.value) || 0
    );
  }

  protected investmentTotal(rows: FormGroup[]): number {
    return rows.reduce((total, row) => total + (Number(row.get('value')?.value) || 0), 0);
  }

  protected startAmountEdit(row: FormGroup): void {
    this.editingAmount = { row, value: Number(row.get('value')?.value) || 0 };
  }

  protected async finishAmountEdit(): Promise<void> {
    this.editingAmount = undefined;
    await this.updateInput();
  }

  
  override async updateInput() {
    if (!this.linkForm.valid) return;
  
    const formData: UserDefinedLink[] = this.linkForm.value.links;

    /** Do not allow negative values on form */
    const negatives = formData.filter(link => link.value < 0);
    if (negatives.length > 0) { 
      this.uiService.showSnackBar('Negative values are not allowed!', 'Dismiss')
      return;
    }

    if (JSON.stringify(formData) === JSON.stringify(this.initialFormState)) {
      return; // No changes, don't proceed
    }
    
    this.taxNodeExists = this._hasTaxNode(formData);
    await this.saveTemplates();

    // After processing, update the initial form state to the new one
    this.initialFormState = [...formData]; // Update the stored form state
  }


  override async removeLink(index: number): Promise<void> {
    if (index < 0) return;
    const remove = () => {
      this.newEntries.delete(this.linkArray.at(index));
      this.linkArray.removeAt(index, { emitEvent: false });
    };
    if (this.mobile()) {
      if (this.linkArray.controls.some((row, i) => i !== index && row.invalid)) {
        // Keep the remaining inline drafts editable after an individual draft is removed.
        remove();
        this.web()?.storeDraft('recurring', this.linkArray.getRawValue());
        return;
      }
      const current = this.linkArray.getRawValue() as UserDefinedLink[];
      current.splice(index, 1);
      try {
        await this.saveTemplates(current, remove);
      } catch {
        this.uiService.showSnackBar('Could not delete the recurring entry. Try again.');
      }
      return;
    }
    remove();
    await this.saveTemplates();
  }


  async saveTemplates(
    current = this.linkArray.getRawValue() as UserDefinedLink[],
    apply?: () => void,
  ): Promise<void> {
    if (apply && this.saveStatus() === 'Saving…') throw new Error('Wait for the current save to finish.');
    if (this.applyingMobileChange) return;
    const version = ++this.saveVersion;
    this.saveStatus.set('');
    const web = this.web();
    if (!apply && web && this.templatesChanged()) web.storeDraft('recurring', current);
    if (!apply && !this.linkForm.valid) return;
    web?.assertDraftCurrent('recurring');
    const draftAtStart = web?.draft('recurring');
    const links = current.map(link => ({ ...link, isFixCost: true }));
    if (apply) this.applyingMobileChange = true;
    this.saveStatus.set('Saving…');
    try {
      await this.fixedCosts.save(this.categoryService.clearMissingSources(links));
      if (draftAtStart) web?.finishDraft('recurring', apply ? draftAtStart : current, draftAtStart);
      if (version === this.saveVersion) {
        apply?.();
        this.initialFormState = apply ? this.linkArray.getRawValue() as UserDefinedLink[] : current;
        this.taxNodeExists = this._hasTaxNode(this.initialFormState);
        this.saveStatus.set('Saved');
      }
    } finally {
      if (apply) this.applyingMobileChange = false;
      if (version === this.saveVersion && this.saveStatus() === 'Saving…') this.saveStatus.set('');
    }
  }

  override async ngOnDestroy(): Promise<void> {
    this.unregisterTemplates?.();
    this.componentDestroyed$.next();
    this.componentDestroyed$.complete();

    if (this.templatesChanged() && this.linkForm.valid) {
      await this.saveTemplates();
    }
  }
}
