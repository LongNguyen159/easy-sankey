const { mkdir, mkdtemp, open, readFile, readdir, rename, rm, stat, writeFile } = require('node:fs/promises');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { createHash, randomUUID } = require('node:crypto');
const { openDatabase } = require('../features/database/database');
const { createDriveSync } = require('../features/drive-sync/sync');
const { DriveError } = require('../features/drive-sync/google-drive-api');

async function validateBackup(text, base = tmpdir()) {
  const directory = await mkdtemp(join(base, 'easy-sankey-'));
  const state = openDatabase(join(directory, 'finance.sqlite'));
  try {
    await state.driveSync.restore(text, 0, {});
  } catch {
    throw new DriveError('Invalid Easy Sankey backup.', 'invalid', 422);
  } finally {
    try { await state.close(); } finally { await rm(directory, { recursive: true, force: true }); }
  }
}

function createWorkspaces({ writer, driveFor, canWrite, directory, pollInterval, lease = 45000, idle = 60000 }) {
  const accounts = new Map();
  const closing = new Map();
  const activeRequests = new Map();
  const expired = () => new DriveError('Your session has ended.', 'session', 401);
  const localConflict = () => new DriveError('This copy changed. Review the latest data before saving again.', 'conflict', 409);
  const readonly = () => new DriveError('Cloud writes are disabled for this account.', 'paused', 403);

  async function create(credential) {
    const accountId = credential.accountId;
    const drive = driveFor();
    const accountDirectory = join(directory, createHash('sha256').update(accountId).digest('hex'));
    const recoveryDirectory = join(accountDirectory, 'recovery');
    const recoveryFile = id => join(recoveryDirectory, id + '.json');
    await mkdir(accountDirectory, { recursive: true, mode: 0o700 });
    const database = openDatabase(join(accountDirectory, 'finance.sqlite'), { pauseDriveOnLocalReplace: false });
    let lastUse = Date.now();
    let disposed = false;
    let pendingSync = false;
    const tabs = new Map();
    const results = new Map();
    let tail = Promise.resolve();
    let cachedCapture;
    const serialize = action => {
      const result = tail.then(action);
      tail = result.catch(() => {});
      return result;
    };
    const localStatus = () => database.driveSync.localStatus();
    const capture = async () => {
      const { revision, sync } = await localStatus();
      if (cachedCapture?.revision !== revision) cachedCapture = await database.driveSync.capture();
      return { ...cachedCapture, sync };
    };

    try {
      await database.initialize({});
      if (!(await database.driveSync.baseline())) {
        await database.driveSync.update(undefined, () => ({
          accountId, id: null, hash: null, fileId: writer.known(accountId)?.fileId,
        }));
      }
    } catch (error) {
      await database.close();
      throw error;
    }

    const engine = createDriveSync({
      database: {
        capture: () => serialize(capture),
        update: (...args) => serialize(() => database.driveSync.update(...args)),
        restore: (...args) => serialize(() => database.driveSync.restore(...args)),
      },
      drive: {
        ...drive, credentials: { read: () => credential }, uploadRoute: () => 'writer',
        upload: (...args) => writer.serialize(accountId, () => writer.upload(drive, ...args)),
      },
      async resolveTip(local) {
        return writer.serialize(accountId, async () => {
          const known = writer.known(accountId);
          const tip = await writer.current(drive, credential, known);
          if (!tip && known && !local.id) {
            throw new DriveError('The last backup is missing on Drive. Reopen after restoring it on Drive or from desktop.', 'missing');
          }
          return { tip, files: tip ? [tip] : [] };
        });
      },
      creationIdentity: () => writer.creation(accountId),
      restored(snapshot) {
        return writer.serialize(accountId, () => writer.remember(accountId, snapshot));
      },
      preserveDevicePreferences: false,

      allowPush: () => canWrite(accountId),
      async saveRecovery(text) {
        await mkdir(recoveryDirectory, { recursive: true, mode: 0o700 });
        const id = randomUUID();
        const file = recoveryFile(id);
        const temporary = file + '.tmp';
        try {
          await writeFile(temporary, text, { mode: 0o600, flag: 'wx', flush: true });
          await rename(temporary, file);
          for (const directory of [recoveryDirectory, accountDirectory]) {
            const handle = await open(directory, 'r');
            try { await handle.sync(); } finally { await handle.close(); }
          }
        } catch (error) {
          await rm(temporary, { force: true }).catch(() => {});
          throw error;
        }
        return id;
      },
      active: () => pendingSync || [...tabs.values()].some(tab => Date.now() - tab.seen < lease),
      pollInterval,
    });

    async function status() {
      const local = await capture();
      const { phase, message, lastTransfer, busy, snapshots } = engine.status();
      const ready = !!local.sync?.id && !local.recoveryRequired;
      pendingSync = ready && (local.hash !== local.sync.hash || !!local.sync.pending);
      return {
        snapshot: ready ? String(local.revision) : null, ready, pending: pendingSync, busy, phase, message, lastTransfer,
        writable: canWrite(accountId), recoveryAvailable: ready && phase === 'missing',
        conflictSnapshot: phase === 'conflict' ? snapshots[0]?.id : undefined,
      };
    }

    return {
      refreshCredentials(next) {
        if (next.verifiedAt > credential.verifiedAt) Object.assign(credential, next);
      },
      async activity(session, id, mode) {
        if (disposed || !session.valid()) throw expired();
        lastUse = Date.now();
        const key = session.key + ':' + id;
        const previous = tabs.get(key);
        if (mode === 'hidden') tabs.delete(key);
        else {
          if (!previous && tabs.size >= 64) throw new DriveError('Close unused Easy Sankey tabs before opening another.', 'drive', 429);
          tabs.set(key, { seen: lastUse });
        }
        if (mode === 'open' || mode === 'focus' || (mode === 'heartbeat' && !previous)) {
          // Only initialization needs Drive before the workspace can serve data.
          if (!(await serialize(status)).ready) await engine.now();
          else if (mode === 'open') void engine.checkOnOpen();
          else void engine.focused();
        }
        return serialize(status);
      },
      drop(session) {
        for (const key of tabs.keys()) if (key.startsWith(session.key + ':')) tabs.delete(key);
      },
      async read(session, action, expected) {
        return serialize(async () => {
          if (!session.valid() || disposed) throw expired();
          lastUse = Date.now();
          const current = await status();
          if (!current.ready) throw new DriveError(current.message, current.phase);
          if (expected !== undefined && expected !== current.snapshot) throw localConflict();
          return { snapshot: current.snapshot, value: await action(database) };
        });
      },
      async save(session, expected, writeId, commandHash, action) {
        return serialize(async () => {
          if (!session.valid() || disposed) throw expired();
          if (!canWrite(accountId)) throw readonly();
          lastUse = Date.now();
          const cached = results.get(writeId);
          if (cached) {
            if (cached.session !== session.key || cached.expected !== expected || cached.commandHash !== commandHash) throw localConflict();
            return cached.response;
          }
          const current = await status();
          if (!current.ready || expected !== current.snapshot) throw localConflict();
          const value = await action(database);
          const { revision } = await localStatus();
          const response = { snapshot: String(revision), value };
          results.set(writeId, { session: session.key, expected, commandHash, response });
          if (results.size > 64) results.delete(results.keys().next().value);
          pendingSync ||= String(revision) !== current.snapshot;
          engine.changed();
          return response;
        });
      },
      async compareDrive(session, snapshot, expected) {
        if (!session.valid() || disposed) throw expired();
        lastUse = Date.now();
        return engine.compare(snapshot, Number(expected));
      },
      async syncNow(session, mode, snapshot, expected) {
        if (!session.valid() || disposed) throw expired();
        if (!canWrite(accountId)) throw readonly();
        if (mode === 'recreate') await engine.recreate();
        else if (mode === 'download') {
          const result = await engine.download(snapshot, Number(expected));
          return { ...await serialize(status), recovery: result.recovery };
        } else if (mode === 'keep') await engine.keepLocal(snapshot, Number(expected));
        else await engine.now();
        return serialize(status);
      },
      async recoveryBackups(session, id) {
        if (!session.valid() || disposed) throw expired();
        lastUse = Date.now();
        try {
          if (id) return { text: await readFile(recoveryFile(id), 'utf8') };
          const files = await readdir(recoveryDirectory);
          const backups = await Promise.all(files.filter(name => /^[a-f0-9-]{36}\.json$/.test(name)).map(async name => ({
            id: name.slice(0, -5),
            createdAt: (await stat(join(recoveryDirectory, name))).mtime.toISOString(),
          })));
          return backups.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        } catch (error) {
          if (error.code !== 'ENOENT') throw error;
          if (!id) return [];
          throw new DriveError('Recovery backup is unavailable.', 'missing', 404);
        }
      },
      sweep(now) {
        for (const [tab, activity] of tabs) if (now - activity.seen >= lease) tabs.delete(tab);
        return !tabs.size && now - lastUse >= idle;
      },
      async close() {
        disposed = true;
        await engine.close();
        await serialize(() => database.close());
      },
    };
  }

  async function get(credential) {
    const key = credential.accountId;
    if (closing.has(key)) await closing.get(key);
    if (!accounts.has(key)) {
      accounts.set(key, create({ ...credential }).catch(error => {
        accounts.delete(key);
        throw error;
      }));
    }
    return accounts.get(key).then(workspace => {
      workspace.refreshCredentials(credential);
      return workspace;
    });
  }

  async function withWorkspace(credential, action) {
    const key = credential.accountId;
    activeRequests.set(key, (activeRequests.get(key) ?? 0) + 1);
    try {
      return await action(await get(credential));
    } finally {
      const remaining = activeRequests.get(key) - 1;
      if (remaining) activeRequests.set(key, remaining);
      else activeRequests.delete(key);
    }
  }

  async function sweep(now = Date.now()) {
    for (const [key, pending] of accounts) {
      const workspace = await pending.catch(() => null);
      if (!activeRequests.has(key) && workspace?.sweep(now) && accounts.get(key) === pending) {
        accounts.delete(key);
        const closed = workspace.close().finally(() => closing.delete(key));
        closing.set(key, closed);
        await closed;
      }
    }
  }

  return {
    withWorkspace, sweep,
    async drop(session) {
      (await accounts.get(session.credential.accountId)?.catch(() => null))?.drop(session);
    },
    async close() {
      const workspaces = await Promise.allSettled(accounts.values());
      accounts.clear();
      await Promise.all([...closing.values(), ...workspaces.filter(item => item.status === 'fulfilled').map(item => item.value.close())]);
    },
  };
}

module.exports = { createWorkspaces, validateBackup };
