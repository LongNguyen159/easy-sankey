# Phase 2 — Remove duplicate command registration and obsolete sync modes

## Assignment

Start from the reviewed result of [Phase 1](wrapper-refactor-phase-1.md). Confirm the shared feature paths and both builds exist before editing. The goal is to make the current save and sync flow easier to follow while retaining supported behavior and existing data. Inspect the worktree and applicable repository instructions. Preserve changes already present. Do not deploy or publish.

## Required invariants

- Web requires Google sign-in and works with a fresh Google account independently of any desktop installation.
- An authenticated web save is acknowledged when the account's server SQLite transaction commits. Drive upload is asynchronous. Further saves can complete during an outstanding upload.
- Pending web edits and upload identity survive container restart with the existing volume. Google Drive remains the authoritative synced copy. If Drive has advanced, preserve pending local data and expose retry or export through the existing UI.
- Explicit web sign-out removes account drafts after confirmation when needed. Session expiry and browser interruption preserve drafts. Existing per-account authorization and same-origin checks remain active.
- Desktop saves locally, with optional Drive sync. Both platforms read and write the existing JSON backup format. Preserve the desktop choice and recovery flows.
- Keep the upload coordinator, its persistent journal, the optional desktop writer endpoint, and the existing per-account serialization. Only coordinated writers share the server lock. Preserve the checks for uncertain replacements and interrupted creates.

## Implementation sequence

### 1. Make the command definition authoritative

1. In `features/database/operations.ts`, record explicit web eligibility and read/write classification as part of each eligible command definition. For example, an optional `web: 'read' | 'write'` field represents exposure. Omission means unavailable to web. Preserve the exact existing allowlist as the reference while implementing.
2. Build the web command index from that metadata. Reuse the same metadata in the Angular HTTP adapter so mutation queueing and server authorization agree. Put the small browser-safe traversal or index next to the shared definitions. Remove the duplicated name lists. Remove `web/operations.js` if it is only a re-export after the change.
3. Keep the server responsible for resolving an allowed operation, validating input, classifying the mutation, and selecting the authenticated workspace. Keep wrapper-only commands, including native file dialogs and desktop credentials, out of the web registry. Preserve HTTP paths, IPC channel names, request and response DTOs, and endpoint authorization.

### 2. Make the common Drive sync flow explicit

1. Inspect `features/drive-sync/sync.js` and every caller. Confirm that no production caller uses the old `onlineOnly` engine option. Remove that option and its dead branches. Preserve the current live flow for first sync, missing backups, validation, conflict detection, and retry. Any test that references an obsolete option needs review against current behavior before removal.
2. Untangle restore preference policy from upload conflict policy. Today `cloudPreferences` affects both what a restore preserves and whether a coordinator conflict blocks later attempts. Pass direct policies or adapter behavior at the corresponding boundary. Preserve existing behavior for each wrapper. Check the persisted sync-state JSON before changing field names. Keep reading records written by the current branch, including records that contain `onlineOnly`. Avoid a database schema migration for this cleanup.
3. Keep command transactions, sync, and the coordinator easy to trace. The workspace owns account selection and SQLite transactions, the engine decides what to upload or restore, and the coordinator validates the expected Drive snapshot under its per-account lock. Keep SQLite revision checks before restore and when publishing upload state. Keep Drive calls outside the workspace's SQLite queue. Reuse the existing revision-keyed snapshot cache for unchanged polls.
4. Remove helpers and flags only after checking use by production, build entry points, and tests. Keep the file count low. Prefer small changes in the feature or wrapper that already owns the behavior over new base classes, factories, or runtime abstractions.

### 3. Verify both wrappers

| Scenario | Expected result |
|---|---|
| Unsigned or cross-origin finance operation | Existing session and origin checks reject it. |
| Desktop-only command over HTTP | The registry rejects it. A corresponding Electron operation still works where supported. |
| Fresh account and existing Drive backup | Web initializes a fresh backup once or opens the existing compatible backup. |
| Drive upload stalled | Two consecutive web edits commit and are readable and exportable while upload remains pending. |
| Restart with pending edits or ambiguous upload | The local copy and pending identity survive. A confirmed attempt is reconciled without overwriting newer Drive data. |
| Desktop uploads as web has pending edits | The coordinator rejects a stale replacement and both local copies stay available for recovery. |
| Browser sign-out, then sign-in as a different user | Browser drafts from the signed-out account are cleared. The new session sees only its own server workspace. Test expiry separately to verify draft recovery remains available. |
| Desktop save, Drive restore, and offline behavior | Existing database and sync tests still pass. |

Reuse the existing tests in `tests/web/` and `tests/database/`. Extend them only where a changed behavior or a missing regression check calls for it, especially exposure-by-default and any changed handling of persisted sync state. Run `node scripts/test-web.cjs`, `node scripts/test-database.cjs`, `npm run build:web`, `node scripts/build-electron.cjs`, `npm run check`, and `git diff --check`. Run the Angular browser suite where available. Use a test account or fixtures for verification, rather than a real finance workspace.

## Completion

Report which duplicate lists, flags, and branches were removed, where each remaining responsibility lives, and the exact checks that passed or were blocked. Update active docs where they describe removed implementation details. Preserve the current deployment and compatibility contracts. Leave any decision to remove the coordinator, move SQLite into the browser, or change the sign-in model for separate work.
