const assert = require('node:assert/strict');
const { createServer: httpServer, request: httpRequest, Agent } = require('node:http');
const { Duplex } = require('node:stream');
const { test } = require('node:test');
const { createHash, randomUUID } = require('node:crypto');
const { mkdtemp, mkdir, readFile, readdir, rm, stat, writeFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { createServer } = require('../../web/server');
const { createLanApi } = require('../../scripts/web-dev-api.cjs');
const { createWorkspaces } = require('../../web/account-workspaces');
const { createWriter } = require('../../features/drive-sync/upload-coordinator');
const { createWebOAuth } = require('../../web/oauth');
const { DriveError } = require('../../features/drive-sync/google-drive-api');
const { createDriveSync } = require('../../features/drive-sync/sync');
const { openDatabase } = require('../../features/database/database');

const publicOrigin = 'http://localhost:8080';

function fakeDrive() {
  const files = new Map();
  const lists = new Map();
  const downloads = new Map();
  const uploads = [];
  let listError;
  let uploadFailure;
  let beforeList;
  let beforeDownload;
  const key = (account, file) => account + ':' + file;
  const redact = ({ text, ...metadata }) => metadata;
  return {
    uploads, lists, downloads,
    beforeList(callback) { beforeList = callback; },
    beforeDownload(callback) { beforeDownload = callback; },
    failList(error) { listError = error; },
    failUpload(callback) { uploadFailure = callback; },
    async list({ accountId }) {
      lists.set(accountId, (lists.get(accountId) ?? 0) + 1);
      await beforeList?.();
      if (listError) throw listError;
      return [...files].filter(([id]) => id.startsWith(accountId + ':')).map(([, file]) => redact(file));
    },
    async find({ accountId }, fileId) {
      const file = files.get(key(accountId, fileId));
      return file ? redact(file) : null;
    },
    async reserveId() { return randomUUID(); },
    async download({ accountId }, fileId) {
      await beforeDownload?.();
      downloads.set(accountId, (downloads.get(accountId) ?? 0) + 1);
      return files.get(key(accountId, fileId)).text;
    },
    async upload({ accountId }, snapshot, replace) {
      const store = () => files.set(key(accountId, snapshot.fileId), {
        ...snapshot, version: '2', createdTime: '2026-01-01', name: 'Backup',
      });
      uploads.push({ accountId, ...snapshot, replace });
      if (uploadFailure) return uploadFailure(store);
      store();
    },
    delete(accountId, fileId) { files.delete(key(accountId, fileId)); },
  };
}

async function fixture(t, { canWrite = () => true, pollInterval = 15000, lease = 45000, idle = 60000, lan = false } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'sankey-http-test-'));
  const temporary = join(root, 'temporary');
  const journal = join(root, 'journal');
  const angular = join(root, 'angular');
  await mkdir(temporary);
  const drive = fakeDrive();
  let http;
  let app;
  async function stop() {
    await app.close();
  }
  async function start() {
    app = lan ? createLanApi({ origin: publicOrigin, journal }) : createServer({
      origin: publicOrigin, temporary, journal, angular, canWrite, pollInterval, lease, idle,
      driveFor: () => drive, desktopDrive: drive, desktopIdentity: async bearer => bearer,
      oauth: {
        begin() {
          const state = randomUUID();
          return { verifier: 'fixture-verifier', state, url: '/fake-google?state=' + state };
        },
        async complete(code, verifier) {
          assert.equal(verifier, 'fixture-verifier');
          return { accountId: code, email: code + '@example.test' };
        },
      },
    });
    http = httpServer(app.server);
  }
  await start();
  t.after(async () => { await stop(); await rm(root, { force: true, recursive: true }); });

  // Exercise Node's HTTP parser and Express routing without opening a listening port.
  function send(path, { method = 'GET', body, headers = {} } = {}) {
    return new Promise((resolve, reject) => {
      const pair = () => new Duplex({ read() {} });
      const incoming = pair();
      const outgoing = pair();
      incoming._write = (chunk, _encoding, done) => { outgoing.push(chunk); done(); };
      outgoing._write = (chunk, _encoding, done) => { incoming.push(chunk); done(); };
      incoming._final = done => { outgoing.push(null); done(); };
      outgoing._final = done => { incoming.push(null); done(); };
      const agent = new Agent({ keepAlive: false });
      agent.createConnection = () => outgoing;
      http.emit('connection', incoming);
      const req = httpRequest({ hostname: 'localhost', method, path, agent,
        headers: { 'Content-Type': 'application/json', ...headers } }, res => {
        const chunks = [];
        res.on('data', chunk => chunks.push(chunk));
        res.on('end', () => {
          const content = Buffer.concat(chunks).toString();
          const responseHeaders = new Headers();
          for (let i = 0; i < res.rawHeaders.length; i += 2) {
            responseHeaders.append(res.rawHeaders[i], res.rawHeaders[i + 1]);
          }
          resolve({ status: res.statusCode, headers: responseHeaders, json: async () => JSON.parse(content) });
          agent.destroy();
          incoming.destroy();
        });
        res.on('error', reject);
      });
      req.on('error', reject);
      req.end(body === undefined ? undefined : JSON.stringify(body));
    });
  }

  async function signIn(account) {
    const login = await send('/oauth/login');
    const flowCookie = login.headers.getSetCookie()[0].split(';')[0];
    // Use the fixture's real OAuth state endpoint with a mock provider.
    const flow = await send('/oauth/callback?state=bad&code=' + account, { headers: { cookie: flowCookie } });
    assert.equal(flow.headers.get('location'), '/?signin=failed');
    const next = await send('/oauth/login');
    const cookie = next.headers.getSetCookie()[0].split(';')[0];
    const state = new URL(next.headers.get('location'), publicOrigin).searchParams.get('state');
    const callback = await send('/oauth/callback?' + new URLSearchParams({ state, code: account }), { headers: { cookie } });
    const sessionHeader = callback.headers.getSetCookie().at(-1);
    assert.match(sessionHeader, /; HttpOnly; SameSite=Lax/);
    assert.match(sessionHeader, /; Max-Age=604800;/);
    const sessionCookie = sessionHeader.split(';')[0];
    const session = await send('/api/session', { headers: { cookie: sessionCookie } });
    assert.equal(session.status, 200);
    const { binding } = await session.json();
    return { cookie: sessionCookie, binding };
  }
  function browser(session) {
    const headers = { origin: publicOrigin, cookie: session.cookie, 'x-easy-sankey-session': session.binding };
    const tab = randomUUID();
    const post = (path, body) => send('/api/' + path, { method: 'POST', headers, body });
    return {
      activity: async (mode = 'open') => (await post('activity', { tab, mode })).json(),
      op: (name, input, expected, writeId = randomUUID()) => post('operation/' + name, { input, expected, writeId }),
      post,
    };
  }
  function desktop(accountId, snapshot, replace, bearer = accountId) {
    return send('/api/desktop/upload', {
      method: 'POST', headers: { Authorization: 'Bearer ' + bearer }, body: { accountId, snapshot, replace },
    });
  }
  return { send, signIn, browser, drive, desktop, temporary, journal, angular, restart: async () => { await stop(); await start(); } };
}

