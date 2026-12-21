import { exportMonth } from '../../utils/data-transfer';
import { calculateMonth } from '../../utils/month-calculation';
import { ChangeDetectorRef, provideZonelessChangeDetection, TemplateRef } from '@angular/core';
import { defer, of, Subject } from 'rxjs';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { DatePipe } from '@angular/common';
import { provideRouter } from '@angular/router';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { testDatabase, provideTestDatabase } from '../../testing/database';
import { LiveAnnouncer } from '@angular/cdk/a11y';
import { Clipboard } from '@angular/cdk/clipboard';
import { CdkDragDrop } from '@angular/cdk/drag-drop';
import { TestBed } from '@angular/core/testing';
import { FormBuilder, FormGroup } from '@angular/forms';
import { MatDialog } from '@angular/material/dialog';
import { Router } from '@angular/router';
import { CategoryService } from '../../services/category.service';
import { ColorService } from '../../services/color.service';
import { DataService } from '../../services/data.service';
import { LogsService } from '../../services/logs.service';
import { UiService } from '../../services/ui.service';
import { EntryType, SingleMonthData, UserDefinedLink } from '../models';
import { InputListComponent } from './input-list.component';

class EntryListHarness extends InputListComponent {
  async sortRecentlyEdited() { (await this.sortEntriesByRecentlyEdited()); }
  async drop(rows: FormGroup[], from: number, to: number) {
    (await this.dropEntries({ isPointerOverContainer: true, container: { data: rows }, previousIndex: from, currentIndex: to } as CdkDragDrop<FormGroup[]>));
  }
  edit() { this.toggleEditMode(); }
  isEditing() { return this.editMode(); }
  isBusy() { return this.bulkBusy(); }
  createEnvelope() { return this.createEnvelopeForSelection(); }
  manage() { return this.manageEnvelopes(); }
  select(id: string) { this.toggleEntrySelection(id, true); }
  selectFiltered() { this.selectAll(true); }
  selectedIds() { return [...this.selectedEntryIds]; }
  expenseCount() { return this.selectedExpenseCount; }
  assign(id: string | null) { return this.assignSelectedEnvelope(id); }
  assignEntry(id: string, index: number) { return this.assignSelectedEnvelope(id, this.linkArray.at(index)); }
  createEntryEnvelope(index: number) { return this.createEnvelopeForSelection(this.linkArray.at(index)); }
  deleteSelected() { return this.deleteSelectedEntries(); }
  pasteCopiedEntries(text?: string) {
    const dialog = { close: jasmine.createSpy('close') };
    return this.pasteAndClose({ month: this.dataMonth, replacedIds: this.selectedEntryIds }, dialog, text);
  }
  rows(isFixCost?: boolean) { return this.visibleEntries(isFixCost); }
  useEntryView(view: typeof this.entryView) { this.entryView = view; }
  drafts() { return this.draftEntries; }
  revealed() { return this.revealedEntry(); }
  duplicate(index: number) { return this.isDuplicateEntry(this.linkArray.at(index)); }
  resolve(index: number) { return this.resolveDuplicate(this.linkArray.at(index)); }
  trackEdits() { this.updateSavedFormValuesOnFormChanges(); }
}

