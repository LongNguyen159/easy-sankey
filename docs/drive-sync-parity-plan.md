# Align Drive sync and recovery across desktop and web

## Assignment

Implement and verify this plan in the Easy Sankey repository. Use one shared policy for checking Drive, reconciling rejected uploads, and protecting data during a restore. Preserve the existing desktop and web storage models. The normal workflow is one person editing on one device at a time, with occasional device switches and possible overlap between background uploads.

Inspect the working tree and index before editing. The repository may already contain staged wrapper changes. Preserve that work and build on the current code.

## Required behavior

| Event | Desktop | Web |
| --- | --- | --- |
| Open or regain focus | Promptly check Drive if sync is connected. The local database can open immediately. | Check Drive at startup and on focus. On first use, load the existing backup or initialize an empty account and create its first backup. |
| App remains open | Keep the existing Drive metadata polling. | Keep server-side Drive metadata polling and the browser heartbeat that delivers workspace revisions and status. |
| Drive has a newer snapshot | Apply it if local data is clean and the editor can accept it. Defer while edits are in progress. | Let the server reconcile its workspace. Refresh a clean browser view and retain an open draft for review if the workspace changed underneath it. |
| User saves | Commit to device SQLite and queue Drive sync when enabled. | Commit to account SQLite on the server and queue Drive sync. Preserve recoverable browser drafts when a save fails. |
| Upload is rejected as stale | Run the shared reconciliation policy below. | Run the same policy. |
| User explicitly loads the Drive copy over local data | Preserve the existing automatic recovery export. | Automatically persist the replaced workspace copy before restoring Drive. |
| Upload outcome is uncertain | Prefer the web writer when available. Resolve an uncertain writer upload before attempting a direct upload. | Keep the existing writer and journal. |

## 1. Preserve polling and make checks visible

- Trace `features/drive-sync/sync.js`, `electron/ipc.js`, `web/account-workspaces.js`, `src/app/data/web-runtime.ts`, and `src/app/services/sync-status.service.ts`. Preserve the existing default Drive polling cadence, web activity leases, and visible-tab heartbeat. Keep metadata-only checks on the unchanged path and download JSON when reconciliation requires it.
- Reuse the shared open and focus paths. Ensure the desktop checks once its database is initialized and that a focus check in a ready web workspace exposes checking status. Avoid scheduling a second concurrent Drive check. Keep the existing follow-up check after focus for a debounced upload from another device.
- Surface a check in progress as **Checking Drive** in the existing indicator. Keep one indicator and distinguish checking from **Saved locally**, **Draft saved locally**, and **Synced**. A failed check of an initialized workspace should surface the failure and communicate that the displayed copy may be stale. Show **Synced** after a successful check and only when there are no pending committed changes and the visible view has caught up.
- Preserve desktop use without Google, web sign-in, read-only account behavior, and editor pull/refresh guards. Preserve the expected workspace revision on writes and the revision used to refresh a web view. Check the revision again at the database restore boundary so a save during a download survives.

## 2. Share stale-upload reconciliation

- In `features/drive-sync/sync.js`, inspect the stale writer response, pending-upload state, `blockOnUploadConflict`, and existing resolution commands. Replace the wrapper-specific stale-upload policy with shared behavior. Handle existing databases that carry a persisted `writer-conflict` marker. Preserve the meanings of pause, reset/import, and missing-backup markers.
- After a definitive stale-parent rejection, make one fresh reconciliation pass against Drive using the latest local revision. If the rejected attempt is still the current pending one, retire it without advancing the last-synced baseline. Keep changes committed while the upload was in flight. If Drive already contains that attempt, acknowledge it using the existing confirmation path. If its outcome is uncertain, use the journal and pending-upload retry path.
- If the data matches, update the baseline and settle. If only Drive changed, use the guarded pull path. If both copies differ from their shared baseline, show a conflict and keep both copies. Keep explicit resolution tied to the snapshot ID and expected local revision the user reviewed. Handle a missing known backup with the existing missing-backup recovery flow.
- Prevent a stale response or repeated poll from reuploading a conflicted copy automatically. Prefer deriving the conflict from the existing baseline and current snapshots. Preserve safeguards for legacy backups, manual resolution, device preferences, and installation account changes.

## 3. Persist web recovery copies

