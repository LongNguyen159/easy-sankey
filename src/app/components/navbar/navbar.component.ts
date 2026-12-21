import { MatRipple } from '@angular/material/core';
import { webRuntime } from '../../data/web-runtime';
import { Component, computed, DestroyRef, effect, inject, Input, ChangeDetectionStrategy, OnDestroy, signal, ElementRef, viewChild, afterNextRender, afterRenderEffect, input, Renderer2, TemplateRef } from '@angular/core';
import { Overlay } from '@angular/cdk/overlay';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MobileLayoutService } from '../../services/mobile-layout.service';
import { MobileEntryService } from '../../services/mobile-entry.service';
import { MobileViewportService } from '../../services/mobile-viewport.service';
import { EntrySearchResult } from '../../data/database';
import { formatDateToYYYYMM } from '../../utils/utils';
import { MatMenuModule, type MatMenu } from '@angular/material/menu';
import { MatAutocompleteOrigin } from '@angular/material/autocomplete';
import { Router, RouterModule } from '@angular/router';
import { DataService } from '../../services/data.service';
import { ColorService } from '../../services/color.service';
import { CommonModule, DOCUMENT, Location } from '@angular/common';
import { DialogsService } from '../../services/dialogs.service';
import { UiService } from '../../services/ui.service';
import { SensitiveDataVisibilityService } from '../../services/sensitive-data-visibility.service';
import { RoutePath } from '../models';
import { NavbarSearchComponent } from './navbar-search.component';
import { syncLabels, SyncStatusService } from '../../services/sync-status.service';
import { GlassSwitchBarDirective } from '../../base-components/glass-switch-bar.directive';

const collapseDistance = 64;
const syncedChipDurationMs = 3000;

@Component({
    selector: 'app-navbar',
    host: {
      class: 'navbar app-navbar-host',
      '[style.--navbar-collapse]': 'navbarCollapse()',
      '[class.app-navbar-actions-hidden]': '!mobile() && navbarCollapse() >= 0.5',
      '[class.app-navbar-mobile]': 'mobile()',
      '(window:scroll)': 'onScroll()',
      '(window:resize)': 'updateMobileMonthVisibility()',
    },
    imports: [MatRipple, MatMenuModule, MatIconModule, MatButtonModule, RouterModule,
        CommonModule, MatAutocompleteOrigin, NavbarSearchComponent, GlassSwitchBarDirective
    ],
    templateUrl: './navbar.component.html',
    changeDetection: ChangeDetectionStrategy.Eager,
})
export class NavbarComponent implements OnDestroy {
  private readonly destroyRef = inject(DestroyRef);
  private readonly navbarSurface = viewChild<ElementRef<HTMLElement>>('navbarSurface');
  protected readonly web = webRuntime;
  protected readonly mobile = inject(MobileLayoutService).active;
  private readonly mobileViewport = inject(MobileViewportService);
  private readonly searchScroll = inject(Overlay).scrollStrategies.block();
  private readonly mobileSearchButton = viewChild<unknown, ElementRef<HTMLButtonElement>>('mobileSearchButton', { read: ElementRef });
  private readonly mobileSearchDialog = viewChild<ElementRef<HTMLDialogElement>>('mobileSearchDialog');
  private readonly mobileSearch = viewChild<NavbarSearchComponent>('mobileSearch');
  private stopWatchingSearchViewport?: () => void;
  private closingMobileSearch = false;
  private restoreMobileSearchTrigger = false;
  protected navbarPointerInteraction = false;
  protected readonly mobileEntries = inject(MobileEntryService);
  protected readonly currentMonth = signal(formatDateToYYYYMM(new Date()));

  protected get isWeb(): boolean {
    return !this.document.defaultView?.electronAPI;
  }

  protected focusMenuPanel(menu: MatMenu, focusPanel: boolean): void {
    if (!focusPanel) return;
    // Keep Escape and arrow keys available without highlighting a menu item on a pointer open.
    menu.resetActiveItem();
    this.document.getElementById(menu.panelId)?.focus({ preventScroll: true });
  }