describe('InputListComponent manual sorting', () => {
  let component: EntryListHarness;
  let save: jasmine.Spy;
  const entry = (id: string, lastEditedAt?: number): UserDefinedLink => ({
    id, target: id, type: EntryType.Expense, value: 10, source: '', isFixCost: false, lastEditedAt
  });
  const ids = () => component.linkArray.controls.map(row => row.get('id')?.value);

  beforeEach(() => {
    // Reset the reference so teardown cannot reuse a previous test's harness.
    component = undefined!;
    save = jasmine.createSpy('processInputData');
    TestBed.configureTestingModule({ providers: [DatePipe, provideNoopAnimations(), provideRouter([]), { provide: MAT_DIALOG_DATA, useValue: {} }, { provide: MatDialogRef, useValue: { close: () => {} } }, ...provideTestDatabase(),
      { provide: DataService, useValue: { demoLinks: [], nonAllowedNames: [], isDemo: () => false, globalEnvelopes: () => [],
        hasDataCycle: { set: () => {} }, saveMonthDraft: save, clearRevertedMonthDraft: jasmine.createSpy(),
        selectMonth: jasmine.createSpy('selectMonth').and.resolveTo() } },
      { provide: UiService, useValue: { showSnackBar: jasmine.createSpy('showSnackBar'),
        openConfirmDialog: jasmine.createSpy('openConfirmDialog').and.returnValue(of(true)) } },
      { provide: ColorService, useValue: {} },
      { provide: LogsService, useValue: { setLog: jasmine.createSpy('setLog').and.resolveTo() } },
      { provide: Router, useValue: {navigate:jasmine.createSpy('navigate').and.resolveTo(true)} },
      { provide: CategoryService, useValue: {
        get: (id: string) => id === 'category-id' ? { label: 'Food & Drink' } : undefined,
      } },
      { provide: MatDialog, useValue: {open: jasmine.createSpy('open'),closeAll:jasmine.createSpy('closeAll')} },
      { provide: ChangeDetectorRef, useValue: { markForCheck: jasmine.createSpy('markForCheck'), detectChanges: jasmine.createSpy('detectChanges') } },
      { provide: Clipboard, useValue: {} },
      { provide: LiveAnnouncer, useValue: { announce: jasmine.createSpy('announce') } }
    ] });
    component = TestBed.runInInjectionContext(() => new EntryListHarness(new FormBuilder()));
    spyOn(component as unknown as { duplicateDialog(): TemplateRef<unknown> }, 'duplicateDialog')
      .and.returnValue({} as TemplateRef<unknown>);
    component.dataMonth = '2026-11';
  });

  afterEach(async () => {
    await component?.ngOnDestroy();
  });

  it('treats a touched or reverted amount as clean without saving it', async () => {
    component.populateInputFields({ rawInput: [entry('dinner', 100)] } as SingleMonthData);
    const row = component.linkArray.at(0);
    const value = row.get('value')!;
    value.markAsTouched();
    await component.updateInput(row);
    expect(component.hasChanges).toBeFalse();

    value.markAsDirty();
    value.setValue('');
    component.trackEdits();
    expect(component.hasChanges).toBeTrue();

    value.setValue('10');
    component.trackEdits();
    expect(component.hasChanges).toBeFalse();
    expect(component.linkForm.pristine).toBeTrue();
    expect(row.get('lastEditedAt')?.value).toBe(100);
    await component.updateInput(row);
    expect(await component.flushPendingEdits()).toBeTrue();
    expect(save).not.toHaveBeenCalled();
  });

  it('keeps a blank draft invalid without raising the duplicate warning', () => {
    component.populateInputFields({ rawInput: [entry('dinner')] } as SingleMonthData);
    component.addLink();

    expect(component.linkForm.invalid).toBeTrue();
    expect(component.linkForm.untouched).toBeTrue();
    expect(component.hasDuplicates).toBeFalse();
  });

  it('combines name-only duplicates with complete entries using the original as the base', async () => {
    const existing = { ...entry('lunch'), target: 'Lunch', value: 10.1, source: 'category-id', envelopeId: 'budget' };
    const other = { ...entry('other'), value: 2.2 };
    const third = { ...entry('third'), value: 3.3 };
    component.populateInputFields({ rawInput: [other, existing, third] } as SingleMonthData);
    component.linkArray.at(0).get('target')?.setValue(' lunch ');
    component.trackEdits();
    component.linkArray.at(2).patchValue({ target: 'LUNCH', type: '', value: '' });
    component.trackEdits();
    expect([0, 1, 2].every(index => component.duplicate(index))).toBeTrue();
    (TestBed.inject(MatDialog).open as jasmine.Spy).and.returnValue({ afterClosed: () => of('combine') });
    save.and.resolveTo(true);

    await component.resolve(1);

    expect(ids()).toEqual(['lunch']);
    expect(component.revealed()).toEqual({ id: 'lunch', month: '2026-11' });
    expect(component.hasDuplicates).toBeFalse();
    expect(save).toHaveBeenCalledOnceWith([
      jasmine.objectContaining({ id: 'lunch', value: 12.3, source: 'category-id', envelopeId: 'budget' }),
    ], '2026-11');
  });

  it('reveals an existing investment when combining it with a name-only duplicate', async () => {
    const existing = { ...entry('savings'), type: EntryType.Investment, value: 40 };
    component.populateInputFields({ rawInput: [entry('new'), existing] } as SingleMonthData);
    component.linkArray.at(0).patchValue({ target: 'savings', type: '', value: '' });
    component.trackEdits();
    (TestBed.inject(MatDialog).open as jasmine.Spy).and.returnValue({ afterClosed: () => of('combine') });
    save.and.resolveTo(true);

    await component.resolve(0);

    expect(ids()).toEqual(['savings']);
    expect(component.revealed()).toEqual({ id: 'savings', month: '2026-11' });
    expect(save).toHaveBeenCalledOnceWith([
      jasmine.objectContaining({ id: 'savings', type: EntryType.Investment, value: 40 }),
    ], '2026-11');
  });

  it('keeps one unsaved draft when combining only name-only duplicates', async () => {
    component.populateInputFields({ rawInput: [entry('one'), entry('two')] } as SingleMonthData);
    for (const row of component.linkArray.controls) {
      row.patchValue({ target: 'Lunch', type: '', value: '' });
    }
    component.trackEdits();
    (TestBed.inject(MatDialog).open as jasmine.Spy).and.returnValue({ afterClosed: () => of('combine') });

    await component.resolve(1);

    expect(ids()).toEqual(['one']);
    expect(component.linkArray.at(0).get('type')?.value).toBe('');
    expect(component.hasDuplicates).toBeFalse();
    expect(save).not.toHaveBeenCalled();
  });

  it('keeps children under the survivor using their saved parent names', async () => {
    component.populateInputFields({ rawInput: [
      { ...entry('food'), target: 'Food' },
      { ...entry('renamed'), target: 'Meals' },
      { ...entry('groceries'), source: 'Food' },
      { ...entry('lunch'), source: 'Meals' },
      { ...entry('categorised'), source: 'category-id' },
    ] } as SingleMonthData);
    component.linkArray.at(1).get('target')?.setValue('food');
    component.trackEdits();
    (TestBed.inject(MatDialog).open as jasmine.Spy).and.returnValue({ afterClosed: () => of(1) });
    save.and.resolveTo(true);

    await component.resolve(1);

    expect(ids()).toEqual(['renamed', 'groceries', 'lunch', 'categorised']);
    expect(component.linkArray.getRawValue().slice(1).map(row => row['source']))
      .toEqual(['food', 'food', 'category-id']);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('keeps children under the survivor across two resolutions before a save', async () => {
    component.populateInputFields({ rawInput: [
      { ...entry('food'), target: 'Food' },
      { ...entry('dining'), target: 'Dining' },
      { ...entry('travel'), target: 'Travel' },
      { ...entry('groceries'), source: 'Food' },
    ] } as SingleMonthData);
    const blank = component.addLink();
    const food = component.linkArray.controls.find(row => row.get('id')?.value === 'food')!;
    const groceries = component.linkArray.controls.find(row => row.get('id')?.value === 'groceries')!;
    const resolveFood = async (target: string) => {
      food.get('target')?.setValue(target);
      component.trackEdits();
      await component.resolve(component.linkArray.controls.indexOf(food));
    };
    (TestBed.inject(MatDialog).open as jasmine.Spy).and.returnValue({ afterClosed: () => of(1) });

    await resolveFood('Dining');
    expect(groceries.get('source')?.value).toBe('Dining');
    await resolveFood('Travel');
    expect(groceries.get('source')?.value).toBe('Travel');
    expect(save).not.toHaveBeenCalled();

    blank.patchValue({ target: 'Other', type: EntryType.Expense, value: 5 });
    component.trackEdits();
    save.and.resolveTo(true);
    expect(await component.flushPendingEdits()).toBeTrue();
    expect(save.calls.mostRecent().args[0]).toContain(jasmine.objectContaining({ id: 'groceries', source: 'Travel' }));
  });

  it('keeps the typed draft when a resolution would make its survivor its own parent', async () => {
    component.populateInputFields({ rawInput: [
      { ...entry('food'), target: 'Food' },
      { ...entry('lunch'), source: 'Food' },
    ] } as SingleMonthData);
    component.linkArray.at(1).get('target')?.setValue('food');
    component.trackEdits();
    const open = TestBed.inject(MatDialog).open as jasmine.Spy;
    open.and.returnValue({ afterClosed: () => of(1) });

    const draft = component.linkArray.getRawValue();
    await component.resolve(1);
    expect(component.linkArray.getRawValue()).toEqual(draft);
    expect(save).not.toHaveBeenCalled();
    expect(component.hasDuplicates).toBeTrue();

    open.and.returnValue({ afterClosed: () => of(0) });
    save.and.resolveTo(true);
    await component.resolve(1);
    expect(ids()).toEqual(['food']);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('handles a numeric amount when the amount field blurs on the way to history', async () => {
    component.populateInputFields({ rawInput: [entry('dinner')] } as SingleMonthData);
    const row = component.linkArray.at(0);
    row.get('value')!.setValue(12);

    await component.updateInput(row);
    component.toggleRowLog('dinner');

    expect(TestBed.inject(LogsService).setLog).toHaveBeenCalledWith('2026-11', 'dinner', 12);
    expect(component.activeRowId).toBe('dinner');
    expect(component.isLogShown).toBeTrue();
  });

  it('adds new entries above existing variable costs in the list view', () => {
    component.useEntryView('costType');
    component.populateInputFields({ rawInput: [entry('dinner')] } as SingleMonthData);

    const row = component.addLink();

    expect(component.rows(false)[0]).toBe(row);
    expect(ids()).toEqual([row.get('id')?.value, 'dinner']);
  });

  it('keeps new drafts separate from the saved ordering in grouped views', () => {
    for (const view of ['category', 'budget'] as const) {
      component.useEntryView(view);
      component.populateInputFields({ rawInput: [entry('dinner')] } as SingleMonthData);

      const row = component.addLink();

      expect(ids()).toEqual(['dinner', row.get('id')?.value]);
      expect(component.drafts()).toEqual([row]);
    }
  });

  it('allows an identical append and ignores an identical replacement', async () => {
    const entries = [{ ...entry('dinner', 100), id: 'copied-dinner' }];
    component.populateInputFields({ rawInput: [entry('dinner', 200)] } as SingleMonthData);
    const importMonth = jasmine.createSpy('importMonth').and.resolveTo({ status: 'cancelled' });
    Object.assign(component.dataService, {
      importMonth,
      retrieveCopiedLinks: () => entries,
      retrieveCopiedEnvelopes: () => [],
      retrieveCopiedSourceMonth: () => '2026-11',
    });

    await component.pasteCopiedEntries(exportMonth(entries, [], [], '2026-10'));
    component.select('dinner');
    await component.pasteCopiedEntries();

    expect(importMonth).toHaveBeenCalledTimes(1);
    expect(save).not.toHaveBeenCalled();
    expect(component.selectedIds()).toEqual(['dinner']);
    expect(ids()).toEqual(['dinner']);
  });

  it('allows a changed same-month paste through both clipboard paths', async () => {
    const entries = [entry('dinner')];
    component.populateInputFields({ rawInput: [{ ...entry('dinner'), value: 20 }] } as SingleMonthData);
    const importMonth = jasmine.createSpy('importMonth').and.resolveTo({ status: 'cancelled' });
    Object.assign(component.dataService, {
      importMonth,
      retrieveCopiedLinks: () => entries,
      retrieveCopiedEnvelopes: () => [],
      retrieveCopiedSourceMonth: () => '2026-11',
    });
    Object.assign(TestBed.inject(UiService), { showUndoSnackBar: jasmine.createSpy('showUndoSnackBar') });

    await component.pasteCopiedEntries(exportMonth(entries, [], [], '2026-11'));
    await component.pasteCopiedEntries();

    expect(importMonth).toHaveBeenCalledTimes(2);
  });

  it('saves edits to the displayed month and lets the latest selection win during a slow save', async () => {
    component.populateInputFields({rawInput: [entry('edited')]} as SingleMonthData);
    component.hasChanges = true;
    let finishSave!: () => void;
    const saving = new Promise<void>(resolve => finishSave = resolve);
    const persist = spyOn(component, 'processMonthBeforeMonthChanges').and.returnValue(saving);
    const first = component.onMonthChanges({
      previousMonth: new Date(2026, 9, 1), currentMonth: new Date(2026, 11, 1),
    });
    await Promise.resolve();
    const latest = component.onMonthChanges({
      previousMonth: new Date(2026, 11, 1), currentMonth: new Date(2027, 0, 1),
    });
    finishSave();
    await Promise.all([first, latest]);
    expect(persist.calls.count()).toBe(1);
    expect(persist.calls.first().args[0]).toBe('2026-11');
    expect(component.dataService.selectMonth).toHaveBeenCalledOnceWith('2027-01');
  });

  it('keeps the displayed month and draft when validation blocks navigation', async () => {
    component.populateInputFields({rawInput: [entry('')]} as SingleMonthData);
    component.hasChanges = true;
    await component.onMonthChanges({
      previousMonth: new Date(2026, 10, 1), currentMonth: new Date(2026, 11, 1),
    });
    expect(component.dataService.selectMonth).not.toHaveBeenCalled();
    expect(component.dataService.selectedActiveDate).toEqual(new Date(2026, 10, 1));
    expect(component.hasChanges).toBeTrue();
    component.hasChanges = false;
  });

  it('writes a stable newest-first manual order and saves it across reopening', async () => {
    component.populateInputFields({ rawInput: [entry('undated'), entry('older', 100), entry('newest', 200), entry('tie', 200), entry('also-undated')] } as SingleMonthData);
    (await component.sortRecentlyEdited());
    expect(ids()).toEqual(['newest', 'tie', 'older', 'undated', 'also-undated']);
    expect(component.savedFormValues.map(row => row.id)).toEqual(ids());
    expect(component.hasChanges).toBeTrue();
    expect(save).toHaveBeenCalledWith(component.savedFormValues, '2026-11', { emitObservable: false });
    (await component.onSubmit());
    expect(save).toHaveBeenCalledWith(component.savedFormValues, '2026-11');
    component.populateInputFields({ rawInput: save.calls.mostRecent().args[0] } as SingleMonthData);
    expect(ids()).toEqual(['newest', 'tie', 'older', 'undated', 'also-undated']);
  });

  it('allows dragging the sorted rows without changing edit dates or sorting again on edits', async () => {
    save.and.callFake(async (entries: UserDefinedLink[], month: string) =>
      calculateMonth(entries, month, '-', () => false));
    component.populateInputFields({ rawInput: [entry('older', 100), entry('newest', 200)] } as SingleMonthData);
    (await component.sortRecentlyEdited());
    (await component.drop(component.rows(), 0, 1));
    expect(ids()).toEqual(['older', 'newest']);
    expect(save.calls.mostRecent().args[0].map((row: UserDefinedLink) => row.id)).toEqual(['older', 'newest']);
    expect(component.linkArray.at(0).get('lastEditedAt')?.value).toBe(100);
    spyOn(Date, 'now').and.returnValue(500);
    component.linkArray.at(1).get('value')?.setValue(20);
    expect(component.linkArray.at(1).get('lastEditedAt')?.value).toBe(500);
    expect(ids()).toEqual(['older', 'newest']);
  });

  it('finds entries by name or category label with a case-insensitive partial match', () => {
    component.populateInputFields({ rawInput: [
      { ...entry('coffee'), source: 'category-id' },
      entry('food delivery'),
      entry('rent'),
    ] } as SingleMonthData);

    component.filterLinks('FoOd');

    expect(component.rows().map(row => row.get('id')?.value)).toEqual(['coffee', 'food delivery']);
  });

  it('sorts the whole month during search and keeps filtered dragging scoped to visible rows', async () => {
    const fixed = { ...entry('fixed', 250), isFixCost: true };
    component.populateInputFields({ rawInput: [entry('match-old', 100), fixed, entry('hidden', 200), entry('match-new', 300)] } as SingleMonthData);
    component.filterLinks('match');
    (await component.sortRecentlyEdited());
    expect(ids()).toEqual(['match-new', 'fixed', 'hidden', 'match-old']);
    (await component.drop(component.rows(false), 0, 1));
    expect(ids()).toEqual(['match-old', 'fixed', 'hidden', 'match-new']);
  });

  it('preserves dates on loading and tracks content edits without touching other entries', async () => {
    component.populateInputFields({ rawInput: [entry('legacy'), entry('edited', 100)] } as SingleMonthData);
    spyOn(Date, 'now').and.returnValue(500);
    const row = component.linkArray.at(0);
    expect(row.get('lastEditedAt')?.value).toBeNull();
    row.get('value')?.setValue(10);
    expect(row.get('lastEditedAt')?.value).toBeNull();
    row.get('value')?.setValue(20);
    expect(row.get('lastEditedAt')?.value).toBe(500);
    row.get('type')?.setValue(EntryType.Income);
    expect(row.get('lastEditedAt')?.value).toBe(500);
    expect(component.linkArray.at(1).get('lastEditedAt')?.value).toBe(100);
    (await component.sortRecentlyEdited());
    expect(ids()).toEqual(['legacy', 'edited']);
  });
  it('assigns selected expenses in one save while retaining categories and excluding income', async () => {
    const entries = [
      {...entry('dinner'), source:'Restaurants@__system/category__'},
      {...entry('lunch'), source:'Restaurants@__system/category__'},
      {...entry('salary'), type:EntryType.Income},
    ];
    component.populateInputFields({rawInput:entries} as SingleMonthData);
    component.singleMonthData.set({envelopes:[{id:'global',name:'Revolut',budget:500,isGlobal:true}]} as SingleMonthData);
    component.edit();component.select('dinner');component.select('salary');
    expect(component.expenseCount()).toBe(1);
    await component.assign('global');
    const saved = save.calls.mostRecent().args[0] as UserDefinedLink[];
    expect(saved[0].envelopeId).toBe('global');
    expect(saved[0].source).toBe(entries[0].source);
    expect(saved[1].envelopeId).toBeNull();
    expect(saved[2].envelopeId).toBeNull();
    expect(component.selectedIds()).toEqual([]);
    expect(component.isEditing()).toBeFalse();
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('limits select-all to the current search and clears selection when leaving edit mode', () => {
    component.populateInputFields({rawInput:[entry('match'),entry('hidden')]} as SingleMonthData);
    component.edit();component.filterLinks('match');component.selectFiltered();
    expect(component.selectedIds()).toEqual(['match']);
    component.edit();expect(component.selectedIds()).toEqual([]);
  });

  it('includes collapsed fixed costs in select-all', () => {
    component.populateInputFields({rawInput: [
      {...entry('rent'), isFixCost: true},
      entry('groceries'),
    ]} as SingleMonthData);

    component.isFixCostsExpanded = false;
    component.edit();
    component.selectFiltered();
    expect(component.selectedIds()).toEqual(['rent', 'groceries']);
  });

  it('assigns only the menu entry while preserving the bulk selection and excluding income', async () => {
    component.populateInputFields({rawInput:[entry('dinner'), entry('lunch'), {...entry('salary'),type:EntryType.Income}]} as SingleMonthData);
    component.singleMonthData.set({envelopes:[{id:'global',name:'Personal',budget:500,isGlobal:true}]} as SingleMonthData);
    component.edit();component.select('lunch');
    await component.assignEntry('global', 0);
    const saved = save.calls.mostRecent().args[0] as UserDefinedLink[];
    expect(saved.map(row => row.envelopeId)).toEqual(['global', null, null]);
    expect(component.selectedIds()).toEqual(['lunch']);
    expect(component.isEditing()).toBeTrue();
    await component.assignEntry('global', 2);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('creates an envelope from a row menu and assigns only that entry', async () => {
    component.populateInputFields({rawInput:[entry('dinner'), entry('lunch')]} as SingleMonthData);
    const data={month:'2026-11',envelopes:[]} as unknown as SingleMonthData;
    component.singleMonthData.set(data);
    (TestBed.inject(MatDialog).open as jasmine.Spy).and.returnValue({afterClosed:()=>defer(()=>{
      component.singleMonthData.set({...data,envelopes:[{id:'created',name:'Personal',budget:500,isGlobal:true}]});
      return of({envelopeId:'created'});
    })});
    await component.createEntryEnvelope(0);
    const saved = save.calls.mostRecent().args[0] as UserDefinedLink[];
    expect(saved.map(row => row.envelopeId)).toEqual(['created', null]);
    expect(component.selectedIds()).toEqual([]);
    expect(component.isBusy()).toBeFalse();
  });

  it('bulk-deletes a parent while retaining and reparenting its unselected children', async () => {
    component.populateInputFields({rawInput:[
      {...entry('parent'),source:'Restaurants@__system/category__'},
      {...entry('child'),source:'parent'},entry('unrelated'),
    ]} as SingleMonthData);
    component.edit();component.select('parent');await component.deleteSelected();
    const saved = save.calls.mostRecent().args[0] as UserDefinedLink[];
    expect(saved.map(item=>item.id)).toEqual(['child','unrelated']);
    expect(saved[0].source).toBe('Restaurants@__system/category__');
    expect(saved[0].value).toBe(10);
    expect(component.isEditing()).toBeFalse();
  });

  for (const result of [false, undefined]) {
    it(`keeps the selected entries when bulk deletion is ${result === false ? 'cancelled' : 'dismissed'}`, async () => {
      component.populateInputFields({rawInput: [entry('dinner'), entry('lunch')]} as SingleMonthData);
      component.edit();
      component.select('dinner');
      component.select('lunch');
      const confirm = TestBed.inject(UiService).openConfirmDialog as jasmine.Spy;
      confirm.and.returnValue(of(result));

      await component.deleteSelected();

      expect(confirm.calls.mostRecent().args[0].title).toBe('Delete 2 entries?');
      expect(save).not.toHaveBeenCalled();
      expect(ids()).toEqual(['dinner', 'lunch']);
      expect(component.selectedIds()).toEqual(['dinner', 'lunch']);
      expect(component.isEditing()).toBeTrue();
      expect(component.isBusy()).toBeFalse();
    });
  }

  it('creates the first envelope and assigns selected expenses before leaving edit mode', async () => {
    component.populateInputFields({rawInput:[entry('dinner')]} as SingleMonthData);
    const data={month:'2026-11',envelopes:[]} as unknown as SingleMonthData;
    component.singleMonthData.set(data);
    (TestBed.inject(MatDialog).open as jasmine.Spy).and.returnValue({afterClosed:()=>defer(()=>{
      component.singleMonthData.set({...data,envelopes:[{id:'created',name:'Personal',budget:500,isGlobal:true}]});
      return of({envelopeId:'created'});
    })});
    component.edit();component.select('dinner');
    await component.createEnvelope();
    expect(save.calls.mostRecent().args[0][0].envelopeId).toBe('created');
    expect(component.isEditing()).toBeFalse();
    expect(component.selectedIds()).toEqual([]);
  });

  it('exits edit mode when managing envelopes or cancelling creation', async () => {
    component.populateInputFields({rawInput:[entry('dinner')]} as SingleMonthData);
    component.singleMonthData.set({month:'2026-11',envelopes:[]} as unknown as SingleMonthData);
    (TestBed.inject(MatDialog).open as jasmine.Spy).and.returnValue({afterClosed:()=>of(undefined)});
    component.edit();component.select('dinner');await component.createEnvelope();
    expect(component.isEditing()).toBeFalse();
    expect(save).not.toHaveBeenCalled();
    expect(component.isBusy()).toBeFalse();
    component.edit();component.select('dinner');await component.manage();
    expect(component.isEditing()).toBeFalse();
    expect(component.selectedIds()).toEqual([]);
    expect(TestBed.inject(Router).navigate).toHaveBeenCalledWith(['/budgets']);
  });

  it('exits edit mode after removing an assignment and retains selection if saving fails', async () => {
    component.populateInputFields({rawInput:[{...entry('dinner'),envelopeId:'old'}]} as SingleMonthData);
    component.edit();component.select('dinner');await component.assign(null);
    expect(save.calls.mostRecent().args[0][0].envelopeId).toBeNull();
    expect(component.isEditing()).toBeFalse();
    component.edit();component.select('dinner');save.and.rejectWith(new Error('Save failed'));
    await component.assign(null);
    expect(component.isEditing()).toBeTrue();
    expect(component.selectedIds()).toEqual(['dinner']);
  });

});

describe('entry duplicate dialog', () => {
  it('uses one dialog for typed comparisons and pasted copies', async () => {
    const fake = testDatabase();
    const month = '2026-11';
    const lunch = { id: 'lunch', type: EntryType.Expense, target: 'Lunch', value: 10 };
    const dinner = { id: 'dinner', type: EntryType.Expense, target: 'Dinner', value: 5 };
    fake.months.set(month, { month, lastUpdated: '-', revision: 0, entries: [lunch, dinner] });
    await TestBed.configureTestingModule({ imports: [InputListComponent], providers: [
      ...fake.providers, DatePipe, provideRouter([]), provideNoopAnimations(), provideZonelessChangeDetection(),
    ] }).compileComponents();
    const service = TestBed.inject(DataService);
    await service.ready;
    await service.selectMonth(month);
    spyOn(service, 'selectMonth').and.resolveTo();
    const fixture = TestBed.createComponent(InputListComponent);
    fixture.autoDetectChanges();
    await fixture.whenStable();

    const component = fixture.componentInstance;
    const dialogs = fixture.debugElement.injector.get(MatDialog);
    const open = spyOn(dialogs, 'open').and.callThrough();
    const displayedAmounts = () => {
      const table = document.querySelector<HTMLTableElement>('mat-dialog-container table')!;
      const amountColumn = Array.from(table.rows[0].cells).findIndex(cell => cell.textContent.trim() === 'Amount');
      return Array.from(table.tBodies[0].rows, row => row.cells[amountColumn]?.textContent.trim());
    };
    const editedName = component.linkArray.controls.find(row => row.get('id')?.value === dinner.id)!.get('target')!;
    editedName.setValue('Lunch');
    await fixture.whenStable();
    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('button[aria-label^="Resolve duplicate"]')!.click();
    await fixture.whenStable();
    expect(open).toHaveBeenCalledTimes(1);
    const template = open.calls.mostRecent()?.args[0];
    expect(document.querySelector('mat-dialog-container h2')?.textContent).toContain('Resolve duplicate entries');
    expect(displayedAmounts()).toEqual([jasmine.stringMatching(/10\.00/), jasmine.stringMatching(/5\.00/)]);
    dialogs.openDialogs[0].close();
    await fixture.whenStable();
    editedName.setValue(dinner.target);

    const transfer = exportMonth([{ ...lunch, id: 'copied-lunch' }], []);
    const pasteDialog = { close: jasmine.createSpy('close') };
    const save = spyOn(fake.api.months, 'save').and.callThrough();
    const ui = TestBed.inject(UiService);
    const notice = spyOn(ui, 'showSnackBar').and.callThrough();
    const undo = spyOn(ui, 'showUndoSnackBar').and.callThrough();
    const paste = component['pasteAndClose']({ month, replacedIds: new Set<string>() }, pasteDialog, transfer);
    await fixture.whenStable();
    expect(open).toHaveBeenCalledTimes(2);
    expect(open.calls.mostRecent()?.args[0]).toBe(template);
    expect(document.querySelector('mat-dialog-container h2')?.textContent?.trim()).toBe('Lunch are identical');
    const content = () => document.querySelector('mat-dialog-container mat-dialog-content')?.textContent ?? '';
    const actions = () => document.querySelector('mat-dialog-container mat-dialog-actions')?.textContent ?? '';
    const actionButtons = () => Array.from(document.querySelectorAll<HTMLButtonElement>('mat-dialog-container mat-dialog-actions button'));
    expect(document.querySelector('mat-dialog-container table')).toBeNull();
    expect(content()).toMatch(/Amount.*10\.00/);
    expect(content()).not.toContain('each');
    const [cancel, , primary] = actionButtons();
    expect(cancel.textContent.trim()).toBe('Cancel');
    expect(primary.textContent.trim()).toBe('Keep one');
    expect(primary.hasAttribute('mat-flat-button')).toBeTrue();
    const combineButton = () => actionButtons().find(button => button.textContent.trim().startsWith('Combine values:'))!;
    expect(combineButton().textContent.trim()).toMatch(/^Combine values:\s*\D*20\.00$/);
    actionButtons().find(button => button.textContent.trim() === 'Keep one')!.click();
    await paste;
    expect(save).not.toHaveBeenCalled();
    expect(undo).not.toHaveBeenCalled();
    expect(notice).toHaveBeenCalledWith('These entries already exist');
    expect(fake.months.get(month)!.revision).toBe(0);
    expect(pasteDialog.close).toHaveBeenCalledTimes(1);

    const combine = component['pasteAndClose']({ month, replacedIds: new Set<string>() }, pasteDialog, transfer);
    await fixture.whenStable();
    combineButton().click();
    await combine;
    expect(fake.months.get(month)!.entries).toEqual([
      jasmine.objectContaining({ id: lunch.id, value: 20 }),
      jasmine.objectContaining({ id: dinner.id, value: 5 }),
    ]);
    expect(pasteDialog.close).toHaveBeenCalledTimes(2);

    const clipboardOnly = exportMonth([
      { ...lunch, target: 'Coffee', id: 'coffee' },
      { ...lunch, target: 'Coffee', id: 'coffee-copy' },
    ], []);
    const keepOne = component['pasteAndClose']({ month, replacedIds: new Set<string>() }, pasteDialog, clipboardOnly);
    await fixture.whenStable();
    expect(document.querySelector('mat-dialog-container h2')?.textContent?.trim()).toBe('Coffee are identical');
    dialogs.openDialogs[0].close(0);
    await keepOne;
    expect(fake.months.get(month)!.entries.filter(entry => entry.target === 'Coffee').map(entry => entry.value)).toEqual([10]);

    const preciseCopies = exportMonth([
      { ...lunch, target: 'Tea', id: 'tea', value: 10.001 },
      { ...lunch, target: 'Tea', id: 'tea-copy', value: 10.002 },
    ], []);
    const addCopies = component['pasteAndClose']({ month, replacedIds: new Set<string>() }, pasteDialog, preciseCopies);
    await fixture.whenStable();
    expect(displayedAmounts()).toEqual([jasmine.stringMatching(/10\.001/), jasmine.stringMatching(/10\.002/)]);
    expect(combineButton().textContent.trim()).toMatch(/^Combine values:\s*\D*20\.003$/);
    dialogs.openDialogs[0].close('combine');
    await addCopies;
    expect(fake.months.get(month)!.entries.filter(entry => entry.target === 'Tea').map(entry => entry.value)).toEqual([20.003]);

    const settings = exportMonth([{ ...dinner, id: 'dinner-copy', isFixCost: true }], []);
    const keepSettings = component['pasteAndClose']({ month, replacedIds: new Set<string>() }, pasteDialog, settings);
    await fixture.whenStable();
    expect(content().match(/5\.00/g)?.length).toBe(1);
    expect(content()).toContain('Repeats monthly');
    expect(content()).toContain('Yes');
    expect(content()).toContain('No');
    dialogs.openDialogs[0].close(1);
    await keepSettings;
    expect(fake.months.get(month)!.entries.find(entry => entry.target === dinner.target)?.isFixCost).toBeTrue();

    const combinedSettings = exportMonth([{ ...dinner, id: 'dinner-copy', source: 'Lunch' }], []);
    const addSettings = component['pasteAndClose']({ month, replacedIds: new Set<string>() }, pasteDialog, combinedSettings);
    await fixture.whenStable();
    expect(content()).toContain('Combining keeps the existing entry’s details.');
    expect(content()).toContain('Source: None');
    expect(content()).toContain('Repeats monthly: Yes');
    dialogs.openDialogs[0].close('combine');
    await addSettings;
    expect(fake.months.get(month)!.entries.find(entry => entry.target === dinner.target))
      .toEqual(jasmine.objectContaining({ value: 10, isFixCost: true }));
    expect(fake.months.get(month)!.entries.find(entry => entry.target === dinner.target)?.source).toBeUndefined();

    const differentParents = exportMonth([{ ...lunch, id: 'lunch-copy', type: EntryType.Investment, source: 'Dinner' }], []);
    const compare = component['pasteAndClose']({ month, replacedIds: new Set<string>() }, pasteDialog, differentParents);
    await fixture.whenStable();
    expect(displayedAmounts()).toEqual([jasmine.stringMatching(/20\.00/), jasmine.stringMatching(/10\.00/)]);
    expect(content()).toContain('Dinner');
    expect(content()).toContain('None');
    expect(actions()).not.toContain('Combine values');
    dialogs.openDialogs[0].close();
    await compare;
  });
});

describe('entry name suggestions', () => {
  it('debounces typing and accepts the first suggestion on Tab before resuming focus navigation', async () => {
    const fake = testDatabase();
    const suggestNames = spyOn(fake.api.entries, 'suggestNames').and.resolveTo([
      { name: 'Coffee Shop', type: EntryType.Investment },
      { name: 'Coffee Supplies', type: EntryType.Expense },
    ]);
    const entries = [{ id: 'groceries', type: EntryType.Expense, target: 'Groceries', value: 20 }];
    fake.months.set('2026-11', { month: '2026-11', lastUpdated: '-', revision: 0, entries });
    await TestBed.configureTestingModule({ imports: [InputListComponent], providers: [
      ...fake.providers, DatePipe, provideRouter([]), provideNoopAnimations(), provideZonelessChangeDetection(),
    ] }).compileComponents();
    const service = TestBed.inject(DataService);
    await service.ready;
    service.selectedActiveDate = new Date(2026, 10, 1);
    await service.selectMonth('2026-11');
    // The picker emits its initial value when it mounts. Keep that redundant
    // selection from replacing the row while the test types into it.
    spyOn(service, 'selectMonth').and.resolveTo();

    const fixture = TestBed.createComponent(InputListComponent);
    fixture.autoDetectChanges();
    await fixture.whenStable();
    const input = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>('input[data-entry-id="groceries"]')!;
    // Ionic renders the swipe row's slots outside Angular's stability tracking.
    const focusDeadline = performance.now() + 1000;
    do {
      input.focus({ preventScroll: true });
      if (document.activeElement === input) break;
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    } while (performance.now() < focusDeadline);
    expect(document.activeElement).toBe(input);
    for (const prefix of ['c', 'co', 'cof']) {
      input.value = prefix;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    expect(suggestNames).not.toHaveBeenCalled();
    await new Promise(resolve => setTimeout(resolve, 220));
    await fixture.whenStable();
    expect(suggestNames).toHaveBeenCalledOnceWith({ month: '2026-11', prefix: 'cof' });

    const pressTab = () => input.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Tab', keyCode: 9, bubbles: true, cancelable: true,
    }));
    expect(pressTab()).toBeFalse();
    await fixture.whenStable();
    expect(input.value).toBe('Coffee Shop');
    expect(fixture.componentInstance.linkArray.at(0).get('target')?.value).toBe('Coffee Shop');
    expect(fixture.componentInstance.linkArray.at(0).get('type')?.value).toBe(EntryType.Investment);
    expect(pressTab()).toBeTrue();
  });
});


describe('envelope dialog cancellation rendering', () => {
  it('unlocks and redraws the editor when cancellation completes outside Angular', async () => {
    const fake=testDatabase();
    fake.months.set('2026-11',{month:'2026-11',lastUpdated:'-',revision:0,entries:[
      {id:'salary',type:EntryType.Income,target:'Salary',value:1000},
      {id:'dinner',type:EntryType.Expense,target:'Dinner',value:40},
    ]});
    const closed=new Subject<undefined>();
    const open=jasmine.createSpy('open').and.returnValue({afterClosed:()=>closed});
    await TestBed.configureTestingModule({imports:[InputListComponent],providers:[
      ...fake.providers,DatePipe,provideRouter([]),provideNoopAnimations(),provideZonelessChangeDetection(),
      {provide:MatDialog,useValue:{open}},
    ]}).overrideProvider(MatDialog,{useValue:{open}}).compileComponents();
    const service=TestBed.inject(DataService);await service.ready;
    service.selectedActiveDate=new Date(2026,10,1);
    await service.selectMonth('2026-11');
    spyOn(service, 'selectMonth').and.resolveTo();
    const fixture=TestBed.createComponent(InputListComponent);
    fixture.autoDetectChanges();await fixture.whenStable();
    const month=calculateMonth(fake.months.get('2026-11')!.entries, '2026-11', '-', ()=>false);
    fixture.componentInstance.dataMonth=month.month;
    fixture.componentInstance.populateInputFields(month);
    fixture.componentInstance.singleMonthData.set(month);
    spyOn(fixture.componentInstance, 'flushPendingEdits').and.resolveTo(true);
    await fixture.whenStable();
    const editor=fixture.nativeElement as HTMLElement;
    const component=fixture.componentInstance as unknown as {createEnvelopeForSelection(row:FormGroup):Promise<void>};
    const dinner=fixture.componentInstance.linkArray.controls.find(row=>row.get('id')?.value==='dinner')!;
    const actions=()=>editor.querySelector<HTMLButtonElement>('[aria-label="Actions for Dinner"]')!;
    const creation=component.createEnvelopeForSelection(dinner);
    await fixture.whenStable();
    expect(open).toHaveBeenCalled();
    expect(actions().disabled).toBeTrue();
    closed.next(undefined);
    closed.complete();
    await creation;
    await fixture.whenStable();
    expect(actions().disabled).toBeFalse();
    expect(dinner.get('envelopeId')?.value).toBeNull();
  });
});
