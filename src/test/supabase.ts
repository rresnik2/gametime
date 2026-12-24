import type { Session } from '@supabase/supabase-js';

/**
 * A fake Supabase client for Jest (P2-OPS-03). A test file swaps it in for the app's client:
 *
 *   jest.mock('@/lib/supabase', () => jest.requireActual('@/test/supabase').supabaseModule);
 *
 * then answers the calls it expects with `fakeSupabase.onRpc()` and `fakeSupabase.onTable()`, and
 * reads what the app sent from `fakeSupabase.calls`. A call with no answer resolves to an error
 * (so the screen shows its error state) and is listed in `fakeSupabase.unanswered`.
 * `fakeSupabase.reset()` runs before every test (see `src/test/setup.ts`).
 */

export type FakeError = { message: string; code?: string };
export type FakeResult = { data?: unknown; error?: FakeError | null; count?: number | null };

export type TableAction = 'select' | 'insert' | 'upsert' | 'update' | 'delete';

/** One query the app built with `from(table)`, as the fake saw it. */
export type TableQuery = {
  table: string;
  action: TableAction;
  /** The rows passed to insert, upsert or update. */
  values?: unknown;
  /** Filters in the order they were added, for example `{ op: 'eq', column: 'user_id', value: 'u1' }`. */
  filters: { op: string; column: string; value: unknown }[];
  /** `single()` or `maybeSingle()`, if the query ended with one. */
  single?: 'single' | 'maybeSingle';
};

type RpcHandler = (args: Record<string, unknown> | undefined) => FakeResult | Promise<FakeResult>;
type TableHandler = (query: TableQuery) => FakeResult | Promise<FakeResult>;
type FunctionHandler = (body: unknown) => FakeResult | Promise<FakeResult>;
/** One Storage call: an upload (with its path and options) or a remove (with its paths). */
export type StorageCall =
  | { bucket: string; action: 'upload'; path: string; options?: unknown }
  | { bucket: string; action: 'remove'; paths: string[] };
type StorageHandler = (call: StorageCall) => FakeResult | Promise<FakeResult>;
type AuthListener = (event: string, session: Session | null) => void;
type ChangeFilter = { event: string; schema?: string; table?: string };
type ChangeListener = { filter: ChangeFilter; callback: (payload: { eventType: string; new: unknown }) => void };
type BroadcastListener = { event: string; callback: (message: { payload: unknown }) => void };
type FakeChannel = {
  topic: string;
  private: boolean;
  open: boolean;
  changes: ChangeListener[];
  broadcasts: BroadcastListener[];
  onStatus?: (status: string) => void;
};

const FILTERS = ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'like', 'ilike', 'is', 'in', 'contains', 'match', 'not', 'or'];
const MODIFIERS = ['order', 'limit', 'range', 'abortSignal'];

function createState() {
  return {
    rpc: new Map<string, RpcHandler>(),
    tables: new Map<string, TableHandler>(),
    functions: new Map<string, FunctionHandler>(),
    storage: null as StorageHandler | null,
    session: null as Session | null,
    listeners: new Set<AuthListener>(),
    channels: [] as FakeChannel[],
    calls: {
      rpc: [] as { name: string; args: Record<string, unknown> | undefined }[],
      from: [] as TableQuery[],
      channels: [] as string[],
      functions: [] as { name: string; body: unknown }[],
      storage: [] as StorageCall[],
    },
    unanswered: [] as string[],
  };
}

let state = createState();

function noAnswer(what: string): FakeResult {
  state.unanswered.push(what);
  return { data: null, error: { message: `No fake answer for ${what}` } };
}

function settle(result: FakeResult) {
  return { data: result.data ?? null, error: result.error ?? null, count: result.count ?? null };
}

