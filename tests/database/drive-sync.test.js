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
          saveRecovery: text => recovery.push(text),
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
  await b.sync.export(b.sync.status().snapshots[0].id);
  assert.equal(b.exports.length, 1);
  assert.equal(JSON.parse(b.exports[0]).data.monthlyData['2026-12'].rawInput[0].id, 'remote');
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
  await googleDrive({ directory }).upload(account, upload, false);
});
