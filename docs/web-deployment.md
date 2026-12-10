# Deploy Easy Sankey on the web

The web service serves the same Angular production build as Electron. Google Drive is the authoritative synced copy. The web service commits changes to an account-specific SQLite workspace and syncs them to Drive in the background. The writer volume holds the workspaces, their recovery backups, and the upload journal. Keep the volume across restarts to preserve pending edits, and restrict host access because it contains finance data.

## Google OAuth

1. Enable the Google Drive API in the Google Cloud project that contains the existing Desktop OAuth client.
2. Create a **Web application** OAuth client in that project. Register `https://sankey.example.com/oauth/callback` for production or `http://localhost:8080/oauth/callback` for local testing.
3. For an OAuth app in Testing, add the Google accounts you will use as test users. The app requests `openid`, `email`, and `https://www.googleapis.com/auth/drive.appdata`.
4. Copy the Web client's ID and secret into the server environment. Set the Desktop client ID only if desktop uploads will use this server. Keep the Web credentials on the server.

## Run locally

Use Node from `.nvmrc`. The app uses localhost port 8080 for the local OAuth callback.

```sh
npm ci
npm run build:web
export PUBLIC_ORIGIN=http://localhost:8080
export GOOGLE_WEB_CLIENT_ID=your-web-client-id
export GOOGLE_WEB_CLIENT_SECRET=your-web-client-secret
export WRITER_STATE_DIR="$PWD/.writer-state"
npm run start:web
```

