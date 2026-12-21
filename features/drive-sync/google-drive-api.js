const { randomUUID } = require('node:crypto');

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

async function credentialFromToken(config, result) {
  if (!result.refresh_token || !result.access_token || !result.scope?.split(' ').includes(appDataScope)) {
    throw new DriveError('Google did not grant offline Drive access. Reconnect and allow access.', 'auth');
  }
  const { sub, email } = await verifyIdentity(result.access_token);
  return { accountId: sub, email, refreshToken: result.refresh_token, clientId: config.client_id };
}

async function verifyIdentity(accessToken) {
  const response = await request('https://openidconnect.googleapis.com/v1/userinfo', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) throw new DriveError('Google could not verify the account identity. Reconnect Google Drive.', 'auth');
  const { sub, email } = await readBody(response);
  if (!sub || !email) throw new DriveError('Google did not return the account identity.', 'auth');
  return { sub, email };
}

function googleDriveIO(getAccessToken) {
  async function driveRequest(credential, path, options = {}) {
    async function send(refresh = false) {
      const accessToken = await getAccessToken(credential, refresh);
      return request(`https://www.googleapis.com${path}`, {
        ...options,
        headers: { ...options.headers, Authorization: `Bearer ${accessToken}` },
      });
    }
    let response = await send();
    if (response.status === 401) {
      response = await send(true);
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
    async list(credential) {
      const files = [];
      let pageToken;
      const visited = new Set();
      do {
        const query = new URLSearchParams({
          spaces: 'appDataFolder', pageSize: '1000', fields: `nextPageToken,incompleteSearch,files(${fields})`,
          q: "trashed = false and appProperties has { key='app' and value='easy-sankey' }",
        });
        if (pageToken) query.set('pageToken', pageToken);
        const page = await readBody(await driveRequest(credential, `/drive/v3/files?${query}`));
        if (page.incompleteSearch) throw new DriveError('Google Drive returned an incomplete snapshot list. Sync will retry.', 'retry');
        if (!Array.isArray(page.files) || (page.nextPageToken &&
          (typeof page.nextPageToken !== 'string' || visited.has(page.nextPageToken)))) {
          throw new DriveError('Google Drive returned invalid snapshot metadata.', 'retry');
        }
        files.push(...page.files.map(unpack));
        pageToken = page.nextPageToken;
        if (pageToken) visited.add(pageToken);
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
        const response = await driveRequest(credential, `/drive/v3/files/${encodeURIComponent(fileId)}?fields=${fields},spaces`);
        const file = await readBody(response);
        if (!file.spaces?.includes('appDataFolder') || file.appProperties?.app !== 'easy-sankey') return null;
        return unpack(file);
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


function googleAccess(configuration) {
  let access;
  async function getAccessToken(credential, refresh = false) {
    if (refresh) access = undefined;
    const config = configuration();
    if (config.client_id !== credential.clientId) {
      throw new DriveError('The Google OAuth client changed. Restore the original configuration to access these snapshots.', 'config');
    }
    if (!access || access.refreshToken !== credential.refreshToken || Date.now() >= access.expires) {
      const result = await token(config, { grant_type: 'refresh_token', refresh_token: credential.refreshToken });
      access = { refreshToken: credential.refreshToken, value: result.access_token, expires: Date.now() + (result.expires_in - 60) * 1000 };
    }
    return access.value;
  }

  return { getAccessToken, clearAccess() { access = undefined; } };
}

module.exports = { appDataScope, DriveError, request, token, credentialFromToken, verifyIdentity, googleDriveIO, googleAccess };
