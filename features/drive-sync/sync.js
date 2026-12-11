const { randomUUID } = require('node:crypto');
const { DriveError } = require('./google-drive-api');
const { digest } = require('../backup/format');
const { comparisonCopy, comparisonKeys, compareCopies } = require('./changes');

function snapshotTip(files) {
  const byId = new Map(files.map(file => [file.id, file]));
  if (byId.size !== files.length || files.some(file => !file.id || !file.fileId || file.version !== '1' ||
      (file.parent && !byId.has(file.parent)))) return undefined;
  if (!files.length) return null;
  const parents = new Set(files.map(file => file.parent));
  const tips = files.filter(file => !parents.has(file.id));
  if (tips.length !== 1) return undefined;
  const visited = new Set();
  for (let file = tips[0]; file; file = byId.get(file.parent)) {
    if (visited.has(file.id)) return undefined;
    visited.add(file.id);
  }
  return visited.size === files.length ? tips[0] : undefined;
}

async function readDriveTip(drive, credential, fileId, knownSnapshot, verifyKnown = false, previousSnapshot) {
  const files = await drive.list(credential);
  const knownId = fileId;
  const listed = files.find(file => file.fileId === knownId);
  // Listing can still report the old snapshot right after an in-place update.
  if (knownId && (verifyKnown || !listed || listed.id === previousSnapshot || (listed.version === '2' && listed.id === knownSnapshot))) {
    const known = await drive.find(credential, knownId);
    if (known && listed) files[files.indexOf(listed)] = known;
    else if (known) files.push(known);
    else if (listed) files.splice(files.indexOf(listed), 1);
  }
  // Adopt the existing legacy tip in place on the next push. The oldest
  // rolling file is canonical if two clean installs create one concurrently.
  const rolling = files.filter(file => file.version === '2');
  const tip = rolling.length
    ? rolling.sort((a, b) => (a.createdTime ?? '').localeCompare(b.createdTime ?? '') ||
        a.fileId.localeCompare(b.fileId))[0]
    : snapshotTip(files);
  return { files, tip };
}

async function pushSnapshot(drive, credential, snapshot, replace) {
  try {
    await drive.upload(credential, snapshot, replace);
  } catch (error) {
    if (error.status !== 409 || error.kind === 'conflict') throw error;
    throw new DriveError('Checking whether Google Drive already saved the backup.', 'retry');
  }
}