  protected preventNavbarPointerFocus(event: MouseEvent): void {
    if (event.button !== 0 || !(event.target as Element).closest('button, a')) return;

    this.navbarPointerInteraction = true;
    event.preventDefault();
    const focused = this.document.activeElement;
    if (focused instanceof HTMLElement && (event.currentTarget as HTMLElement).contains(focused)) {
      focused.blur();
    }
  }

  protected openMobileSearch(restoreTrigger: boolean): void {
    const dialog = this.mobileSearchDialog()?.nativeElement;
    if (!dialog || dialog.open) return;

    this.restoreMobileSearchTrigger = restoreTrigger;
    this.mobileSearch()?.resetQuery();
    this.currentMonth.set(formatDateToYYYYMM(new Date()));
    this.stopWatchingSearchViewport = this.mobileViewport.watch(dialog, (height, bottom) => {
      dialog.style.setProperty('--search-viewport-height', height);
      dialog.style.setProperty('--search-viewport-bottom', `${bottom}px`);
    });
    this.searchScroll.enable();
    // Let the dialog focus its close button first, then focus the input in the original tap.
    dialog.showModal();
    this.mobileSearch()?.focusInput();
  }

  protected async closeMobileSearch(restoreFocus = false): Promise<boolean> {
    const dialog = this.mobileSearchDialog()?.nativeElement;
    if (!dialog?.open || this.closingMobileSearch) return false;

    this.closingMobileSearch = true;
    try {
      const surface = dialog.querySelector('app-navbar-search') ?? dialog;
      await surface.animate({ opacity: [1, 0], scale: [getComputedStyle(surface).scale, '0.94'] }, {
        duration: 150,
        easing: 'ease-out',
      }).finished;
    } finally {
      this.closingMobileSearch = false;
      dialog.close();
      this.releaseSearchViewport();
    }
    if (this.destroyRef.destroyed) return false;
    const trigger = this.mobileSearchButton()?.nativeElement;
    if (restoreFocus) trigger?.focus({ preventScroll: true });
    else trigger?.blur();
    return true;
  }

  private releaseSearchViewport(): void {
    this.stopWatchingSearchViewport?.();
    this.stopWatchingSearchViewport = undefined;
    this.searchScroll.disable();
  }

  protected async selectMobileSearch(entry: EntrySearchResult): Promise<void> {
    if (await this.closeMobileSearch(this.restoreMobileSearchTrigger)) void this.mobileEntries.edit(entry.month, entry.id);
  }

  protected activateSyncStatus(): void {
    if (this.syncChip()?.opensSettings) this.dialogService.openSettingsDialog('drive');
    else this.document.getElementById('web-sync-notice')?.focus();
  }

  private readonly syncIndicator = inject(SyncStatusService).indicator;
  private readonly isSynced = computed(() => this.syncIndicator()?.label === syncLabels.synced);
  private readonly syncedChipExpired = signal(false);
  protected readonly syncLabels = syncLabels;
  protected readonly syncChip = computed(() =>
    this.isSynced() && this.syncedChipExpired() ? undefined : this.syncIndicator()
  );

  readonly mobileMonthTemplate = input<TemplateRef<unknown>>();
  readonly mobileMonthPicker = input<HTMLElement>();
  protected readonly mobileMonthVisible = signal(false);

  readonly visibleHeight = signal(0);
  private resizeObserver?: ResizeObserver;

  constructor() {
    const renderer = inject(Renderer2);
    effect((onCleanup) => {
      this.syncedChipExpired.set(false);
      if (this.isSynced()) {
        const timer = setTimeout(() => this.syncedChipExpired.set(true), syncedChipDurationMs);
        onCleanup(() => clearTimeout(timer));
      }
    });
    effect(() => {
      if (this.mobile()) return;
      this.releaseSearchViewport();
    });
    afterRenderEffect({ read: () => this.updateMobileMonthVisibility() });
    afterNextRender(() => {
      const surface = this.navbarSurface()?.nativeElement;
      if (!surface) return;
      // Some Material controls stop click propagation after handling their own action.
      this.destroyRef.onDestroy(renderer.listen(surface, 'click', () => this.expandNavbar(), { capture: true }));
      this.resizeObserver = new ResizeObserver(() => {
        this.visibleHeight.set(surface.offsetHeight);
        this.syncScrollRange();
        this.updateMobileMonthVisibility();
      });
      this.resizeObserver.observe(surface);
      this.resizeObserver.observe(this.document.body);
      this.resizeObserver.observe(this.document.documentElement);
    });
  }

