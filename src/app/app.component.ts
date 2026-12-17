import { MatRipple } from '@angular/material/core';
import { webRuntime } from './data/web-runtime';
import {SettingsService} from './services/settings.service';
import { Component, DestroyRef, effect, inject, OnInit, Renderer2, ChangeDetectionStrategy } from '@angular/core';
import { Router, RouterModule, RouterOutlet } from '@angular/router';
import { MatMenuModule } from '@angular/material/menu';
import { MatIconModule } from '@angular/material/icon';
import { MatButtonModule } from '@angular/material/button';
import {version} from '../../package.json';
import { ColorService } from './services/color.service';
import { DataService } from './services/data.service';
import { RoutePath } from './components/models';
import { SessionStore } from './services/session.service';
import { MatDialog } from '@angular/material/dialog';
import { DriveAttentionDialogComponent } from './components/dialogs/drive-attention-dialog/drive-attention-dialog.component';
import { WebDriveConflictDialogComponent } from './components/dialogs/drive-attention-dialog/web-drive-conflict-dialog.component';
import { UiService } from './services/ui.service';
import { MobileLayoutService } from './services/mobile-layout.service';

declare const SHOW_WHATS_NEW: boolean;

@Component({
    selector: 'app-root',
    host: {
        '[class.mac-title-bar]': 'usesMacTitleBar',
        '[class.app-mobile-layout]': 'mobile()',
    },
    imports: [MatRipple, RouterOutlet, MatMenuModule, MatIconModule, MatButtonModule, RouterModule
    ],
    templateUrl: './app.component.html',
    changeDetection: ChangeDetectionStrategy.Eager,
    styleUrl: './app.component.scss'
})
export class AppComponent implements OnInit {
  protected readonly usesMacTitleBar = window.electronAPI?.usesMacTitleBar === true;
  protected readonly mobile = inject(MobileLayoutService).active;
  private readonly preferences = inject(SettingsService);
  private readonly sessionStore = inject(SessionStore);
  private readonly dialog = inject(MatDialog);
  private readonly uiService = inject(UiService);
  title = 'Easy Sankey';
  protected readonly web = webRuntime;
  appVersion = ''
  colorService = inject(ColorService)
  dataService = inject(DataService)

  
  constructor(private router: Router, renderer: Renderer2) {
    this.colorService.renderer = renderer;
    /** Retrieve theme from service to apply */
    this.colorService.applyStoredThemeSettings()
    let shownConflict: string | undefined;
    effect(() => {
      const runtime = this.web();
      const status = runtime?.status();
      const conflict = status?.writable && status.conflictSnapshot ||
        (runtime?.reviewRequired() ? 'draft' : undefined);
      if (conflict && conflict !== shownConflict) this.openWebDriveConflict();
      shownConflict = conflict;
    });

    const electron = window.electronAPI;
    if (electron?.onDriveNeedsAttention) {
      const review = () => {
        void DriveAttentionDialogComponent.open(this.dialog).catch(() => {});
      };
      const dispose = electron.onDriveNeedsAttention(review);
      void this.dataService.ready.then(review);
      inject(DestroyRef).onDestroy(dispose);
    }
  }

  protected openWebDriveConflict() {
    const runtime = this.web();
    if (runtime) WebDriveConflictDialogComponent.open(this.dialog, runtime);
  }

  async ngOnInit(): Promise<void> {
    if (this.sessionStore.read('backupRestored')) {
      this.sessionStore.delete('backupRestored');
      this.uiService.showSnackBar('Backup restored.');
    }

    const electron = window.electronAPI;
    if (electron) {
      electron.onUpdateAvailable?.(() => {
        alert('Update available! Downloading now...');
      });
  
      electron.onUpdateDownloaded?.(() => {
        const restart = confirm('Update downloaded. Restart now?');
        if (restart) {
          electron.restartApp?.();
        }
      });
    }
    // Fetch app version from package.json
    this.appVersion = version;
    if (this.web()) return;

    // Check if it's the user's first time
    const isFirstTime = this.preferences.read('firstTime') === null || this.preferences.read('firstTime') === 'true';

    if (isFirstTime || this.dataService.isOldVersion()) {
      // Navigate to the welcome page and mark the user as not first-time
      await this.navigateToWelcome();
    } else {
      // For non-first-time users, check for updates
      await this.checkForUpdate();
    }
  }

  async checkForUpdate() {
    const storedVersion = this.preferences.read('appVersion');
    console.log('Stored version:', storedVersion);
    console.log('Current version pulled from package.json:', this.appVersion);
    if (!storedVersion || storedVersion !== this.appVersion) {
      if (typeof SHOW_WHATS_NEW === 'undefined' || SHOW_WHATS_NEW) {
        this.router.navigate([RoutePath.WhatsNewPage]);
      }

      await this.preferences.write('appVersion', this.appVersion);
    }
  }

  async navigateToWelcome() {
    this.router.navigate([RoutePath.WelcomePage]);
    /** Set app version on welcome to prevent showing updates on next time. */
    await this.preferences.write('appVersion', this.appVersion);
    // Mark the user as having seen the welcome page
    await this.preferences.write('firstTime', 'false');
  }
}
