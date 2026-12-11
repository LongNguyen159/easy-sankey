import { calculateMonth } from '../../utils/month-calculation';
import { signal } from '@angular/core';
import { MobileLayoutService } from '../../services/mobile-layout.service';
import { EntryType } from '../../components/models';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { DatePipe } from '@angular/common';
import { provideRouter } from '@angular/router';
import { MAT_DIALOG_DATA, MatDialog, MatDialogRef } from '@angular/material/dialog';
import { provideTestDatabase } from '../../testing/database';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { MainPageComponent } from './main-page.component';

describe('MainPageComponent', () => {
  let component: MainPageComponent;
  let fixture: ComponentFixture<MainPageComponent>;
  const mobile = signal(false);

  beforeEach(async () => {
    mobile.set(false);
    await TestBed.configureTestingModule({
      providers: [{ provide: MobileLayoutService, useValue: { active: mobile } }, DatePipe, provideNoopAnimations(), provideRouter([]), { provide: MAT_DIALOG_DATA, useValue: {} }, { provide: MatDialogRef, useValue: { close: () => {} } }, ...provideTestDatabase()],
      imports: [MainPageComponent]
    })
    .compileComponents();

    fixture = TestBed.createComponent(MainPageComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
  it('keeps the compact entry draft when desktop charts take over after a resize', async () => {
    mobile.set(true);
    await component.dataService.ready;
    fixture.detectChanges();
    const host: HTMLElement = fixture.nativeElement;
    expect(host.querySelector('app-sankey-chart')).toBeNull();
    expect(host.querySelector('.app-mobile-tab-bar')).not.toBeNull();
    expect(host.querySelector('.app-navbar-drag-surface')).toBeNull();

    host.querySelector<HTMLButtonElement>('.mobile-add-entry')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    const dialog = TestBed.inject(MatDialog).getDialogById('mobile-entry');
    const amount = document.querySelector<HTMLInputElement>('[data-mobile-amount]')!;
    amount.value = '12,50';
    amount.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    mobile.set(false);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(host.querySelector('app-sankey-chart')).not.toBeNull();
    expect(host.querySelector('.app-navbar-drag-surface')).not.toBeNull();
    expect(TestBed.inject(MatDialog).getDialogById('mobile-entry')).toBe(dialog);
    expect(document.querySelector<HTMLInputElement>('[data-mobile-amount]')?.value).toBe('12,50');
    dialog?.close();
    await fixture.whenStable();
  });

  it('keeps the entry sheet height when switching type with details expanded', async () => {
    mobile.set(true);
    await component.dataService.ready;
    fixture.detectChanges();
    fixture.nativeElement.querySelector('.mobile-add-entry').click();
    fixture.detectChanges();
    await fixture.whenStable();

    const sheet = document.querySelector<HTMLElement>('app-mobile-entry-sheet')!;
    sheet.querySelector<HTMLElement>('mat-expansion-panel-header')!.click();
    fixture.detectChanges();
    await fixture.whenStable();

    const category = sheet.querySelector('[aria-labelledby="mobile-entry-category"]');
    const budget = sheet.querySelector('[aria-labelledby="mobile-entry-budget"]');
    const height = sheet.getBoundingClientRect().height;
    const types = sheet.querySelectorAll<HTMLButtonElement>('mat-button-toggle button');
    types[1].click();
    fixture.detectChanges();
    await fixture.whenStable();

    expect(sheet.getBoundingClientRect().height).toBeCloseTo(height, 0);
    expect(sheet.querySelector('[aria-labelledby="mobile-entry-category"]')).toBe(category);
    expect(category?.getAttribute('aria-disabled')).toBe('true');
    expect(budget?.getAttribute('aria-disabled')).toBe('true');
    TestBed.inject(MatDialog).getDialogById('mobile-entry')?.close();
    await fixture.whenStable();
  });

  it('shows bars for spending budgets and adds the radar chart at three', async () => {
    await component.dataService.ready;
    const envelopes = [
      {id: 'revolut', name: 'Revolut spending', budget: 500, isGlobal: true},
      {id: 'holiday', name: 'Holiday', budget: 200},
      {id: 'food', name: 'Food', budget: 0},
      {id: 'unused', name: 'Unused budget', budget: 100},
    ];
    const entries = [
      {id: 'salary', type: EntryType.Income, target: 'Salary', value: 1000},
      {id: 'dinner', type: EntryType.Expense, target: 'Dinner', value: 40, envelopeId: 'revolut'},
      {id: 'tickets', type: EntryType.Expense, target: 'Tickets', value: 210, envelopeId: 'holiday'},
      {id: 'lunch', type: EntryType.Expense, target: 'Lunch', value: 15, envelopeId: 'food'},
    ];

    for (const spendingBudgetCount of [2, 3]) {
      const month = calculateMonth(entries.slice(0, spendingBudgetCount + 1), '2026-11', '-', () => false, envelopes);
      component.entriesOfOneMonth = month;
      component.pieChartDataNetto = month.pieData;
      fixture.detectChanges();

      const section: HTMLElement = fixture.nativeElement.querySelector('[aria-label="Budgets"]');
      const bars = section.querySelectorAll<HTMLProgressElement>('progress');
      expect(bars.length).toBe(spendingBudgetCount);
      expect(bars[0].value).toBeCloseTo(0.08);
      expect(bars[1].value).toBe(1);
      expect(section.textContent).not.toContain('Unused budget');
      expect(section.querySelectorAll('app-budget-radar-chart').length).toBe(spendingBudgetCount === 3 ? 1 : 0);
      if (spendingBudgetCount === 3) {
        expect(bars[2].value).toBe(1);
      }
    }
  });
});