test('opens the LAN development workspace over HTTP without Google sign-in', async t => {
  const { send, restart } = await fixture(t, { lan: true });
  const host = '192.168.1.10:3030';
  async function openWorkspace() {
    const session = await send('/api/session', { headers: { host } });
    const { binding } = await json(session);
    const headers = {
      host, origin: 'http://' + host,
      cookie: session.headers.getSetCookie()[0].split(';')[0],
      'x-easy-sankey-session': binding,
    };
    const body = { tab: randomUUID(), mode: 'open' };
    const activity = () => send('/api/activity', { method: 'POST', headers, body });
    const { ready, snapshot } = await json(await activity());
    assert.equal(ready, true);
    assert.equal((await send('/api/activity', {
      method: 'POST', headers: { ...headers, origin: publicOrigin }, body,
    })).status, 403);
    return (name, input) => send('/api/operation/' + name, {
      method: 'POST', headers, body: { input, expected: snapshot, writeId: randomUUID() },
    });
  }
  const save = await openWorkspace();
  const response = await json(await save('months:save', newMonth));
  assert.equal(response.value.value.entries[0].target, 'Coffee');
  await restart();
  const read = await openWorkspace();
  const saved = await json(await read('months:get', month));
  assert.equal(saved.value.entries[0].target, 'Coffee');
});

async function json(response, status = 200) {
  const body = await response.json();
  assert.equal(response.status, status, JSON.stringify(body));
  return body;
}

const month = '2026-12';
const newMonth = {
  month, entries: [{ id: 'coffee', target: 'Coffee', type: 'expense', value: 4, isFixCost: false }],
  lastUpdated: '2026-12-01T12:00:00.000Z',
};