Open [http://localhost:8080](http://localhost:8080). Supply real secrets through your environment or deployment secret manager. `SQLITE_TMP_DIR` controls temporary backup validation files. The account workspaces stay under `WRITER_STATE_DIR`.

## Run with Docker

Run from the repository root. Set these variables in the git-ignored `.env` file.

```dotenv
PUBLIC_ORIGIN=http://localhost:8080
GOOGLE_WEB_CLIENT_ID=your-web-client-id
GOOGLE_WEB_CLIENT_SECRET=your-web-client-secret
```

Run `make web` and open [http://localhost:8080](http://localhost:8080). Use `make web-rebuild` after code changes, `make web-logs` to follow logs, and `make web-stop` to stop the service. Compose uses the existing `easy-sankey-writer` volume. If you previously started an Easy Sankey container with `docker run`, stop that container before starting Compose to free port 8080.

For a public deployment, set `PUBLIC_ORIGIN` to your HTTPS URL and register its callback with Google.

Terminate HTTPS at your reverse proxy and forward to port 8080. Forward the original browser `Origin` header and allow request bodies up to the application's 16 MiB limit. Deploy a single writer instance with one persistent journal. Stop the old instance before starting its replacement.

## Deploy a GitHub Container Registry image

GitHub Actions publishes the Linux ARM64 image to `ghcr.io/longnguyen159/easy-sankey` when you push a `v*` Git tag. It runs on Apple Silicon through Docker. Once the workflow is on the default branch, you can also run **Publish Web Image** manually from the Actions tab. A tag-triggered run uses the Git tag as the image tag. A manual run from a branch uses the full commit SHA. The image reference appears in the workflow summary.

Copy `compose.deploy.yaml` to the server as `compose.yaml`. Create a server-side `.env` with the deployment's `PUBLIC_ORIGIN`, OAuth settings from above, and `EASY_SANKEY_IMAGE_TAG` set to the tag shown in the workflow summary.

For a private package, authenticate on the server with a GitHub classic personal access token with `read:packages` and an account that can read the package. Run `docker login ghcr.io -u YOUR_GITHUB_USERNAME` and paste the token at the password prompt. Public packages allow anonymous pulls.

```sh
docker compose pull
docker compose up -d
```

For each update, publish a new image, change `EASY_SANKEY_IMAGE_TAG` in the server's `.env`, and repeat the two commands. To roll back, restore the previous image tag and repeat them. Compose preserves the workspace and upload journal volume. Port 8080 binds to loopback by default for a reverse proxy running on the same host.

### Publish a test image from your Mac

Start Docker and log in with `docker login ghcr.io -u LongNguyen159` using a classic personal access token with `write:packages` and access to publish to the package. Run `make web-publish` from the repository root. It builds the current working tree, including uncommitted changes in the Docker build context, and pushes the Linux ARM64 image as `ghcr.io/longnguyen159/easy-sankey:web-test`.

Set `EASY_SANKEY_IMAGE_TAG=web-test` in the deployment folder's `.env` once. After each successful publish, run `docker compose pull` and `docker compose up -d` from the deployment folder. The `web-test` tag moves to each new build.

## Verify shared Drive access and cut over desktop

1. For a read-only rollout check, set `WEB_WRITE_ACCOUNTS=` on the server. Sign in on web with a test account that has an existing Easy Sankey desktop backup. Confirm its months, entries, and settings load. Export from both wrappers and check the same finance data. Device-specific preference values may differ. If the web client cannot see the desktop backup, resolve OAuth project and backup visibility before enabling writes.
2. Set `GOOGLE_DESKTOP_CLIENT_ID` on the server to the desktop OAuth client ID from the same Google Cloud project as the web OAuth client. Build the desktop package with the writer origin embedded, or set `EASY_SANKEY_WRITER_ORIGIN` in the desktop app's launch environment.

   ```sh
   EASY_SANKEY_WRITER_ORIGIN=https://sankey.example.com npm run deploy-mac
   ```

3. Upgrade every desktop instance that can sync the test account. A desktop app with the writer origin uploads through the service. Disconnect any older installations that cannot be upgraded before proceeding. Verify that a desktop edit reaches Drive through the coordinator and appears on web with writes still disabled.
4. Remove `WEB_WRITE_ACCOUNTS` and recreate the web container with the existing journal. By default, anyone who signs in can write to their own Drive. A server operator can still set an empty value for read-only access or provide a comma-separated list to restrict writes.
5. On a fresh Google account, open two web tabs and verify that they initialize the same snapshot. Save an entry, reload, and confirm the entry persists. Connect an upgraded desktop installation to the account and confirm it pulls the entry. Edit on desktop with web visible and verify the change appears on the next poll. Restart the web container with the volume attached and verify any pending edits are still available.

A desktop installation without a writer origin uploads directly to Drive. With a writer origin, a definite connection refusal allows direct fallback using the desktop Google credentials. A gateway error such as HTTP 502 leaves the writer outcome uncertain. Desktop verifies the Drive snapshot and file ID immediately before a fallback write. Direct uploads bypass the writer queue, so this metadata check cannot serialize a direct upload with a concurrent web upload. Desktop retries an uncertain writer upload with its original snapshot ID and waits for confirmation before attempting a direct write.

Visible browser tabs share a 15-second Drive polling interval. The browser checks for applied changes every five seconds and asks for an immediate Drive check on focus. Open drafts are kept when inspection of a newer snapshot is required. Open the latest copy in a second tab to compare and reapply edits. When Drive confirms an upload whose response was lost, the coordinator accepts the original snapshot ID. An unresolved Drive replacement pauses later uploads for that account across restarts. Web edits can still save to SQLite. The user can retry sync or export a full JSON backup while Drive remains unavailable. Explicit sign-out clears browser editor drafts after confirmation when needed. Changes already saved to SQLite can sync when the account resumes.

## Verification commands

```sh
npm run check
npm test
npm run build:web
npm run deploy-mac -- --dir
node scripts/smoke-packaged.cjs "releases/v3.2.0-beta/darwin/arm64/mac-arm64/Easy Sankey.app/Contents/MacOS/Easy Sankey"
```

The web integration suite uses in-process HTTP streams, temporary SQLite, and OAuth and Drive fixtures. The macOS smoke check uses an isolated profile and checks offline writes and the next launch against that database. Use the actual packaged executable path printed by Electron Builder if it differs.

When you load a Drive backup over a conflicted web workspace, the service saves a full recovery backup before changing SQLite. Open **Settings → Recovery backups** to download the dated copy while signed into that Google account.
