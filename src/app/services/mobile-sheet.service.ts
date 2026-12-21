import { afterNextRender, DestroyRef, inject, Injectable } from '@angular/core';
import type { ComponentType } from '@angular/cdk/portal';
import { MatDialog, MatDialogState, type MatDialogConfig, type MatDialogRef } from '@angular/material/dialog';
import { MobileViewportService } from './mobile-viewport.service';

interface MobileSheetConfig<T, D> extends Omit<MatDialogConfig<D>, 'enterAnimationDuration' | 'exitAnimationDuration' | 'position'> {
  keyboardFocusOnOpen?: string;
  swipeDismiss?: {
    canDismiss: (sheet: T) => boolean;
    dismiss: (sheet: T) => void;
  };
}

@Injectable({ providedIn: 'root' })
export class MobileSheetService {
  private readonly dialog = inject(MatDialog);
  private readonly viewport = inject(MobileViewportService);

  open<T, D = unknown, R = unknown>(
    component: ComponentType<T>,
    {keyboardFocusOnOpen, swipeDismiss, panelClass = [], ...config}: MobileSheetConfig<T, D> = {},
  ): MatDialogRef<T, R> {
    const ref = this.dialog.open<T, D, R>(component, {
      width: '32rem',
      maxWidth: '100dvw',
      maxHeight: 'calc(100dvh - 0.75rem)',
      position: {bottom: '0px'},
      exitAnimationDuration: 250,
      ...config,
      autoFocus: keyboardFocusOnOpen ? 'dialog' : (config.autoFocus ?? 'dialog'),
      panelClass: ['app-touch-sheet'].concat(panelClass),
    });

    const componentRef = ref.componentRef;
    if (componentRef) {
      ref.beforeClosed().subscribe(() => ref.addPanelClass('app-touch-sheet-closing'));
      const {injector} = componentRef;
      const host: HTMLElement = componentRef.location.nativeElement;
      const watchSheet = () => {
        const panel = host.closest<HTMLElement>('.app-touch-sheet');
        if (!panel) return;
        const content = host.querySelector<HTMLElement>('mat-dialog-content, [mat-dialog-content]') ?? host;
        const stopWatching = this.viewport.keepSheetFieldVisible(panel, content, {
          enabled: () => ref.getState() === MatDialogState.OPEN &&
            (swipeDismiss ? swipeDismiss.canDismiss(ref.componentInstance) : !ref.disableClose),
          dismiss: () => {
            if (swipeDismiss) swipeDismiss.dismiss(ref.componentInstance);
            else ref.close();
            return ref.getState() === MatDialogState.CLOSING;
          },
        });
        injector.get(DestroyRef).onDestroy(stopWatching);
      };

      if (keyboardFocusOnOpen) {
        // Mobile Safari needs focus during the original tap to open the keyboard.
        componentRef.changeDetectorRef.detectChanges();
        watchSheet();
        host.querySelector<HTMLElement>(keyboardFocusOnOpen)?.focus({preventScroll: true});
      } else {
        afterNextRender(watchSheet, {injector});
      }
    }

    return ref;
  }
}
