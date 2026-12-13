import { ApplicationConfig, inject } from '@angular/core';
import { provideRouter, withHashLocation } from '@angular/router';

import { routes } from './app.routes';
import { provideAnimationsAsync } from '@angular/platform-browser/animations/async';
import { DatePipe, DOCUMENT } from '@angular/common';
import { provideHttpClient, withXhr } from '@angular/common/http';
import { Overlay } from '@angular/cdk/overlay';
import { MAT_DIALOG_SCROLL_STRATEGY } from '@angular/material/dialog';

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
        // Standalone dialogs lock document overflow in the global styles.
        return () => standalone?.matches ? scrollStrategies.noop() : scrollStrategies.block();
      },
    },
  ],
};