- Replace the no-op `saveRecovery` in `web/account-workspaces.js` with an atomic write beneath the account workspace in the persistent writer volume. Store the captured full JSON backup in an account-scoped recovery directory. Use restrictive permissions and a unique filename. Keep recovery data outside the static web root and out of logs.
- Write and finish the recovery copy before overwriting SQLite. If the write fails, abort the restore and surface a recoverable error. If the local revision changed during preparation, reject the restore and preserve the later save. Make a successful recovery copy retrievable through the authenticated account’s existing backup/recovery UI where practical. If a new operation is needed, keep it account-scoped and expose only opaque backup IDs with fixed server-side paths. Verify that users can identify and download the recovery copy.
- Retain the current confirmation before overwriting local changes, desktop recovery behavior, and browser draft handling. Clear drafts after a confirmed successful replacement only when the user authorized discarding those drafts. An unsuccessful restore must leave drafts and committed data available.

## 4. Prefer the Docker writer and support direct desktop uploads

- Keep `features/drive-sync/upload-coordinator.js` as the per-account writer for web. A configured desktop client should try that same writer first. Standalone desktop installations without a writer origin continue uploading directly to Drive.
- When the configured writer is demonstrably unreachable before it could receive the request, such as a connection refusal, allow desktop to upload directly using its own Google credentials. Classify availability failures explicitly. An authentication or validation error, a stale-parent rejection, a writer response reporting an unresolved upload, and a timeout or disconnect after dispatch require their existing handling.
- Persist enough information to distinguish an attempt made directly from one that may still be in the writer journal, including across restart. If a writer attempt may have arrived, reconcile its snapshot ID through Drive and the writer's existing retry path. A metadata check that still shows the old snapshot does not prove a submitted upload failed. Defer direct fallback while a potentially overlapping writer attempt remains unresolved.
- Immediately before a direct fallback, recheck Drive metadata and verify the expected parent and file ID. Reuse shared stale-upload reconciliation if Drive moved. Preserve the pending snapshot identity and retry checks. When the writer is available again, resume coordinated uploads against the current Drive snapshot.
- Surface direct fallback in the existing sync status or its details. Document in `docs/web-deployment.md` that direct writes bypass the writer's queue, so the metadata check cannot serialize a direct upload with a concurrent web upload. Verify the shared deployment using `EASY_SANKEY_WRITER_ORIGIN` on desktop, `GOOGLE_DESKTOP_CLIENT_ID` on the server, the existing OAuth project, one writer process, and its persistent volume.

## Verification

Extend the fake-Drive tests in `tests/database/drive-sync.test.js` and the workspace/API coverage in `tests/web/server.test.js`. Add targeted status or editor tests where the changed behavior warrants them.

1. An unchanged poll reads metadata and leaves the backup body untouched. A changed poll downloads and applies a clean update on both platforms. An existing visible web tab observes the new revision through its heartbeat.
2. Open and focus trigger a prompt check. A delayed or failed check does not show a fresh **Synced** state. Desktop can still load local data with sync disconnected, and an initialized web workspace remains usable during a transient Drive outage when the app server is reachable.
3. A stale upload whose data already matches Drive settles without a second upload. Divergent copies remain intact and visible as a conflict. An existing desktop `writer-conflict` state can be reassessed safely.
4. Save during an upload, download, or restore preparation. Verify the newer save survives and that status never marks it synced on the strength of the older transfer.
5. Simulate a lost upload response and restart the coordinator with its journal. Confirm recovery of the original snapshot ID without a duplicate write. Verify that an unresolved attempt blocks competing uploads and that overlapping writes through one coordinator cannot both replace the same parent.
6. Replace a conflicted web copy with Drive. Verify that the exact pre-restore data survives in an account-scoped recovery file across workspace reopen, is retrievable by its owner, and is inaccessible from another account. Simulate a recovery write failure and confirm the workspace and drafts survive.
7. Stop the Docker writer and verify that desktop uploads directly after a definite connection failure. Restore the writer and verify that later uploads go through it. Simulate a lost response after dispatch and confirm that desktop preserves the pending attempt across restart and avoids a second upload. Confirm that stale-parent and authentication responses do not trigger fallback.
8. Verify previously missing or invalid backups, read-only accounts, and expired sessions continue to use their existing recovery or sign-in flows.

Run `npm test`, `npm run check`, and `npm run build:web` using the repository’s Node version. If a live test account is available, verify desktop → web and web → desktop handoffs after **Synced**, and verify a change arrives while the receiving app stays open. Use an isolated test account and working data. Report which checks ran, any blockers, and whether the live deployment configuration was verified.
