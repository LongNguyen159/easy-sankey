import { ApplicationConfig, inject } from '@angular/core';
import { provideRouter, withHashLocation } from '@angular/router';

import { routes } from './app.routes';
import { provideAnimationsAsync } from '@angular/platform-browser/animations/async';
import { DatePipe, DOCUMENT } from '@angular/common';
import { provideHttpClient, withXhr } from '@angular/common/http';
import { Overlay, type OverlayRef, type ScrollStrategy } from '@angular/cdk/overlay';
import { MAT_DIALOG_SCROLL_STRATEGY } from '@angular/material/dialog';
import { MobileViewportService } from './services/mobile-viewport.service';

export const appConfig: ApplicationConfig = {
  providers: [
    provideRouter(routes, withHashLocation()),
    provideAnimationsAsync(),
    DatePipe,
    provideHttpClient(withXhr()),
    {
      provide: MAT_DIALOG_SCROLL_STRATEGY,
      useFactory: () => {
        const {scrollStrategies} = inject(Overlay);
        const standalone = inject(DOCUMENT).defaultView?.matchMedia('(display-mode: standalone)');
        const viewport = inject(MobileViewportService);
        // Standalone dialogs lock document overflow in the global styles.
        return (): ScrollStrategy => {
          if (!standalone?.matches) return scrollStrategies.block();

          let overlay: OverlayRef;
          let stopTouchHandling: (() => void) | undefined;
          return {
            attach: ref => { overlay = ref; },
            enable: () => {
              if (!overlay.getConfig().panelClass?.includes('app-touch-sheet')) {
                stopTouchHandling ??= viewport.guardDialogScroll(overlay.overlayElement);
              }
            },
            disable: () => {
              stopTouchHandling?.();
              stopTouchHandling = undefined;
            },
          };
        };
      },
    },
  ],
};
