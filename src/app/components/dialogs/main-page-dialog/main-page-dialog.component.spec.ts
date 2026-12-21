import { emptyMonth } from '../../../testing/fixtures';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { DatePipe } from '@angular/common';
import { provideRouter } from '@angular/router';
import { MAT_DIALOG_DATA, MatDialogRef, MatDialogState } from '@angular/material/dialog';
import { provideTestDatabase } from '../../../testing/database';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { of, Subject } from 'rxjs';
import { EntryType } from '../../models';
import { MobileSankeyOverviewComponent } from '../../charts/mobile-sankey-overview/mobile-sankey-overview.component';
import { SankeyChartComponent } from '../../charts/sankey-chart/sankey-chart.component';
import { DataService } from '../../../services/data.service';
import { DialogsService } from '../../../services/dialogs.service';
import { signal } from '@angular/core';
import { MobileEntryService } from '../../../services/mobile-entry.service';
import { MobileLayoutService } from '../../../services/mobile-layout.service';
import { UiService } from '../../../services/ui.service';

import { MainPageDialogComponent, type MainPageDialogData } from './main-page-dialog.component';

describe('MainPageDialogComponent', () => {
  let component: MainPageDialogComponent;
  let fixture: ComponentFixture<MainPageDialogComponent>;
  const monthData = {
    ...emptyMonth,
    rawInput: [{ id: 'coffee', type: EntryType.Expense, target: 'Coffee', value: 5 }],
  };

  async function createDialog(data: MainPageDialogData, compact = false) {
    await TestBed.configureTestingModule({
      providers: [DatePipe, provideNoopAnimations(), provideRouter([]), { provide: MAT_DIALOG_DATA, useValue: data }, { provide: MatDialogRef, useValue: { close: () => {}, getState: () => MatDialogState.OPEN, afterClosed: () => of(undefined) } }, { provide: MobileLayoutService, useValue: { active: signal(compact) } }, ...provideTestDatabase()],
      imports: [MainPageDialogComponent]
    })
    .compileComponents();

    fixture = TestBed.createComponent(MainPageDialogComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  }

  it('opens the compact Sankey by default and lets mobile users switch views', async () => {
    await createDialog({
      monthData: {
        ...monthData,
        envelopes: [
          { id: 'food', name: 'Food', budget: 50 },
          { id: 'travel', name: 'Travel', budget: 100 },
        ],
        sankeyData: { nodes: [{ name: 'Food', value: 5, envelopeId: 'food', spent: 5 }], links: [] },
      },
    }, true);
    const host: HTMLElement = fixture.nativeElement;
    const overview = () => host.querySelector('app-mobile-sankey-overview');
    const fullChart = () => host.querySelector('app-sankey-chart');
    const clickButton = (label: string) => {
      Array.from(host.querySelectorAll('button')).find(button => button.textContent?.trim() === label)!.click();
      fixture.detectChanges();
    };

    const distribution = host.querySelector('app-income-distribution-chart')!;
    const budgets = host.querySelector('app-monthly-budgets')!;
    expect(overview()).not.toBeNull();
    expect(fullChart()).toBeNull();
    expect(distribution.compareDocumentPosition(budgets) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(budgets.querySelector('progress[aria-label="Food"]')).not.toBeNull();
    expect(budgets.querySelector('progress[aria-label="Travel"]')).toBeNull();

    clickButton('Full Sankey');
    expect(fullChart()).not.toBeNull();
    clickButton('Overview');
    expect(overview()).not.toBeNull();
  });

  it('starts in compact view when opened from a category and highlights it on request', async () => {
    const categoryId = 'Housing@__system/category__';
    await createDialog({
      monthData: { ...monthData, sankeyData: { nodes: [{ name: categoryId, value: 5 }], links: [] } },
      categoryId,
    }, true);
    expect(fixture.debugElement.query(By.directive(MobileSankeyOverviewComponent))).not.toBeNull();
    expect(fixture.debugElement.query(By.directive(SankeyChartComponent))).toBeNull();

    fixture.nativeElement.querySelector('.dialog-header button').click();
    fixture.detectChanges();

    const chart = fixture.debugElement.query(By.directive(SankeyChartComponent)).componentInstance as SankeyChartComponent;
    expect(chart.highlightedCategoryId()).toBe(categoryId);
  });

  it('uses bottom sheets for entry editing on compact layouts', async () => {
    await createDialog({ monthData, entryId: 'coffee' }, true);
    const edit = spyOn(TestBed.inject(MobileEntryService), 'edit').and.resolveTo();
    const dialogs = TestBed.inject(DialogsService);
    const openEditor = spyOn(dialogs, 'openInputListDialog');

    const overview = fixture.debugElement.query(By.directive(MobileSankeyOverviewComponent)).componentInstance as MobileSankeyOverviewComponent;
    expect(fixture.debugElement.query(By.directive(SankeyChartComponent))).toBeNull();
    overview.entryClicked.emit('coffee');
    await fixture.whenStable();
    expect(edit).toHaveBeenCalledOnceWith(monthData.month, 'coffee');

    fixture.debugElement.queryAll(By.css('.dialog-header button'))
      .find(button => button.nativeElement.textContent.trim() === 'Edit entries')!.nativeElement.click();
    await fixture.whenStable();
    const sheet = document.querySelector<HTMLElement>('app-mobile-entry-list-sheet');
    expect(sheet?.closest('.app-touch-sheet')).not.toBeNull();
    expect(sheet?.querySelector('app-input-list')).toBeNull();
    const row = sheet?.querySelector<HTMLButtonElement>('app-mobile-entry-row button.entry-edit');
    expect(row?.textContent).toContain('Coffee');
    row?.click();
    expect(edit.calls.count()).toBe(2);
    expect(edit.calls.mostRecent().args).toEqual([monthData.month, 'coffee']);
    expect(openEditor).not.toHaveBeenCalled();
  });

  it('clears the entry highlight on the next click, including a dialog control', async () => {
    await createDialog({ monthData, entryId: 'coffee' });
    const chart = fixture.debugElement.query(By.directive(SankeyChartComponent)).componentInstance as SankeyChartComponent;
    expect(chart.highlightedEntryName()).toBe('Coffee');

    const orientationButton = fixture.nativeElement.querySelector('app-main-page-single-month section button');
    orientationButton.click();
    fixture.detectChanges();
    expect(chart.highlightedEntryName()).toBeUndefined();
  });

  it('clears a category-only highlight on the next click anywhere', async () => {
    const categoryId = 'Housing@__system/category__';
    await createDialog({
      monthData: { ...monthData, sankeyData: { nodes: [{ name: categoryId, value: 5 }], links: [] } },
      categoryId,
    });
    const chart = fixture.debugElement.query(By.directive(SankeyChartComponent)).componentInstance as SankeyChartComponent;
    expect(chart.highlightedCategoryId()).toBe(categoryId);

    document.body.click();
    fixture.detectChanges();
    expect(chart.highlightedCategoryId()).toBeUndefined();

    const highlightButton: HTMLButtonElement = fixture.nativeElement.querySelector('.dialog-header button');
    expect(highlightButton.textContent).toContain('Highlight ');
    highlightButton.click();
    fixture.detectChanges();
    expect(chart.highlightedCategoryId()).toBe(categoryId);
  });

  it('explains why an empty uncategorised highlight has no effect', async () => {
    await createDialog({ monthData: emptyMonth, focusUncategorized: true });
    const feedback = spyOn(TestBed.inject(UiService), 'showSnackBar');

    fixture.nativeElement.querySelector('.dialog-header button').click();

    expect(feedback).toHaveBeenCalledOnceWith('No uncategorised entries in April 2025.');
  });

  it('opens an entry from the category chart for editing in its original month without closing the chart dialog', async () => {
    await createDialog({ monthData, categoryId: 'Housing@__system/category__' });
    const data = TestBed.inject(DataService);
    spyOn(data, 'flushEdits').and.resolveTo(true);
    const selectMonth = spyOn(data, 'selectMonth').and.resolveTo();
    const close = spyOn(component.dialogRef, 'close');
    const editorClosed = new Subject<void>();
    const openEditor = spyOn(TestBed.inject(DialogsService), 'openInputListDialog')
      .and.returnValue({ afterClosed: () => editorClosed.asObservable() } as ReturnType<DialogsService['openInputListDialog']>);
    const chart = fixture.debugElement.query(By.directive(SankeyChartComponent)).componentInstance as SankeyChartComponent;
    expect(chart.allowInteractiveEdit()).toBeTrue();
    chart.entryClicked.emit('coffee');
    await fixture.whenStable();

    expect(selectMonth).toHaveBeenCalledOnceWith(monthData.month);
    expect(close).not.toHaveBeenCalled();
    expect(openEditor).toHaveBeenCalledOnceWith('coffee', { revealInParentChart: true });

    document.body.click();
    fixture.detectChanges();
    expect(chart.highlightedCategoryId()).toBeUndefined();

    editorClosed.next();
    editorClosed.complete();
    await fixture.whenStable();
    expect(chart.highlightedCategoryId()).toBeUndefined();
  });

  it('reveals an entry in the parent chart when the editor closes with a reveal request', async () => {
    await createDialog({ monthData, categoryId: 'Housing@__system/category__' });
    document.body.click();
    const data = TestBed.inject(DataService);
    spyOn(data, 'flushEdits').and.resolveTo(true);
    spyOn(data, 'selectMonth').and.resolveTo();
    const openEditor = spyOn(TestBed.inject(DialogsService), 'openInputListDialog')
      .and.returnValues(
        { afterClosed: () => of({ revealEntryId: 'coffee' }) } as ReturnType<DialogsService['openInputListDialog']>,
        { afterClosed: () => of(undefined) } as ReturnType<DialogsService['openInputListDialog']>,
      );
    const chart = fixture.debugElement.query(By.directive(SankeyChartComponent)).componentInstance as SankeyChartComponent;

    chart.entryClicked.emit('coffee');
    await fixture.whenStable();
    fixture.detectChanges();

    expect(chart.highlightedEntryName()).toBe('Coffee');
    expect(chart.highlightedCategoryId()).toBeUndefined();
    expect(data.chartEntryReveal()).toBeNull();

    document.body.click();
    fixture.detectChanges();
    expect(chart.highlightedEntryName()).toBeUndefined();

    fixture.debugElement.queryAll(By.css('.dialog-header button'))
      .find(button => button.nativeElement.textContent.trim() === 'Edit entries')!.nativeElement.click();
    await fixture.whenStable();
    expect(openEditor.calls.mostRecent().args).toEqual([undefined, { revealInParentChart: true }]);
  });
});
