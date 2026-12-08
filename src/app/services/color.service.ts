import {SettingsService} from '../services/settings.service';

import { Injectable, signal, effect, Renderer2, Inject, DOCUMENT, inject } from '@angular/core';


export enum Theme {
  Light = 'light',
  Dark = 'dark',
  System = 'system'
}
@Injectable({
  providedIn: 'root'
})
export class ColorService {
  private readonly preferences = inject(SettingsService);
  renderer: Renderer2
  // Define a signal for dark mode
  isDarkMode = signal<boolean>(false);
  isManualThemeSet = signal<boolean>(false);

  selectedTheme: string = 'system';

  darkTextPrimary = 'rgb(204,204,204)';
  darkBackgroundPrimary = 'rgb(34,34,34)';
  darkBackgroundSecondary = 'rgb(24,24,24)';

  lightTextPrimary = 'rgb(38,38,38)';
  lightTextSecondary = 'rgb(64,64,64)';

  lightBackgroundPrimary = 'rgb(255,255,255)';



  //#region Chart Colors
  chartColorPaletteLight: string[] =  [
    '#5470c6',
    '#91cc75',
    '#fac858',
    '#ee6666',
    '#73c0de',
    '#3ba272',
    '#fc8452',
    '#9a60b4',
    '#ea7ccc'
  ]

  chartColorPaletteDark: string[] = [
    '#4992ff',
    '#9EE49E',
    '#fddd60',
    '#ff6e76',
    '#58d9f9',
    '#05c091',
    '#ff8a45',
    '#8d48e3',
    '#dd79ff'
  ]

  greenDarkMode = '#9EE49E'
  greenLightMode = '#9DCA7F'

  redDarkMode = '#f87171'
  redLightMode = '#DE6E6A'

  //#endregion

  constructor(@Inject(DOCUMENT) private document: Document) {
    this.listenForColorSchemeChanges();

    // Create an effect to log changes in the darkModeSignal
    effect(() => {
      console.log('Dark mode is', this.isDarkMode() ? 'enabled' : 'disabled');
    });
  }


  /** Retrieve stored theme settings from LocalStorage to apply on app init.
   * If no settings are found, apply system's theme.
   */
  async applyStoredThemeSettings(): Promise<void> {
    const settings = this.preferences.read('themeSettings');
    if (settings) {
      const { isDarkMode, isManualThemeSet, selectedTheme } = settings;
      this.isManualThemeSet.set(isManualThemeSet);
      this.selectedTheme = selectedTheme;

      // Apply the loaded theme settings
      if (isManualThemeSet) {
        await this.applyTheme(isDarkMode ? Theme.Dark : Theme.Light);
      } else {
        this.detectAndApplySystemTheme(); // Determine the dark mode based on system preference
      }
    } else {
      this.detectAndApplySystemTheme()
    }
  }


  /** Apply the theme. Available themes are:
   * - 'light': Light theme
   * - 'dark': Dark theme
   * - 'system': System theme
   */
  async applyTheme(theme: Theme) {
    if (theme === Theme.System) {
      await this._setSystemTheme();
    } else {
      await this._setManualTheme(theme === Theme.Dark);
    }
  }


  private async _setManualTheme(isDark: boolean) {
    this.applyResolvedTheme(isDark);
    this.isManualThemeSet.set(true); // Mark that a manual theme is set
    this.selectedTheme = isDark ? Theme.Dark : Theme.Light;
    await this._saveThemeSettings(); // Save to LocalStorage
  }

  private async _setSystemTheme() {
    this.isManualThemeSet.set(false); // Reset manual theme state
    this.selectedTheme = Theme.System;
    this.detectAndApplySystemTheme(); // Check the system's color scheme
    await this._saveThemeSettings(); // Save to LocalStorage
  }

  private async _saveThemeSettings(): Promise<void> {
    const settings = {
      isDarkMode: this.isDarkMode(),
      isManualThemeSet: this.isManualThemeSet(),
      selectedTheme: this.selectedTheme // Save selected theme
    };
    await this.preferences.write('themeSettings', settings);
  }


  detectAndApplySystemTheme(): void {
    // Only detect the color scheme if no manual theme is set
    if (!this.isManualThemeSet()) {
      const isDarkMode = window.matchMedia('(prefers-color-scheme: dark)').matches;
      this.applyResolvedTheme(isDarkMode);
    }
  }

  private listenForColorSchemeChanges(): void {
    const darkModeMediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    darkModeMediaQuery.addEventListener('change', (event) => {
      if (!this.isManualThemeSet()) {
        this.applyResolvedTheme(event.matches);
      }
    });
  }

  private applyResolvedTheme(isDark: boolean): void {
    const root = this.document.documentElement;
    this.renderer.removeClass(root, isDark ? 'light-theme' : 'dark-theme');
    this.renderer.addClass(root, isDark ? 'dark-theme' : 'light-theme');
    this.isDarkMode.set(isDark);
  }
}
