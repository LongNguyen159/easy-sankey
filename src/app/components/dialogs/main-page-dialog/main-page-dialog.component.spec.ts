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
import { SankeyChartComponent } from '../../charts/sankey-chart/sankey-chart.component';
import { DataService } from '../../../services/data.service';
import { DialogsService } from '../../../services/dialogs.service';
import { UiService } from '../../../services/ui.service';

import { MainPageDialogComponent, type MainPageDialogData } from './main-page-dialog.component';

describe('MainPageDialogComponent', () => {
  let component: MainPageDialogComponent;
  let fixture: ComponentFixture<MainPageDialogComponent>;
  const monthData = {
    ...emptyMonth,
    rawInput: [{ id: 'coffee', type: EntryType.Expense, target: 'Coffee', value: 5 }],
  };

  async function createDialog(data: MainPageDialogData) {
    await TestBed.configureTestingModule({
      providers: [DatePipe, provideNoopAnimations(), provideRouter([]), { provide: MAT_DIALOG_DATA, useValue: data }, { provide: MatDialogRef, useValue: { close: () => {}, getState: () => MatDialogState.OPEN, afterClosed: () => of(undefined) } }, ...provideTestDatabase()],
      imports: [MainPageDialogComponent]
    })
    .compileComponents();

    fixture = TestBed.createComponent(MainPageDialogComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  }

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
    expect(chart.allowInteractiveEdit).toBeTrue();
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
