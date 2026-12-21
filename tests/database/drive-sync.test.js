const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { openDatabase } = require('../../features/database/database');
const { createDriveSync, snapshotTip } = require('../../features/drive-sync/sync');
const { DriveError, googleDrive } = require('../../electron/google-drive');

function fakeDrive() {
  const accounts = new Map();
  let nextId = 0;
  const files = ({ accountId }) => {
    if (!accounts.has(accountId)) accounts.set(accountId, new Map());
    return accounts.get(accountId);
  };
  return {
    uploads: [],
    clear: accountId => files({ accountId }).clear(),
    seed: (accountId, file) => files({ accountId }).set(file.fileId, file),
    transport() {
      let saved;
      const transport = {
        selection: 'same',
        credentials: {
          read: () => saved,
          save: value => { saved = value; },
          clear: () => { saved = undefined; },
        },
        clearAccess() {},
        async authorize() {
          await transport.onAuthorize?.();
          return { accountId: transport.selection, email: transport.selection + '@example.com' };
        },
        async list(account) {
          await transport.onList?.();
          // Drive listing exposes metadata only.
          return [...files(account).values()].map(({ text, ...metadata }) => metadata);
        },
        async find(account, fileId) { return files(account).get(fileId); },
        async reserveId() { return String(++nextId); },
        async upload(account, snapshot, replace) {
          await transport.beforeUpload?.();
          assert.equal(files(account).has(snapshot.fileId), replace);
          files(account).set(snapshot.fileId, {
            ...snapshot, version: '2', name: snapshot.id,
          });
          this.recordUpload(snapshot);
          await transport.afterUpload?.();
        },
        async download(account, fileId) {
          await transport.beforeDownload?.();
          const snapshot = files(account).get(fileId);
          return transport.downloadText ?? snapshot.text;
        },
        recordUpload: snapshot => this.uploads.push(snapshot),
      };
      return transport;
    },
  };
}

async function fixture(t, pollInterval) {
  const directory = mkdtempSync(join(tmpdir(), 'sankey-drive-'));
  const server = fakeDrive();
  const profiles = [];
  t.after(async () => {
    for (const profile of profiles) await profile.close();
    rmSync(directory, { recursive: true, force: true });
  });

  async function profile(name) {
    const transport = server.transport();
    const recovery = [];
    const exports = [];
    let db;
    let sync;
    let refreshes = 0;
    const client = {
      transport, recovery, exports,
      get db() { return db; },
      get sync() { return sync; },
      get refreshes() { return refreshes; },
      async start() {
        db = openDatabase(join(directory, name + '.sqlite'), { onChange: () => sync?.changed() });
        await db.initialize({});
        sync = createDriveSync({
          database: db.driveSync, drive: transport,
          confirmAccount: () => client.confirmSwitch ?? false,
          async saveRecovery(text) {
            recovery.push(text);
            await client.afterRecovery?.();
          },
          exportRemote: text => exports.push(text),
          restored: () => refreshes++,
          preparePull: async () => client.editorReady ?? true,
          debounce: 40, retryBase: 60, pollInterval,
        });
      },
      async close() {
        if (!db) return;
        await sync?.close();
        await db.close();
        db = undefined;
        sync = undefined;
      },
      async add(id) {
        const month = '2026-12';
        const entry = { id, target: id, type: 'expense', value: 1.25 };
        if (await db.crud.months.get(month)) await db.crud.entries.create({ month, entry });
        else await db.crud.months.save({ month, entries: [entry], lastUpdated: '-', mode: 'create' });
      },
      async ids() {
        const { entries } = await db.crud.entries.list({ month: '2026-12' });
        return entries.map(entry => entry.id).sort();
      },
    };
    profiles.push(client);
    await client.start();
    return client;
  }
  return { server, a: await profile('a'), b: await profile('b') };
}

async function until(predicate) {
  for (let attempt = 0; attempt < 120; attempt++) {
    if (await predicate()) return;
    await delay(20);
  }
  assert.fail('Timed out waiting for sync');
}

async function adopt(profile) {
  const status = await profile.sync.connect();
  if (status.phase === 'synced') return;
  assert.equal(status.phase, 'setup');
  await profile.sync.download(status.snapshots[0].id);
  assert.equal(profile.sync.status().phase, 'synced');
}

test('a fresh second device gets Drive data on sign-in and the first device catches up on focus', async t => {
  const { a, b, server } = await fixture(t);
  await a.add('original');
  await a.sync.connect();

  assert.equal((await b.sync.connect()).phase, 'synced');
  assert.deepEqual(await b.ids(), ['original']);
  assert.equal(b.recovery.length, 0);
  assert.equal(b.refreshes, 1);

  await b.add('from second device');
  await until(() => server.uploads.length === 2);
  a.sync.check();
  await until(async () => (await a.ids()).includes('from second device'));
  assert.equal(a.refreshes, 1);
});

test('a focus check catches up when the other device uploads just after the first check', async t => {
  const { a, b, server } = await fixture(t);
  await a.add('original');
  await a.sync.connect();
  await adopt(b);

  let finishUpload;
  const uploadGate = new Promise(resolve => { finishUpload = resolve; });
  a.transport.beforeUpload = () => uploadGate;
  await a.add('new item');
  const pushing = a.sync.now();

  let firstCheck;
  const checked = new Promise(resolve => { firstCheck = resolve; });
  b.transport.onList = () => firstCheck();
  b.sync.focused();
  try {
    await checked;
    assert.equal(server.uploads.length, 1);
    assert.deepEqual(await b.ids(), ['original']);
  } finally {
    finishUpload();
    await pushing;
  }
  await until(async () => (await b.ids()).includes('new item'));
  assert.equal(server.uploads.length, 2);
});