test('authorizes finance operations and shares initialization, defaults, and handlers', async t => {
  const f = await fixture(t);
  assert.equal((await f.send('/api/session')).status, 401);
  const request = { method: 'POST', headers: { origin: publicOrigin }, body: {} };
  assert.equal((await f.send('/api/operation/status', request)).status, 401);
  assert.equal((await f.send('/api/operation/status', { ...request, headers: { origin: 'https://other.example' } })).status, 403);
  const session = await f.signIn('alice');
  const a = f.browser(session);
  const b = f.browser(session);
  const [first, second] = await Promise.all([a.activity(), b.activity()]);
  assert.equal(first.ready, true);
  assert.equal(first.snapshot, second.snapshot);
  assert.equal(f.drive.uploads.length, 1);
  const defaults = openDatabase(join(f.temporary, 'desktop-reference.sqlite'));
  await defaults.initialize({});
  try {
    assert.deepEqual((await json(await a.op('categories:list'))).value, await defaults.crud.categories.list());
    assert.deepEqual((await json(await a.op('settings:list'))).value, await defaults.crud.settings.list());
  } finally { await defaults.close(); }
  for (const operation of ['drive:connect', 'state:initialize', 'state:export-file', 'state:snapshot']) {
    assert.equal((await a.op(operation)).status, 404);
  }
  assert.equal((await a.op('months:get', '2026-13')).status, 400);
  const saved = await json(await a.op('months:save', newMonth, first.snapshot));
  assert.equal(saved.value.value.entries[0].target, 'Coffee');
  const syncBy = Date.now() + 5000;
  while (f.drive.uploads.length < 2 && Date.now() < syncBy) await delay(50);
  assert.equal(f.drive.uploads.length, 2, 'the first web edit uploads in the background');
  const desktop = openDatabase(join(f.temporary, 'new-desktop.sqlite'));
  const credential = { accountId: 'alice' };
  const sync = createDriveSync({
    database: desktop.driveSync, drive: { ...f.drive, credentials: { read: () => credential } },
    restored() {},
  });
  try {
    await desktop.initialize({});
    await desktop.driveSync.update(undefined, () => ({ ...credential, id: null, hash: null }));
    assert.equal((await sync.now()).phase, 'synced');
    assert.equal((await desktop.crud.months.get(month)).entries[0].target, 'Coffee');
  } finally {
    await sync.close();
    await desktop.close();
  }
  const other = f.browser(await f.signIn('bob'));
  await other.activity();
  assert.equal((await json(await other.op('months:get', month))).value, null);
  const mismatched = f.browser({ ...session, binding: 'wrong' });
  assert.equal((await mismatched.op('months:get', month)).status, 401);
  assert.equal((await a.post('signout', {})).status, 204);
  assert.equal((await json(await b.op('months:get', month), 401)).phase, 'session');
});

test('a Drive update during review requires comparing the new snapshot before resolution', async t => {
  const f = await fixture(t);
  const browser = f.browser(await f.signIn('alice'));
  const { snapshot } = await browser.activity();
  const saved = await json(await browser.op('months:save', newMonth, snapshot));
  const initial = f.drive.uploads[0];
  const replace = async (parent, currency) => {
    const data = JSON.parse(initial.text);
    data.data.selectedCurrency = currency;
    const candidate = { ...initial, id: randomUUID(), parent, text: JSON.stringify(data) };
    assert.equal((await f.desktop('alice', candidate, true)).status, 204);
    return candidate;
  };

  const first = await replace(initial.id, 'EUR');
  await json(await browser.post('sync', { mode: 'retry' }));
  const review = { snapshot: first.id, expected: saved.snapshot };
  await json(await browser.post('sync/compare', review));

  const latest = await replace(first.id, 'GBP');
  const stale = await json(await browser.post('sync', { ...review, mode: 'download' }));
  assert.equal(stale.conflictSnapshot, latest.id);
  assert.equal(stale.snapshot, saved.snapshot);
  assert.equal(stale.recovery, undefined);
  assert.equal((await browser.post('sync/compare', review)).status, 409);

  const refreshed = await json(await browser.post('sync/compare', { ...review, snapshot: latest.id }));
  const settings = refreshed.groups.find(group => group.name === 'Other changes');
  assert.ok(settings.rows.some(row => row.fields.some(field => field.drive === 'GBP')));
});

