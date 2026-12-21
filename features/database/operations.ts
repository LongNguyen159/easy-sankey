import type {openDatabase} from './database';
import type {
  BudgetEnvelope,
  ExpenseCategoryDetails,
  UserDefinedLink,
} from '../../src/app/components/models';
import type {
  CommandResult,
  DatabaseSnapshot,
  EntrySearchResult,
  HistoryItem,
  MonthSave,
  MonthSaveResult,
  StoredMonth,
  TrackingMetadata,
  TrackingTarget,
} from '../../src/app/data/database';

export interface Context {
  state: ReturnType<typeof openDatabase>;
}
export const databaseChannelPrefix = 'database:';
type WebAccess = 'read' | 'write';

export interface Operation<C, I, O> {
  channel: string;
  description: string;
  web?: WebAccess;
  validate: (input: unknown) => boolean;
  run: (context: C, input: I) => O | Promise<O>;
}
export type ClientOf<T> = {
  [K in keyof T]: T[K] extends Operation<infer _C, infer I, infer O>
    ? undefined extends I
      ? (input?: I) => Promise<Awaited<O>>
      : (input: I) => Promise<Awaited<O>>
    : ClientOf<T[K]>;
};
export const object = (input: unknown): input is Record<string, unknown> =>
  !!input && typeof input === 'object' && !Array.isArray(input);
const month = (input: unknown) =>
  typeof input === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(input);
const record = (input: unknown): input is Record<string, unknown> =>
  object(input) &&
  (input['revision'] === undefined || Number.isSafeInteger(input['revision']));
export const id = (input: unknown): input is Record<string, unknown> =>
  record(input) && typeof input['id'] === 'string' && !!input['id'];
const scope = (input: unknown): input is Record<string, unknown> =>
  record(input) && month(input['month']);
const scopedId = (input: unknown): input is Record<string, unknown> =>
  scope(input) && id(input);
export const none = (input: unknown) => input === undefined;
export function operationFor<C>() {
  return function operation<I, O>(
    channel: string,
    description: string,
    validate: (input: unknown) => boolean,
    run: (context: C, input: I) => O | Promise<O>,
    web?: WebAccess,
  ): Operation<C, I, O> {
    return { channel: databaseChannelPrefix + channel, description, validate, run, web };
  };
}
type Revision = { revision?: number };
const databaseOperation = operationFor<Context>();