test('a focused device reads fresh metadata when Drive still lists the prior snapshot', async t => {
  const { a, b } = await fixture(t);
  await a.add('original');
  await a.sync.connect();
  await adopt(b);
  const oldListing = await b.transport.list({ accountId: 'same' });
  await a.add('new cloud item');
  await a.sync.now();
  assert.equal(a.sync.status().lastTransfer.direction, 'upload');

  b.transport.list = async () => oldListing;
  b.sync.focused();
  await until(async () => (await b.ids()).includes('new cloud item'));
  assert.equal(b.sync.status().lastTransfer.direction, 'download');
});

test('signing in with an identical local copy links it without a restore decision', async t => {
  const { a, b, server } = await fixture(t);
  await a.add('same item');
  await b.add('same item');
  await a.sync.connect();

  assert.equal((await b.sync.connect()).phase, 'synced');
  assert.equal(b.refreshes, 0);
  assert.equal(b.recovery.length, 0);
  assert.equal(server.uploads.length, 1);
});

test('two isolated profiles round trip, debounce edits, and preserve a pre-restore backup', async t => {
  const { a, b, server } = await fixture(t);
  assert.equal((await a.db.driveSync.capture()).hasUserData, false);
  await a.add('original');
  await a.sync.connect();
  await b.add('previous');
  await adopt(b);
  assert.deepEqual(await b.ids(), ['original']);
  assert.deepEqual(JSON.parse(b.recovery[0]).data.monthlyData['2026-12'].rawInput.map(item => item.id), ['previous']);
  assert.equal(b.refreshes, 1);
  await b.db.crud.settings.set({ key: 'entryView', value: 'category' });
  await b.sync.now();
  assert.equal(server.uploads.length, 1);
  await b.add('one');
  await b.add('two');
  await b.add('three');
  await until(() => server.uploads.length === 2);
  a.sync.check();
  await until(async () => (await a.ids()).includes('three'));
  assert.deepEqual(await a.ids(), ['one', 'original', 'three', 'two']);
  await a.sync.now();
  assert.equal(server.uploads.length, 2);

  await b.db.crud.envelopes.replaceGlobal({
    base: [], items: [{ id: 'travel', name: 'Travel', budget: 120, isGlobal: true }],
  });
  await until(() => server.uploads.length === 3);
  await a.sync.now();
  assert.equal((await a.db.crud.envelopes.listGlobal())[0].budget, 120);
});

test('offline pending edits survive restart, and an uncertain upload is confirmed once', async t => {
  const { a, b, server } = await fixture(t);
  await a.sync.connect();
  await adopt(b);
  a.transport.onList = () => { throw new DriveError('offline', 'retry'); };
  await a.add('offline');
  await a.sync.now();
  await a.close();
  await a.start();
  delete a.transport.onList;
  a.transport.afterUpload = () => { throw new DriveError('response lost', 'retry'); };
  await a.sync.now();
  assert.equal(server.uploads.length, 2);
  assert((await a.db.driveSync.capture()).sync.pending);
  await a.close();
  await a.start();
  a.sync.check();
  await until(() => a.sync.status().phase === 'synced');
  assert.equal(server.uploads.length, 2);
  await b.sync.now();
  assert.deepEqual(await b.ids(), ['offline']);
});

test('edits made during an upload stay pending and failed uploads retain the original file ID', async t => {
  const { a, server } = await fixture(t);
  await a.sync.connect();
  await a.add('first');
  let fileId;
  a.transport.beforeUpload = async () => {
    fileId = (await a.db.driveSync.capture()).sync.pending.fileId;
    delete a.transport.beforeUpload;
    await a.add('second');
    throw new DriveError('offline', 'retry');
  };
  await a.sync.now();
  await a.close();
  await a.start();
  a.sync.check();
  await until(() => server.uploads.length === 3);
  assert.equal(server.uploads[1].fileId, fileId);
  assert.deepEqual(JSON.parse(server.uploads[1].text).data.monthlyData['2026-12'].rawInput.map(item => item.id), ['first']);
  assert.equal(JSON.parse(server.uploads[2].text).data.monthlyData['2026-12'].rawInput.length, 2);
});

test('a concurrent local edit guards restore and leaves both copies exportable', async t => {
  const { a, b } = await fixture(t);
  await a.sync.connect();
  await adopt(b);
  await a.add('remote');
  await a.sync.now();
  b.transport.beforeDownload = async () => {
    delete b.transport.beforeDownload;
    await b.add('local');
  };
  await b.sync.now();
  assert.deepEqual(await b.ids(), ['local']);
  await until(() => b.sync.status().phase === 'conflict');
  const { snapshots: [remote], revision } = b.sync.status();
  const comparison = await b.sync.compare(remote.id, revision);
  assert.deepEqual(comparison.groups[0].rows.map(row => row.difference), [
    { kind: 'added', side: 'local' },
    { kind: 'added', side: 'drive' },
  ]);
  assert.deepEqual(comparison.groups[0].rows.map(row => [row.name, row.local, row.drive]), [
    ['local', true, false],
    ['remote', false, true],
  ]);
  await assert.rejects(b.sync.compare(remote.id, revision - 1), { status: 409 });
  await b.sync.export(remote.id);
  assert.equal(b.exports.length, 1);
  assert.equal(JSON.parse(b.exports[0]).data.monthlyData['2026-12'].rawInput[0].id, 'remote');
});

