import type { DriveComparison } from '../../../features/drive-sync/status';
import { computed, signal } from '@angular/core';
import { databaseChannelPrefix, isOperation, operations, type DatabaseApi, type OperationTree } from '../../../features/database/operations';

interface WorkspaceStatus {
  snapshot: string | null;
  ready: boolean;
  phase: string;
  message: string;
  writable: boolean;
  recoveryAvailable: boolean;
  pending: boolean;
  busy: boolean;
  conflictSnapshot?: string;
  recovery?: string;
}

interface RecoveryBackup {
  id: string;
  createdAt: string;
}

interface Reply<T> {
  snapshot: string;
  value: T;
}

export class WebError extends Error {
  constructor(message: string, readonly status: number, readonly phase?: string) {
    super(message);
  }
}

export const webRuntime = signal<WebRuntime | undefined>(undefined);

export class WebRuntime {
  private readonly snapshot = signal<string | null>(null);
  private readonly tab = crypto.randomUUID();
  private draftPrefix = '';
  private readonly drafts = signal(new Map<string, { snapshot: string | null; entries: unknown[] }>());
  private readonly writeStatus = signal('');
  readonly saveStatus = computed(() => this.writeStatus() || (this.drafts().size ? 'Draft saved locally' : ''));
  private binding = '';
  private signOutChannel?: BroadcastChannel;
  private signingOut = false;
  private active?: AbortController;
  private requestQueue: Promise<unknown> = Promise.resolve();
  private refresh?: () => Promise<boolean>;
  private writes = 0;
  private writeQueue: Promise<unknown> = Promise.resolve();
  private paused = false;
  private refreshSnapshot?: string;
  readonly reviewRequired = signal(false);
  readonly status = signal<WorkspaceStatus | undefined>(undefined);
  readonly hasNewerSnapshot = computed(() => Number(this.status()?.snapshot) > Number(this.snapshot()));
  readonly notice = signal('');
  readonly recoveryBackups = signal<RecoveryBackup[]>([]);
  readonly email = signal('');

  readonly database: DatabaseApi = this.bind(operations) as DatabaseApi;

  private bind(tree: OperationTree): object {
    return Object.fromEntries(Object.entries(tree).flatMap(([key, child]) => {
      if (!isOperation(child)) return [[key, this.bind(child)]];
      if (!child.web) return [];
      const name = child.channel.slice(databaseChannelPrefix.length);
      return [[key, (input: unknown) => this.command(name, child.web === 'write', input)]];
    }));
  }

  private async request<T>(path: string, payload?: object, keepalive = false): Promise<T> {
    const response = await fetch('/api/' + path, {
      method: payload === undefined ? 'GET' : 'POST',
      cache: 'no-store',
      headers: { 'X-Easy-Sankey-Session': this.binding, 'Content-Type': 'application/json' },
      body: payload === undefined ? undefined : JSON.stringify(payload),
      keepalive,
    });
    if (response.status === 204) return undefined as T;
    const body = await response.json().catch(() => undefined);
    if (!response.ok) {
      if (response.status === 401 && body?.phase === 'session' && this.active) this.endSession();
      throw new WebError(body?.message ?? 'Easy Sankey could not complete this request.', response.status, body?.phase);
    }
    return body as T;
  }

  async connect() {
    const session = await this.request<{ binding: string; email: string; accountId: string }>('session');
    this.binding = session.binding;
    this.email.set(session.email);
    this.draftPrefix = 'easy-sankey:draft:' + session.accountId + ':';
    try {
      const drafts = new Map(this.drafts());
      for (let index = 0; index < localStorage.length; index++) {
        const key = localStorage.key(index);
        if (!key?.startsWith(this.draftPrefix)) continue;
        const draft = JSON.parse(localStorage.getItem(key) ?? 'null');
        if (Array.isArray(draft?.entries)) drafts.set(key.slice(this.draftPrefix.length), draft);
      }
      this.drafts.set(drafts);
    } catch { /* The editor remains usable when browser storage is unavailable. */ }
    const status = await this.activity('open');
    if (!status.ready) throw new WebError(status.message, 0, status.phase);
    this.snapshot.set(status.snapshot);
    if (!status.writable) this.notice.set('Cloud writes are disabled for this account.');
    return this.database;
  }

