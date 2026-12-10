const { createHash, randomBytes, randomUUID } = require('node:crypto');
const { createServer } = require('node:http');
const { readFileSync } = require('node:fs');
const { readFile, writeFile, rename, rm } = require('node:fs/promises');
const { join } = require('node:path');
const { once } = require('node:events');

const { appDataScope, DriveError, token, credentialFromToken, googleAccess, googleDriveIO } = require('../features/drive-sync/google-drive-api');

function credentialStore(directory, safeStorage) {
  const file = join(directory, 'drive-credentials.enc');
  async function requireEncryption() {
    if (!await safeStorage.isAsyncEncryptionAvailable() || safeStorage.getSelectedStorageBackend?.() === 'basic_text') {
      throw new DriveError('Unlock or configure your system credential store to connect Google Drive.', 'auth');
    }
  }
  return {
    async read() {
      try {
        const encrypted = await readFile(file);
        await requireEncryption();
        const { result } = await safeStorage.decryptStringAsync(encrypted);
        return JSON.parse(result);
      } catch (error) {
        if (error.code === 'ENOENT') return null;
        throw new DriveError('Google Drive credentials could not be opened. Unlock your system credential store or reconnect.', 'auth');
      }
    },
    async save(value) {
      await requireEncryption();
      const encrypted = await safeStorage.encryptStringAsync(JSON.stringify(value));
      await writeFile(file + '.tmp', encrypted, { mode: 0o600 });
      await rename(file + '.tmp', file);
    },
    async clear() {
      await rm(file, { force: true });
      await rm(file + '.tmp', { force: true });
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
  const coordinator = () => process.env.EASY_SANKEY_WRITER_ORIGIN ||
    (typeof BUNDLED_WRITER_ORIGIN !== 'undefined' && BUNDLED_WRITER_ORIGIN);
  return {
    ...io, credentials, authorize, clearAccess: access.clearAccess,
    uploadRoute: () => coordinator() ? 'writer' : 'direct',
    uploadDirect: io.upload,
    async upload(credential, snapshot, replace) {
      const endpoint = coordinator();
      if (!endpoint && snapshot.route !== 'writer') return io.upload(credential, snapshot, replace);
      const origin = endpoint && URL.parse(endpoint);
      if (!origin || (origin.protocol !== 'https:' && origin.origin !== 'http://localhost:8080')) {
        throw new DriveError('Configure the Easy Sankey writer to resolve the pending upload.', 'config');
      }
      const bearer = await access.getAccessToken(credential);
      let response;
      try {
        response = await fetch(new URL('/api/desktop/upload', origin), {
          method: 'POST',
          redirect: 'error',
          signal: AbortSignal.timeout(15000),
          headers: { Authorization: `Bearer ${bearer}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ snapshot, replace, accountId: credential.accountId }),
        });
      } catch (error) {
        const causes = error.cause instanceof AggregateError ? error.cause.errors : [error.cause];
        const refused = causes.length && causes.every(cause => cause?.code === 'ECONNREFUSED');
        throw new DriveError(refused ? 'The Easy Sankey writer refused the connection.' :
          'The Easy Sankey writer upload is still unconfirmed. Sync will retry.', refused ? 'writer-unreachable' : 'retry');
      }
      if (response.status === 204) return;
      const failure = await response.json().catch(() => ({}));
      throw new DriveError(failure.message || 'The Easy Sankey writer upload is still unconfirmed.',
        response.status === 409 && failure.phase === 'conflict' ? 'conflict' :
          (response.status < 500 && failure.phase !== 'conflict' ? failure.phase : undefined) || 'retry', response.status);
    },
  };
}

module.exports = { googleDrive, DriveError };