test('a legacy workspace captures its shared copy before editing and classifies a later conflict', async t => {
  const { a, b } = await fixture(t);
  await a.sync.connect();
  await a.add('deleted locally');
  await a.sync.now();
  await adopt(b);

  await b.db.driveSync.update(undefined, current => ({ ...current, comparisonKeys: undefined }));
  await b.db.crud.entries.delete({ month: '2026-12', id: 'deleted locally' });
  await b.add('added locally');
  await a.add('added on Drive');
  await a.sync.now();
  await b.sync.now();

  const { snapshots: [remote], revision, phase } = b.sync.status();
  assert.equal(phase, 'conflict');
  const comparison = await b.sync.compare(remote.id, revision);
  assert.deepEqual(comparison.groups.find(group => group.name === 'Entries').rows.map(row =>
    [row.name, row.difference]), [
    ['added locally', { kind: 'added', side: 'local' }],
    ['added on Drive', { kind: 'added', side: 'drive' }],
    ['deleted locally', { kind: 'deleted', side: 'local' }],
  ]);
});

test('simultaneous uploads replace the same file and the receiving device can resolve the conflict', async t => {
  const { a, b, server } = await fixture(t);
  await a.sync.connect();
  await adopt(b);
  await a.add('left');
  await b.add('right');
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  let uploads = 0;
  const barrier = () => {
    if (++uploads === 2) release();
    return gate;
  };
  a.transport.beforeUpload = b.transport.beforeUpload = barrier;
  await Promise.all([a.sync.now(), b.sync.now()]);
  await until(() => [a, b].some(profile => profile.sync.status().phase === 'conflict'));
  const losing = [a, b].find(profile => profile.sync.status().phase === 'conflict');
  assert.equal(server.uploads.length, 3);
  assert.deepEqual(await a.ids(), ['left']);
  assert.deepEqual(await b.ids(), ['right']);
  assert.equal((await a.transport.list({ accountId: 'same' })).length, 1);
  await losing.sync.keepLocal(losing.sync.status().snapshots[0].id);
  await until(() => losing.sync.status().phase === 'synced');
  const winner = losing === a ? b : a;
  await winner.sync.now();
  assert.deepEqual(await winner.ids(), await losing.ids());
});

test('polling applies changed content once and leaves unchanged data alone', async t => {
  const { a, b, server } = await fixture(t, 75);
  await a.sync.connect();
  await adopt(b);
  b.editorReady = false;
  await a.add('remote');
  await a.sync.now();
  await until(() => b.sync.status().message.startsWith('Finish editing'));
  assert.deepEqual(await b.ids(), []);
  b.editorReady = true;
  await until(async () => (await b.ids()).includes('remote'));
  const refreshes = b.refreshes;
  const [backup] = await b.transport.list({ accountId: 'same' });
  server.seed('same', { ...backup, id: 'same-content', text: await a.db.exportBackup() });
  await until(async () => (await b.db.driveSync.capture()).sync.id === 'same-content');
  assert.equal(b.refreshes, refreshes);
  assert.equal(server.uploads.length, 2);
});

test('first rolling push replaces the existing legacy tip in place', async t => {
  const { a, server } = await fixture(t);
  const text = await a.db.exportBackup();
  server.seed('same', { id: 'old', fileId: 'v1-root', version: '1', parent: null, text });
  server.seed('same', { id: 'newer', fileId: 'v1-tip', version: '1', parent: 'old', text });
  await adopt(a);
  await a.add('latest');
  await a.sync.now();
  assert.equal(server.uploads[0].fileId, 'v1-tip');
  const files = await a.transport.list({ accountId: 'same' });
  assert.equal(files.length, 2);
  assert.equal(files.filter(file => file.version === '2').length, 1);
});

test('a deleted backup stays paused until a device explicitly recreates it', async t => {
  const { a, b, server } = await fixture(t);
  await a.add('original');
  await a.sync.connect();
  await adopt(b);
  server.clear('same');
  assert.equal((await a.sync.now()).phase, 'missing');
  assert.equal((await b.sync.now()).phase, 'missing');
  await a.add('new local entry');
  assert.equal(server.uploads.length, 1);
  await a.sync.recreate();
  await until(() => a.sync.status().phase === 'synced');
  // A stale recreate action on the other device must leave the new copy alone.
  await b.sync.recreate();
  assert.deepEqual(await b.ids(), ['new local entry', 'original']);
  assert.equal(server.uploads.length, 2);
  assert.equal((await a.transport.list({ accountId: 'same' })).length, 1);
});