function modelApi<T>(name: "categories" | "fixedCosts" | "tracking") {
  return {
    list: databaseOperation<void, { revision: number; items: T[] }>(
      `${name}:list`,
      'List ordered records.',
      none,
      ({ state }) => state.crud[name].list(),
      'read',
    ),
    get: databaseOperation<{ id: string }, T | null>(
      `${name}:get`,
      'Read one record by ID.',
      id,
      ({ state }, input) => state.crud[name].get(input),
      'read',
    ),
    create: databaseOperation<{ item: T } & Revision, CommandResult<T>>(
      `${name}:create`,
      'Insert one record.',
      (input) => record(input) && object(input['item']),
      ({ state }, input) => state.crud[name].create(input),
      'write',
    ),
    update: databaseOperation<
      { id: string; changes: Partial<T> } & Revision,
      CommandResult<T>
    >(
      `${name}:update`,
      'Update selected attributes of one record.',
      (input) => id(input) && object(input['changes']),
      ({ state }, input) => state.crud[name].update(input),
      'write',
    ),
    delete: databaseOperation<{ id: string } & Revision, CommandResult<null>>(
      `${name}:delete`,
      'Delete a record; category deletion clears dependent references.',
      id,
      ({ state }, input) => state.crud[name].delete(input),
      'write',
    ),
    reorder: databaseOperation<{ ids: string[] } & Revision, CommandResult<null>>(
      `${name}:reorder`,
      'Set the complete record order.',
      (input) => record(input) && Array.isArray(input['ids']),
      ({ state }, input) => state.crud[name].reorder(input),
      'write',
    ),
    replace: databaseOperation<
      { items: T[]; base?: T[]; metadata?: TrackingMetadata } & Revision,
      CommandResult<T[]>
    >(
      `${name}:replace`,
      'Explicit transactional collection replacement for bulk editing.',
      (input) => record(input) && Array.isArray(input['items']),
      ({ state }, input) => state.crud[name].replace(input),
      'write',
    ),
  };
}
/** Define an operation here once. Registration, bridge, client types and reference docs derive from this tree. */
export const operations = {
  status: databaseOperation<
    void,
    { revision: number; initialized: boolean; recoveryRequired?: boolean }
  >(
    'status',
    'Read startup and migration status.',
    none,
    ({ state }) => state.crud.status(),
    'read',
  ),
  settings: {
    list: databaseOperation<void, CommandResult<Record<string, unknown>>>(
      'settings:list',
      'Read preferences.',
      none,
      ({ state }) => state.crud.settings.list(),
      'read',
    ),
    set: databaseOperation<{ key: string; value: unknown }, CommandResult<unknown>>(
      'settings:set',
      'Set one validated preference.',
      (input) =>
        record(input) &&
        typeof input['key'] === 'string' &&
        Object.hasOwn(input, 'value'),
      ({ state }, input) => state.crud.settings.set(input),
      'write',
    ),
  },
  history: {
    list: databaseOperation<
      { month: string; id: string },
      CommandResult<HistoryItem[]>
    >(
      'history:list',
      'Read ordered history for one entry.',
      scopedId,
      ({ state }, input) => state.crud.history.list(input),
      'read',
    ),
    append: databaseOperation<
      { month: string; id: string; item: HistoryItem },
      CommandResult<null>
    >(
      'history:append',
      'Append history and retain five items.',
      (input) => scopedId(input) && object(input['item']),
      ({ state }, input) => state.crud.history.append(input),
      'write',
    ),
    cleanup: databaseOperation<{ now?: number }, CommandResult<null>>(
      'history:cleanup',
      'Apply history retention.',
      (input) =>
        record(input) &&
        (input['now'] === undefined || typeof input['now'] === 'number'),
      ({ state }, input) => state.crud.history.cleanup(input),
      'write',
    ),
  },
  trackingMetadata: databaseOperation<void, TrackingMetadata>(
    'tracking:metadata',
    'Read tracking configuration metadata.',
    none,
    ({ state }) => state.crud.trackingMetadata(),
    'read',
  ),
  deleteCategory: databaseOperation<{ id: string }, CommandResult<null>>(
    'category:remove',
    'Delete a category and clear dependent references atomically.',
    id,
    ({ state }, input) => state.crud.deleteCategory(input),
    'write',
  ),
  state: {
    exportBackup: databaseOperation<void, string>(
      'state:export',
      'Export full JSON backup.',
      none,
      ({ state }) => state.exportBackup(),
      'read',
    ),
    restore: databaseOperation<{ text: string; revision: number }, DatabaseSnapshot>(
      'state:restore',
      'Validate and restore a full backup atomically.',
      (input) =>
        record(input) &&
        typeof input['text'] === 'string' &&
        Number.isSafeInteger(input['revision']),
      ({ state }, input) => state.restore(input.text, input.revision),
      'write',
    ),
    reset: databaseOperation<number, DatabaseSnapshot>(
      'state:reset',
      'Clear user data while retaining migration completion.',
      (input) => Number.isSafeInteger(input) && Number(input) >= 0,
      ({ state }, input) => state.reset(input),
      'write',
    ),
  },
  months: {
    list: databaseOperation<void, string[]>(
      'months:list',
      'List saved month identifiers.',
      none,
      ({ state }) => state.crud.months.list(),
      'read',
    ),
    get: databaseOperation<string, StoredMonth | null>(
      'months:get',
      'Read a month and its ordered entries.',
      month,
      ({ state }, input) => state.crud.months.get(input),
      'read',
    ),
    range: databaseOperation<
      { from?: string; to?: string } | undefined,
      CommandResult<StoredMonth[]>
    >(
      'months:range',
      'Read an inclusive month range.',
      (input) =>
        input === undefined ||
        (record(input) &&
          (input['from'] === undefined || month(input['from'])) &&
          (input['to'] === undefined || month(input['to']))),
      ({ state }, input) => state.crud.months.range(input),
      'read',
    ),
    save: databaseOperation<MonthSave, CommandResult<MonthSaveResult>>(
      'months:save',
      'Explicit transactional multi-row form/import save.',
      (input) =>
        scope(input) &&
        Array.isArray(input['entries']) &&
        typeof input['lastUpdated'] === 'string',
      ({ state }, input) => state.crud.months.save(input),
      'write',
    ),
    remove: databaseOperation<{ month: string }, CommandResult<boolean>>(
      'months:remove',
      'Delete one month and its history.',
      scope,
      ({ state }, input) => state.crud.months.delete(input),
      'write',
    ),
  },
  entries: {
    search: databaseOperation<{ query: string; preferredMonth?: string }, EntrySearchResult[]>(
      'entries:search',
      'Find saved entries by name across all months.',
      (input) => object(input) && typeof input['query'] === 'string'
        && (input['preferredMonth'] === undefined || month(input['preferredMonth'])),
      ({ state }, input) => state.crud.entries.search(input),
      'read',
    ),
    suggestNames: databaseOperation<{ month: string; prefix: string }, { name: string; type: UserDefinedLink['type'] }[]>(
      'entries:suggestNames',
      'Suggest distinct entry names and their latest types from earlier months by matching text.',
      (input) => scope(input) && typeof input['prefix'] === 'string',
      ({ state }, input) => state.crud.entries.suggestNames(input),
      'read',
    ),
    list: databaseOperation<
      { month: string },
      { revision: number; entries: UserDefinedLink[] }
    >(
      'entries:list',
      'Read ordered entries for a month.',
      scope,
      ({ state }, input) => state.crud.entries.list(input),
      'read',
    ),
    get: databaseOperation<{ month: string; id: string }, UserDefinedLink | null>(
      'entries:get',
      'Read one entry by its scoped ID.',
      scopedId,
      ({ state }, input) => state.crud.entries.get(input),
      'read',
    ),
    create: databaseOperation<
      { month: string; entry: UserDefinedLink } & Revision,
      CommandResult<UserDefinedLink | null>
    >(
      'entries:create',
      'Insert one entry.',
      (input) => scope(input) && object(input['entry']),
      ({ state }, input) => state.crud.entries.create(input),
      'write',
    ),
    update: databaseOperation<
      {
        month: string;
        id: string;
        changes: Partial<Omit<UserDefinedLink, 'id'>>;
        expected?: UserDefinedLink;
        history?: Record<string, HistoryItem>;
      } & Revision,
      CommandResult<UserDefinedLink | null>
    >(
      'entries:update',
      'Update selected entry attributes and optional history atomically.',
      (input) => scopedId(input) && object(input['changes']),
      ({ state }, input) => state.crud.entries.update(input),
      'write',
    ),
    delete: databaseOperation<
      { month: string; id: string } & Revision,
      CommandResult<null>
    >(
      'entries:delete',
      'Delete one entry/history and reparent its children.',
      scopedId,
      ({ state }, input) => state.crud.entries.delete(input),
      'write',
    ),
    reorder: databaseOperation<
      { month: string; ids: string[] } & Revision,
      CommandResult<null>
    >(
      'entries:reorder',
      'Update entry positions.',
      (input) => scope(input) && Array.isArray(input['ids']),
      ({ state }, input) => state.crud.entries.reorder(input),
      'write',
    ),
  },
  envelopes: {
    listGlobal: databaseOperation<void, BudgetEnvelope[]>(
      'envelopes:global', 'List reusable envelopes available in every month.', none,
      ({state}) => state.crud.envelopes.listGlobal(),
      'read',
    ),
    replaceGlobal: databaseOperation<{items: BudgetEnvelope[]; base: BudgetEnvelope[]}, CommandResult<BudgetEnvelope[]>>(
      'envelopes:replace-global', 'Save global allowances independently of any month.',
      input => record(input) && Array.isArray(input['items']) && Array.isArray(input['base']),
      ({state}, input) => state.crud.envelopes.replaceGlobal(input),
      'write',
    ),
  },
  categories: modelApi<ExpenseCategoryDetails>('categories'),
  fixedCosts: modelApi<UserDefinedLink>('fixedCosts'),
  tracking: modelApi<TrackingTarget>('tracking'),
};

type DatabaseOperation = Operation<Context, never, unknown>;
export type OperationTree = { [key: string]: DatabaseOperation | OperationTree };

export function isOperation(value: OperationTree | DatabaseOperation): value is DatabaseOperation {
  return typeof value.run === 'function';
}

function indexWebOperations(tree: OperationTree, index: Map<string, DatabaseOperation>) {
  for (const value of Object.values(tree)) {
    if (!isOperation(value)) indexWebOperations(value, index);
    else if (value.web) index.set(value.channel.slice(databaseChannelPrefix.length), value);
  }
  return index;
}

export const webOperations: ReadonlyMap<string, DatabaseOperation> = indexWebOperations(operations, new Map());
export type DatabaseApi = ClientOf<typeof operations>;
