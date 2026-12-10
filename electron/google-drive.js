const { createHash, randomBytes, randomUUID } = require('node:crypto');
const { createServer } = require('node:http');
const { readFileSync, writeFileSync, renameSync, rmSync } = require('node:fs');
const { join } = require('node:path');
const { once } = require('node:events');

const { appDataScope, DriveError, token, credentialFromToken, googleAccess, googleDriveIO, request } = require('../features/drive-sync/google-drive-api');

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
      return await credentialFromToken(config, result);
    } finally {
      deadline.removeEventListener('abort', abort);
      server.close();
      server.closeAllConnections();
    }
  }

  const access = googleAccess(configuration);
  const io = googleDriveIO(access.getAccessToken);
  return {
    ...io, credentials, authorize, clearAccess: access.clearAccess,
    async upload(credential, snapshot, replace) {
      const coordinator = process.env.EASY_SANKEY_WRITER_ORIGIN ||
        (typeof BUNDLED_WRITER_ORIGIN !== 'undefined' && BUNDLED_WRITER_ORIGIN);
      if (!coordinator) return io.upload(credential, snapshot, replace);
      const origin = new URL(coordinator);
      if (origin.protocol !== 'https:' && origin.origin !== 'http://localhost:8080') {
        throw new DriveError('Configure an HTTPS Easy Sankey writer.', 'config');
      }
      const response = await request(new URL('/api/desktop/upload', origin), {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${await access.getAccessToken(credential)}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ snapshot, replace, accountId: credential.accountId }),
      });
      if (response.ok) return;
      const failure = await response.json().catch(() => ({}));
      throw new DriveError(failure.message || 'The Easy Sankey writer is unavailable.',
        failure.phase || 'retry', response.status);
    },
  };
}

module.exports = { googleDrive, DriveError };
