import { DOCUMENT } from '@angular/common';
import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import type { DriveStatus } from '../../../features/drive-sync/status';
import { webRuntime } from '../data/web-runtime';

const pausedSyncLabel = 'Sync paused';

const syncWarnings: Readonly<Record<string, string | undefined>> = {
  ignored: pausedSyncLabel,
  paused: pausedSyncLabel,
  missing: 'Drive backup missing',
  auth: 'Sign-in needed',
  setup: 'Sync setup needed',
  conflict: 'Sync conflict',
  retry: 'Retrying sync…',
  config: 'Sync needs attention',
  drive: 'Sync needs attention',
  error: 'Sync needs attention',
  invalid: 'Sync needs attention',
};

const syncErrorPhases = new Set(['config', 'drive', 'error', 'invalid']);
type SyncTone = 'success' | 'warning' | 'error';
type SyncIndicator = { label: string; message?: string; tone?: SyncTone; opensSettings?: boolean };

const saveStatusTones: Readonly<Record<string, SyncTone | undefined>> = {
  Saved: 'success',
  'Draft saved locally': 'warning',
  'Review Drive changes': 'warning',
  'Draft could not be saved locally': 'error',
  'Could not clear local draft': 'error',
  'Save failed · Draft saved locally': 'error',
  'Save failed': 'error',
};

export const syncLabels = { syncing: 'Syncing…', synced: 'Synced' };

@Injectable({ providedIn: 'root' })
export class SyncStatusService {
  private readonly driveStatus = signal<DriveStatus | undefined>(undefined);
  readonly desktopStatus = this.driveStatus.asReadonly();

  constructor() {
    const destroyRef = inject(DestroyRef);
    const drive = inject(DOCUMENT).defaultView?.electronAPI?.database?.drive;
    if (drive) {
      const refresh = async () => {
        const status = await drive.status().catch(() => undefined);
        if (!destroyRef.destroyed) this.driveStatus.set(status);
      };
      void refresh();
      const timer = setInterval(() => void refresh(), 1000);
      destroyRef.onDestroy(() => clearInterval(timer));
    }
  }

  readonly indicator = computed<SyncIndicator | undefined>(() => {
    const runtime = webRuntime();
    if (runtime) {
      const label = runtime.saveStatus();
      const tone = saveStatusTones[label];
      if (tone === 'error') return { label, tone };

      const status = runtime.status();
      if (status?.phase === 'checking' && status.writable && !runtime.reviewRequired()) return { label: syncLabels.syncing, message: status.message };
      if (status && (!status.ready || !status.writable || syncWarnings[status.phase])) {
        return {
          label: syncWarnings[status.phase] ?? (status.ready ? pausedSyncLabel : 'Sync needs attention'),
          message: status.ready && !status.writable ? 'Cloud writes are disabled for this account.' : status.message,
          tone: syncErrorPhases.has(status.phase) ? 'error' : 'warning',
        };
      }
      if (label === 'Saving…') return { label };
      if (runtime.reviewRequired()) return { label: 'Review Drive changes', tone: 'warning' };
      if (status?.busy || runtime.hasNewerSnapshot()) return { label: syncLabels.syncing };
      if (label === 'Draft saved locally') return { label, tone };
      if (status?.pending) return { label: 'Saved locally' };
      if (status?.phase === 'synced') return { label: syncLabels.synced, tone: 'success' };
      return label ? { label, tone } : undefined;
    }

    const status = this.driveStatus();
    if (!status) return undefined;
    if (status.phase === 'checking') return { label: syncLabels.syncing, message: status.message };
    const warning = syncWarnings[status.phase];
    if (warning) {
      return {
        label: warning,
        message: status.message,
        tone: syncErrorPhases.has(status.phase) ? 'error' : 'warning',
        opensSettings: true,
      };
    }
    if (status.phase === 'saved-local') return { label: 'Saved locally', message: status.message };
    if (status.phase === 'waiting' || (status.phase === 'synced' && status.busy)) {
      return { label: syncLabels.syncing, message: status.message };
    }
    if (status.phase === 'synced') {
      return { label: syncLabels.synced, message: status.message, tone: 'success' };
    }
    return undefined;
  });

  editorStatus(localStatus: string): string {
    const cloud = this.indicator();
    const web = webRuntime();
    if (web) {
      const save = web.saveStatus();
      if (cloud?.tone === 'warning' || cloud?.tone === 'error') {
        return cloud.label === save || save === 'Saved' ? cloud.label : [save, cloud.label].filter(Boolean).join(' · ');
      }
      if (save === 'Draft saved locally' && web.status()?.phase === 'checking' && cloud?.label === syncLabels.syncing) return save + ' · ' + cloud.label;
      if (save && save !== 'Saved locally') return save;
      return cloud?.label ?? save;
    }

    const drive = this.driveStatus();
    const syncEnabled = !!drive && drive.phase !== 'disconnected' &&
      (drive.phase !== 'connecting' || !!drive.email);
    const local = localStatus === 'Saved' && syncEnabled ? 'Saved locally' : localStatus;
    return [local, cloud?.label === local ? undefined : cloud?.label].filter(Boolean).join(' · ');
  }
}