test('preserves local edits when a desktop upload advances Drive and rejects stale browser edits', async t => {
  const f = await fixture(t);
  const browser = f.browser(await f.signIn('alice'));
  const { snapshot } = await browser.activity();
  const initial = f.drive.uploads[0];
  const data = JSON.parse(initial.text);
  data.data.selectedCurrency = 'EUR';
  const candidate = { ...initial, id: randomUUID(), parent: initial.id, text: JSON.stringify(data) };
  assert.equal((await f.desktop('alice', candidate, true, 'bob')).status, 401);
  const saved = await json(await browser.op('months:save', newMonth, snapshot));
  assert.notEqual(saved.snapshot, snapshot);
  assert.equal((await f.desktop('alice', candidate, true)).status, 204);
  const conflict = await json(await browser.post('sync', { mode: 'retry' }));
  assert.equal(conflict.phase, 'conflict');
  assert.equal(conflict.pending, true);
  assert.equal(conflict.conflictSnapshot, candidate.id);
  const compare = { snapshot: candidate.id, expected: saved.snapshot };
  const downloads = f.drive.downloads.get('alice');
  const listRequests = f.drive.lists.get('alice');
  const comparison = await json(await browser.post('sync/compare', compare));
  assert.equal(f.drive.downloads.get('alice'), downloads);
  assert.equal(f.drive.lists.get('alice'), listRequests);
  assert.deepEqual(comparison.groups.map(group => group.name), ['Entries', 'Other changes']);
  const [entry] = comparison.groups[0].rows;
  assert.equal(entry.name, 'Coffee');
  assert.equal(entry.local, true);
  assert.equal(entry.drive, false);
  assert.equal((await browser.post('sync/compare', { ...compare, expected: snapshot })).status, 409);

  let releaseCheck;
  let startCheck;
  const gate = new Promise(resolve => { releaseCheck = resolve; });
  const checking = new Promise(resolve => { startCheck = resolve; });
  f.drive.beforeList(async () => { startCheck(); await gate; });
  try {
    await browser.activity('focus');
    await checking;
    const duringCheck = await browser.activity('heartbeat');
    assert.equal(duringCheck.busy, true);
    assert.equal(duringCheck.phase, 'conflict');
    assert.equal(duringCheck.conflictSnapshot, candidate.id);
  } finally {
    f.drive.beforeList(undefined);
    releaseCheck();
  }

  assert.equal(f.drive.uploads.length, 2);
  assert.equal((await browser.op('settings:set', { key: 'selectedCurrency', value: 'EUR' }, snapshot)).status, 409);
  assert.equal((await json(await browser.op('months:get', month))).value.entries[0].target, 'Coffee');
  const exactBackup = (await json(await browser.op('state:export'))).value;
  const resolved = await json(await browser.post('sync', { mode: 'download', snapshot: candidate.id, expected: saved.snapshot }));
  assert.equal(resolved.pending, false);
  assert.equal((await json(await browser.op('settings:list'))).value.value.selectedCurrency, 'EUR');
  const accountDirectory = createHash('sha256').update('alice').digest('hex');
  const path = join(f.journal, 'workspaces', accountDirectory, 'recovery', resolved.recovery + '.json');
  assert.equal(await readFile(path, 'utf8'), exactBackup);
  assert.equal((await stat(path)).mode & 0o777, 0o600);

  await f.restart();
  const owner = f.browser(await f.signIn('alice'));
  const [backup] = await json(await owner.post('recovery', {}));
  assert.equal(backup.id, resolved.recovery);
  assert.ok(Number.isFinite(Date.parse(backup.createdAt)));
  assert.equal((await json(await owner.post('recovery', { id: backup.id }))).text, exactBackup);
  assert.equal((await owner.post('recovery', { id: '../' + backup.id })).status, 400);
  const other = f.browser(await f.signIn('bob'));
  assert.deepEqual(await json(await other.post('recovery', {})), []);
  assert.equal((await other.post('recovery', { id: backup.id })).status, 404);
});

test('opening a tab loads the saved workspace while a newer Drive backup downloads', async t => {
  const f = await fixture(t, { pollInterval: 60000 });
  const session = await f.signIn('alice');
  const browser = f.browser(session);
  const first = await browser.activity();
  assert.equal(first.ready, true);
  const firstSettings = await json(await browser.op('settings:list', undefined, first.snapshot));
  const initial = f.drive.uploads[0];
  const data = JSON.parse(initial.text);
  const currency = firstSettings.value.value.selectedCurrency === 'EUR' ? 'GBP' : 'EUR';
  data.data.selectedCurrency = currency;
  const desktop = { ...initial, parent: initial.id, id: randomUUID(), text: JSON.stringify(data) };
  await f.restart();
  assert.equal((await f.desktop('alice', desktop, true)).status, 204);

  const second = f.browser(await f.signIn('alice'));
  const release = Promise.withResolvers();
  f.drive.beforeDownload(() => release.promise);
  try {
    const reopened = await Promise.race([second.activity(), delay(2000, undefined, { ref: false })]);
    assert.ok(reopened?.ready, 'startup returned before the Drive download completed');
    assert.equal(reopened.snapshot, first.snapshot);
    assert.equal(reopened.phase, 'checking');
    const settings = await json(await second.op('settings:list', undefined, reopened.snapshot));
    assert.deepEqual(settings.value, firstSettings.value);
  } finally { release.resolve(); }

  const deadline = Date.now() + 2000;
  let updated = await second.activity('heartbeat');
  while (updated.snapshot === first.snapshot && Date.now() < deadline) {
    await delay(10);
    updated = await second.activity('heartbeat');
  }
  assert.notEqual(updated.snapshot, first.snapshot);
  assert.equal((await json(await second.op('settings:list', undefined, updated.snapshot))).value.value.selectedCurrency, currency);
});

test('an edit saved during the startup Drive check is preserved for conflict review', async t => {
  const f = await fixture(t, { pollInterval: 60000 });
  await f.browser(await f.signIn('alice')).activity();
  const initial = f.drive.uploads[0];
  const data = JSON.parse(initial.text);
  data.data.selectedCurrency = data.data.selectedCurrency === 'EUR' ? 'GBP' : 'EUR';
  const desktop = { ...initial, parent: initial.id, id: randomUUID(), text: JSON.stringify(data) };
  await f.restart();
  assert.equal((await f.desktop('alice', desktop, true)).status, 204);

  const browser = f.browser(await f.signIn('alice'));
  const downloading = Promise.withResolvers();
  const release = Promise.withResolvers();
  f.drive.beforeDownload(async () => { downloading.resolve(true); await release.promise; });
  let saved;
  try {
    const opened = await Promise.race([browser.activity(), delay(2000, undefined, { ref: false })]);
    assert.ok(opened?.ready, 'startup returned before the Drive download completed');
    assert.ok(await Promise.race([downloading.promise, delay(2000, undefined, { ref: false })]), 'Drive download started');
    saved = await json(await browser.op('months:save', newMonth, opened.snapshot));
  } finally { release.resolve(); }

  const deadline = Date.now() + 6000;
  let conflict = await browser.activity('heartbeat');
  while (conflict.phase !== 'conflict' && Date.now() < deadline) {
    await delay(50);
    conflict = await browser.activity('heartbeat');
  }
  assert.equal(conflict.snapshot, saved.snapshot);
  assert.equal(conflict.conflictSnapshot, desktop.id);
  assert.equal(conflict.pending, true);
  assert.equal((await json(await browser.op('months:get', month))).value.entries[0].target, 'Coffee');
  assert.equal(f.drive.uploads.length, 2);
});