  draft<T>(key: string): T[] | undefined {
    return this.drafts().get(key)?.entries as T[] | undefined;
  }

  storeDraft(key: string, entries: unknown[], snapshot = this.drafts().get(key)?.snapshot ?? this.snapshot()) {
    if (this.signingOut || this.active?.signal.aborted) return;
    const draft = { snapshot, entries };
    try {
      localStorage.setItem(this.draftPrefix + key, JSON.stringify(draft));
      this.drafts.update(current => new Map(current).set(key, draft));
      if (!this.writes) this.writeStatus.set('');
    } catch {
      this.writeStatus.set('Draft could not be saved locally');
    }
  }

  assertDraftCurrent(key: string) {
    const draft = this.drafts().get(key);
    if (!draft || draft.snapshot === this.snapshot()) return;
    this.reviewRequired.set(true);
    this.writeStatus.set('Review Drive changes');
    this.notice.set('A newer copy is available in Google Drive.');
    throw new Error('Review the latest Drive changes before saving.');
  }

  finishDraft(key: string, entries: unknown[], draftAtStart: unknown[] | undefined) {
    if (JSON.stringify(draftAtStart) !== JSON.stringify(entries)) return;
    const draft = this.drafts().get(key);
    if (!draft) return;
    if (JSON.stringify(draft.entries) !== JSON.stringify(entries)) {
      this.storeDraft(key, draft.entries, this.snapshot());
      return;
    }
    this.removeDraft(key);
    if (!this.drafts().has(key)) this.writeStatus.set(this.drafts().size ? '' : 'Saved locally');
  }

  revertDraft(key: string) {
    const draft = this.drafts().get(key);
    if (!draft) return;
    try {
      if (localStorage.getItem(this.draftPrefix + key) === JSON.stringify(draft)) {
        this.removeDraft(key);
      } else {
        const next = new Map(this.drafts());
        next.delete(key);
        this.drafts.set(next);
      }
    } catch { this.writeStatus.set('Could not clear local draft'); }
  }

  private removeDraft(key: string) {
    try { localStorage.removeItem(this.draftPrefix + key); }
    catch { this.writeStatus.set('Could not clear local draft'); return; }
    this.drafts.update(current => {
      const next = new Map(current);
      next.delete(key);
      return next;
    });
  }

  private command(name: string, write: boolean, input: unknown) {
    if (!write) {
      return this.request<Reply<unknown>>('operation/' + name, { input, expected: this.refreshSnapshot }).then(result => result.value);
    }
    const result = this.writeQueue.then(() => this.save(name, input));
    this.writeQueue = result.catch(() => {});
    return result;
  }

  private async save(name: string, input: unknown) {
    if (this.signingOut || this.active?.signal.aborted) throw new Error('You are signing out.');
    if (this.paused) throw new Error('Review the latest Drive changes before saving.');
    ++this.writes;
    this.writeStatus.set('Saving…');
    const payload = { input, expected: this.snapshot(), writeId: crypto.randomUUID() };
    try {
      let result: Reply<unknown>;
      try {
        result = await this.request<Reply<unknown>>('operation/' + name, payload);
      } catch (error) {
        // A dropped HTTP response can be replayed with the original write ID.
        if (error instanceof WebError) throw error;
        result = await this.request<Reply<unknown>>('operation/' + name, payload);
      }
      if (this.snapshot() !== result.snapshot) {
        this.status.update(status => status && { ...status, pending: true });
      }
      this.snapshot.set(result.snapshot);
      this.writeStatus.set(this.drafts().size ? '' : 'Saved locally');
      return result.value;
    } catch (error) {
      if (error instanceof WebError && error.status === 409) {
        this.paused = true;
        this.writeStatus.set('Review Drive changes');
        this.reviewRequired.set(true);
        this.notice.set('The saved copy changed. Your draft is still open.');
        void this.check('focus');
      } else {
        this.writeStatus.set(this.drafts().size ? 'Save failed · Draft saved locally' : 'Save failed');
        this.notice.set((error as Error).message);
      }
      throw error;
    } finally { --this.writes; }
  }