test('ignoring a Drive decision pauses sync until explicit resume, including after restart', async t => {
  const { a, b, server } = await fixture(t, 35);
  await a.add('original');
  await a.sync.connect();
  await b.add('different');
  assert.equal((await b.sync.connect()).phase, 'setup');
  assert.equal((await b.sync.ignore()).phase, 'ignored');

  await b.add('saved while paused');
  await b.close();
  await b.start();
  b.sync.check();
  await until(() => b.sync.status().phase === 'ignored');
  let checks = 0;
  b.transport.onList = () => { checks++; };
  b.sync.check();
  await delay(110);
  assert.equal(checks, 0);
  assert.equal(server.uploads.length, 1);
  assert.deepEqual(await b.ids(), ['different', 'saved while paused']);

  assert.equal((await b.sync.now()).phase, 'setup');
  await b.sync.keepLocal(b.sync.status().snapshots[0].id);
  await until(() => server.uploads.length === 2);
});

test('invalid backups, denied and expired authorization, account isolation, and reset', async t => {
  const { a, b, server } = await fixture(t);
  b.transport.onAuthorize = () => { throw new DriveError('denied', 'auth'); };
  assert.equal((await b.sync.connect()).phase, 'auth');
  delete b.transport.onAuthorize;
  await a.add('private');
  await a.sync.connect();
  await adopt(b);
  const local = await b.db.driveSync.capture();
  await b.db.reset(local.revision);
  b.transport.downloadText = '{"app":"easy-sankey","version":2,"type":"full","data":{}}';
  await b.sync.now();
  const [backup] = b.sync.status().snapshots;
  assert.equal((await b.sync.download(backup.id)).phase, 'invalid');
  assert.deepEqual(await b.ids(), []);
  assert.equal(server.uploads.length, 1);
  delete b.transport.downloadText;
  await b.sync.now();
  await b.sync.download(backup.id);
  assert.deepEqual(await b.ids(), ['private']);
  b.transport.onList = () => { throw new DriveError('expired', 'auth'); };
  assert.equal((await b.sync.now()).phase, 'auth');
  delete b.transport.onList;
  await b.sync.disconnect();
  b.transport.selection = 'different';
  assert.equal((await b.sync.connect()).phase, 'disconnected');
  b.confirmSwitch = true;
  await b.sync.connect();
  assert.equal(server.uploads[1].parent, null);
});

test('snapshot ancestry rejects missing parents, cycles, and independent roots', () => {
  const file = (id, parent = null) => ({ id, parent, version: '1', fileId: id });
  assert.equal(snapshotTip([file('root'), file('next', 'root')]).id, 'next');
  assert.equal(snapshotTip([file('next', 'missing')]), undefined);
  assert.equal(snapshotTip([file('root'), file('cycle', 'cycle')]), undefined);
  assert.equal(snapshotTip([file('root'), file('other')]), undefined);
});

test('Drive transport paginates app-data metadata and uploads the original JSON body', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'sankey-google-transport-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const oldConfig = process.env.EASY_SANKEY_GOOGLE_OAUTH_FILE;
  delete process.env.EASY_SANKEY_GOOGLE_OAUTH_FILE;
  t.after(() => {
    if (oldConfig !== undefined) process.env.EASY_SANKEY_GOOGLE_OAUTH_FILE = oldConfig;
  });
  writeFileSync(join(directory, 'google-oauth.json'), JSON.stringify({
    installed: { client_id: 'test-client', client_secret: 'test-secret' },
  }));
  const drive = googleDrive({ directory });
  const account = { clientId: 'test-client', refreshToken: 'test-refresh' };
  const text = '{\n  "test": "unchanged"\n}';
  const pages = [];
  t.mock.method(globalThis, 'fetch', async (input, options) => {
    const url = new URL(input);
    if (url.hostname === 'oauth2.googleapis.com') {
      assert.equal(options.body.get('grant_type'), 'refresh_token');
      assert.equal(options.body.get('refresh_token'), account.refreshToken);
      return Response.json({ access_token: 'test-access', expires_in: 3600 });
    }
    assert.equal(url.hostname, 'www.googleapis.com');
    assert.equal(options.headers.Authorization, 'Bearer test-access');
    if (url.pathname === '/drive/v3/files/generateIds') {
      assert.equal(url.searchParams.get('space'), 'appDataFolder');
      return Response.json({ ids: ['reserved'] });
    }
    if (url.pathname.startsWith('/upload/drive/v3/files')) {
      assert.equal(url.searchParams.get('uploadType'), 'multipart');
      assert.match(options.headers['Content-Type'], /^multipart\/related; boundary=/);
      assert.equal(options.body.includes('"id":"reserved"'), options.method === 'POST');
      assert.equal(options.body.includes('"parents":["appDataFolder"]'), options.method === 'POST');
      assert(options.body.includes('\r\n\r\n' + text + '\r\n--'));
      return Response.json({});
    }
    if (url.pathname === '/drive/v3/files/reserved') {
      assert.equal(url.searchParams.get('alt'), 'media');
      return new Response(text);
    }
    assert.equal(url.pathname, '/drive/v3/files');
    assert.equal(url.searchParams.get('spaces'), 'appDataFolder');
    const page = url.searchParams.get('pageToken');
    pages.push(page);
    const file = (id, snapshot, parent) => ({
      id, name: snapshot, appProperties: { snapshot, parent, version: '1' },
    });
    return Response.json(page
      ? { files: [file('reserved', 'child', 'root')] }
      : { nextPageToken: 'next', files: [file('root-file', 'root')] });
  });
  const id = await drive.reserveId(account);
  await drive.upload(account, { fileId: id, id: 'child', parent: 'root', text });
  await drive.upload(account, { fileId: id, id: 'next', parent: 'child', text }, true);
  const list = await drive.list(account);
  assert.deepEqual(pages, [null, 'next']);
  assert.equal(snapshotTip(list).fileId, id);
  assert.equal(await drive.download(account, id), text);
});

