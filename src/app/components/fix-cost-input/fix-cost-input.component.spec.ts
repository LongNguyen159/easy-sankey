import { MobileLayoutService } from '../../services/mobile-layout.service';
import { EMPTY } from 'rxjs';
import { signal } from '@angular/core';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { DatePipe } from '@angular/common';
import { provideRouter } from '@angular/router';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { provideTestDatabase } from '../../testing/database';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { MatMenuHarness } from '@angular/material/menu/testing';

import { FixCostInputComponent } from './fix-cost-input.component';
import { AmountSortComponent } from '../amount-sort/amount-sort.component';
import { DataService } from '../../services/data.service';
import { EntryType } from '../models';

describe('FixCostInputComponent', () => {
  let component: FixCostInputComponent;
  let fixture: ComponentFixture<FixCostInputComponent>;

  beforeEach(async () => {
    localStorage.removeItem('fixCostSort');
    await TestBed.configureTestingModule({
      imports: [FixCostInputComponent],
      providers: [DatePipe, provideNoopAnimations(), provideRouter([]), { provide: MAT_DIALOG_DATA, useValue: {} }, { provide: MatDialogRef, useValue: { close: () => {} } }, ...provideTestDatabase(),
        { provide: MobileLayoutService, useValue: { active: signal(false) } },
        {
          provide: DataService,
          useValue: {
            registerEditor: () => () => {},
            driveRefreshed$: EMPTY,
            demoLinks: [],
            globalEnvelopes: signal([]),
            isDemo: () => false,
            nonAllowedNames: [],
            retrieveFixCostsLinks: () => [
              { id: 'rent', target: 'Rent', type: EntryType.Expense, value: 900 },
              { id: 'internet', target: 'Internet', type: EntryType.Expense, value: 40 },
              { id: 'etf', target: 'ETF', type: EntryType.Investment, value: 200 },
            ],
          },
        },
      ],
    })
    .compileComponents();

    fixture = TestBed.createComponent(FixCostInputComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    fixture?.destroy();
    localStorage.removeItem('fixCostSort');
    localStorage.removeItem('fixCosts');
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('keeps uncategorized investments in their own tab and creates new rows with the investment type', () => {
    const names = () => fixture.debugElement.queryAll(By.css('input[formControlName="target"]'))
      .map(input => (input.nativeElement as HTMLInputElement).value);
    expect(names()).toEqual(['Rent', 'Internet']);

    const investmentTab = fixture.debugElement.queryAll(By.css('button[mat-tab-link]'))[1];
    investmentTab.nativeElement.click();
    fixture.detectChanges();
    expect(names()).toEqual(['ETF']);
    expect(fixture.nativeElement.textContent).toContain('Planned monthly contributions');

    const row = component.addLink();
    fixture.detectChanges();
    expect(names()).toEqual(['', 'ETF']);
    expect(row.get('type')?.value).toBe(EntryType.Investment);
    expect(row.get('source')?.value).toBe('');
    expect(fixture.debugElement.query(By.css('mat-select[formControlName="type"]'))).toBeNull();
  });

  it('sorts the displayed costs while keeping the manual order available', () => {
    const handles = (): HTMLButtonElement[] =>
      fixture.debugElement.queryAll(By.css('.entry-reorder-handle')).map(item => item.nativeElement);
    const labels = () => handles().map(handle => handle.getAttribute('aria-label'));
    const sorting: AmountSortComponent = fixture.debugElement.query(By.directive(AmountSortComponent)).componentInstance;

    sorting.valueChange.emit('lowest');
    fixture.detectChanges();
    expect(labels()).toEqual(['Reorder Internet', 'Reorder Rent']);
    expect(handles().every(handle => handle.disabled)).toBeTrue();

    sorting.valueChange.emit('manual');
    fixture.detectChanges();
    expect(labels()).toEqual(['Reorder Rent', 'Reorder Internet']);
    expect(handles().every(handle => !handle.disabled)).toBeTrue();
  });

  it('groups completed recurring entries and keeps unfinished drafts editable', async () => {
    const menu = await TestbedHarnessEnvironment.loader(fixture).getHarness(
      MatMenuHarness.with({ selector: '[aria-label="Monthly Recurring options"]' }),
    );
    const completed = component.addLink();
    const unfinished = component.addLink();
    completed.patchValue({ target: 'New recurring cost', type: EntryType.Expense, value: 20 }, { emitEvent: false });

    await menu.clickItem({ text: /Group by category$/ });

    const groupedNames = fixture.debugElement.queryAll(By.css('.entry-category-section input[formControlName="target"]'))
      .map(input => input.nativeElement.value);
    expect(groupedNames).toContain('Rent');
    expect(groupedNames).toContain('New recurring cost');
    expect(groupedNames).not.toContain('');
    expect(fixture.debugElement.query(By.css(`[data-entry-id="${unfinished.get('id')?.value}"]`))).toBeTruthy();
  });
});
