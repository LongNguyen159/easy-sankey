const express = require('express');
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { basename, dirname, resolve, join } = require('node:path');
const { tmpdir } = require('node:os');
const { DriveError, googleDriveIO, googleAccess, verifyIdentity, request, appDataScope } = require('../features/drive-sync/google-drive-api');
const predict = require('../features/forecast/predict');
const { createWriter } = require('../features/drive-sync/upload-coordinator');
const { createWorkspaces, validateBackup } = require('./account-workspaces');
const { createWebOAuth, secret } = require('./oauth');
const { webOperations } = require('../features/database/operations');

const ttl = 7 * 24 * 60 * 60 * 1000;
const uuid = value => typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
const localVersion = value => typeof value === 'string' && /^\d{1,15}$/.test(value);
const driveId = value => typeof value === 'string' && /^[\w-]{1,128}$/.test(value);
const invalid = () => new DriveError('Invalid request.', 'invalid', 400);
const authError = () => new DriveError('Sign in with Google to continue.', 'auth', 401);
const asyncRoute = handler => (req, res, next) => Promise.resolve().then(() => handler(req, res)).catch(next);

function createServer({ origin, oauth, driveFor, desktopIdentity, desktopDrive, journal, temporary,
  angular = resolve('dist/easy-sankey/browser'), canWrite = () => false, pollInterval, lease, idle, developmentAccount }) {
  const server = express();
  const index = join(angular, 'index.html');
  let scripts = "script-src 'self'";
  try {
    const html = readFileSync(index, 'utf8');
    // Angular's critical CSS loader is inline. Allow only the emitted script's hash.
    for (const [, script] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) {
      scripts += " 'sha256-" + createHash('sha256').update(script).digest('base64') + "'";
    }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  server.disable('x-powered-by');
  const secure = origin.startsWith('https://');
  const cookie = (secure ? '__Host-' : '') + 'easy-sankey';
  const options = { httpOnly: true, secure, sameSite: 'lax', path: '/' };
  const sessions = new Map();
  const callbacks = new Map();
  const writer = createWriter({ directory: journal, validateBackup: text => validateBackup(text, temporary) });
  const workspaces = createWorkspaces({ writer, driveFor, canWrite, directory: join(journal, 'workspaces'), pollInterval, lease, idle });
  let cleaning = false;
  const cleanup = setInterval(async () => {
    if (cleaning) return;
    cleaning = true;
    try {
      const now = Date.now();
      for (const [id, flow] of callbacks) if (flow.expires <= now) callbacks.delete(id);
      for (const [id, session] of sessions) {
        if (session.expires > now) continue;
        sessions.delete(id);
        await workspaces.drop(session);
      }
      await workspaces.sweep(now);
    } catch {
      console.error('Unable to clean up an idle Easy Sankey workspace.');
    } finally { cleaning = false; }
  }, 5000);
  cleanup.unref();

  function cookieValue(req, name) {
    return req.get('cookie')?.split(/;\s*/).find(value => value.startsWith(name + '='))?.slice(name.length + 1);
  }
  function authenticate(req, requireBinding = true) {
    const session = sessions.get(cookieValue(req, cookie));
    if (!session?.valid() || (requireBinding && req.get('x-easy-sankey-session') !== session.binding)) {
      throw new DriveError('Sign in with Google to continue.', 'session', 401);
    }
    return session;
  }
  function sameOrigin(req, res, next) {
    const expected = developmentAccount ? 'http://' + req.get('host') : origin;
    if (req.get('origin') !== expected) return next(new DriveError('Request origin is not allowed.', 'auth', 403));
    next();
  }

  server.use((req, res, next) => {
    res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': `${scripts}; default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; frame-ancestors 'none'; base-uri 'self'; object-src 'none'` });
    next();
  });
  const json = express.json({ limit: '16mb' });
  server.get('/oauth/login', (req, res, next) => {
    if (!oauth) return res.sendStatus(404);
    if (req.get('sec-fetch-site') === 'cross-site') return next(invalid());
    if (callbacks.size >= 256) return next(new DriveError('Too many sign-in attempts. Try again shortly.', 'retry', 503));
    const key = secret();
    const flow = oauth.begin();
    const returnTo = req.query.returnTo;
    const destination = typeof returnTo === 'string' && returnTo.startsWith('/') &&
      URL.parse(returnTo, origin)?.origin === origin ? new URL(returnTo, origin).href : origin;
    callbacks.set(key, { ...flow, expires: Date.now() + 180000, destination });
    res.cookie(cookie + '-flow', key, { ...options, maxAge: 180000 }).redirect(flow.url);
  });
  server.get('/oauth/callback', asyncRoute(async (req, res) => {
    const key = cookieValue(req, cookie + '-flow');
    const flow = callbacks.get(key);
    callbacks.delete(key);
    res.clearCookie(cookie + '-flow', options);
    if (!flow || flow.expires <= Date.now() || req.query.state !== flow.state || typeof req.query.code !== 'string') {
      return res.redirect('/?signin=failed');
    }
    let credential;
    try { credential = await oauth.complete(req.query.code, flow.verifier); }
    catch { return res.redirect('/?signin=failed'); }
    const previousKey = cookieValue(req, cookie);
    if (sessions.has(previousKey)) {
      const previous = sessions.get(previousKey);
      sessions.delete(previousKey);
      await workspaces.drop(previous);
    }
    openSession(res, credential);
    res.redirect(flow.destination);
  }));
  function openSession(res, credential) {
    if (sessions.size >= 256) throw new DriveError('Too many active sessions. Try again shortly.', 'retry', 503);
    const id = secret();
    const session = {
      key: id, binding: secret(), credential: { ...credential, verifiedAt: Date.now() }, expires: Date.now() + ttl,
      valid: () => sessions.get(id) === session && Date.now() < session.expires,
    };
    sessions.set(id, session);
    res.cookie(cookie, id, { ...options, maxAge: ttl });
    return session;
  }
  server.get('/api/session', asyncRoute((req, res) => {
    const current = sessions.get(cookieValue(req, cookie));
    const session = developmentAccount && !current?.valid()
      ? openSession(res, developmentAccount)
      : authenticate(req, false);
    res.json({ binding: session.binding, email: session.credential.email, accountId: session.credential.accountId });
  }));
  server.post('/api/signout', sameOrigin, asyncRoute(async (req, res) => {
    const session = authenticate(req);
    sessions.delete(session.key);
    await workspaces.drop(session);
    res.clearCookie(cookie, options).sendStatus(204);
  }));
  server.post('/api/activity', sameOrigin, json, asyncRoute(async (req, res) => {
    const session = authenticate(req);
    const { tab, mode } = req.body ?? {};
    if (!uuid(tab) || !['open', 'focus', 'heartbeat', 'hidden'].includes(mode)) throw invalid();
    res.json(await workspaces.withWorkspace(session.credential, workspace => workspace.activity(session, tab, mode)));
  }));
  server.post('/api/sync', sameOrigin, json, asyncRoute(async (req, res) => {
    const session = authenticate(req);
    const { mode, snapshot, expected } = req.body ?? {};
    if (!['retry', 'recreate', 'download', 'keep'].includes(mode) ||
        (['download', 'keep'].includes(mode) && (!driveId(snapshot) || !localVersion(expected)))) throw invalid();
    res.json(await workspaces.withWorkspace(session.credential, workspace => workspace.syncNow(session, mode, snapshot, expected)));
  }));
  server.post('/api/sync/compare', sameOrigin, json, asyncRoute(async (req, res) => {
    const session = authenticate(req);
    const { snapshot, expected } = req.body ?? {};
    if (!driveId(snapshot) || !localVersion(expected)) throw invalid();
    res.json(await workspaces.withWorkspace(session.credential, workspace => workspace.compareDrive(session, snapshot, expected)));
  }));
  server.post('/api/recovery', sameOrigin, json, asyncRoute(async (req, res) => {
    const session = authenticate(req);
    const { id } = req.body ?? {};
    if (id !== undefined && !uuid(id)) throw invalid();
    res.json(await workspaces.withWorkspace(session.credential, workspace => workspace.recoveryBackups(session, id)));
  }));
  server.post('/api/forecast', sameOrigin, json, asyncRoute((req, res) => {
    authenticate(req);
    if (!Array.isArray(req.body?.data) || req.body.data.length > 12000 ||
      (req.body.monthsToPredict ?? 5) > 1200) throw invalid();
    const { status, body } = predict(req.body, () => console.error('Easy Sankey forecasting failed.'));
    res.status(status).json(body);
  }));
  server.post('/api/operation/:name', sameOrigin, json, asyncRoute(async (req, res) => {
    const session = authenticate(req);
    const route = webOperations.get(req.params.name);
    if (!route) return res.sendStatus(404);
    const { input, expected, writeId } = req.body ?? {};
    if (!route.validate(input) || (route.web === 'write' && (!uuid(writeId) || !localVersion(expected)))) throw invalid();
    const action = state => route.run({ state }, input);
    if (route.web === 'write') {
      const commandHash = createHash('sha256').update(JSON.stringify([req.params.name, input])).digest('hex');
      return res.json(await workspaces.withWorkspace(session.credential, workspace =>
        workspace.save(session, expected, writeId, commandHash, action)));
    }
    res.json(await workspaces.withWorkspace(session.credential, workspace => workspace.read(session, action, expected)));
  }));
  server.post('/api/desktop/upload', json, asyncRoute(async (req, res) => {
    const bearer = /^Bearer ([\w.~+/-]+=*)$/.exec(req.get('authorization') ?? '')?.[1];
    if (!bearer || !desktopIdentity) throw authError();
    const accountId = await desktopIdentity(bearer);
    const { snapshot, replace, accountId: claimed } = req.body ?? {};
    if (accountId !== claimed) throw authError();
    if (!uuid(snapshot?.id) || !driveId(snapshot.fileId) || typeof snapshot.text !== 'string' ||
      snapshot.id === snapshot.parent ||
      (replace !== true && replace !== false) || (replace ? !driveId(snapshot.parent) : snapshot.parent !== null)) throw invalid();
    await writer.serialize(accountId, () => writer.upload(desktopDrive, { accountId, bearer }, snapshot, replace, { validate: true }));
    res.sendStatus(204);
  }));
  server.use(['/api', '/oauth'], (_req, res) => res.sendStatus(404));
  server.use(express.static(angular, {
    cacheControl: false, redirect: false,
    setHeaders(res, filename) {
      if (/^outlined\.[a-f0-9]{12}\.woff2$/.test(basename(filename)) &&
          dirname(filename) === resolve(angular, 'assets', 'fonts', 'material-symbols')) {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      }
    },
  }));
  server.get('*', (req, res) => {
    if (!req.accepts('html') || /\.[^/]+$/.test(req.path)) return res.sendStatus(404);
    if (req.path !== '/') return res.redirect('/#' + req.originalUrl);
    res.sendFile(index, { cacheControl: false });
  });
  server.use((error, req, res, _next) => {
    if (error instanceof DriveError) {
      const defaults = { session: 401, auth: 401, invalid: 422, conflict: 409, missing: 409, paused: 403 };
      // Upstream status codes describe Google's request. Keep browser session handling independent.
      const status = error.kind === 'auth' ? (error.status === 403 ? 403 : 401)
        : defaults[error.kind] ? (error.status ?? defaults[error.kind]) : 503;
      return res.status(status).json({ phase: error.kind, message: error.message });
    }
    if (error.message?.startsWith('VALIDATION:') || error.message?.startsWith('CONFLICT:')) {
      const conflict = error.message.startsWith('CONFLICT:');
      return res.status(conflict ? 409 : 422).json({ phase: conflict ? 'conflict' : 'invalid', message: error.message });
    }
    if ([400, 413].includes(error.status)) return res.status(error.status).json({ message: 'Invalid or oversized request.' });
    if (error.status === 404) return res.sendStatus(404);
    console.error('Unexpected Easy Sankey request failure.');
    res.status(500).json({ message: 'Easy Sankey could not complete this request.' });
  });

  return { server, async close() { clearInterval(cleanup); await workspaces.close(); } };
}

function production(env) {
  const { PUBLIC_ORIGIN: origin, GOOGLE_WEB_CLIENT_ID: clientId, GOOGLE_WEB_CLIENT_SECRET: clientSecret,
    GOOGLE_DESKTOP_CLIENT_ID: desktopClientId, WRITER_STATE_DIR: journal } = env;
  if (!origin || new URL(origin).origin !== origin ||
    !(origin.startsWith('https://') || origin === 'http://localhost:8080' || origin === 'http://localhost:3030') ||
    !clientId || !clientSecret || !journal) {
    throw new Error('Configure PUBLIC_ORIGIN, the Google Web OAuth client, and WRITER_STATE_DIR.');
  }
  const enabled = new Set(env.WEB_WRITE_ACCOUNTS?.split(',').map(value => value.trim()).filter(Boolean));
  return createServer({
    origin, journal, temporary: env.SQLITE_TMP_DIR || tmpdir(),
    oauth: createWebOAuth({ clientId, clientSecret, origin }),
    canWrite: account => env.WEB_WRITE_ACCOUNTS === undefined || enabled.has(account),
    driveFor() {
      const { getAccessToken } = googleAccess(() => ({ client_id: clientId, client_secret: clientSecret }));
      return googleDriveIO(getAccessToken);
    },
    desktopDrive: googleDriveIO(credential => credential.bearer),
    async desktopIdentity(bearer) {
      if (!desktopClientId) throw authError();
      const response = await request('https://oauth2.googleapis.com/tokeninfo', {
        method: 'POST', headers: { Authorization: `Bearer ${bearer}` },
      });
      if (response.status === 429 || response.status >= 500) {
        throw new DriveError('Google authorization is temporarily unavailable.', 'retry', 503);
      }
      const info = response.ok ? await response.json() : null;
      if (info?.aud !== desktopClientId || (info.azp && info.azp !== desktopClientId) ||
        !info.scope?.split(' ').includes(appDataScope)) throw authError();
      const { sub } = await verifyIdentity(bearer);
      if (info.sub && info.sub !== sub) throw authError();
      return sub;
    },
  });
}

if (require.main === module) {
  const app = production(process.env);
  const listener = app.server.listen(Number(process.env.PORT ?? 8080), process.env.HOST ?? '0.0.0.0');
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => listener.close(() => void app.close()));
  }
}

module.exports = { createServer, production };