test('a configured desktop writer sends every upload to the shared coordinator', async t => {
  const previous = process.env.EASY_SANKEY_WRITER_ORIGIN;
  process.env.EASY_SANKEY_WRITER_ORIGIN = 'https://sankey.example.test';
  t.after(() => {
    if (previous === undefined) delete process.env.EASY_SANKEY_WRITER_ORIGIN;
    else process.env.EASY_SANKEY_WRITER_ORIGIN = previous;
  });
  const directory = mkdtempSync(join(tmpdir(), 'sankey-writer-test-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  writeFileSync(join(directory, 'google-oauth.json'), JSON.stringify({
    installed: { client_id: 'test-client', client_secret: 'test-secret' },
  }));
  const account = { accountId: 'verified-account', clientId: 'test-client', refreshToken: 'test-refresh' };
  const upload = { id: 'snapshot', fileId: 'drive-file', parent: null, text: '{}' };
  t.mock.method(globalThis, 'fetch', async (input, options) => {
    const url = new URL(input);
    if (url.hostname === 'oauth2.googleapis.com') {
      return Response.json({ access_token: 'test-access', expires_in: 3600 });
    }
    assert.equal(url.href, 'https://sankey.example.test/api/desktop/upload');
    assert.equal(options.headers.Authorization, 'Bearer test-access');
    const body = JSON.parse(options.body);
    assert.deepEqual(body, { snapshot: upload, replace: false, accountId: account.accountId });
    return new Response(null, { status: 204 });
  });
  const drive = googleDrive({ directory });
  await drive.upload(account, upload, false);
  for (const [cause, kind] of [
    [{ code: 'ECONNREFUSED' }, 'writer-unreachable'],
    [{ code: 'UND_ERR_SOCKET' }, 'retry'],
    [undefined, 'retry'],
  ]) {
    t.mock.method(globalThis, 'fetch', async () => { throw new TypeError('Fetch failed', { cause }); });
    await assert.rejects(drive.upload(account, upload, false), { kind });
  }
});

test('opening and refocusing share a metadata check and show stale status when Drive fails', async t => {
  const { a } = await fixture(t);
  await a.sync.connect();
  await until(() => a.sync.status().phase === 'synced');
  let checks = 0;
  let release;
  let started;
  const gate = new Promise(resolve => { release = resolve; });
  const checking = new Promise(resolve => { started = resolve; });
  a.transport.onList = async () => {
    checks++;
    started();
    await gate;
    throw new DriveError('Drive unavailable.', 'retry');
  };
  a.transport.beforeDownload = () => assert.fail('Unexpected backup download');
  const opening = a.sync.checkOnOpen();
  await checking;
  try {
    assert.equal(a.sync.status().phase, 'checking');
    assert.equal(a.sync.status().busy, true);
    a.sync.focused();
  } finally { release(); }
  const status = await opening;
  assert.equal(checks, 1);
  assert.equal(status.phase, 'retry');
  assert.match(status.message, /displayed copy may be stale/);
});

test('a stale upload reconciles identical data and safely reassesses old writer-conflict states', async t => {
  const { a, b, server } = await fixture(t);
  await a.sync.connect();
  await adopt(b);
  await a.add('shared');
  a.transport.beforeUpload = async () => {
    const { pending } = (await a.db.driveSync.capture()).sync;
    server.seed('same', { ...pending, id: 'writer-tip', version: '2', name: 'writer backup' });
    throw new DriveError('Stale parent.', 'conflict', 409);
  };
  assert.equal((await a.sync.now()).phase, 'synced');
  assert.equal(server.uploads.length, 1);
  assert.equal((await a.db.driveSync.baseline()).pending, undefined);
  assert.equal((await a.db.driveSync.baseline()).id, 'writer-tip');

  await b.add('own edit');
  await b.db.driveSync.update(undefined, sync => ({ ...sync, blocked: 'writer-conflict' }));
  const conflict = await b.sync.now();
  assert.equal(conflict.phase, 'conflict');
  await b.add('later edit');
  const reviewed = await b.sync.download('writer-tip', conflict.revision);
  assert.equal(reviewed.phase, 'conflict');
  assert.deepEqual(await b.ids(), ['later edit', 'own edit']);
  assert.deepEqual(await a.ids(), ['shared']);
  assert.equal(b.recovery.length, 0);
  assert.equal(server.uploads.length, 1);
});

test('desktop falls back after a connection refusal and uses the writer on the next change', async t => {
  const { a, server } = await fixture(t);
  const writerAttempts = [];
  a.transport.uploadRoute = () => 'writer';
  a.transport.uploadDirect = a.transport.upload.bind(a.transport);
  a.transport.upload = (...args) => {
    writerAttempts.push(args[1]);
    if (writerAttempts.length === 1) throw new DriveError('Refused.', 'writer-unreachable');
    return a.transport.uploadDirect(...args);
  };
  await a.sync.connect();
  await until(() => a.sync.status().phase === 'synced');
  assert.equal(a.sync.status().lastTransfer.directFallback, true);
  assert.equal(server.uploads[0].id, writerAttempts[0].id);

  await a.add('via writer');
  await a.sync.now();
  await until(() => a.sync.status().phase === 'synced');
  assert.equal(a.sync.status().lastTransfer.directFallback, false);
  assert.equal(writerAttempts.length, 2);
  assert.equal(writerAttempts[1].parent, writerAttempts[0].id);
  assert.equal(server.uploads.length, 2);
});

