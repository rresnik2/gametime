import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  HostConnection,
  NO_STREAM_RECHECK_MS,
  describeState,
  retryDelayMs,
  type ChannelStatus,
  type HostBackend,
  type HostState,
  type HostStream,
  type HostUser,
  type MessageHandler,
  type Timers,
} from './host.ts';

const USER: HostUser = { id: 'u1', email: 'host@example.test' };
const LIVE: HostStream = { id: '11111111-2222-3333-4444-555555555555', title: 'Fish time', status: 'live' };

/** Timers that only fire when the test says so. */
class FakeTimers implements Timers {
  pending = new Map<number, { fn: () => void; ms: number }>();
  private next = 1;
  setTimeout(fn: () => void, ms: number): unknown {
    const id = this.next++;
    this.pending.set(id, { fn, ms });
    return id;
  }
  clearTimeout(id: unknown): void {
    this.pending.delete(id as number);
  }
  /** Runs every pending timer once; returns their delays. */
  fire(): number[] {
    const due = [...this.pending.values()];
    this.pending.clear();
    due.forEach((t) => t.fn());
    return due.map((t) => t.ms);
  }
}

class FakeBackend implements HostBackend {
  user: HostUser | null = null;
  password = 'right';
  stream: HostStream | null = LIVE;
  findError: Error | null = null;
  sessions: string[] = [];
  joins = 0;
  leaves = 0;
  onStatus: ((status: ChannelStatus, detail?: string) => void) | null = null;
  onMessage: MessageHandler | null = null;
  sent: { event: string; payload: Record<string, unknown> }[] = [];
  raids = true;
  saveRaidsError: Error | null = null;

  async currentUser(): Promise<HostUser | null> {
    return this.user;
  }
  async signIn(email: string, password: string): Promise<HostUser> {
    if (password !== this.password) throw new Error('Wrong email or password.');
    this.user = { id: 'u1', email };
    return this.user;
  }
  async signOut(): Promise<void> {
    this.user = null;
  }
  async findStream(): Promise<HostStream | null> {
    if (this.findError) throw this.findError;
    return this.stream;
  }
  async ensureSession(streamId: string): Promise<{ raidsEnabled: boolean }> {
    if (!this.sessions.includes(streamId)) this.sessions.push(streamId);
    return { raidsEnabled: this.raids };
  }
  async setRaidsEnabled(_streamId: string, enabled: boolean): Promise<void> {
    if (this.saveRaidsError) throw this.saveRaidsError;
    this.raids = enabled;
  }
  joinChannel(
    _streamId: string,
    onStatus: (status: ChannelStatus, detail?: string) => void,
    onMessage: MessageHandler,
  ) {
    this.joins += 1;
    this.onStatus = onStatus;
    this.onMessage = onMessage;
    return {
      leave: () => (this.leaves += 1),
      send: (event: string, payload: Record<string, unknown>) => this.sent.push({ event, payload }),
    };
  }
}

/** Reads the state without letting TypeScript narrow it across asserts. */
function kindOf(host: HostConnection): string {
  return host.state.kind;
}

/** Lets pending promise callbacks run. */
const settle = () => new Promise((resolve) => setImmediate(resolve));

function setup() {
  const timers = new FakeTimers();
  const backend = new FakeBackend();
  const states: HostState['kind'][] = [];
  const host = new HostConnection((s) => states.push(s.kind), timers);
  return { timers, backend, states, host };
}

test('without Supabase settings, host features stay off', async () => {
  const { host } = setup();
  await host.start(null);
  assert.equal(kindOf(host), 'unconfigured');
});

test('with no kept session, the host starts signed out', async () => {
  const { host, backend } = setup();
  await host.start(backend);
  assert.equal(kindOf(host), 'signed-out');
  assert.equal(backend.joins, 0);
});

test('signing in finds the live stream, creates its session and joins its channel', async () => {
  const { host, backend, states } = setup();
  await host.start(backend);
  await host.signIn('host@example.test', 'right');
  assert.equal(kindOf(host), 'joining');
  assert.deepEqual(backend.sessions, [LIVE.id]);
  backend.onStatus?.('joined');
  assert.equal(kindOf(host), 'connected');
  assert.deepEqual(states, ['signed-out', 'signing-in', 'finding-stream', 'joining', 'connected']);
});

test('a kept session in this tab reconnects without signing in again', async () => {
  const { host, backend } = setup();
  backend.user = USER;
  await host.start(backend);
  backend.onStatus?.('joined');
  assert.equal(kindOf(host), 'connected');
});

test('a wrong password stays signed out with the error', async () => {
  const { host, backend } = setup();
  await host.start(backend);
  await host.signIn('host@example.test', 'wrong');
  assert.deepEqual(host.state, { kind: 'signed-out', error: 'Wrong email or password.' });
});

test('empty fields are refused before calling Supabase', async () => {
  const { host, backend } = setup();
  await host.start(backend);
  await host.signIn('  ', '');
  assert.equal(kindOf(host), 'signed-out');
  assert.match((host.state as { error?: string }).error ?? '', /email and password/);
});