test('visible tabs share a poller and receive desktop data; idle accounts release SQLite', async t => {
  const f = await fixture(t, { pollInterval: 100, lease: 1200, idle: 1300 });
  const session = await f.signIn('alice');
  const a = f.browser(session);
  const b = f.browser(session);
  const opened = await a.activity();
  await b.activity();
  const initial = f.drive.uploads[0];
  const data = JSON.parse(initial.text);
  data.data.selectedCurrency = 'EUR';
  const desktop = { ...initial, parent: initial.id, id: randomUUID(), text: JSON.stringify(data) };
  assert.equal((await f.desktop('alice', desktop, true)).status, 204);
  const deadline = Date.now() + 900;
  while ((await a.activity('heartbeat')).snapshot === opened.snapshot && Date.now() < deadline) await delay(25);
  const updated = await b.activity('heartbeat');
  assert.notEqual(updated.snapshot, opened.snapshot);
  assert.equal((await json(await a.op('settings:list'))).value.value.selectedCurrency, 'EUR');
  assert.equal(f.drive.downloads.get('alice'), 1);
  const before = f.drive.lists.get('alice');
  await delay(260);
  const checks = f.drive.lists.get('alice') - before;
  assert.ok(checks >= 1 && checks <= 3, `expected one poller, got ${checks} checks`);
  await a.activity('hidden');
  await b.activity('hidden');
  await delay(125);
  const hidden = f.drive.lists.get('alice');
  await delay(250);
  assert.equal(f.drive.lists.get('alice'), hidden);
  const releaseBy = Date.now() + 5500;
  while ((await readdir(f.temporary)).length && Date.now() < releaseBy) await delay(50);
  assert.deepEqual(await readdir(f.temporary), []);
  assert.equal((await a.activity('focus')).snapshot, updated.snapshot);
  assert.equal((await json(await a.op('settings:list'))).value.value.selectedCurrency, 'EUR');
});

test('idle cleanup preserves a queued edit and releases the workspace after requests finish', async t => {
  const root = await mkdtemp(join(tmpdir(), 'sankey-workspace-lease-'));
  const drive = fakeDrive();
  let opens = 0;
  const workspaces = createWorkspaces({
    writer: createWriter({ directory: join(root, 'journal'), validateBackup: async () => {} }),
    driveFor: () => { ++opens; return drive; },
    canWrite: () => true,
    directory: join(root, 'workspaces'),
  });
  t.after(async () => { await workspaces.close(); await rm(root, { recursive: true, force: true }); });
  const session = { key: 'valid-session', credential: { accountId: 'alice' }, valid: () => true };
  const tab = randomUUID();
  const use = action => workspaces.withWorkspace(session.credential, action);
  const opened = await use(workspace => workspace.activity(session, tab, 'open'));
  await use(workspace => workspace.activity(session, tab, 'hidden'));

  const started = Promise.withResolvers();
  const release = Promise.withResolvers();
  const reading = use(workspace => workspace.read(session, async () => {
    started.resolve();
    await release.promise;
  }));
  await started.promise;
  const editing = use(workspace => workspace.save(session, opened.snapshot, randomUUID(), 'edit', db =>
    db.crud.months.save(newMonth)));
  try {
    await workspaces.sweep(Date.now() + 120000);
    assert.equal(opens, 1);
  } finally {
    release.resolve();
  }
  await reading;
  const saved = await editing;
  assert.notEqual(saved.snapshot, opened.snapshot);
  await workspaces.sweep(Date.now() + 120000);

  const reopened = await use(workspace => workspace.activity(session, tab, 'open'));
  assert.equal(opens, 2);
  assert.equal(reopened.snapshot, saved.snapshot);
  const result = await use(workspace => workspace.read(session, db => db.crud.months.get(month)));
  assert.equal(result.value.entries[0].target, 'Coffee');
});

