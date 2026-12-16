import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { firstValueFrom } from 'rxjs';
import { MobileSheetService } from './mobile-sheet.service';
import { MobileViewportService } from './mobile-viewport.service';

@Component({template: '<div mat-dialog-content><input aria-label="Amount"></div>'})
class ExampleSheetComponent {}

describe('MobileSheetService', () => {
  it('attaches and cleans up the shared behavior for a sheet opened without custom setup', async () => {
    TestBed.configureTestingModule({providers: [provideNoopAnimations()]});
    const cleanup = jasmine.createSpy('stopWatching');
    const watch = spyOn(TestBed.inject(MobileViewportService), 'keepSheetFieldVisible').and.returnValue(cleanup);
    const sheet = TestBed.inject(MobileSheetService).open(ExampleSheetComponent, {panelClass: 'example-sheet'});
    TestBed.tick();

    expect(watch).toHaveBeenCalledTimes(1);
    const [panel, content, gesture] = watch.calls.mostRecent().args;
    expect(panel.matches('.app-touch-sheet.example-sheet')).toBeTrue();
    expect(content.matches('[mat-dialog-content]')).toBeTrue();
    expect(gesture?.enabled()).toBeTrue();
    sheet.disableClose = true;
    expect(gesture?.enabled()).toBeFalse();
    sheet.disableClose = false;

    const closed = firstValueFrom(sheet.afterClosed());
    expect(gesture?.dismiss()).toBeTrue();
    await closed;
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it('focuses the keyboard field during open', async () => {
    TestBed.configureTestingModule({providers: [provideNoopAnimations()]});
    const sheet = TestBed.inject(MobileSheetService).open(ExampleSheetComponent, {keyboardFocusOnOpen: 'input'});
    const host: HTMLElement = sheet.componentRef!.location.nativeElement;
    const input = host.querySelector('input')!;

    expect(document.activeElement).toBe(input);

    const closed = firstValueFrom(sheet.afterClosed());
    sheet.close();
    await closed;
  });
});