function queryBuilder(table: string) {
  const query: TableQuery = { table, action: 'select', filters: [] };
  let actionSet = false;
  const builder: Record<string, unknown> = {};
  const setAction = (action: TableAction, values?: unknown) => {
    query.action = action;
    query.values = values;
    actionSet = true;
    return builder;
  };
  builder.select = () => {
    // `.insert(...).select()` returns the inserted rows; the action stays an insert.
    if (!actionSet) setAction('select');
    return builder;
  };
  builder.insert = (values: unknown) => setAction('insert', values);
  builder.upsert = (values: unknown) => setAction('upsert', values);
  builder.update = (values: unknown) => setAction('update', values);
  builder.delete = () => setAction('delete');
  for (const op of FILTERS) {
    builder[op] = (column: string, value: unknown) => {
      query.filters.push({ op, column, value });
      return builder;
    };
  }
  for (const name of MODIFIERS) builder[name] = () => builder;
  builder.single = () => {
    query.single = 'single';
    return builder;
  };
  builder.maybeSingle = () => {
    query.single = 'maybeSingle';
    return builder;
  };
  builder.then = (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) => {
    state.calls.from.push(query);
    const handler = state.tables.get(table);
    return Promise.resolve(handler ? handler(query) : noAnswer(`from('${table}').${query.action}`))
      .then(settle)
      .then(resolve, reject);
  };
  return builder;
}

function emit(event: string, session: Session | null) {
  state.session = session;
  for (const listener of state.listeners) listener(event, session);
}

function createClient() {
  const channel = (topic: string, options?: { config?: { private?: boolean } }) => {
    state.calls.channels.push(topic);
    const fake: FakeChannel = { topic, private: !!options?.config?.private, open: true, changes: [], broadcasts: [] };
    state.channels.push(fake);
    const ch = {
      topic,
      fake,
      on: (type: string, filter: ChangeFilter, callback: ChangeListener['callback'] & BroadcastListener['callback']) => {
        if (type === 'postgres_changes') fake.changes.push({ filter, callback });
        if (type === 'broadcast') fake.broadcasts.push({ event: filter.event, callback });
        return ch;
      },
      subscribe: (onStatus?: (status: string) => void) => {
        fake.onStatus = onStatus;
        return ch;
      },
      unsubscribe: async () => 'ok',
      send: async () => 'ok',
      track: async () => 'ok',
    };
    return ch;
  };
  return {
    rpc: (name: string, args?: Record<string, unknown>) => {
      state.calls.rpc.push({ name, args });
      const handler = state.rpc.get(name);
      return Promise.resolve(handler ? handler(args) : noAnswer(`rpc('${name}')`)).then(settle);
    },
    from: (table: string) => queryBuilder(table),
    functions: {
      invoke: (name: string, options: { body?: unknown } = {}) => {
        state.calls.functions.push({ name, body: options.body });
        const handler = state.functions.get(name);
        return Promise.resolve(handler ? handler(options.body) : noAnswer(`functions.invoke('${name}')`)).then(settle);
      },
    },
    storage: {
      from: (bucket: string) => {
        const call = (c: StorageCall) => {
          state.calls.storage.push(c);
          const handler = state.storage;
          return Promise.resolve(handler ? handler(c) : noAnswer(`storage.${c.action}`)).then(settle);
        };
        return {
          upload: (path: string, _body: unknown, options?: unknown) => call({ bucket, action: 'upload', path, options }),
          remove: (paths: string[]) => call({ bucket, action: 'remove', paths }),
          getPublicUrl: (path: string) => ({
            data: { publicUrl: `http://127.0.0.1:54321/storage/v1/object/public/${bucket}/${path}` },
          }),
        };
      },
    },
    channel,
    realtime: { setAuth: async () => undefined },
    removeChannel: async (ch: { fake?: FakeChannel }) => {
      if (ch.fake) ch.fake.open = false;
      return 'ok';
    },
    auth: {
      getSession: jest.fn(async () => ({ data: { session: state.session }, error: null })),
      onAuthStateChange: jest.fn((listener: AuthListener) => {
        state.listeners.add(listener);
        return { data: { subscription: { unsubscribe: () => state.listeners.delete(listener) } } };
      }),
      signUp: jest.fn(async (_credentials: unknown): Promise<{ data: unknown; error: unknown }> => ({
        data: { user: null, session: null },
        error: null,
      })),
      signInWithPassword: jest.fn(async (_credentials: unknown): Promise<{ data: unknown; error: unknown }> => ({
        data: { user: null, session: null },
        error: null,
      })),
      signOut: jest.fn(async () => {
        emit('SIGNED_OUT', null);
        return { error: null };
      }),
      startAutoRefresh: jest.fn(),
      stopAutoRefresh: jest.fn(),
    },
  };
}

