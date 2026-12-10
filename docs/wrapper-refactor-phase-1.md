# Phase 1 — Put shared features outside the wrappers

## Assignment

Refactor Easy Sankey's current web and Electron branch so the directory structure shows who owns each piece. This phase is a behavior-preserving move and API split. Complete it and hand it back for review before starting [Phase 2](wrapper-refactor-phase-2.md).

Work from the current working tree, including staged and unstaged changes. Read the applicable repository instructions and inspect `git status --short --branch`, `git diff`, and `git diff --cached`. Preserve existing changes. Use the Node version in `.nvmrc` and the existing dependencies. If running in an isolated worktree, make sure it contains the full current web implementation before editing.

## Target layout

| Current path | Target path | Responsibility |
|---|---|---|
| `main.js` | `electron/main.js` | Window creation, native application lifecycle, Electron entry point |
| `electron/api.ts` | `features/database/operations.ts` and `electron/api.ts` | Shared database operations and typed client contract in the feature. Desktop-only operations and composition in Electron. |
| `electron/database.js` | `features/database/database.js` | Open SQLite and run shared database commands |
| `electron/migrations.js` | `features/database/migrations.js` | Apply committed migrations |
| `electron/default-categories.json` | `features/database/default-categories.json` | Built-in categories used by startup and Angular |
| `electron/import-export.js` | `features/backup/import-export.js` | Backup and legacy import conversion, validation, and data mapping |
| `electron/backup-validation.js` | `features/backup/validation.js` | Parse and validate supported JSON backups |
| `electron/drive-backup.js` | `features/backup/format.js` | Full JSON snapshot serialization, digest, and backup data helpers |
| `electron/drive-sync.js` | `features/drive-sync/sync.js` | Sync decisions, scheduling, conflict handling and restore |
| `electron/drive-io.js` | `features/drive-sync/google-drive-api.js` | Shared Drive transport and reusable Google token and identity helpers |
| `web/writer.js` | `features/drive-sync/upload-coordinator.js` | Per-account upload serialization and journal recovery |
| `electron/predict.js` | `features/forecast/predict.js` | Shared forecast calculation |
| `web/workspaces.js` | `web/account-workspaces.js` | Server-side account database lifecycle and sync wiring |

Keep `electron/ipc.js`, `electron/preload.ts`, and `electron/google-drive.js` in Electron. Keep `web/server.js`, `web/oauth.js`, and the HTTP operation allowlist in web for this phase. Keep Angular browser code in `src/app` and SQL migrations and schema in `prisma/`.

## Implementation sequence

1. **Move shared modules.** Move the implementations rather than leaving forwarding files. Fix both internal imports and all callers. Search the repo for old paths, including root `server.js`, scripts, test fixtures, Angular models and data-transfer code, and active developer docs. Keep browser-imported backup helpers and command definitions free of runtime imports of Node, Prisma, Electron, or Express. Type-only references to existing DTOs are fine. Avoid unrelated type or CRUD rewrites.

2. **Split the operation tree.** Move common validators, command names, client type inference, and shared handlers into `features/database/operations.ts`. Split desktop-only startup and diagnostics operations, native export, and the IPC Drive commands and pull acknowledgement into `electron/api.ts`. Use the current web allowlist to check which existing finance operations must remain available, including JSON export, restore, and reset. Compose the complete Electron tree with the same keys, payloads, results, and channel names. Give the web allowlist and browser adapter the shared operation tree, and point bridge typing at the composed Electron type using type-only imports. Move shared Drive status typing into the Drive feature if needed to keep Angular from importing Electron at runtime. Keep public API behavior and HTTP paths intact.

3. **Move the Electron source entry point.** Update `scripts/build-electron.cjs` to compile `electron/main.js`. Update package, forecast, IPC, and packaged smoke imports from the new location. Keep the emitted `.electron-dist/main.cjs` and `preload.cjs` names and verify paths resolved from bundled `__dirname`.

4. **Verify resource paths.** The new source depths affect imports of `generated/prisma/client` and `package.json`. Check migration directory lookup from both source and the actual bundled outputs. Keep the existing packaged resource location and the Docker copy of `prisma/migrations`. Ensure Windows/Linux shell-independent path handling where it already exists.

5. **Update references and review the diff.** Correct file pointers in active docs such as README, storage, database API, and ORM docs. Keep historical plans as history. Confirm `web/` has no runtime imports from `electron/`, and shared features import neither wrapper. Confirm the Angular web bundle loads no native or server runtime modules.

## Hold behavior constant

- Web requires Google sign-in, initializes a fresh account from the existing Drive flow, and serves the same Angular UI.
- Web saves to persistent, account-specific server SQLite before uploading. Keep the current writer volume, directory names, SQLite format, journal format, and backup compatibility.
- Retain browser draft sign-out behavior. Preserve desktop local saves, optional Drive sync, and current restore behavior.
- Retain the coordinator, current locking and recovery rules, write policy, route validation, and optional desktop writer configuration.
- Preserve current deployment entry points, environment variables, and observable errors. Phase 2 owns removing obsolete branches and duplicate operation metadata.

## Verification and handoff

Run `node scripts/test-database.cjs`, `node scripts/test-web.cjs`, `npm run build:web`, `node scripts/build-electron.cjs`, and `git diff --check`. Run `npm run check` and the Angular browser suite where available. If packaging facilities are available, use the existing packaged smoke path to verify startup, migration lookup, and a save and reopen against an isolated profile. Report any test blocked by the environment and why.

Deliver the working refactor, list remaining behavior-preserving shims only if needed for compatibility, and record verification results and any path assumptions. Stop after Phase 1. Do not deploy, publish, push, or discard workspace changes.
