import { DatePipe } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { MatDialog, MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { testDatabase } from '../../testing/database';
import { DataService } from '../../services/data.service';
import { UiService } from '../../services/ui.service';
import { formatDateToYYYYMM, getNextMonths } from '../../utils/utils';
import { GlobalEnvelopeManagerComponent } from './global-envelope-manager.component';
import { RecurringBudgetDialogComponent } from '../dialogs/recurring-budget-dialog/recurring-budget-dialog.component';

describe('recurring budgets', () => {
  const budget = {id:'shared', name:'Revolut', budget:500, isGlobal:true};

  it('shows the saved limit and opens the editor for that budget', async () => {
    const fake = testDatabase();
    fake.configuration.globalEnvelopes = [budget];
    const open = jasmine.createSpy('open');
    TestBed.configureTestingModule({imports:[GlobalEnvelopeManagerComponent], providers:[
      ...fake.providers, DatePipe, {provide:UiService,useValue:{}},
    ]}).overrideProvider(MatDialog, {useValue:{open}});
    await TestBed.inject(DataService).ready;
    const fixture = TestBed.createComponent(GlobalEnvelopeManagerComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.monthly-limit strong').textContent.trim()).toBe('€500.00');
    fixture.nativeElement.querySelector('button[aria-label="Edit Revolut"]').click();
    expect(open).toHaveBeenCalledWith(RecurringBudgetDialogComponent, jasmine.objectContaining({data:budget}));
  });

  it('saves a dated limit and keeps the editor open with the draft on failure', async () => {
    const fake = testDatabase();
    fake.configuration.globalEnvelopes = [budget];
    const close = jasmine.createSpy('close');
    TestBed.configureTestingModule({imports:[RecurringBudgetDialogComponent], providers:[
      ...fake.providers, DatePipe, {provide:MAT_DIALOG_DATA,useValue:budget},
      {provide:MatDialogRef,useValue:{close,disableClose:false}}, {provide:UiService,useValue:{}},
    ]});
    await TestBed.inject(DataService).ready;
    const fixture = TestBed.createComponent(RecurringBudgetDialogComponent);
    const editor = fixture.componentInstance;
    const [month] = getNextMonths(formatDateToYYYYMM(new Date()), 1);
    editor['selectMonth'](month);
    editor['form'].controls.amount.setValue(650);

    const service = TestBed.inject(DataService);
    const save = spyOn(service, 'saveGlobalEnvelopes').and.rejectWith(new Error('Save failed'));
    await editor['save']();
    expect(editor['error']()).toContain('Could not save');
    expect(editor['form'].controls.amount.value).toBe(650);
    expect(close).not.toHaveBeenCalled();

    save.and.callThrough();
    await editor['save']();
    expect(fake.configuration.globalEnvelopes).toEqual([{...budget,limitChanges:{[month]:650}}]);
    expect(fake.months.size).toBe(0);
    expect(close).toHaveBeenCalledOnceWith(true);
  });
});