test('incomplete listing, invalid backup, unverified accounts, and missing backups never initialize over Drive data', async t => {
  const f = await fixture(t, { canWrite: account => account !== 'readonly' });
  const a = f.browser(await f.signIn('alice'));
  f.drive.failList(new DriveError('Incomplete listing.', 'retry'));
  assert.equal((await a.activity()).phase, 'retry');
  assert.equal(f.drive.uploads.length, 0);
  f.drive.failList(undefined);
  const remote = { id: randomUUID(), fileId: randomUUID(), parent: null, text: '{"oops":true}' };
  await f.drive.upload({ accountId: 'alice' }, remote);
  assert.equal((await a.activity('focus')).phase, 'invalid');
  assert.equal(f.drive.uploads.length, 1);
  f.drive.delete('alice', remote.fileId);
  const initialized = await a.activity('focus');
  assert.equal(initialized.ready, true);
  const readonly = f.browser(await f.signIn('readonly'));
  assert.equal((await readonly.activity()).phase, 'paused');
  assert.equal(f.drive.uploads.length, 2);
  const latest = f.drive.uploads[1];
  f.drive.delete('alice', latest.fileId);
  const missing = await json(await a.post('sync', { mode: 'retry' }));
  assert.equal(missing.recoveryAvailable, true);
  assert.equal(f.drive.uploads.length, 2);
  assert.equal((await json(await a.post('sync', { mode: 'recreate' }))).ready, true);
  assert.equal(f.drive.uploads.length, 3);
});

test('acknowledges local writes before Drive, keeps saving during upload, and recovers after restart', async t => {
  const f = await fixture(t);
  const browser = f.browser(await f.signIn('alice'));
  const { snapshot } = await browser.activity();
  const writeId = randomUUID();
  let started;
  let finish;
  let commit;
  const uploading = new Promise(resolve => { started = resolve; });
  const held = new Promise(resolve => { finish = resolve; });
  f.drive.failUpload(async store => {
    commit = store;
    started();
    await held;
    throw new DriveError('Pending upstream.', 'retry');
  });
  const saved = await json(await browser.op('months:save', newMonth, snapshot, writeId));
  assert.deepEqual(await json(await browser.op('months:save', newMonth, snapshot, writeId)), saved);
  assert.equal(f.drive.uploads.length, 1);
  const sync = browser.post('sync', { mode: 'retry' });
  try {
    await uploading;
    const input = { key: 'selectedCurrency', value: 'EUR' };
    await json(await browser.op('settings:set', input, saved.snapshot));
    const backup = JSON.parse((await json(await browser.op('state:export'))).value);
    assert.equal(backup.data.selectedCurrency, 'EUR');
  } finally { finish(); }
  assert.equal((await json(await sync)).phase, 'retry');

  await f.restart();
  // Older web restores stored this marker alongside the pending upload state.
  const accountDirectory = createHash('sha256').update('alice').digest('hex');
  const persisted = openDatabase(join(f.journal, 'workspaces', accountDirectory, 'finance.sqlite'));
  try {
    await persisted.driveSync.update(undefined, current => ({ ...current, onlineOnly: true }));
  } finally { await persisted.close(); }

  const reopened = f.browser(await f.signIn('alice'));
  const pending = await reopened.activity();
  assert.equal(pending.ready, true);
  assert.equal(pending.pending, true);
  assert.equal((await json(await reopened.op('months:get', month))).value.entries[0].target, 'Coffee');
  assert.equal((await json(await reopened.op('settings:list'))).value.value.selectedCurrency, 'EUR');
  commit();
  f.drive.failUpload(undefined);
  await json(await reopened.post('sync', { mode: 'retry' }));
  const synced = await json(await reopened.post('sync', { mode: 'retry' }));
  assert.equal(synced.pending, false);
  assert.equal(JSON.parse(f.drive.uploads.at(-1).text).data.selectedCurrency, 'EUR');
});

test('retries an interrupted first creation with the same reserved IDs across restart', async t => {
  const f = await fixture(t);
  let a = f.browser(await f.signIn('alice'));
  f.drive.failUpload(() => { throw new DriveError('No response.', 'retry'); });
  assert.equal((await a.activity()).phase, 'retry');
  const attempted = f.drive.uploads[0];
  await f.restart();
  a = f.browser(await f.signIn('alice'));
  f.drive.failUpload(undefined);
  assert.equal((await a.activity()).ready, true);
  const retried = f.drive.uploads[1];
  assert.equal(retried.id, attempted.id);
  assert.equal(retried.fileId, attempted.fileId);
  assert.equal((await f.drive.list({ accountId: 'alice' })).length, 1);
});

test('writer rejects a stale replacement even when Drive listing is behind', async t => {
  const f = await fixture(t);
  const a = f.browser(await f.signIn('alice'));
  await a.activity();
  const original = f.drive.uploads[0];
  const staleList = await f.drive.list({ accountId: 'alice' });
  const advance = { ...original, parent: original.id, id: randomUUID() };
  assert.equal((await f.desktop('alice', advance, true)).status, 204);
  const writer = createWriter({ directory: f.journal });
  const lagging = { ...f.drive, list: async () => staleList };
  await assert.rejects(writer.upload(lagging, { accountId: 'alice' },
    { ...original, parent: original.id, id: randomUUID() }, true), { status: 409 });
});

