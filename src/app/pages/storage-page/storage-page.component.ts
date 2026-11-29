import { Component, inject } from '@angular/core';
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
export class StoragePageComponent {
  private readonly document = inject(DOCUMENT);
  protected readonly colorService = inject(ColorService);
  protected readonly RoutePath = RoutePath;
  protected navbarCollapse = 0;
  private lastScrollTop = 0;

  protected onScroll(): void {
    const scrollTop = Math.max(0, this.document.documentElement.scrollTop);
    // Keep enough room near the top for the expanded navbar.
    const delta = Math.max(0, scrollTop - collapseDistance)
      - Math.max(0, this.lastScrollTop - collapseDistance);
    this.lastScrollTop = scrollTop;

    const collapseLimit = Math.max(0, (scrollTop - collapseDistance) / collapseDistance);
    this.navbarCollapse = Math.min(1, collapseLimit, Math.max(0, this.navbarCollapse + delta / collapseDistance));
  }
}
