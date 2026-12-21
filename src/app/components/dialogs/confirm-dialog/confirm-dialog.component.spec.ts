import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { DatePipe } from '@angular/common';
import { provideRouter } from '@angular/router';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { provideTestDatabase } from '../../../testing/database';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { ConfirmDialogComponent } from './confirm-dialog.component';

describe('ConfirmDialogComponent', () => {
  let component: ConfirmDialogComponent;
  let fixture: ComponentFixture<ConfirmDialogComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      providers: [DatePipe, provideNoopAnimations(), provideRouter([]),
        { provide: MAT_DIALOG_DATA, useValue: { confirmLabel: 'Combine values', confirmTotal: '$20.00' } },
        { provide: MatDialogRef, useValue: { close: () => {} } }, ...provideTestDatabase()],
      imports: [ConfirmDialogComponent]
    })
    .compileComponents();

    fixture = TestBed.createComponent(ConfirmDialogComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('shows the combined total on the filled confirmation button', () => {
    const button: HTMLButtonElement = fixture.nativeElement.querySelector('button[mat-flat-button]');
    expect(button.textContent.trim()).toMatch(/^Combine values:\s*\$20\.00$/);
    expect(button.querySelector('[data-sensitive-data]')?.textContent?.trim()).toBe('$20.00');
  });
});
