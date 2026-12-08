# Easy Sankey desktop Google Drive sync

> Current behavior. Sync uses one rolling Drive file, checks for remote changes
> on startup, focus, and every 15 seconds, and refreshes the open app in place.
> A clean device accepts differing data automatically. If both copies changed,
> Settings offers a choice between the local and Drive copies.
> The original pilot plan below describes the earlier snapshot-history behavior.
> Upgrading reuses the latest legacy file on the next push and leaves earlier
> pilot backups in place.

## Goal

Install Easy Sankey on two computers, connect both to the same Google account, and use both offline or online. When you save a change, Easy Sankey uploads a full JSON snapshot after a short pause. The other installation pulls it on launch, window focus, or **Sync now**. Google Drive is the only remote storage. This first release covers Electron and full snapshots. Web hosting, browser storage, partial sync, and automatic merging are later work.

Implement Task 1 before Task 2. Preserve any unrelated changes already in the working tree.

## Task 1 — Connect Google Drive and prove upload/download

- Configure one Google Cloud project, enable the Drive API, create a **Desktop app** OAuth client and configure the consent screen and test account. Document how to supply the client configuration for development and packaged installations. Both computers must use the same app configuration. Repository work can use a fake Drive client while the project configuration is pending.
- Put authorization and Drive requests in Electron's main process. Open Google's authorization page in the system browser. Use a localhost loopback callback, PKCE, a random OAuth state, and offline access. Request only the Drive app-data scope plus the identity scopes needed to bind sync to a stable Google account ID and display its email. Store refresh credentials with OS-backed protection and keep them out of IPC responses, logs, backups, and the renderer.
- Add a Google Drive section in Settings with **Connect**, **Disconnect**, connected account, and connection status. Disconnect pauses sync and clears local credentials. It leaves local data and uploaded snapshots available. A different Google account requires a fresh setup decision.
- Add a small Drive client that lists Easy Sankey snapshot metadata in `appDataFolder`, uploads JSON, and downloads a selected snapshot by Drive file ID. Paginate listings and handle failures with actionable errors. Keep the Drive client replaceable with a fake for tests.
- Reuse the full backup format and existing import validation. Start from `electron/database.js` (`exportBackup`, `restore`), `electron/api.ts`, `electron/ipc.js`, `electron/preload.ts`, and `src/app/data/database.ts`. Preserve the existing manual JSON export/import flow and version compatibility. Use temporary development actions or a test harness to prove the round trip, then expose a single **Sync now** action for the release.
- Verify on two installs or isolated Electron profiles using the same account. Export a small fixture from A, upload, download on B, restore, and compare the resulting data. Test denial and expired authorization and confirm a different account cannot see the first account's snapshots.

## Task 2 — Automatically sync full snapshots

### Snapshot format and durable state

- Store the unchanged backup JSON as each snapshot's file body. Attach metadata for a unique snapshot ID, its parent snapshot ID (if any), and the sync format version. Create a new file per upload so concurrent uploads survive. Determine the latest snapshot by its relationship to earlier snapshots. Multiple independent tips mean a conflict. Treat filenames and timestamps as display information.
- Persist the connected account ID, last synced snapshot ID, and the local state it represents. Derive pending edits from the current syncable backup state or track a durable marker at the database write boundary. Inspect revision changes before using them as the sole trigger. Startup maintenance and device-specific settings should not repeatedly upload an unchanged dataset.
- Serialize sync in the main process. Capture the backup and its local revision consistently. Keep an upload's identity stable across uncertain retries and confirm an existing file before retrying creation. Mark only the captured state as synced. If another edit occurs during the upload, keep it pending. Persist successful restore and its corresponding sync baseline together or recover safely from a restart between those steps.

### Sync behavior

| When | Expected behavior |
|---|---|
| First connection, Drive empty | With sync enabled, upload this installation's data as the initial snapshot. |
| First connection, Drive has data | Offer to download it. If this installation already has user data, require an explicit choice and preserve a local backup before replacing it. |
| Local data saved | Schedule upload about three seconds after the last edit. Persist pending state across restarts. |
| Launch, window focus, reconnect, or Sync now | Check remote metadata. Download only when the remote snapshot changed. If local data is clean, validate and apply the new snapshot. |
| Remote changes and pending local edits, or multiple Drive branches | Pause automatic writes and restores. Preserve both copies and show a clear conflict status. Provide access to export local and remote snapshots for manual recovery. Automatic merging can wait. |
| Network error, expired access, invalid backup | Keep local data and pending state. Retry transient errors with backoff and show **Reconnect** when authorization is needed. |

- Before applying a download, pass the **local revision captured before the request** to the transactional restore. The current Angular restore helper reads the revision at invocation, so add a sync-specific entry point where needed. A revision mismatch leaves local data intact and reruns the decision.
- On successful restore, reload the Angular state using the existing restore refresh path or a deliberate reload. A remote restore becomes the local sync baseline and must never trigger a duplicate upload. Follow existing reset and restore semantics deliberately so local resets cannot silently wipe another installation.
- Show a concise status in Settings and expose **Sync now**. Retain Drive snapshots during the pilot. Leave pruning and conflict merging out of this implementation.

