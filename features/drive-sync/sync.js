const { randomUUID } = require('node:crypto');
const { parseBackup } = require('../backup/validation');
const { DriveError } = require('./google-drive-api');
const { digest } = require('../backup/format');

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

async function readDriveTip(drive, credential, fileId, knownSnapshot, verifyKnown = false) {
  const files = await drive.list(credential);
  const knownId = fileId;
  const listed = files.find(file => file.fileId === knownId);
  // Listing can still report the old snapshot right after an in-place update.
  if (knownId && (verifyKnown || !listed || (listed.version === '2' && listed.id === knownSnapshot))) {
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
  active = () => true, serialize = action => action(), allowPush = () => true, onlineOnly = false, cloudPreferences = onlineOnly, creationIdentity = () => undefined, resolveTip }) {
  const stop = new AbortController();
  let credential;
  let operation;
  let timer;
  let focusTimer;
  let failures = 0;
  let settlingUntil = 0;
  let lastTransfer;
  let status = { phase: 'disconnected', message: 'Google Drive is disconnected.', snapshots: [] };

  function set(phase, message, snapshots = []) {
    const previous = status.phase;
    status = { phase, message, snapshots, email: credential?.email };
    if (previous !== phase && (['conflict', 'missing', 'invalid', 'setup'].includes(phase) ||
        (phase === 'auth' && credential))) {
      needsAttention?.(phase);
    }
    return status;
  }

  try {
    credential = drive.credentials.read();
    if (credential) set('waiting', 'Waiting to check Google Drive.');
  } catch (error) {
    set('auth', error.message);
  }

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
        await serialize(action);
        failures = 0;
      } catch (error) {
        if (stop.signal.aborted) return status;
        if (error instanceof DriveError) {
          set(error.kind, error.message, status.snapshots);
          if (error.kind === 'retry') schedule(Math.min(60000, retryBase * 2 ** failures++));
        } else if (error.message?.startsWith('CONFLICT:')) {
          set('waiting', 'Local data changed during sync. Checking again.');
          schedule(debounce, true);
        } else {
          set('error', 'Sync could not finish. Check local storage and try Sync now.', status.snapshots);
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
    const text = await drive.download(credential, file.fileId);
    // Another device may replace this file while its JSON is being downloaded.
    if ((await drive.find(credential, file.fileId))?.id !== file.id) {
      throw new DriveError('Drive changed during download. Checking again.', 'retry');
    }
    return text;
  }

  async function apply(file, text, local, protectLocal) {
    const baseline = { ...(cloudPreferences ? { onlineOnly: true } : {}), accountId: local.sync.accountId, id: file.id, fileId: file.fileId };
    try {
      parseBackup(text, true);
      const payload = JSON.parse(text);
      if (!cloudPreferences && payload?.app === 'easy-sankey' && payload.type === 'full' &&
          [1, 2].includes(payload.version) && digest(payload.data) === local.hash) {
        await database.update(local.revision, () => ({ ...baseline, hash: local.hash }));
      } else {
        if (!await preparePull()) {
          set('waiting', 'Finish editing to receive the latest Drive changes.');
          return;
        }
        if (protectLocal) await saveRecovery(local.text);
        await database.restore(text, local.revision, baseline);
        lastTransfer = { direction: 'download', at: new Date().toISOString() };
        await restored(file);
      }
    } catch (error) {
      if (error.message?.startsWith('CONFLICT:')) throw error;
      set('invalid', onlineOnly ? 'The Drive backup is invalid and could not be opened.'
        : 'The Drive backup could not be applied. Your local data was kept.', view([file]));
      return;
    }
    set('synced', 'Up to date.');
  }

  async function sync({ downloadId, expectedRevision, keepId, recreate = false, manual = false } = {}) {
    if (!credential || stop.signal.aborted) return;
    const local = await database.capture();
    if (local.recoveryRequired) {
      set('error', 'Local database recovery is required before syncing.');
      return;
    }
    if (!local.initialized) return;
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
    const { files, tip } = resolveTip
      ? await resolveTip(syncState)
      : await readDriveTip(drive, credential, syncState.pending?.fileId ?? syncState.fileId, syncState.id);
    if (tip === undefined) {
      conflict(files, 'Drive contains separate legacy snapshots. Export them for recovery.');
      return;
    }
    if (recreate && (tip || !syncState.id)) {
      if (!tip && onlineOnly) {
        set('paused', 'No previous backup is available to recover.');
        return;
      }
      await sync({ manual: true });
      return;
    }
    if ((downloadId || keepId) && (downloadId ?? keepId) !== tip?.id) {
      set('waiting', 'The Drive backup changed. Review the latest copy before choosing.');
      schedule(0, true);
      return;
    }
    const snapshots = view(tip ? [tip] : []);
    if (downloadId && expectedRevision !== undefined && expectedRevision !== local.revision) {
      conflict(files, 'Local data changed. Review it before loading the Drive backup.');
      return;
    }
    if (downloadId && tip) {
      await apply(tip, await readBackup(tip), local, true);
      return;
    }

    const { pending } = syncState;
    if (pending && tip?.id === pending.id) {
      await complete(pending, tip);
      set('waiting', 'Checking for further changes.');
      schedule(Math.max(0, settlingUntil - Date.now()), true);
      return;
    }
    if (!tip && syncState.id && !recreate && syncState.blocked === 'writer-conflict') {
      set('missing', 'The last synced backup is missing on Drive. Sync is paused.');
      return;
    }
    if (!keepId && !recreate && syncState.blocked) {
      set(tip ? 'setup' : 'paused', tip
        ? 'A Drive backup is available. Choose which copy to keep.'
        : 'Sync paused after a local reset or import. Drive has no backup to restore.', snapshots);
      return;
    }

    const dirty = local.hash !== syncState.hash;
    if (tip && tip.id !== (syncState.id ?? pending?.parent) && !keepId) {
      const text = await readBackup(tip);
      let same = false;
      try { same = digest(JSON.parse(text).data) === local.hash; } catch { /* Validated when applying. */ }
      if (!onlineOnly && !same && !syncState.id && !pending && local.hasUserData) {
        set('setup', 'This device and Drive each have data. Choose which copy to keep.', snapshots);
        return;
      }
      const concurrentPush = syncState.pushedFrom != null && tip.parent === syncState.pushedFrom;
      if (!onlineOnly && !same && (syncState.id || pending) && (dirty || pending || concurrentPush ||
          files.some(file => file.version === '2' && file.fileId === syncState.fileId && file.fileId !== tip.fileId))) {
        conflict([tip], 'Local and Drive data both changed. Choose which copy to keep.');
      } else {
        await apply(tip, text, local, false);
      }
      return;
    }
    if (!tip && syncState.id && !recreate && !pending?.recreate) {
      set('missing', 'The last synced backup is missing on Drive. Sync is paused.');
      return;
    }
    if (!dirty && !pending && !keepId && tip) {
      set('synced', 'Up to date.');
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
    const upload = !keepId && (!recreate || pending?.recreate) && pending && (!tip || pending.fileId === tip.fileId) ? pending : {
      id: creation?.id ?? randomUUID(), fileId: tip?.fileId ?? creation?.fileId ?? await drive.reserveId(credential),
      parent: tip?.id ?? null, text: local.text, hash: local.hash, recreate,
    };
    await database.update(local.revision, current => ({ ...current, pending: upload, blocked: null }));
    try {
      await pushSnapshot(drive, credential, upload, !!tip);
    } catch (error) {
      if (error.kind !== 'conflict') throw error;
      await database.update(undefined, current => ({ ...current, pending: null, blocked: cloudPreferences ? null : 'writer-conflict' }));
      conflict(tip ? [tip] : []);
      schedule(0);
      return;
    }
    await complete(upload, upload);
    set('waiting', 'Checking for further changes.');
    schedule(Math.max(0, settlingUntil - Date.now()), true);
  }

  async function complete(pending, file) {
    await database.update(undefined, current => {
      if (current?.pending?.id !== pending.id) return current;
      return { ...current, id: file.id, fileId: file.fileId, hash: pending.hash, pushedFrom: pending.parent, pending: null };
    });
    lastTransfer = { direction: 'upload', at: new Date().toISOString() };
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
      if (status.phase === 'synced') set('waiting', 'Local changes are waiting to sync to Google Drive.');
      settlingUntil = Date.now() + debounce;
      schedule(debounce);
    },
    check() { if (canCheck()) schedule(0); },
    checkOnOpen() {
      if (canCheck()) return run(() => sync());
    },
    focused() {
      if (!canCheck()) return;
      schedule(0);
      // A quick switch can arrive before another device's debounced upload.
      clearTimeout(focusTimer);
      focusTimer = setTimeout(() => {
        if (canCheck()) schedule(0, true);
      }, debounce + 1000);
      focusTimer.unref?.();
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
    download: (id, expectedRevision) => run(() => sync({ downloadId: id, expectedRevision }), true),
    recreate: () => run(() => sync({ recreate: true, manual: true }), true),
    keepLocal: id => run(() => sync({ keepId: id, manual: true }), true),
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
      drive.credentials.save(next);
      drive.clearAccess();
      if (credential?.accountId !== next.accountId) lastTransfer = undefined;
      credential = next;
      await sync({ manual: true });
    }, true),
    disconnect: () => run(async () => {
      drive.credentials.clear();
      drive.clearAccess();
      credential = undefined;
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
