import { DOCUMENT } from '@angular/common';
import { DestroyRef, inject, Injectable, signal } from '@angular/core';

const mobileQuery = '(width < 768px), (hover: none) and (pointer: coarse)';

@Injectable({ providedIn: 'root' })
export class MobileLayoutService {
  private readonly query = inject(DOCUMENT).defaultView?.matchMedia(mobileQuery);
  private readonly mobile = signal(this.query?.matches ?? false);
  readonly active = this.mobile.asReadonly();

  constructor() {
    const update = (event: MediaQueryListEvent) => this.mobile.set(event.matches);
    this.query?.addEventListener('change', update);
    inject(DestroyRef).onDestroy(() => this.query?.removeEventListener('change', update));
  }
}
