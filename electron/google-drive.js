const { createHash, randomBytes, randomUUID } = require('node:crypto');
const { createServer } = require('node:http');
const { readFileSync, writeFileSync, renameSync, rmSync } = require('node:fs');
const { join } = require('node:path');
const { once } = require('node:events');

const appDataScope = 'https://www.googleapis.com/auth/drive.appdata';

class DriveError extends Error {
  constructor(message, kind, status) {
    super(message);
    this.kind = kind;
    this.status = status;
  }
}

async function request(url, options = {}) {
  try {
    return await fetch(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(15000) });
  } catch {
    throw new DriveError('Google Drive is unreachable. Sync will retry.', 'retry');
  }
}

async function readBody(response, format = 'json') {
  try {
    return await response[format]();
  } catch {
    throw new DriveError('Google returned an incomplete response. Try again shortly.', 'retry');
  }
}

function credentialStore(directory, safeStorage) {
  const file = join(directory, 'drive-credentials.enc');
  function requireEncryption() {
    if (!safeStorage.isEncryptionAvailable() || safeStorage.getSelectedStorageBackend?.() === 'basic_text') {
      throw new DriveError('Unlock or configure your system credential store to connect Google Drive.', 'auth');
    }
  }
  return {
    read() {
      try {
        const encrypted = readFileSync(file);
        requireEncryption();
        return JSON.parse(safeStorage.decryptString(encrypted));
      } catch (error) {
        if (error.code === 'ENOENT') return null;
        throw new DriveError('Google Drive credentials could not be opened. Unlock your system credential store or reconnect.', 'auth');
      }
    },
    save(value) {
      requireEncryption();
      writeFileSync(file + '.tmp', safeStorage.encryptString(JSON.stringify(value)), { mode: 0o600 });
      renameSync(file + '.tmp', file);
    },
    clear() {
      rmSync(file, { force: true });
      rmSync(file + '.tmp', { force: true });
    },
  };
}

