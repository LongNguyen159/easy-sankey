import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { firstValueFrom } from 'rxjs';
import { MobileLayoutService } from '../../../services/mobile-layout.service';
import { CompactDialogCloseDirective } from './compact-dialog-close.directive';

@Component({
  imports: [MatDialogModule, CompactDialogCloseDirective],
  template: `
    <h2 mat-dialog-title>Example dialog</h2>
    <mat-dialog-actions>
      <button appCompactDialogClose [mat-dialog-close]="true">Done</button>
    </mat-dialog-actions>
  `,
})
class ExampleDialog {}

describe('CompactDialogCloseDirective', () => {
  it('adds a Material dismiss control outside the surface on compact and preserves its close result', async () => {
    const compact = signal(false);
    TestBed.configureTestingModule({
      providers: [{ provide: MobileLayoutService, useValue: { active: compact } }],
    });

    const ref = TestBed.inject(MatDialog).open(ExampleDialog, {
      enterAnimationDuration: 0,
      exitAnimationDuration: 0,
    });
    TestBed.tick();

    const container = document.getElementById(ref.id)!;
    const dismiss = container.querySelector('button')!;
    expect(dismiss.parentElement?.tagName).toBe('MAT-DIALOG-ACTIONS');

    compact.set(true);
    TestBed.tick();
    const selector = ':scope > .app-floating-dialog-close > button[mat-icon-button].app-glass';
    expect(container.querySelector(selector)).not.toBeNull();
    expect(dismiss.classList.contains('app-compact-dialog-dismiss-source')).toBeTrue();

    compact.set(false);
    TestBed.tick();
    expect(container.querySelector(selector)).toBeNull();
    expect(dismiss.classList.contains('app-compact-dialog-dismiss-source')).toBeFalse();

    compact.set(true);
    TestBed.tick();
    const result = firstValueFrom(ref.afterClosed());
    container.querySelector<HTMLButtonElement>(selector)!.click();
    expect(await result).toBeTrue();
  });
});
