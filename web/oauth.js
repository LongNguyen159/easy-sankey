const { createHash, randomBytes } = require('node:crypto');
const { appDataScope, token, credentialFromToken } = require('../features/drive-sync/google-drive-api');

const secret = () => randomBytes(32).toString('base64url');

function createWebOAuth({ clientId, clientSecret, origin }) {
  const configuration = { client_id: clientId, client_secret: clientSecret };
  const redirect_uri = new URL('/oauth/callback', origin).href;
  return {
    begin() {
      const verifier = secret();
      const state = secret();
      const params = new URLSearchParams({
        client_id: clientId, redirect_uri, state, response_type: 'code',
        code_challenge_method: 'S256',
        code_challenge: createHash('sha256').update(verifier).digest('base64url'),
        access_type: 'offline', prompt: 'consent select_account',
        scope: `openid email ${appDataScope}`,
      });
      return { verifier, state, url: `https://accounts.google.com/o/oauth2/v2/auth?${params}` };
    },
    async complete(code, verifier) {
      const result = await token(configuration, {
        grant_type: 'authorization_code', code, redirect_uri, code_verifier: verifier,
      });
      return credentialFromToken(configuration, result);
    },
  };
}

module.exports = { createWebOAuth, secret };
