import { WebRuntime } from './web-runtime';

describe('Web Drive restore', () => {
  const accountId = 'restore-test-account';
  const draftKey = '2026-12';
  const storageKey = 'easy-sankey:draft:' + accountId + ':' + draftKey;
  const conflict = {
    snapshot: '5', phase: 'conflict', ready: true, writable: true, pending: true,
    busy: false, conflictSnapshot: 'drive-copy', message: 'Review both backups.',
  };
  let runtime: WebRuntime;
  let fetchSpy: jasmine.Spy<typeof fetch>;

  beforeEach(async () => {
    localStorage.removeItem(storageKey);
    fetchSpy = spyOn(window, 'fetch').and.callFake(async input => {
      if (input === '/api/session') return Response.json({ accountId, email: 'test@example.com', binding: 'binding' });
      return Response.json(conflict);
    });
    spyOn(window, 'confirm').and.returnValue(true);
    runtime = new WebRuntime();
    await runtime.connect();
    runtime.storeDraft(draftKey, ['original draft']);
  });

  afterEach(() => localStorage.removeItem(storageKey));

  it('removes a reverted editor draft from memory and browser storage', () => {
    runtime.revertDraft(draftKey);
    expect(runtime.draft(draftKey)).toBeUndefined();
    expect(localStorage.getItem(storageKey)).toBeNull();
    expect(runtime.saveStatus()).toBe('');
  });

  it('keeps the draft when the recovery file could not be saved', async () => {
    fetchSpy.and.resolveTo(Response.json({ ...conflict, phase: 'error', message: 'Could not save a recovery backup.' }));
    await runtime.syncNow('download');
    expect(runtime.draft(draftKey)).toEqual(['original draft']);
    expect(localStorage.getItem(storageKey)).toContain('original draft');
    expect(runtime.notice()).toContain('Could not save a recovery backup.');
  });

  it('keeps a draft changed while a confirmed restore was in progress', async () => {
    const restored = { ...conflict, snapshot: '6', phase: 'synced', pending: false, recovery: 'saved-backup' };
    fetchSpy.and.callFake(async input => {
      if (input === '/api/sync') runtime.storeDraft(draftKey, ['later draft']);
      return Response.json(restored);
    });
    await runtime.syncNow('download');
    expect(runtime.draft(draftKey)).toEqual(['later draft']);
    expect(localStorage.getItem(storageKey)).toContain('later draft');
  });
});