  private async activity(mode: 'open' | 'focus' | 'heartbeat' | 'hidden') {
    if (mode === 'focus') {
      this.status.update(status => status?.phase === 'synced'
        ? { ...status, phase: 'checking', message: 'Checking Google Drive.' }
        : status);
    }
    const status = await this.request<WorkspaceStatus>('activity', { tab: this.tab, mode }, mode === 'hidden');
    if (Number(status.snapshot) >= Number(this.snapshot())) this.status.set(status);
    return status;
  }

  private check(mode: 'focus' | 'heartbeat' | 'hidden') {
    const result = this.requestQueue.then(async () => {
      if (this.active?.signal.aborted) return;
      const status = await this.activity(mode);
      if (mode === 'hidden') return;
      if (!status.ready) {
        this.notice.set(status.message);
        return;
      }
      this.showSyncNotice(status);
      if (this.writes || !this.refresh || Number(status.snapshot) < Number(this.snapshot())) return;
      if (status.snapshot === this.snapshot()) {
        if (this.paused && !this.reviewRequired()) this.paused = false;
        return;
      }
      this.paused = true;
      this.refreshSnapshot = status.snapshot ?? undefined;
      try {
        if (await this.refresh()) {
          this.snapshot.set(status.snapshot);
          this.paused = false;
          this.reviewRequired.set(false);
          this.showSyncNotice(status);
        } else {
          this.reviewRequired.set(true);
          this.notice.set('A newer copy is available in Google Drive.');
        }
      } finally { this.refreshSnapshot = undefined; }
    });
    this.requestQueue = result.catch(error => {
      if (mode === 'hidden' || this.active?.signal.aborted) return;
      const message = error.message + ' The displayed copy may be stale.';
      this.status.update(status => status && { ...status, phase: 'error', message });
      this.notice.set(message);
    });
    return this.requestQueue;
  }

  start() {
    const controller = new AbortController();
    this.active = controller;
    this.signOutChannel = new BroadcastChannel('easy-sankey:signout');
    this.signOutChannel.onmessage = ({ data }) => {
      if (data === this.binding) {
        this.signingOut = true;
        try { this.clearDrafts(); } finally { this.endSession(false); }
      }
    };
    controller.signal.addEventListener('abort', () => this.signOutChannel?.close(), { once: true });
    const options = { signal: controller.signal };
    const mode = () => document.hidden ? 'hidden' : 'focus';
    const focus = () => void this.check(mode());
    window.addEventListener('focus', focus, options);
    document.addEventListener('visibilitychange', focus, options);
    window.addEventListener('pagehide', () => {
      document.body.style.visibility = 'hidden';
      void this.activity('hidden').catch(() => {});
    }, options);
    window.addEventListener('pageshow', event => {
      if (event.persisted) {
        void this.check(mode()).then(() => {
          if (!controller.signal.aborted) document.body.style.visibility = '';
        });
      }
    }, options);
    const interval = setInterval(() => { if (!document.hidden) void this.check('heartbeat'); }, 5000);
    controller.signal.addEventListener('abort', () => clearInterval(interval), { once: true });
    if (document.hidden) focus();
  }

  discardDraft() {
    if (!confirm('Discard locally saved drafts for this account and load the latest Drive copy?')) return;
    for (const key of this.drafts().keys()) this.removeDraft(key);
    location.reload();
  }

  onRefresh(callback: () => Promise<boolean>) {
    this.refresh = callback;
    return () => { this.refresh = undefined; };
  }