test('opens a legacy desktop backup with writes disabled and runs shared forecasting', async t => {
  const f = await fixture(t, { canWrite: () => false });
  const seed = openDatabase(join(f.temporary, 'legacy-reference.sqlite'));
  await seed.initialize({ selectedCurrency: 'EUR' });
  await seed.crud.months.save(newMonth);
  await seed.crud.settings.set({ key: 'entryView', value: 'category' });
  const legacy = JSON.parse(await seed.exportBackup());
  await seed.close();
  legacy.version = 1;
  const snapshot = { id: randomUUID(), fileId: randomUUID(), parent: null, text: JSON.stringify(legacy) };
  await f.drive.upload({ accountId: 'legacy' }, snapshot);
  const tab = f.browser(await f.signIn('legacy'));
  const opened = await tab.activity();
  assert.equal(opened.ready, true);
  assert.equal(opened.writable, false);
  assert.equal((await json(await tab.op('months:get', month))).value.entries[0].target, 'Coffee');
  const backup = JSON.parse((await json(await tab.op('state:export'))).value);
  assert.equal(backup.version, 2);
  assert.equal(backup.data.selectedCurrency, 'EUR');
  assert.equal(backup.data.entryView, 'category');
  assert.equal((await tab.op('months:remove', { month }, opened.snapshot)).status, 403);
  const forecast = await json(await tab.post('forecast', { data: [1, 2, 4, 8, 9, 15, 17, 18, 19, 20, 22, 23, 24, 27, 29, 33], monthsToPredict: 2 }));
  assert.equal(forecast.forecast[0].length, 2);
  assert.equal(f.drive.uploads.length, 1);
});

test('visible web tabs use shared retry backoff after an unavailable Drive response', async t => {
  const f = await fixture(t, { pollInterval: 30 });
  const tab = f.browser(await f.signIn('alice'));
  f.drive.failList(new DriveError('Drive unavailable.', 'retry'));
  assert.equal((await tab.activity()).phase, 'retry');
  const checks = f.drive.lists.get('alice');
  await delay(145);
  assert.equal(f.drive.lists.get('alice'), checks);
  f.drive.failList(undefined);
  assert.equal((await tab.activity('focus')).ready, true);
  assert.equal(f.drive.uploads.length, 1);
});

test('serves Angular on direct routes with a no-store response', async t => {
  const f = await fixture(t);
  const direct = await f.send('/storage');
  assert.equal(direct.status, 302);
  assert.equal(direct.headers.get('location'), '/#/storage');
  assert.equal(direct.headers.get('cache-control'), 'no-store');
});

test('allows caching fingerprinted icon fonts while leaving other static files no-store', async t => {
  const f = await fixture(t);
  const base = 'assets/fonts/material-symbols';
  await mkdir(join(f.angular, base), { recursive: true });
  const font = base + '/outlined.abcdef012345.woff2';
  const stylesheet = base + '/outlined.css';
  await writeFile(join(f.angular, font), 'font');
  await writeFile(join(f.angular, stylesheet), 'stylesheet');

  const response = await f.send('/' + font);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'public, max-age=31536000, immutable');
  assert.equal((await f.send('/' + stylesheet)).headers.get('cache-control'), 'no-store');
});

test('web OAuth uses a single-use verifier and resolves identity from Google userinfo', async t => {
  const oauth = createWebOAuth({ clientId: 'web-client', clientSecret: 'server-secret', origin: publicOrigin });
  const flow = oauth.begin();
  const authorization = new URL(flow.url);
  const scope = 'https://www.googleapis.com/auth/drive.appdata';
  assert.equal(authorization.searchParams.get('redirect_uri'), publicOrigin + '/oauth/callback');
  assert.equal(authorization.searchParams.get('code_challenge'), createHash('sha256').update(flow.verifier).digest('base64url'));
  assert.equal(authorization.searchParams.get('client_secret'), null);
  t.mock.method(globalThis, 'fetch', async (input, options) => {
    if (new URL(input).hostname === 'oauth2.googleapis.com') {
      assert.equal(options.body.get('code_verifier'), flow.verifier);
      assert.equal(options.body.get('client_secret'), 'server-secret');
      assert.equal(options.body.get('code'), 'one-time-code');
      return Response.json({ refresh_token: 'refresh', access_token: 'access', scope });
    }
    assert.equal(new URL(input).hostname, 'openidconnect.googleapis.com');
    assert.equal(options.headers.Authorization, 'Bearer access');
    return Response.json({ sub: 'verified-subject', email: 'account@example.test' });
  });
  assert.deepEqual(await oauth.complete('one-time-code', flow.verifier), {
    accountId: 'verified-subject', email: 'account@example.test', refreshToken: 'refresh', clientId: 'web-client',
  });
});