test('desktop preserves an uncertain writer upload across restart and never falls back for it', async t => {
  const { a, server } = await fixture(t);
  await a.sync.connect();
  const originalUpload = a.transport.upload.bind(a.transport);
  a.transport.uploadRoute = () => 'writer';
  a.transport.uploadDirect = () => assert.fail('Unsafe direct fallback');
  let attempt;
  a.transport.upload = (_account, snapshot) => {
    attempt = snapshot;
    throw new DriveError('Response lost after dispatch.', 'retry');
  };
  await a.add('submitted');
  assert.equal((await a.sync.now()).phase, 'retry');
  await a.close();
  await a.start();
  a.transport.upload = (_account, snapshot) => {
    assert.equal(snapshot.id, attempt.id);
    throw new DriveError('Refused.', 'writer-unreachable');
  };
  assert.equal((await a.sync.checkOnOpen()).phase, 'retry');
  assert.equal((await a.db.driveSync.baseline()).pending.route, 'writer');
  await originalUpload({ accountId: 'same' }, attempt, true);
  await a.sync.checkOnOpen();
  await until(() => a.sync.status().phase === 'synced');
  assert.equal(server.uploads.length, 2);
});

test('desktop rechecks the Drive parent before fallback and never falls back on auth', async t => {
  const { a, server } = await fixture(t);
  await a.sync.connect();
  const initial = server.uploads[0];
  a.transport.uploadRoute = () => 'writer';
  a.transport.uploadDirect = () => assert.fail('Unexpected direct upload');
  a.transport.upload = () => { throw new DriveError('Reconnect.', 'auth', 401); };
  await a.add('local');
  assert.equal((await a.sync.now()).phase, 'auth');
  assert.equal(server.uploads.length, 1);

  // Simulate a fresh writer request and a competing Drive write before fallback.
  await a.db.driveSync.update(undefined, sync => ({ ...sync, pending: null }));
  a.transport.upload = () => {
    server.seed('same', {
      ...initial, id: 'advanced', parent: initial.id, version: '2', name: 'Drive backup',
    });
    throw new DriveError('Refused.', 'writer-unreachable');
  };
  assert.equal((await a.sync.now()).phase, 'conflict');
  assert.deepEqual(await a.ids(), ['local']);
  assert.equal(server.uploads.length, 1);
});


test('a stale response cannot automatically retry against the same parent', async t => {
  const { a, server } = await fixture(t);
  await a.sync.connect();
  let requests = 0;
  a.transport.beforeUpload = () => {
    requests++;
    throw new DriveError('Stale parent.', 'conflict', 409);
  };
  await a.add('local');
  assert.equal((await a.sync.now()).phase, 'conflict');
  await a.close();
  await a.start();
  assert.equal((await a.sync.checkOnOpen()).phase, 'conflict');
  assert.equal(requests, 1);
  assert.equal(server.uploads.length, 1);
});

test('restore checks the revision again after writing the recovery copy', async t => {
  const { a, b } = await fixture(t);
  await a.sync.connect();
  await adopt(b);
  await a.add('remote');
  await a.sync.now();
  await b.add('local');
  const conflict = await b.sync.now();
  b.afterRecovery = () => b.add('saved during recovery');
  const result = await b.sync.download(conflict.snapshots[0].id, conflict.revision);
  assert.equal(result.phase, 'waiting');
  assert.deepEqual(await b.ids(), ['local', 'saved during recovery']);
  assert.equal(b.recovery.length, 1);
  assert.deepEqual(await a.ids(), ['remote']);
});

test('lagging Drive metadata after a confirmed upload preserves follow-up desktop edits', async t => {
  const { a, b, server } = await fixture(t);
  await a.sync.connect();
  await adopt(b);
  const old = (await a.transport.list({ accountId: 'same' }))[0];
  const list = a.transport.list.bind(a.transport);
  const find = a.transport.find.bind(a.transport);
  let lag = false;
  a.transport.list = account => lag ? [old] : list(account);
  a.transport.find = (account, fileId) => lag ? old : find(account, fileId);
  a.transport.beforeDownload = () => assert.fail('Desktop should not read its superseded backup');
  a.transport.afterUpload = () => { lag = true; };

  await a.add('uploaded from desktop');
  await a.sync.now();
  delete a.transport.afterUpload;
  await b.sync.now();
  assert.deepEqual(await b.ids(), ['uploaded from desktop']);

  const baseline = await a.db.driveSync.baseline();
  assert.equal((await a.sync.now()).phase, 'retry');
  assert.equal((await a.db.driveSync.baseline()).id, baseline.id);
  await a.add('new local edit');
  assert.equal((await a.sync.now()).phase, 'retry');
  assert.deepEqual(await a.ids(), ['new local edit', 'uploaded from desktop']);
  assert.equal(server.uploads.length, 2);

  lag = false;
  await a.sync.now();
  await until(() => a.sync.status().phase === 'synced');
  assert.equal(server.uploads.length, 3);
  assert.equal(server.uploads.at(-1).parent, baseline.id);
});