  private readonly document = inject(DOCUMENT);
  protected readonly navbarCollapse = signal(0);
  private lastScrollTop = Math.max(0, this.document.documentElement.scrollTop);
  private lastScrollRange = this.scrollRange;
  private expansionFrame?: number;

  private get scrollRange(): number {
    const root = this.document.documentElement;
    return Math.max(0, root.scrollHeight - root.clientHeight);
  }

  private syncScrollRange(): boolean {
    const root = this.document.documentElement;
    if (root.classList.contains('cdk-global-scrollblock')) return false;

    const range = this.scrollRange;
    if (range === this.lastScrollRange) return false;

    this.lastScrollRange = range;
    this.lastScrollTop = Math.max(0, root.scrollTop);
    return true;
  }

  private expandNavbar(): void {
    const window = this.document.defaultView;
    if (!this.navbarCollapse() || this.expansionFrame !== undefined || !window) return;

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
    this.releaseSearchViewport();
    this.cancelExpansion();
    this.resizeObserver?.disconnect();
  }

  private cancelExpansion(): void {
    if (this.expansionFrame === undefined) return;
    this.document.defaultView?.cancelAnimationFrame(this.expansionFrame);
    this.expansionFrame = undefined;
  }

  protected updateMobileMonthVisibility(): void {
    const picker = this.mobile() ? this.mobileMonthPicker() : undefined;
    const surface = this.navbarSurface()?.nativeElement;
    if (this.document.documentElement.classList.contains('cdk-global-scrollblock')) return;
    this.mobileMonthVisible.set(!!picker && !!surface &&
      picker.getBoundingClientRect().bottom <= surface.getBoundingClientRect().bottom);
  }

  protected onScroll(): void {
    if (this.mobile()) {
      this.updateMobileMonthVisibility();
      return;
    }
    const root = this.document.documentElement;
    // CDK temporarily fixes the document in place while a modal locks scrolling.
    if (root.classList.contains('cdk-global-scrollblock')) return;

    // A new page height can move the scroll position even without a gesture.
    if (this.syncScrollRange()) return;

    const scrollTop = Math.max(0, root.scrollTop);
    if (scrollTop === this.lastScrollTop) return;
    const previousScrollTop = this.lastScrollTop;
    this.lastScrollTop = scrollTop;

    this.cancelExpansion();
    const delta = Math.max(0, scrollTop - collapseDistance)
      - Math.max(0, previousScrollTop - collapseDistance);

    const collapseLimit = Math.max(0, (scrollTop - collapseDistance) / collapseDistance);
    this.navbarCollapse.update(progress => Math.min(1, collapseLimit, Math.max(0, progress + delta / collapseDistance)));
  }


  @Input() showAddInput: boolean = true;
  @Input() showBackButton: boolean = true;
  @Input() showOpenDocs: boolean = true;
  @Input() showLogo: boolean = true;
  @Input() showUpdates: boolean = true;
  @Input() showHighlights: boolean = true;
  @Input() searchPreferredMonth?: string;
  @Input() showMobileCenter = true;

  @Input() backLink: string = '';
  @Input() backLabel: string = 'Back';
  @Input() scrollToTop: boolean = false;

  RoutePath = RoutePath;
  protected readonly sensitiveDataVisibility = inject(SensitiveDataVisibilityService);

  dataService = inject(DataService)
  colorService = inject(ColorService)
  dialogService = inject(DialogsService)
  uiService = inject(UiService)
  private location = inject(Location)
  private router = inject(Router)


  navigateBack() {
    

    if (this.backLink) {
      this.router.navigate([this.backLink]);
      if (this.scrollToTop) {
        this.uiService.scrollToTop();
      }

      return
    }
    
    if (window.history.length > 1) {
      this.location.back();
    } else {
      // If no back history, navigate to a fallback route (e.g., homepage)
      this.router.navigate([RoutePath.MainPage]);
    }
    if (this.scrollToTop) {
      this.uiService.scrollToTop();
    }
  }
}