test('with no stream yet, it checks again every 15 s and joins once one exists', async () => {
  const { host, backend, timers } = setup();
  backend.user = USER;
  backend.stream = null;
  await host.start(backend);
  assert.equal(kindOf(host), 'no-stream');
  assert.deepEqual([...timers.pending.values()].map((t) => t.ms), [NO_STREAM_RECHECK_MS]);

  backend.stream = LIVE;
  timers.fire();
  await settle();
  assert.equal(kindOf(host), 'joining');
});

test('a dropped channel retries with backoff, and a rejoin resets it', async () => {
  const { host, backend, timers } = setup();
  backend.user = USER;
  await host.start(backend);
  backend.onStatus?.('joined');

  backend.onStatus?.('error', 'Socket closed');
  assert.equal(kindOf(host), 'reconnecting');
  assert.equal(backend.leaves, 1, 'the dead channel is left before retrying');
  assert.deepEqual(timers.fire(), [1000]);
  await settle();
  backend.onStatus?.('error');
  assert.deepEqual(timers.fire(), [2000], 'the second failure in a row waits longer');
  await settle();
  backend.onStatus?.('joined');
  assert.equal(kindOf(host), 'connected');

  backend.onStatus?.('closed');
  assert.deepEqual(timers.fire(), [1000], 'after a successful join the backoff starts over');
});

test('a network error looking up the stream retries too', async () => {
  const { host, backend, timers } = setup();
  backend.user = USER;
  backend.findError = new Error('Failed to fetch');
  await host.start(backend);
  assert.equal(kindOf(host), 'reconnecting');
  backend.findError = null;
  timers.fire();
  await settle();
  assert.equal(kindOf(host), 'joining');
});

test('going offline waits for the online event instead of retrying', async () => {
  const { host, backend, timers } = setup();
  backend.user = USER;
  await host.start(backend);
  backend.onStatus?.('joined');

  host.setOnline(false);
  assert.equal(kindOf(host), 'reconnecting');
  assert.equal(timers.pending.size, 0);

  host.setOnline(true);
  await settle();
  assert.equal(kindOf(host), 'joining');
  backend.onStatus?.('joined');
  assert.equal(kindOf(host), 'connected');
});

test('signing out leaves the channel, cancels retries and ignores late results', async () => {
  const { host, backend, timers } = setup();
  backend.user = USER;
  await host.start(backend);
  const staleStatus = backend.onStatus;
  backend.onStatus?.('error');
  await host.signOut();
  assert.equal(kindOf(host), 'signed-out');
  assert.equal(timers.pending.size, 0);
  staleStatus?.('joined');
  assert.equal(kindOf(host), 'signed-out', 'a late status from the old channel is ignored');
});

test('retry delays double from 1 s and cap at 30 s', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7].map(retryDelayMs), [1000, 2000, 4000, 8000, 16000, 30000, 30000]);
});

test('every state has a status line for the panel', () => {
  const states: HostState[] = [
    { kind: 'unconfigured' },
    { kind: 'signed-out' },
    { kind: 'signing-in' },
    { kind: 'finding-stream', user: USER },
    { kind: 'no-stream', user: USER },
    { kind: 'joining', user: USER, stream: LIVE },
    { kind: 'connected', user: USER, stream: LIVE },
    { kind: 'reconnecting', user: USER, stream: LIVE, attempt: 2, error: 'Offline' },
  ];
  for (const s of states) assert.ok(describeState(s).label.length > 0, s.kind);
  assert.match(describeState(states[6]).detail, /ringward:11111111/);
  assert.match(describeState(states[7]).detail, /round keeps going/);
});

test('channel messages reach onMessage, but not from a channel that was left', async () => {
  const { host, backend } = setup();
  const got: string[] = [];
  host.onMessage = (event) => got.push(event);
  backend.user = USER;
  await host.start(backend);
  backend.onStatus?.('joined');
  const old = backend.onMessage;
  old?.('launch', { slot: 1 });
  backend.onStatus?.('error');
  old?.('launch', { slot: 2 });
  assert.deepEqual(got, ['launch']);
});

test('send only goes out while connected', async () => {
  const { host, backend } = setup();
  backend.user = USER;
  await host.start(backend);
  assert.equal(host.send('round', { state: 'started' }), false, 'still joining');
  backend.onStatus?.('joined');
  assert.equal(host.send('round', { state: 'started' }), true);
  assert.deepEqual(backend.sent, [{ event: 'round', payload: { state: 'started' } }]);
});

test('the raids switch comes from the saved session row', async () => {
  const { host, backend } = setup();
  const changes: boolean[] = [];
  host.onRaidsChanged = (on) => changes.push(on);
  backend.user = USER;
  backend.raids = false;
  await host.start(backend);
  assert.equal(host.raidsEnabled, false);
  assert.deepEqual(changes, [false]);
});

test('flipping the raids switch saves it, and a failed save switches it back', async () => {
  const { host, backend } = setup();
  backend.user = USER;
  await host.start(backend);
  backend.onStatus?.('joined');

  await host.setRaidsEnabled(false);
  assert.equal(host.raidsEnabled, false);
  assert.equal(backend.raids, false);

  backend.saveRaidsError = new Error('permission denied');
  await assert.rejects(host.setRaidsEnabled(true), /raids switch: permission denied/);
  assert.equal(host.raidsEnabled, false);
});
