const { createHash } = require('node:crypto');
const { readFileSync, writeFileSync, renameSync, mkdirSync, openSync, fsyncSync, closeSync } = require('node:fs');
const { join } = require('node:path');
const { DriveError } = require('./google-drive-api');
const { readDriveTip } = require('./sync');

const checksum = text => createHash('sha256').update(text).digest('hex');
const stale = () => new DriveError('Drive changed. Review the latest data before saving again.', 'conflict', 409);
const uncertain = () => new DriveError('The previous Drive upload is still unconfirmed. Check Drive again before saving.', 'retry', 503);

function createWriter({ directory, validateBackup }) {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const locks = new Map();

  function serialize(accountId, action) {
    const next = (locks.get(accountId) ?? Promise.resolve()).then(action);
    const tail = next.catch(() => {});
    locks.set(accountId, tail);
    return next.finally(() => {
      if (locks.get(accountId) === tail) locks.delete(accountId);
    });
  }

  const file = accountId => join(directory, checksum(accountId) + '.json');
  function read(accountId) {
    try {
      return JSON.parse(readFileSync(file(accountId), 'utf8'));
    } catch (error) {
      if (error.code === 'ENOENT') return {};
      throw error;
    }
  }

  function record(accountId, value) {
    const path = file(accountId);
    writeFileSync(path + '.tmp', JSON.stringify(value), { mode: 0o600, flush: true });
    renameSync(path + '.tmp', path);
    const fd = openSync(directory, 'r');
    try { fsyncSync(fd); } finally { closeSync(fd); }
  }

  function confirmed(accountId, snapshot, hash) {
    const tip = { id: snapshot.id, fileId: snapshot.fileId, hash };
    record(accountId, { tip });
    return tip;
  }

  async function current(drive, credential, fallback) {
    const { tip, pending } = read(credential.accountId);
    if (pending) {
      const observed = await drive.find(credential, pending.fileId);
      if (observed?.id === pending.id) confirmed(credential.accountId, observed, pending.hash);
      else if (pending.replace) throw uncertain();
      else if (observed) throw uncertain();
    }
    const known = pending ?? tip ?? fallback;
    const result = await readDriveTip(drive, credential, known?.fileId, known?.id, true);
    if (result.tip === undefined || new Set(result.files.map(file => file.id)).size !== result.files.length ||
        result.files.some(file => !file.id || !file.fileId || !['1', '2'].includes(file.version))) {
      throw new DriveError('Drive contains invalid or conflicting backup metadata.', 'invalid', 422);
    }
    return result.tip;
  }

  // The caller holds the account lock across validation, upload and confirmation.
  async function upload(drive, credential, snapshot, replace, { validate = false } = {}) {
    const accountId = credential.accountId;
    const { pending, tip: previous } = read(accountId);
    const hash = checksum(snapshot.text);
    if (pending || previous?.id === snapshot.id) {
      const known = pending ?? previous;
      const observed = await drive.find(credential, known.fileId);
      if (observed?.id === snapshot.id && known.id === snapshot.id) {
        if (known.hash && known.hash !== hash) throw stale();
        return confirmed(accountId, observed, hash);
      }
      if (pending && observed?.id === pending.id) confirmed(accountId, observed, pending.hash);
      else if (pending && (pending.replace || pending.id !== snapshot.id ||
        pending.fileId !== snapshot.fileId || pending.hash !== hash)) throw uncertain();
    }
    const tip = await current(drive, credential, replace ? snapshot : undefined);
    if ((tip?.id ?? null) !== snapshot.parent || Boolean(tip) !== replace ||
        (tip && tip.fileId !== snapshot.fileId)) throw stale();
    if (validate) await validateBackup(snapshot.text);
    const before = read(accountId).tip;
    const intent = { id: snapshot.id, fileId: snapshot.fileId, parent: snapshot.parent, hash, replace };
    record(accountId, { tip: before, pending: intent });
    try {
      await drive.upload(credential, snapshot, replace);
    } catch (error) {
      const observed = await drive.find(credential, snapshot.fileId).catch(() => undefined);
      if (observed?.id === snapshot.id) return confirmed(accountId, observed, hash);
      if (error instanceof DriveError && [400, 401, 403, 404].includes(error.status)) {
        record(accountId, { tip: before });
        throw error;
      }
      throw uncertain();
    }
    return confirmed(accountId, snapshot, hash);
  }

  // A reserved Drive ID makes an interrupted create safe to retry.
  function creation(accountId) {
    const pending = read(accountId).pending;
    return pending && !pending.replace ? pending : undefined;
  }

  function remember(accountId, tip) {
    const journal = read(accountId);
    if (!journal.pending && journal.tip?.id !== tip.id) confirmed(accountId, tip);
  }

  return { serialize, current, upload, creation, remember, known: accountId => read(accountId).tip };
}

module.exports = { createWriter, stale };