function createDriveSync({ database, drive, confirmAccount, saveRecovery, exportRemote, restored, needsAttention, preparePull = async () => true,
  debounce = 3000, retryBase = 5000, pollInterval = 15000,
  active = () => true, serialize = action => action(), allowPush = () => true,
  preserveDevicePreferences = true, creationIdentity = () => undefined, resolveTip }) {
  const stop = new AbortController();
  let credential;
  let operation;
  let timer;
  let focusTimer;
  let failures = 0;
  let settlingUntil = 0;
  let lastTransfer;
  let localRevision;
  let pendingRefresh;
  let reviewedBackup;
  let lastOutcome = 'disconnected';
  let status = { phase: 'disconnected', message: 'Google Drive is disconnected.', snapshots: [] };

  function set(phase, message, snapshots = []) {
    // Keep the unresolved decision available while the next check runs.
    if (phase === 'checking' && status.phase === 'conflict') return status;
    const previous = lastOutcome;
    if (!['checking', 'waiting', 'saved-local'].includes(phase)) lastOutcome = phase;
    status = { phase, message, snapshots, email: credential?.email, revision: localRevision };
    if (previous !== phase && (['conflict', 'missing', 'invalid', 'setup'].includes(phase) ||
        (phase === 'auth' && credential))) {
      needsAttention?.(phase);
    }
    return status;
  }

  const credentialsReady = (async () => {
    try {
      credential = await drive.credentials.read();
      if (credential) set('waiting', 'Waiting to check Google Drive.');
    } catch (error) {
      set('auth', error.message);
    }
  })();

  function schedule(delay, earlier = false) {
    if (!credential || stop.signal.aborted || !active()) return;
    if (earlier && timer) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      if (operation) schedule(250, true);
      else run(() => sync());
    }, delay);
    timer.unref?.();
  }

  function run(action, queue = false) {
    if (stop.signal.aborted) return Promise.resolve(status);
    if (operation) return queue ? operation.then(() => run(action, true)) : operation;
    operation = (async () => {
      try {
        await credentialsReady;
        if (stop.signal.aborted) return status;
        await serialize(action);
        failures = 0;
      } catch (error) {
        if (stop.signal.aborted) return status;
        if (error instanceof DriveError) {
          const message = status.phase === 'checking' && ['retry', 'drive', 'auth', 'config'].includes(error.kind)
            ? error.message + ' The displayed copy may be stale.'
            : error.message;
          set(error.kind, message, status.snapshots);
          if (error.kind === 'retry') schedule(Math.min(60000, retryBase * 2 ** failures++));
        } else if (error.message?.startsWith('CONFLICT:')) {
          set('waiting', 'Local data changed during sync. Checking again.');
          schedule(debounce, true);
        } else {
          set('error', 'Sync could not finish. The displayed copy may be stale. Check local storage and try Sync now.', status.snapshots);
        }
      }
      return status;
    })().finally(() => { operation = undefined; });
    return operation;
  }

  function view(files) {
    return files.map(({ id, name, createdTime }) => ({ id, name, createdTime }));
  }

  function conflict(files, message = 'Local and Drive data both changed. Export either copy for recovery.') {
    set('conflict', message, view(files));
  }

  async function readBackup(file) {
    const accountId = credential.accountId;
    const text = await drive.download(credential, file.fileId);
    // Another device may replace this file while its JSON is being downloaded.
    if ((await drive.find(credential, file.fileId))?.id !== file.id) {
      throw new DriveError('Drive changed during download. Checking again.', 'retry');
    }
    reviewedBackup = { accountId, id: file.id, fileId: file.fileId, parent: file.parent, text };
    return text;
  }

  async function refreshRestored() {
    if (!pendingRefresh) return;
    if (await restored(pendingRefresh) === false) {
      throw new DriveError('Drive changes were saved locally. Refreshing the displayed copy will retry.', 'retry');
    }
    pendingRefresh = undefined;
  }

  async function apply(file, text, local, protectLocal, matching = false) {
    const baseline = { accountId: local.sync.accountId, id: file.id, fileId: file.fileId };
    let recovery;
    try {
      baseline.comparisonKeys = comparisonKeys(comparisonCopy(text));
      const payload = JSON.parse(text);
      if ((preserveDevicePreferences || matching) && payload?.app === 'easy-sankey' && payload.type === 'full' &&
          [1, 2].includes(payload.version) && digest(payload.data) === local.hash) {
        await database.update(local.revision, () => ({ ...baseline, hash: local.hash }));
      } else {
        if (!await preparePull()) {
          set('waiting', 'Finish editing to receive the latest Drive changes.');
          return;
        }
        if (protectLocal) {
          try { recovery = await saveRecovery(local.text); }
          catch { throw new DriveError('Could not save a recovery backup. Your local data was kept. Check local storage and try again.', 'error'); }
          if ((await drive.find(credential, file.fileId))?.id !== file.id) {
            throw new DriveError('Drive changed during restore preparation. Review the latest copy.', 'retry');
          }
        }
        await database.restore(text, local.revision, baseline, { preserveDevicePreferences });
        lastTransfer = { direction: 'download', at: new Date().toISOString() };
        pendingRefresh = file;
      }
    } catch (error) {
      if (error instanceof DriveError || error.message?.startsWith('CONFLICT:')) throw error;
      set('invalid', 'The Drive backup could not be applied. Your local data was kept.', view([file]));
      return;
    }
    await refreshRestored();
    const current = await database.capture();
    if (current.hash === current.sync?.hash && !current.sync?.pending && !current.sync?.blocked) settled();
    else {
      set('waiting', 'Local changes are waiting to sync to Google Drive.');
      schedule(debounce, true);
    }
    return recovery;
  }

  async function sync({ downloadId, expectedRevision, keepId, recreate = false, manual = false, rejected, onRestore } = {}) {
    if (!credential || stop.signal.aborted) return;
    await refreshRestored();
    const local = await database.capture();
    if (local.recoveryRequired) {
      set('error', 'Local database recovery is required before syncing.');
      return;
    }
    if (!local.initialized) return;
    localRevision = local.revision;
    const syncState = local.sync;
    if (syncState?.accountId !== credential.accountId) {
      set('auth', 'Reconnect Google Drive to confirm this installation’s account.');
      return;
    }
    if (syncState.ignored && !manual) {
      set('ignored', 'Sync is paused on this device.');
      return;
    }
    if (syncState.ignored) await database.update(undefined, current => ({ ...current, ignored: false }));
    set('checking', 'Checking Google Drive. The displayed copy may change.', status.snapshots);
    const { files, tip } = resolveTip
      ? await resolveTip(syncState)
      : await readDriveTip(drive, credential, syncState.pending?.fileId ?? syncState.fileId, syncState.id, !!rejected, syncState.pushedFrom);
    if (tip === undefined) {
      conflict(files, 'Drive contains separate legacy snapshots. Export them for recovery.');
      return;
    }
    if (recreate && (tip || !syncState.id)) {
      await sync({ manual: true });
      return;
    }
    if ((downloadId || keepId) && (downloadId ?? keepId) !== tip?.id) {
      if (tip) conflict([tip], 'The Drive backup changed. Review the latest copy before choosing.');
      else {
        set('waiting', 'The Drive backup changed. Review the latest copy before choosing.');
        schedule(0, true);
      }
      return;
    }
    const snapshots = view(tip ? [tip] : []);
    if ((downloadId || keepId) && expectedRevision !== undefined && expectedRevision !== local.revision) {
      conflict(files, 'Local data changed. Review it before choosing which copy to keep.');
      return;
    }

    let { pending } = syncState;
    if (pending && tip?.id === pending.id) {
      await complete(pending, tip);
      set('waiting', 'Checking for further changes.');
      schedule(Math.max(0, settlingUntil - Date.now()), true);
      return;
    }
    const legacyConflict = syncState.blocked === 'writer-conflict';
    const retire = rejected && pending?.id === rejected.id;
    const rejectedParent = retire ? { id: rejected.parent, fileId: rejected.fileId } : syncState.rejectedParent;
    if (legacyConflict || retire) {
      await database.update(local.revision, current => ({
        ...current,
        blocked: legacyConflict ? null : current.blocked,
        pending: retire && current.pending?.id === rejected.id ? null : current.pending,
        rejectedParent,
      }));
      if (retire) pending = null;
    }
    const writerPending = pending &&
      (pending.route === 'writer' || (!pending.route && drive.uploadRoute?.() === 'writer'));
    if (!rejected && writerPending && (!syncState.blocked || legacyConflict || downloadId || keepId || recreate)) {
      // Only the writer can resolve a submitted request. Keep its original parent and identity.
      if (!allowPush()) {
        set('paused', 'Cloud writes are disabled for this account.');
        return;
      }
      if (!pending.route) pending = await setUploadRoute(pending, 'writer', legacyConflict ? null : syncState.blocked);
      await uploadPending(pending, false);
      return;
    }
    if (downloadId && tip) {
      onRestore(await apply(tip, await readBackup(tip), local, true));
      return;
    }
    if (!keepId && !recreate && syncState.blocked && !legacyConflict) {
      set(tip ? 'setup' : 'paused', tip
        ? 'A Drive backup is available. Choose which copy to keep.'
        : 'Sync paused after a local reset or import. Drive has no backup to restore.', snapshots);
      return;
    }

    // A successful upload can be followed by stale metadata from the same
    // rolling file. Its prior snapshot cannot represent an independent edit.
    if (!keepId && !downloadId && syncState.pushedFrom && tip?.id === syncState.pushedFrom &&
        tip.fileId === syncState.fileId) {
      throw new DriveError('Waiting for Drive to show the confirmed upload.', 'retry');
    }
    const dirty = local.hash !== syncState.hash;
    if (tip && tip.id !== (syncState.id ?? pending?.parent) && !keepId) {
      const text = await readBackup(tip);
      let same = false;
      try { same = digest(JSON.parse(text).data) === local.hash; } catch { /* Validated when applying. */ }
      if (!same && !syncState.id && !pending && local.hasUserData) {
        set('setup', 'This device and Drive each have data. Choose which copy to keep.', snapshots);
        return;
      }
      const concurrentPush = syncState.pushedFrom != null && tip.parent === syncState.pushedFrom;
      if (!same && (syncState.id || pending) && (dirty || pending || concurrentPush ||
          files.some(file => file.version === '2' && file.fileId === syncState.fileId && file.fileId !== tip.fileId))) {
        conflict([tip], 'Local and Drive data both changed. Choose which copy to keep.');
      } else {
        await apply(tip, text, local, false, !!rejected && same);
      }
      return;
    }
    if (!tip && syncState.id && !recreate && !pending?.recreate) {
      set('missing', 'The last synced backup is missing on Drive. Sync is paused.');
      return;
    }
    if (!dirty && !pending && !keepId && tip) {
      if (!syncState.comparisonKeys || Object.values(syncState.comparisonKeys).some(rows => typeof rows[0] === 'string')) {
        const keys = comparisonKeys(comparisonCopy(local.text));
        await database.update(local.revision, current => ({ ...current, comparisonKeys: keys }));
      } else {
        await database.update(local.revision, current => current);
      }
      settled();
      return;
    }
    const stillRejectedParent = rejectedParent && (tip?.id ?? null) === rejectedParent.id &&
      (!tip || tip.fileId === rejectedParent.fileId);
    if (rejected || (stillRejectedParent && !keepId && !recreate)) {
      conflict(tip ? [tip] : [], 'Drive rejected this upload. Review the current copy before syncing again.');
      return;
    }
    if (!allowPush()) {
      set('paused', 'Cloud writes are disabled for this account.');
      return;
    }
    if (!manual && !pending && Date.now() < settlingUntil) {
      schedule(settlingUntil - Date.now());
      return;
    }

    if ((keepId || recreate) && !await preparePull()) {
      set(recreate ? 'missing' : 'conflict', 'Finish editing before uploading the local copy.', snapshots);
      return;
    }
    const creation = tip ? undefined : creationIdentity();
    const reuse = !keepId && (!recreate || pending?.recreate) && pending && (!tip || pending.fileId === tip.fileId);
    const upload = reuse ? pending : {
      id: creation?.id ?? randomUUID(), fileId: tip?.fileId ?? creation?.fileId ?? await drive.reserveId(credential),
      parent: tip?.id ?? null, text: local.text, hash: local.hash, recreate, route: drive.uploadRoute?.(),
    };
    await database.update(local.revision, current => ({ ...current, pending: upload, blocked: null, rejectedParent: undefined }));
    await uploadPending(upload, !reuse);
  }

  function settled() {
    const message = lastTransfer?.directFallback
      ? 'Up to date. The last upload went directly to Drive because the writer was unreachable.'
      : 'Up to date.';
    set('synced', message);
  }

  async function setUploadRoute(upload, route, expectedBlock = null) {
    const next = { ...upload, route };
    const current = await database.update(undefined, state =>
      state?.pending?.id === upload.id && (state.blocked ?? null) === (expectedBlock ?? null) ? { ...state, pending: next } : state);
    if (current?.pending !== next) throw new Error('CONFLICT: Local sync settings changed.');
    return next;
  }

  async function uploadPending(upload, fresh) {
    set('waiting', upload.route === 'fallback' ? 'Uploading directly to Google Drive.' : 'Uploading to Google Drive.');
    try {
      if (upload.route === 'fallback' || upload.route === 'direct') {
        await uploadDirect(upload);
      } else {
        const writerReady = upload.route === 'writer-ready';
        if (writerReady) upload = await setUploadRoute(upload, 'writer');
        try {
          await pushSnapshot(drive, credential, upload, upload.parent !== null);
        } catch (error) {
          if (error.kind !== 'writer-unreachable' || (!fresh && !writerReady)) throw error;
          upload = await setUploadRoute(upload, 'writer-ready');
          upload = await uploadDirect(upload);
        }
      }
    } catch (error) {
      if (error.kind === 'writer-unreachable') {
        throw new DriveError('The writer is unreachable. The previous upload is still unconfirmed and will retry through the writer.', 'retry');
      }
      if (error.kind !== 'conflict') throw error;
      await sync({ rejected: upload });
      return;
    }
    await complete(upload, upload);
    set('waiting', 'Checking for further changes.');
    schedule(Math.max(0, settlingUntil - Date.now()), true);
  }

  async function uploadDirect(upload) {
    const { tip } = await readDriveTip(drive, credential, upload.fileId, upload.parent, true);
    if (tip?.id === upload.id && tip.fileId === upload.fileId) return upload;
    if (tip === undefined || (tip?.id ?? null) !== upload.parent || (tip && tip.fileId !== upload.fileId)) {
      throw new DriveError('Drive changed before the direct upload.', 'conflict', 409);
    }
    if (upload.route === 'writer-ready') {
      upload = await setUploadRoute(upload, 'fallback');
      set('waiting', 'Writer unreachable. Uploading directly to Google Drive.');
    }
    await pushSnapshot({ upload: drive.uploadDirect }, credential, upload, upload.parent !== null);
    return upload;
  }

  async function complete(pending, file) {
    const keys = comparisonKeys(comparisonCopy(pending.text));
    await database.update(undefined, current => {
      if (current?.pending?.id !== pending.id) return current;
      return { ...current, id: file.id, fileId: file.fileId, hash: pending.hash, pushedFrom: pending.parent, pending: null,
        comparisonKeys: keys, parentComparisonKeys: pending.parent === current.id ? current.comparisonKeys : undefined };
    });
    lastTransfer = { direction: 'upload', at: new Date().toISOString(), directFallback: pending.route === 'fallback' };
  }

  function canCheck() {
    return active() && credential && !stop.signal.aborted && !['auth', 'ignored'].includes(status.phase);
  }

  const polling = setInterval(() => {
    if (canCheck() && !operation && !timer) run(() => sync());
  }, pollInterval);
  polling.unref?.();

  return {
    status: () => ({ ...status, busy: !!operation, lastTransfer }),
    changed() {
      if (!credential || ['auth', 'config', 'conflict', 'ignored', 'missing', 'paused', 'setup', 'invalid'].includes(status.phase)) return;
      if (status.phase === 'synced' || (status.phase === 'waiting' && !operation)) {
        set('saved-local', 'Local changes are waiting to sync to Google Drive.');
      }
      settlingUntil = Date.now() + debounce;
      schedule(debounce);
    },
    async check() {
      await credentialsReady;
      if (canCheck()) schedule(0);
    },
    async checkOnOpen() {
      await credentialsReady;
      if (canCheck()) {
        if (operation) return operation;
        set('checking', 'Checking Google Drive. The displayed copy may change.', status.snapshots);
        clearTimeout(timer);
        timer = undefined;
        return run(() => sync());
      }
    },
    focused() {
      if (!canCheck()) return;
      const check = this.checkOnOpen();
      // A quick switch can arrive before another device's debounced upload.
      clearTimeout(focusTimer);
      focusTimer = setTimeout(() => {
        if (canCheck()) schedule(0, true);
      }, debounce + 1000);
      focusTimer.unref?.();
      return check;
    },
    ignore: () => run(async () => {
      if (!credential) return;
      await database.update(undefined, current => ({ ...current, ignored: true }));
      clearTimeout(timer);
      clearTimeout(focusTimer);
      timer = undefined;
      set('ignored', 'Sync is paused on this device.');
    }, true),
    now: () => run(() => sync({ manual: true }), true),
    async download(id, expectedRevision) {
      let recovery;
      const result = await run(() => sync({ downloadId: id, expectedRevision, onRestore: copy => { recovery = copy; } }), true);
      return { ...result, recovery };
    },
    recreate: () => run(() => sync({ recreate: true, manual: true }), true),
    keepLocal: (id, expectedRevision) => run(() => sync({ keepId: id, expectedRevision, manual: true }), true),
    async compare(id, revision) {
      await credentialsReady;
      const available = () => credential && !stop.signal.aborted &&
        ['conflict', 'setup'].includes(status.phase) && status.snapshots.some(snapshot => snapshot.id === id);
      const changed = () => new DriveError('The copies changed. Review the latest conflict and try again.', 'conflict', 409);
      if (!available()) throw changed();
      const local = await database.capture();
      if (local.revision !== revision || local.sync?.accountId !== credential?.accountId) throw changed();
      const cached = reviewedBackup;
      let text;
      let parent;
      if (cached?.accountId === local.sync.accountId && cached.id === id) {
        // Preview the exact snapshot offered by the sync check. The resolution
        // still checks the current Drive snapshot before changing either copy.
        text = cached.text;
        parent = cached.parent;
      } else {
        const { tip } = resolveTip
          ? await resolveTip(local.sync)
          : await readDriveTip(drive, credential, local.sync.fileId, local.sync.id, true);
        if (tip?.id !== id) throw changed();
        text = await readBackup(tip);
        parent = tip.parent;
      }
      const remote = comparisonCopy(text);
      const current = await database.capture();
      if (!available() || current.revision !== revision ||
          current.sync?.accountId !== local.sync.accountId || current.sync?.id !== local.sync.id) throw changed();
      const copy = comparisonCopy(local.text);
      let baseline = local.sync.comparisonKeys;
      if (id === local.sync.id) {
        // This is the last acknowledged copy, even when its parent is pushedFrom.
        baseline = comparisonKeys(remote);
      } else if (local.sync.pushedFrom != null && parent === local.sync.pushedFrom) {
        // Different uploads started from the same previous snapshot.
        baseline = local.sync.parentComparisonKeys;
      } else if (!baseline && local.sync.hash) {
        if (digest(JSON.parse(text).data) === local.sync.hash) baseline = comparisonKeys(remote);
        else if (local.hash === local.sync.hash) baseline = comparisonKeys(copy);
      }
      return compareCopies(copy, remote, baseline);
    },
    export: id => run(async () => {
      if (!credential) return;
      const files = await drive.list(credential);
      const file = files.find(item => item.id === id);
      if (!file) throw new DriveError('That snapshot is unavailable. Check Google Drive again.', 'drive');
      await exportRemote(await readBackup(file), file.id);
    }, true),
    connect: () => run(async () => {
      set('connecting', 'Finish signing in in your browser.');
      const next = await drive.authorize(stop.signal);
      if (stop.signal.aborted) return;
      const local = await database.capture();
      if (!local.initialized || local.recoveryRequired) {
        set('error', 'Finish setting up or recovering the local database before connecting.');
        return;
      }
      if (local.sync && local.sync.accountId !== next.accountId && !await confirmAccount(next.email)) {
        set(credential ? 'waiting' : 'disconnected', 'Google account change canceled.');
        return;
      }
      if (stop.signal.aborted) return;
      if (local.sync?.accountId !== next.accountId) {
        await database.update(local.revision, () => ({ accountId: next.accountId, id: null, hash: null }));
      }
      await drive.credentials.save(next);
      drive.clearAccess();
      if (credential?.accountId !== next.accountId) lastTransfer = undefined;
      reviewedBackup = undefined;
      credential = next;
      await sync({ manual: true });
    }, true),
    disconnect: () => run(async () => {
      await drive.credentials.clear();
      drive.clearAccess();
      credential = undefined;
      reviewedBackup = undefined;
      lastTransfer = undefined;
      clearTimeout(timer);
      clearTimeout(focusTimer);
      timer = undefined;
      set('disconnected', 'Google Drive is disconnected.');
    }, true),
    async close() {
      stop.abort();
      clearInterval(polling);
      clearTimeout(timer);
      clearTimeout(focusTimer);
      await operation;
    },
  };
}

module.exports = { createDriveSync, snapshotTip, readDriveTip, pushSnapshot };
