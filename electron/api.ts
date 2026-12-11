import { id, none, object, operationFor, operations as databaseOperations } from '../features/database/operations';
import type { Context as DatabaseContext, ClientOf } from '../features/database/operations';
import type { DriveComparison, DriveStatus } from '../features/drive-sync/status';
import type { DatabaseSnapshot } from '../src/app/data/database';

interface DriveSync {
  status(): DriveStatus;
  connect(): Promise<unknown>;
  disconnect(): Promise<unknown>;
  ignore(): Promise<unknown>;
  now(): Promise<unknown>;
  download(id: string, revision: number): Promise<unknown>;
  recreate(): Promise<unknown>;
  keepLocal(id: string, revision: number): Promise<unknown>;
  compare(id: string, revision: number): Promise<DriveComparison>;
  export(id: string): Promise<unknown>;
}

/** Existing JavaScript store stays private to the main process. */
export interface Context extends DatabaseContext {
  exportFile: () => Promise<boolean>;
  drive: DriveSync;
  acknowledgeDrivePull(id: string, ready: boolean): void;
}
const operation = operationFor<Context>();
type ReviewedCopy = { id: string; revision: number };
const reviewedCopy = (input: unknown) =>
  id(input) && typeof input['revision'] === 'number' && Number.isSafeInteger(input['revision']) && input['revision'] >= 0;

export const operations = {
  ...databaseOperations,
  drive: {
    status: operation<void, DriveStatus>('drive:status', 'Read Google Drive sync status.', none,
      ({ drive }) => drive.status()),
    connect: operation<void, void>('drive:connect', 'Connect Google Drive in the system browser.', none,
      async ({ drive }) => { await drive.connect(); }),
    disconnect: operation<void, void>('drive:disconnect', 'Disconnect Google Drive.', none,
      async ({ drive }) => { await drive.disconnect(); }),
    ignore: operation<void, void>('drive:ignore', 'Pause automatic sync on this device.', none,
      async ({ drive }) => { await drive.ignore(); }),
    now: operation<void, void>('drive:now', 'Check Google Drive and sync now.', none,
      async ({ drive }) => { await drive.now(); }),
    download: operation<ReviewedCopy, void>('drive:download', 'Accept the offered Drive snapshot.', reviewedCopy,
      async ({ drive }, input) => { await drive.download(input.id, input.revision); }),
    recreate: operation<void, void>('drive:recreate', 'Upload a fresh backup after the Drive backup was deleted.', none,
      async ({ drive }) => { await drive.recreate(); }),
    keepLocal: operation<ReviewedCopy, void>('drive:keep-local', 'Replace the offered Drive copy with local data.', reviewedCopy,
      async ({ drive }, input) => { await drive.keepLocal(input.id, input.revision); }),
    acknowledgePull: operation<{ id: string; ready: boolean }, void>(
      'drive:acknowledge-pull', 'Confirm whether local editors are ready to apply Drive changes.',
      input => id(input) && typeof input['ready'] === 'boolean',
      (context, input) => context.acknowledgeDrivePull(input.id, input.ready)),
    compare: operation<ReviewedCopy, DriveComparison>('drive:compare', 'Compare the offered Drive copy with the workspace.', reviewedCopy,
      ({ drive }, input) => drive.compare(input.id, input.revision)),
    export: operation<{ id: string }, void>('drive:export', 'Export a selected Drive snapshot.', id,
      async ({ drive }, input) => { await drive.export(input.id); }),
  },
  state: {
    ...databaseOperations.state,
    initialize: operation<Record<string, string>, DatabaseSnapshot>(
      'state:initialize',
      'Import released LocalStorage once; retain the original data.',
      (input) =>
        object(input) &&
        Object.values(input).every((value) => typeof value === 'string'),
      ({ state }, input) => state.initialize(input),
    ),
    snapshot: operation<void, DatabaseSnapshot>(
      'state:snapshot',
      'Read a full snapshot for diagnostics/recovery.',
      none,
      ({ state }) => state.snapshot(),
    ),
    exportFile: operation<void, boolean>(
      'state:export-file',
      'Export backup using the native save dialog.',
      none,
      (context) => context.exportFile(),
    ),
  },
};

export type ElectronDatabaseApi = ClientOf<typeof operations>;