test('Drive comparison groups differences and shows years when month names could repeat', () => {
  const { comparisonCopy, compareCopies } = require('../../features/drive-sync/changes');
  const { backupText } = require('../../features/backup/format');
  const category = { value: 'food@__system/category__', label: 'Food', icon: 'restaurant', colorLight: '#ffeeee' };
  const entry = { id: 'coffee', target: 'Coffee', type: 'expense', value: 10, source: category.value };
  const month = (month, rawInput) => ({ month, rawInput, lastUpdated: '-' });
  const globalBudget = { id: 'food', name: 'Food budget', budget: 50, isGlobal: true };
  const data = {
    expenseCategories: [category], globalEnvelopes: [globalBudget], fixCosts: [],
    trackedCategories: { targetSurplus: 0, trackingCategories: [] }, essentialCategories: [], logs: {},
    monthlyData: { '2025-01': month('2025-01', [entry]) },
  };
  const local = comparisonCopy(backupText(data));
  function compare(laterMonth) {
    return compareCopies(local, comparisonCopy(backupText({
      ...data,
      expenseCategories: [{ ...category, colorLight: '#aabbcc' }],
      globalEnvelopes: [{ ...globalBudget, budget: 60 }],
      monthlyData: {
        '2025-01': month('2025-01', [{ ...entry, value: 12, lastEditedAt: 123 }]),
        [laterMonth]: month(laterMonth, [{ ...entry, id: 'tea', target: 'Tea' }]),
      },
    })));
  }

  const result = compare('2026-02');
  assert.deepEqual(result.groups.map(group => group.name), ['Entries', 'Budgets', 'Categories']);
  assert.deepEqual(result.groups[0].rows[0].fields, [{ label: 'Amount', local: 10, drive: 12 }]);
  assert.equal(result.groups[0].rows[1].local, false);
  assert.deepEqual(result.groups[1].rows[0].fields, [{ label: 'Limit', local: 50, drive: 60 }]);
  assert.deepEqual(result.groups[2].rows[0].fields, [{ label: 'Light colour', local: '#ffeeee', drive: '#aabbcc' }]);
  assert.equal(result.showYear, true);
  assert.equal(compare('2026-01').showYear, true);
  assert.equal(compare('2025-12').showYear, false);
  const historyOnly = comparisonCopy(backupText({
    ...data, logs: { '2025-01': { coffee: [{ timestamp: '2025-01-15', value: 8 }] } },
  }));
  assert.deepEqual(compareCopies(local, historyOnly).groups, []);

  const withLimits = limits => comparisonCopy(backupText({
    ...data, globalEnvelopes: [{ ...globalBudget, ...limits }],
  }));
  const limits = compareCopies(
    withLimits({ limitChanges: { '2025-01': 100, '2026-12': 230 } }),
    withLimits({ limitChanges: { '2025-01': 100, '2026-12': 250 }, monthlyOverrides: { '2026-12': 275 } }),
  );
  assert.deepEqual(limits.groups[0].rows[0].fields, [
    { label: 'Limit from', month: '2026-12', local: 230, drive: 250 },
    { label: 'One-time limit for', month: '2026-12', local: 'Uses recurring limit (230)', drive: 275 },
  ]);
  assert.deepEqual(compareCopies(local, withLimits({ limitChanges: { '2026-12': 230 } })).groups[0].rows[0].fields, [
    { label: 'Limit from', month: '2026-12', local: undefined, drive: 230 },
  ]);
  assert.deepEqual(compareCopies(
    withLimits({ startsIn: '2026-12' }), withLimits({ startsIn: '2027-01' }),
  ).groups[0].rows[0].fields, [
    { kind: 'month', label: 'Starts in', local: '2026-12', drive: '2027-01' },
  ]);
});

test('Drive comparison names tracking settings and distinguishes entry and budget assignments', () => {
  const { comparisonCopy, compareCopies } = require('../../features/drive-sync/changes');
  const { backupText } = require('../../features/backup/format');
  const food = 'food@__system/category__';
  const otherFood = 'other-food@__system/category__';
  const parent = { id: 'parent', target: 'Meals', type: 'expense', value: 10 };
  const coffee = { id: 'coffee', target: 'Coffee', type: 'expense', value: 5 };
  const rawInput = (source, envelopeId, snackSource) => [
    parent, { ...coffee, source, envelopeId }, { ...coffee, id: 'snack', target: 'Snack', source: snackSource },
  ];
  const copy = (currency, avgIncome, targetSpending, essentialCategories, entries) => comparisonCopy(backupText({
    selectedCurrency: currency,
    expenseCategories: [{ value: food, label: 'Food' }, { value: otherFood, label: 'Food' }],
    trackedCategories: {
      targetSurplus: 0, avgIncome, trackingCategories: [{ name: food, targetSpending }, { name: 'Rent', targetSpending: 500 }],
    },
    essentialCategories, fixCosts: [], logs: {},
    globalEnvelopes: [{ id: 'recurring', name: 'Meals', budget: 50 }],
    monthlyData: {
      '2026-12': {
        month: '2026-12', lastUpdated: '-', rawInput: entries,
        envelopes: [{ id: 'monthly', name: 'Meals', budget: 50 }],
      },
    },
  }));
  const result = compareCopies(
    copy('EUR', 1000, 100, [], rawInput(food, 'recurring', food)),
    copy('USD', 1200, 120, [food], rawInput('Meals', 'monthly', otherFood)),
  );
  const [entries, other] = result.groups;
  assert.deepEqual(entries.rows.map(row => row.fields), [
    [
      { label: 'Category', local: { ID: food, Name: 'Food', context: 'Category 1' }, drive: undefined },
      { label: 'Linked entry', local: undefined, drive: 'Meals' },
      { label: 'Budget', local: 'Meals (Recurring)', drive: 'Meals (This month)' },
    ],
    [{ label: 'Category', local: 'Food (Category 1)', drive: 'Food (Category 2)' }],
  ]);
  assert.deepEqual(other.rows.map(({ name, fields }) => ({ name, fields })), [
    { name: 'Food', fields: [{ label: 'Spending target', local: 100, drive: 120 }] },
    { name: 'Settings and tracking', fields: [
      { label: 'Currency', local: 'EUR', drive: 'USD' },
      { label: 'Average income', local: 1000, drive: 1200 },
      { kind: 'order', label: 'Essential categories', local: [], drive: [{ ID: food, Name: 'Food' }] },
    ] },
  ]);
});

