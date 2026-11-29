import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { DatePipe } from '@angular/common';
import { provideRouter } from '@angular/router';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { provideTestDatabase } from '../../testing/database';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { StoragePageComponent } from './storage-page.component';

describe('StoragePageComponent', () => {
  let component: StoragePageComponent;
  let fixture: ComponentFixture<StoragePageComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      providers: [DatePipe, provideNoopAnimations(), provideRouter([]), { provide: MAT_DIALOG_DATA, useValue: {} }, { provide: MatDialogRef, useValue: { close: () => {} } }, ...provideTestDatabase()],
      imports: [StoragePageComponent]
    })
    .compileComponents();

    fixture = TestBed.createComponent(StoragePageComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
  it('shrinks as the viewport moves deeper into the page and expands on return', () => {
    const scrollTop = spyOnProperty(document.documentElement, 'scrollTop', 'get');
    const navbar: HTMLElement = fixture.nativeElement.querySelector('.finance-navbar');
    const scrollTo = (position: number) => {
      scrollTop.and.returnValue(position);
      window.dispatchEvent(new Event('scroll'));
      fixture.detectChanges();
      return Number(navbar.style.getPropertyValue('--finance-navbar-collapse'));
    };

    expect(scrollTo(64)).toBe(0);
    expect(scrollTo(80)).toBe(0.25);
    expect(navbar.classList.contains('finance-navbar-actions-hidden')).toBeFalse();
    expect(scrollTo(128)).toBe(1);
    expect(navbar.classList.contains('finance-navbar-actions-hidden')).toBeTrue();
    expect(scrollTo(400)).toBe(1);
    expect(scrollTo(384)).toBe(0.75);
    expect(scrollTo(336)).toBe(0);
    expect(navbar.classList.contains('finance-navbar-actions-hidden')).toBeFalse();

    expect(scrollTo(400)).toBe(1);
    const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');
    spyOn(window, 'matchMedia').and.returnValue({ ...motionPreference, matches: false });
    spyOn(window.performance, 'now').and.returnValue(100);
    const requestFrame = spyOn(window, 'requestAnimationFrame').and.returnValue(1);
    navbar.querySelector<HTMLElement>('.app-navbar')!.click();
    requestFrame.calls.mostRecent().args[0](190);
    fixture.detectChanges();
    expect(Number(navbar.style.getPropertyValue('--finance-navbar-collapse'))).toBe(0.25);
    requestFrame.calls.mostRecent().args[0](280);
    fixture.detectChanges();
    expect(Number(navbar.style.getPropertyValue('--finance-navbar-collapse'))).toBe(0);
    expect(navbar.classList.contains('finance-navbar-actions-hidden')).toBeFalse();
    expect(scrollTo(416)).toBe(0.25);
  });
});