## Acceptance checks

- A packaged build on A signs in and uploads after a saved edit. A packaged build on B signs into the same Google account and loads it through **Sync now**.
- A adds an expense offline and restarts. After reconnecting, A uploads automatically. B sees the expense when focused or reopened. B edits a category or budget and A sees the corresponding change.
- Several edits in quick succession produce one snapshot once editing settles. A read-only session and an applied remote restore produce no upload.
- Failed or uncertain uploads, edits made during an upload or download, bad backup files, revoked access, and concurrent edits preserve local data. Verify the conflict path with two profiles before treating the release as safe for real data.
- Run the relevant existing database and application checks. Add focused tests with a fake Drive transport for revision guards, durable pending state, conflict detection, and retry behavior. Record any packaged or live OAuth checks blocked by missing Google configuration and the exact steps to finish them.

## Official references

- [Google OAuth for desktop apps](https://developers.google.com/identity/protocols/oauth2/native-app)
- [Google Drive application data folder](https://developers.google.com/workspace/drive/api/guides/appdata)

## Configure a pilot

1. In [Google Cloud Console](https://console.cloud.google.com/), create or select one project and enable the **Google Drive API**. In Google Auth Platform, set Branding and Audience, then add the pilot Google accounts as test users if the app is External and in Testing.
2. In Google Auth Platform → Clients, create an OAuth client of type **Desktop app** and download its JSON. Use the same JSON on both installations. The app requests `openid`, `email`, and `https://www.googleapis.com/auth/drive.appdata`. An External project in Testing can require reconnecting after seven days. [Google refresh-token expiration](https://developers.google.com/identity/protocols/oauth2#expiration)
3. In development, save the downloaded file as `.local/google-oauth.json` before running `npm start`. For a packaged install, launch once and then place the file as `google-oauth.json` in the Easy Sankey user-data directory. Typical locations are `~/Library/Application Support/Easy Sankey/` on macOS and `%APPDATA%\Easy Sankey\` on Windows. The directory also contains `finance-relational.sqlite`. Alternatively, set `EASY_SANKEY_GOOGLE_OAUTH_FILE` to an absolute path when starting the executable directly. Keep the downloaded configuration out of Git.
4. Open **Settings → Google Drive → Connect** and finish consent in the browser. The refresh credential is encrypted separately in the Electron profile. **Disconnect** deletes that local credential without removing Drive snapshots.
5. The first download and any download used to resume after a reset or manual import require confirmation. Before replacement, Easy Sankey makes a local recovery file in the profile's `drive-recovery` directory. A reset or manual import pauses sync so that a complete local replacement cannot silently upload to other devices. In a conflict, export both copies from Settings before making manual recovery decisions.

## Finish the live acceptance checks

Use a dedicated Google test account and two disposable installs on separate machines or OS user profiles. Use a second dedicated test account for the isolation check.

1. Package from a network-enabled terminal using `npm run deploy-mac` on Apple Silicon. Install on A and B, supply the same OAuth configuration, and start with empty profiles. On A, connect, save a fixture expense, and let the three-second upload settle. Save several edits together and check that Drive gets a single additional snapshot using the Drive API's `appDataFolder` listing. On B, connect, use **Sync now** to check for the offered backup, then choose **Download Drive backup**. Export both local copies and compare the fixture's month, entries, categories, and budgets.
2. Disconnect A from the network, save an expense, and restart. Restore network access and wait for upload. Focus B and verify the expense appears after reload. Edit a category or budget on B, allow it to upload, and focus A to verify the change. Reopen or focus each app without editing and verify that no additional snapshot is created.
3. Decline consent on a disposable install. Verify that Settings allows reconnecting and the local fixture is intact. Revoke the grant in Google's account settings, then relaunch and verify the **Reconnect** state. Reconnect using the second test account on a fresh isolated profile and verify it cannot list or download the first account's snapshots.
4. With A and B on the same baseline, take both offline, save different expenses, and bring them online one at a time. Verify the second install reports a conflict and can export both the local and Drive copies. To exercise independently uploaded branches, start from a common baseline and arrange simultaneous saves or syncs so both clients read the parent before either upload completes. Verify both profiles report the branch conflict and each saved version is represented in the exports. Keep this check on disposable profiles.

## Verification in this workspace

- The Electron database suite exercises two independent SQLite profiles against a fake Drive transport. It covers initial setup, an expense and budget round trip, edit debounce, clean reads, offline restart, uncertain creation across restart, revision guards, invalid backups, authorization states, account isolation, resets, and independent branches.
- Live checks require a configured Google Cloud project, Desktop OAuth credentials, and a terminal that permits the loopback callback. This session had no configured OAuth client and returned `EPERM` for localhost TCP listeners. That restriction also blocked Karma.
- The production build could not resolve Google Fonts in this environment. A development bundle packaged locally with the installed Electron distribution. The GUI smoke test exited with `SIGABRT`, including after ad hoc signing. Packaged GUI and Google sign-in remain unverified.
- Application and test TypeScript checks passed. The full check command reported existing spelling findings.