  forecast(payload: { data: number[]; monthsToPredict: number }) {
    return this.request<{ forecast: number[][] }>('forecast', payload);
  }

  private showSyncNotice(status: WorkspaceStatus) {
    if (!status.writable) this.notice.set('Cloud writes are disabled for this account.');
    else if (!['checking', 'waiting', 'saved-local', 'synced'].includes(status.phase)) this.notice.set(status.message);
    else if (!this.reviewRequired()) this.notice.set('');
  }

  compareDrive(snapshot: string, expected: string) {
    return this.request<DriveComparison>('sync/compare', { snapshot, expected });
  }

  async syncNow(mode: 'retry' | 'recreate' | 'download' | 'keep' = 'retry', review?: { snapshot: string; expected: string }) {
    const status = this.status();
    const snapshot = status?.conflictSnapshot;
    const expected = review?.expected ?? this.snapshot();
    if (review && (review.snapshot !== snapshot || review.expected !== status?.snapshot)) {
      this.notice.set('The copies changed. Review them before choosing again.');
      return false;
    }
    const reviewedDrafts = new Map(this.drafts());
    if (mode === 'download' && (!snapshot ||
        !review && !confirm('Load the Drive backup and discard the browser drafts currently loaded for this account? A recovery backup of committed changes will be saved in Settings.'))) return;
    if (mode === 'keep' && (!snapshot ||
        !review && !confirm('Replace the Google Drive backup with the saved workspace copy? Other devices will receive this copy.'))) return;
    try {
      const status = await this.request<WorkspaceStatus>('sync', { mode, snapshot, expected });
      if (Number(status.snapshot) >= Number(this.snapshot())) this.status.set(status);
      this.showSyncNotice(status);
      if (mode === 'download' && status.recovery) {
        for (const [key, draft] of reviewedDrafts) {
          if (this.drafts().get(key) === draft &&
              localStorage.getItem(this.draftPrefix + key) === JSON.stringify(draft)) this.removeDraft(key);
        }
        if (!this.hasDrafts()) location.reload();
        else await this.check('heartbeat');
      }
      return mode === 'download' ? !!status.recovery : status.phase === 'synced';
    } catch (error) {
      this.notice.set((error as Error).message);
      return false;
    }
  }

  async loadRecoveryBackups() {
    this.recoveryBackups.set(await this.request<RecoveryBackup[]>('recovery', {}));
  }

  async downloadRecovery(id: string) {
    const { text } = await this.request<{ text: string }>('recovery', { id });
    this.downloadBackup(text, `easy-sankey-recovery-${id}.json`);
  }

  async exportBackup() {
    try {
      this.downloadBackup(await this.database.state.exportBackup(), 'easy-sankey-backup.json');
    } catch (error) {
      this.notice.set((error as Error).message);
    }
  }

  private downloadBackup(text: string, name: string) {
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  private storedDraftKeys() {
    return this.draftPrefix ? Object.keys(localStorage).filter(key => key.startsWith(this.draftPrefix)) : [];
  }

  hasDrafts() {
    try { return this.drafts().size > 0 || this.storedDraftKeys().length > 0; }
    catch { return this.drafts().size > 0; }
  }

  private clearDrafts() {
    for (const key of this.storedDraftKeys()) localStorage.removeItem(key);
    this.drafts.set(new Map());
  }

  async signOut(discardDrafts: boolean) {
    this.signingOut = true;
    try {
      await this.writeQueue;
      if (!discardDrafts && this.hasDrafts()) {
        throw new Error('There are unsaved editor drafts. Review them before signing out.');
      }
      this.clearDrafts();
      await this.request('signout', {});
      this.signOutChannel?.postMessage(this.binding);
      try { this.clearDrafts(); } finally { this.endSession(false); }
    } finally {
      this.signingOut = false;
    }
  }

  private endSession(expired = true) {
    this.active?.abort();
    document.body.replaceChildren();
    location.replace(expired ? '/?signin=expired' : '/');
  }
}
