import { DatePipe } from '@angular/common';
import { provideRouter } from '@angular/router';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { OverlayContainer } from '@angular/cdk/overlay';
import { provideTestDatabase } from '../../testing/database';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { SimpleMonthPickerComponent } from './simple-month-picker.component';

describe('SimpleMonthPickerComponent', () => {
  let component: SimpleMonthPickerComponent;
  let fixture: ComponentFixture<SimpleMonthPickerComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      providers: [DatePipe, provideRouter([]), { provide: MAT_DIALOG_DATA, useValue: {} }, { provide: MatDialogRef, useValue: { close: () => {} } }, ...provideTestDatabase()],
      imports: [SimpleMonthPickerComponent]
    })
    .compileComponents();

    fixture = TestBed.createComponent(SimpleMonthPickerComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('keeps the month grid visible through the closing animation', () => {
    fixture.componentRef.setInput('dateValue', '2026-03');
    fixture.detectChanges();

    const overlay = TestBed.inject(OverlayContainer).getContainerElement();
    const trigger = fixture.nativeElement.querySelector('button') as HTMLButtonElement;
    const selected = jasmine.createSpy('selectedMonth');
    component.selectedMonth.subscribe(selected);
    trigger.click();
    fixture.detectChanges();

    overlay.querySelector<HTMLButtonElement>('[aria-label="Next year"]')!.click();
    fixture.detectChanges();
    overlay.querySelectorAll<HTMLButtonElement>('mat-year-view .mat-calendar-body-cell')[5].click();
    fixture.detectChanges();

    const closingPanel = overlay.querySelector('.mat-menu-panel-exit-animation');
    expect(closingPanel?.querySelector('mat-year-view')).toBeTruthy();
    expect(closingPanel?.querySelector('mat-month-view')).toBeNull();
    expect(selected).toHaveBeenCalledOnceWith('2027-06');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
  });
});