let client = createClient();

export const fakeSupabase = {
  /** The client `getSupabase()` returns; its `auth` methods are `jest.fn()`s. */
  get client() {
    return client;
  },
  get calls() {
    return state.calls;
  },
  /** Calls the app made that no handler answered. */
  get unanswered() {
    return state.unanswered;
  },
  onRpc(name: string, handler: RpcHandler | FakeResult) {
    state.rpc.set(name, typeof handler === 'function' ? handler : () => handler);
  },
  onTable(table: string, handler: TableHandler | FakeResult) {
    state.tables.set(table, typeof handler === 'function' ? handler : () => handler);
  },
  /** Answers `functions.invoke(name)`: an Edge Function's JSON as `data`, or an `error`. */
  onFunction(name: string, handler: FunctionHandler | FakeResult) {
    state.functions.set(name, typeof handler === 'function' ? handler : () => handler);
  },
  /** Answers Storage uploads and removes. */
  onStorage(handler: StorageHandler | FakeResult) {
    state.storage = typeof handler === 'function' ? handler : () => handler;
  },
  /** The session `getSession()` returns. Set it before rendering, or call `signIn()` after. */
  setSession(session: Session | null) {
    state.session = session;
  },
  signIn(session: Session) {
    emit('SIGNED_IN', session);
  },
  /** Topics of the Realtime channels that are open now (created and not removed). */
  get openChannels() {
    return state.channels.filter((c) => c.open).map((c) => c.topic);
  },
  /** Delivers a Postgres change to every open channel listening for it, as Realtime would. */
  realtime(table: string, event: 'INSERT' | 'UPDATE' | 'DELETE', row: Record<string, unknown>) {
    for (const ch of state.channels) {
      if (!ch.open) continue;
      for (const { filter, callback } of ch.changes) {
        if ((filter.table ?? table) !== table) continue;
        if (filter.event !== '*' && filter.event !== event) continue;
        callback({ eventType: event, new: row });
      }
    }
  },
  /** Delivers a broadcast to every open private channel on `topic`, as the game's host would send it. */
  broadcast(topic: string, event: string, payload: Record<string, unknown>) {
    for (const ch of state.channels) {
      if (!ch.open || !ch.private || ch.topic !== topic) continue;
      for (const listener of ch.broadcasts) if (listener.event === event) listener.callback({ payload });
    }
  },
  /** Reports a channel status (`SUBSCRIBED` after a (re)connect) to every open channel, as Realtime would. */
  channelStatus(status: string) {
    for (const ch of state.channels) if (ch.open) ch.onStatus?.(status);
  },
  reset() {
    state = createState();
    client = createClient();
  },
};

/** Stands in for `@/lib/supabase`. */
export const supabaseModule = {
  isSupabaseConfigured: true,
  getSupabase: () => client,
};

/** A signed-in session for `userId`, with only the fields the app reads. */
export function fakeSession(userId = 'user-1', email = 'viewer@gametime.test'): Session {
  return {
    access_token: 'test-access-token',
    refresh_token: 'test-refresh-token',
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    user: {
      id: userId,
      email,
      aud: 'authenticated',
      app_metadata: {},
      user_metadata: {},
      created_at: '2026-12-01T00:00:00Z',
    },
  };
}
