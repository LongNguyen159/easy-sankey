import { Component, inject, OnDestroy, signal } from '@angular/core';
import { DOCUMENT, NgTemplateOutlet } from '@angular/common';
import { StorageManagerComponent } from '../../components/storage-manager/storage-manager.component';
import { NavbarComponent } from '../../components/navbar/navbar.component';
import { ColorService } from '../../services/color.service';
import { RoutePath } from '../../components/models';

const collapseDistance = 64;

@Component({
  selector: 'app-storage-page',
  imports: [StorageManagerComponent, NavbarComponent, NgTemplateOutlet],
  templateUrl: './storage-page.component.html',
  host: { '(window:scroll)': 'onScroll()' },
  styles: [':host { display: block; }'],
})
export class StoragePageComponent implements OnDestroy {
  private readonly document = inject(DOCUMENT);
  protected readonly colorService = inject(ColorService);
  protected readonly RoutePath = RoutePath;
  protected readonly navbarCollapse = signal(0);
  private lastScrollTop = 0;
  private expansionFrame?: number;

  protected expandNavbar(): void {
    const window = this.document.defaultView;
    if (!this.navbarCollapse() || this.expansionFrame !== undefined || !window) return;

    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      this.navbarCollapse.set(0);
      return;
    }

    const start = window.performance.now();
    const initialCollapse = this.navbarCollapse();
    const animate = (now: number) => {
      const remaining = Math.max(0, 1 - (now - start) / 180);
      this.navbarCollapse.set(initialCollapse * remaining ** 2);
      this.expansionFrame = remaining > 0 ? window.requestAnimationFrame(animate) : undefined;
    };
    this.expansionFrame = window.requestAnimationFrame(animate);
  }

  ngOnDestroy(): void {
    this.cancelExpansion();
  }

  private cancelExpansion(): void {
    if (this.expansionFrame === undefined) return;
    this.document.defaultView?.cancelAnimationFrame(this.expansionFrame);
    this.expansionFrame = undefined;
  }

  protected onScroll(): void {
    const scrollTop = Math.max(0, this.document.documentElement.scrollTop);
    if (scrollTop === this.lastScrollTop) return;
    this.cancelExpansion();
    // Keep enough room near the top for the expanded navbar.
    const delta = Math.max(0, scrollTop - collapseDistance)
      - Math.max(0, this.lastScrollTop - collapseDistance);
    this.lastScrollTop = scrollTop;

    const collapseLimit = Math.max(0, (scrollTop - collapseDistance) / collapseDistance);
    this.navbarCollapse.update(progress => Math.min(1, collapseLimit, Math.max(0, progress + delta / collapseDistance)));
  }
}