test('Drive comparison reports display order separately for each reordered month', () => {
  const { comparisonCopy, compareCopies } = require('../../features/drive-sync/changes');
  const { backupText } = require('../../features/backup/format');
  const month = (month, ...names) => ({
    month,
    lastUpdated: '-',
    rawInput: names.map(name => ({ id: name, target: name, type: 'expense', value: 10 })),
  });
  const copy = (...months) => comparisonCopy(backupText({
    expenseCategories: [], globalEnvelopes: [], fixCosts: [],
    trackedCategories: { targetSurplus: 0, trackingCategories: [] }, essentialCategories: [], logs: {},
    monthlyData: Object.fromEntries(months.map(data => [data.month, data])),
  }));
  const unchanged = month('2025-02', 'Fuel', 'Parking');
  const local = copy(month('2025-01', 'Coffee', 'Tea'), unchanged, month('2026-03', 'Bus', 'Train'));
  const drive = copy(month('2025-01', 'Tea', 'Coffee'), unchanged, month('2026-03', 'Train', 'Bus'));

  const result = compareCopies(local, drive);
  assert.equal(result.showYear, true);
  const order = (month, local, drive) => {
    const items = names => names.map(Name => ({ ID: JSON.stringify([month, Name]), Name }));
    return { kind: 'order', label: 'Order', local: items(local), drive: items(drive) };
  };
  assert.deepEqual(result.groups, [{
    name: 'Entries',
    rows: [
      { key: 'order:2025-01', name: 'Display order', month: '2025-01', local: true, drive: true,
        fields: [order('2025-01', ['Coffee', 'Tea'], ['Tea', 'Coffee'])] },
      { key: 'order:2026-03', name: 'Display order', month: '2026-03', local: true, drive: true,
        fields: [order('2026-03', ['Bus', 'Train'], ['Train', 'Bus'])] },
    ],
  }]);
});

test('comparison attributes deletions to the side that removed a synced item', () => {
  const { comparisonKeys, compareCopies } = require('../../features/drive-sync/changes');
  const entry = name => ({ key: name, name, fields: { Name: name } });
  const baseline = comparisonKeys({ Entries: [entry('Coffee'), entry('Fuel')] });
  const local = { Entries: [entry('Fuel'), entry('Groceries')] };
  const drive = { Entries: [entry('Coffee'), entry('Parking')] };
  assert.deepEqual(compareCopies(local, drive, baseline).groups[0].rows.map(row => [row.name, row.difference]), [
    ['Coffee', { kind: 'deleted', side: 'local' }],
    ['Fuel', { kind: 'deleted', side: 'drive' }],
    ['Groceries', { kind: 'added', side: 'local' }],
    ['Parking', { kind: 'added', side: 'drive' }],
  ]);
  assert(compareCopies(local, drive).groups[0].rows.every(row => row.difference === undefined));
});

test('comparison highlights edits on the side that changed each synced item', () => {
  const { comparisonKeys, compareCopies } = require('../../features/drive-sync/changes');
  const entry = (name, Amount) => ({ key: name, name, fields: { Amount } });
  const baseline = comparisonKeys({ Entries: [entry('Coffee', 2), entry('Fuel', 30), entry('Lunch', 10)] });
  const local = { Entries: [entry('Coffee', 3), entry('Fuel', 30), entry('Lunch', 12)] };
  const drive = { Entries: [entry('Coffee', 2), entry('Fuel', 40)] };
  const rows = compareCopies(local, drive, baseline).groups[0].rows;
  assert.deepEqual(rows.map(row => [row.name, row.editedSides]), [
    ['Coffee', { local: true, drive: false }],
    ['Fuel', { local: false, drive: true }],
    ['Lunch', { local: true, drive: false }],
  ]);
  assert.deepEqual(rows[2].difference, { kind: 'deleted', side: 'drive' });

  const previous = { Entries: ['Coffee', 'Fuel', 'Lunch'] };
  const legacyRows = compareCopies(local, drive, previous).groups[0].rows;
  assert.equal(legacyRows[0].editedSides, undefined);
  assert.deepEqual(legacyRows[2].difference, { kind: 'deleted', side: 'drive' });
});
