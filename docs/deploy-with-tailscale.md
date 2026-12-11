# Deploy Easy Sankey with Tailscale

No domain purchase needed. Tailscale gives the server a private HTTPS URL.

## On the server

**Prerequisites:** Docker with Compose, Tailscale signed in, and `make` installed.

1. Copy `compose.deploy.yaml`, `.env`, and `Makefile` from the repo into one folder on the server. Rename `compose.deploy.yaml` to `compose.yaml`.
2. Run `sudo tailscale serve --bg 8080`. Copy the HTTPS URL it prints. If prompted, follow the link to enable HTTPS for your tailnet.
3. Set these values in the server's `.env`.

   | Variable | Value and where to get it |
   | --- | --- |
   | `PUBLIC_ORIGIN` | HTTPS URL from Tailscale Serve, without a trailing slash. |
   | `GOOGLE_WEB_CLIENT_ID` | Client ID from your **Web application** OAuth client in Google Cloud Console → Google Auth Platform → Clients. |
   | `GOOGLE_WEB_CLIENT_SECRET` | Client secret from the same OAuth client. |
   | `WRITER_STATE_DIR` | Use `/writer-state` if you set it. The Docker image already defaults to this path. |
   | `GOOGLE_DESKTOP_CLIENT_ID` | Optional. Use the Desktop OAuth client ID from the same Google Cloud project if the desktop app uses this server for uploads. |
   | `EASY_SANKEY_IMAGE_TAG` | Optional. Defaults to `latest`. Set `web-test` or a published release tag to use that image. |
   | `WEB_BIND_ADDRESS` | Leave unset or set to `127.0.0.1` so Tailscale Serve handles access. |

4. In the Google Cloud project, enable the Google Drive API. On the Web OAuth client, add your Tailscale URL plus `/oauth/callback` under **Authorized redirect URIs**. If the OAuth app is in Testing, add your Google account under **Audience → Test users**.
5. If the GitHub package is private, run `docker login ghcr.io -u YOUR_GITHUB_USERNAME`. At the password prompt, paste a GitHub **classic personal access token** with `read:packages` from **Settings → Developer settings → Personal access tokens**. Use an account with access to the package.
6. In the deployment folder, run `make web`. Open the Tailscale URL on a device signed in to your tailnet and sign in with Google.

## Commands to reuse

| Action | Command |
| --- | --- |
| Publish a new ARM64 image from the repo on your Mac | `make web-publish` after signing in to GHCR with a classic token with `write:packages` |
| Start or pull and apply the configured image on the server | `make web` |
| Bring the deployment down | `docker compose down` |
| Follow logs | `make web-logs` |
| Show status | `docker compose ps` |

## Automatic updates on the Pi

1. In the deployment folder, run `pwd` to get its full path. If GHCR is private, use `sudo docker login ghcr.io -u YOUR_GITHUB_USERNAME` with your read token so the scheduled job can pull.
2. Run `sudo crontab -e` and add this line. Replace `/home/pi/easy-sankey` with the path from `pwd`.

   ```cron
   */15 * * * * cd /home/pi/easy-sankey && /usr/bin/docker compose up -d web >> /var/log/easy-sankey-update.log 2>&1
   ```

3. Publish with `make web-publish` on your Mac. With the Pi tracking `latest`, it checks GHCR every 15 minutes and applies a new image automatically. For a test deployment tracking `web-test`, publish with `make web-publish-test`.

To keep the app stopped for maintenance, remove or comment out the cron line before running `docker compose down`.