test('focus exposes a delayed Drive check and leaves an initialized workspace usable if it fails', async t => {
  const f = await fixture(t);
  const browser = f.browser(await f.signIn('alice'));
  const initial = await browser.activity();
  const downloads = f.drive.downloads.get('alice');
  let release;
  let start;
  const gate = new Promise(resolve => { release = resolve; });
  const checking = new Promise(resolve => { start = resolve; });
  f.drive.beforeList(async () => { start(); await gate; });
  f.drive.failList(new DriveError('Drive unavailable.', 'retry'));
  try {
    assert.equal((await browser.activity('focus')).phase, 'checking');
    await checking;
    const heartbeat = await browser.activity('heartbeat');
    assert.equal(heartbeat.phase, 'checking');
    assert.equal(heartbeat.snapshot, initial.snapshot);
    assert.equal((await browser.op('settings:list')).status, 200);
  } finally { release(); }
  for (let attempt = 0; attempt < 100; attempt++) {
    const status = await browser.activity('heartbeat');
    if (status.phase === 'retry') {
      assert.equal(status.ready, true);
      assert.match(status.message, /displayed copy may be stale/);
      assert.equal(f.drive.downloads.get('alice'), downloads);
      return;
    }
    await delay(10);
  }
  assert.fail('Heartbeat did not deliver the check failure');
});

test('restore rejects a save made during download and aborts if the recovery file cannot be written', async t => {
  const f = await fixture(t);
  const browser = f.browser(await f.signIn('alice'));
  const { snapshot } = await browser.activity();
  const saved = await json(await browser.op('months:save', newMonth, snapshot));
  const initial = f.drive.uploads[0];
  const change = { ...initial, id: randomUUID(), parent: initial.id };
  assert.equal((await f.desktop('alice', change, true)).status, 204);
  const conflict = await json(await browser.post('sync', { mode: 'retry' }));
  assert.equal(conflict.phase, 'conflict');

  let release;
  let start;
  const gate = new Promise(resolve => { release = resolve; });
  const downloading = new Promise(resolve => { start = resolve; });
  f.drive.beforeDownload(async () => { start(); await gate; });
  const restoring = browser.post('sync', { mode: 'download', snapshot: change.id, expected: saved.snapshot });
  let later;
  try {
    await downloading;
    later = await json(await browser.op('settings:set', { key: 'selectedCurrency', value: 'EUR' }, saved.snapshot));
  } finally { release(); }
  const rejected = await json(await restoring);
  assert.equal(rejected.snapshot, later.snapshot);
  assert.equal(rejected.pending, true);
  assert.equal(rejected.recovery, undefined);
  const exactBackup = (await json(await browser.op('state:export'))).value;

  const accountDirectory = createHash('sha256').update('alice').digest('hex');
  const recovery = join(f.journal, 'workspaces', accountDirectory, 'recovery');
  await rm(recovery, { recursive: true, force: true });
  await writeFile(recovery, '');
  const failed = await json(await browser.post('sync', { mode: 'download', snapshot: change.id, expected: later.snapshot }));
  assert.equal(failed.phase, 'error');
  assert.match(failed.message, /Could not save a recovery backup/);
  assert.equal(failed.recovery, undefined);
  assert.equal((await json(await browser.op('state:export'))).value, exactBackup);
});

test('the writer journal blocks competing replacements until an uncertain request is confirmed', async t => {
  const f = await fixture(t);
  const browser = f.browser(await f.signIn('alice'));
  await browser.activity();
  const original = f.drive.uploads[0];
  const first = { ...original, parent: original.id, id: randomUUID() };
  const second = { ...original, parent: original.id, id: randomUUID() };
  let commit;
  f.drive.failUpload(store => {
    commit = store;
    throw new DriveError('Lost response.', 'retry');
  });
  const outcomes = await Promise.all([f.desktop('alice', first, true), f.desktop('alice', second, true)]);
  assert.deepEqual(outcomes.map(result => result.status), [503, 503]);
  assert.equal(f.drive.uploads.length, 2);
  const submitted = f.drive.uploads[1].id === first.id ? first : second;
  const competing = submitted === first ? second : first;

  await f.restart();
  assert.equal((await f.desktop('alice', competing, true)).status, 503);
  commit();
  assert.equal((await f.desktop('alice', submitted, true)).status, 204);
  assert.equal((await f.desktop('alice', competing, true)).status, 409);
  assert.equal(f.drive.uploads.length, 2);
});

test('web settles a stale writer response when Drive already has the workspace data', async t => {
  const f = await fixture(t);
  const browser = f.browser(await f.signIn('alice'));
  const { snapshot } = await browser.activity();
  const original = f.drive.uploads[0];
  const saved = await json(await browser.op('months:save', newMonth, snapshot));
  const text = (await json(await browser.op('state:export'))).value;
  let checks = 0;
  f.drive.beforeList(async () => {
    if (++checks !== 2) return;
    await f.drive.upload({ accountId: 'alice' }, {
      ...original, id: randomUUID(), parent: original.id, text,
    }, true);
  });
  const result = await json(await browser.post('sync', { mode: 'retry' }));
  assert.equal(result.phase, 'synced');
  assert.equal(result.snapshot, saved.snapshot);
  assert.equal(result.pending, false);
  assert.equal(f.drive.uploads.length, 2);
});