function googleDrive({ directory, safeStorage, openExternal, oauthFile = join(directory, 'google-oauth.json') }) {
  const credentials = credentialStore(directory, safeStorage);
  let access;
  function configuration() {
    try {
      const override = process.env.EASY_SANKEY_GOOGLE_OAUTH_FILE;
      if (!override && typeof BUNDLED_DRIVE_OAUTH !== 'undefined' && BUNDLED_DRIVE_OAUTH) {
        return BUNDLED_DRIVE_OAUTH;
      }
      const file = override || oauthFile;
      const client = JSON.parse(readFileSync(file, 'utf8')).installed;
      if (typeof client.client_id !== 'string' || typeof client.client_secret !== 'string' ||
          !client.client_id || !client.client_secret) throw new Error();
      return { client_id: client.client_id, client_secret: client.client_secret };
    } catch {
      throw new DriveError('Provide the Google Desktop OAuth configuration to connect Drive.', 'config');
    }
  }

  async function token(config, parameters) {
    const response = await request('https://oauth2.googleapis.com/token', {
      method: 'POST',
      body: new URLSearchParams({ ...config, ...parameters }),
    });
    if (response.status === 429 || response.status >= 500) {
      throw new DriveError('Google authorization is temporarily unavailable. Try again shortly.', 'retry');
    }
    if (!response.ok) throw new DriveError('Google authorization failed or expired. Reconnect Google Drive.', 'auth');
    return readBody(response);
  }

  async function authorize(signal) {
    const config = configuration();
    const verifier = randomBytes(32).toString('base64url');
    const state = randomBytes(32).toString('base64url');
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(180000)]);
    let finish;
    const callback = new Promise(resolve => { finish = resolve; });
    const abort = () => finish({});
    deadline.addEventListener('abort', abort, { once: true });
    const server = createServer((req, res) => {
      const origin = `http://127.0.0.1:${server.address().port}`;
      const url = URL.parse(req.url, origin);
      if (req.method !== 'GET' || req.headers.host !== new URL(origin).host ||
          url?.origin !== origin || url.pathname !== '/oauth/callback' || url.searchParams.get('state') !== state) {
        res.writeHead(400).end('Invalid authorization callback.');
        return;
      }
      const code = url.searchParams.get('code');
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' })
        .end(code ? 'Authorization received. Return to Easy Sankey.' : 'Google Drive authorization canceled. Return to Easy Sankey.');
      finish({ code });
    });
    try {
      try {
        server.listen(0, '127.0.0.1');
        await once(server, 'listening', { signal: deadline });
      } catch {
        throw new DriveError('Could not start the localhost sign-in callback. Allow loopback connections and reconnect.', 'auth');
      }
      const redirect_uri = `http://127.0.0.1:${server.address().port}/oauth/callback`;
      const params = new URLSearchParams({
        client_id: config.client_id, redirect_uri, state, response_type: 'code',
        code_challenge_method: 'S256', code_challenge: createHash('sha256').update(verifier).digest('base64url'),
        access_type: 'offline', prompt: 'consent select_account',
        scope: `openid email ${appDataScope}`,
      });
      try {
        await openExternal(`https://accounts.google.com/o/oauth2/v2/auth?${params}`);
      } catch {
        throw new DriveError('Could not open the system browser. Set a default browser and reconnect.', 'auth');
      }
      const { code } = await callback;
      if (!code) throw new DriveError('Google Drive authorization was canceled or timed out.', 'auth');
      const result = await token(config, { grant_type: 'authorization_code', code, redirect_uri, code_verifier: verifier });
      if (!result.refresh_token || !result.access_token || !result.scope?.split(' ').includes(appDataScope)) {
        throw new DriveError('Google did not grant offline Drive access. Reconnect and allow access.', 'auth');
      }
      const response = await request('https://openidconnect.googleapis.com/v1/userinfo', {
        headers: { Authorization: `Bearer ${result.access_token}` },
      });
      if (!response.ok) throw new DriveError('Google could not verify the account identity. Reconnect Google Drive.', 'auth');
      const { sub, email } = await readBody(response);
      if (!sub || !email) throw new DriveError('Google did not return the account identity.', 'auth');
      return { accountId: sub, email, refreshToken: result.refresh_token, clientId: config.client_id };
    } finally {
      deadline.removeEventListener('abort', abort);
      server.close();
      server.closeAllConnections();
    }
  }

  async function driveRequest(credential, path, options = {}) {
    const config = configuration();
    if (config.client_id !== credential.clientId) {
      throw new DriveError('The Google OAuth client changed. Restore the original configuration to access these snapshots.', 'config');
    }
    async function send() {
      if (!access || access.credential !== credential || Date.now() >= access.expires) {
        const result = await token(config, { grant_type: 'refresh_token', refresh_token: credential.refreshToken });
        access = { credential, value: result.access_token, expires: Date.now() + (result.expires_in - 60) * 1000 };
      }
      return request(`https://www.googleapis.com${path}`, {
        ...options,
        headers: { ...options.headers, Authorization: `Bearer ${access.value}` },
      });
    }
    let response = await send();
    if (response.status === 401) {
      access = undefined;
      response = await send();
    }
    if (response.ok) return response;
    const status = response.status;
    if (status === 401) throw new DriveError('Google authorization expired. Reconnect Google Drive.', 'auth', status);
    const details = status === 403 ? await response.json().catch(() => null) : null;
    const reason = details?.error?.errors?.[0]?.reason;
    if ([408, 429].includes(status) || status >= 500 || ['rateLimitExceeded', 'userRateLimitExceeded'].includes(reason)) {
      throw new DriveError('Google Drive is temporarily unavailable. Sync will retry.', 'retry', status);
    }
    if (reason === 'insufficientPermissions' || details?.error?.details?.some(item => item.reason === 'ACCESS_TOKEN_SCOPE_INSUFFICIENT')) throw new DriveError('Google Drive permissions changed. Reconnect and allow access.', 'auth', status);
    throw new DriveError(
      status === 403 ? 'Google Drive refused access. Check Drive API access and available storage.'
        : `Google Drive request failed (HTTP ${status}). Try Sync now.`, 'drive', status,
    );
  }

  const fields = 'id,name,createdTime,appProperties';
  const unpack = file => ({
    fileId: file.id, name: file.name, createdTime: file.createdTime,
    id: file.appProperties?.snapshot, parent: file.appProperties?.parent || null,
    version: file.appProperties?.version,
  });
  return {
    credentials, authorize,
    clearAccess() { access = undefined; },
    async list(credential) {
      const files = [];
      let pageToken;
      do {
        const query = new URLSearchParams({
          spaces: 'appDataFolder', pageSize: '1000', fields: `nextPageToken,incompleteSearch,files(${fields})`,
          q: "trashed = false and appProperties has { key='app' and value='easy-sankey' }",
        });
        if (pageToken) query.set('pageToken', pageToken);
        const page = await readBody(await driveRequest(credential, `/drive/v3/files?${query}`));
        if (page.incompleteSearch) throw new DriveError('Google Drive returned an incomplete snapshot list. Sync will retry.', 'retry');
        files.push(...page.files.map(unpack));
        pageToken = page.nextPageToken;
      } while (pageToken);
      return files;
    },
    async reserveId(credential) {
      const response = await driveRequest(credential, '/drive/v3/files/generateIds?space=appDataFolder&count=1');
      const { ids } = await readBody(response);
      if (!ids?.[0]) throw new DriveError('Google Drive could not reserve a snapshot ID. Sync will retry.', 'retry');
      return ids[0];
    },
    async find(credential, fileId) {
      try {
        const response = await driveRequest(credential, `/drive/v3/files/${encodeURIComponent(fileId)}?fields=${fields}`);
        return unpack(await readBody(response));
      } catch (error) {
        if (error.status === 404) return null;
        throw error;
      }
    },
    async upload(credential, snapshot, replace = false) {
      const boundary = randomUUID();
      const metadata = {
        ...(replace ? {} : { id: snapshot.fileId, parents: ['appDataFolder'] }),
        name: 'easy-sankey-latest.json',
        mimeType: 'application/json',
        appProperties: {
          app: 'easy-sankey', snapshot: snapshot.id, version: '2',
          ...(snapshot.parent ? { parent: snapshot.parent } : {}),
        },
      };
      const part = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n`;
      const path = replace ? `/upload/drive/v3/files/${encodeURIComponent(snapshot.fileId)}` : '/upload/drive/v3/files';
      await driveRequest(credential, `${path}?uploadType=multipart`, {
        method: replace ? 'PATCH' : 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
        body: `${part}${JSON.stringify(metadata)}\r\n${part}${snapshot.text}\r\n--${boundary}--\r\n`,
      });
    },
    async download(credential, fileId) {
      const response = await driveRequest(credential, `/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`);
      return readBody(response, 'text');
    },
  };
}

module.exports = { googleDrive, DriveError };
