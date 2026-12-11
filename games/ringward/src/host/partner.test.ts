import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { DuoChannel } from './duo-link.ts';
import type { DuoMessage } from './duo-protocol.ts';
import type { ChannelStatus, HostUser, Timers } from './host.ts';
import { ClaimRefused, PartnerConnection, describePartner, type PartnerBackend, type PartnerState } from './partner.ts';

const INVITE = { streamId: '11111111-2222-3333-4444-555555555555', code: 'c0de' };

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
  fire(): number[] {
    const due = [...this.pending.values()];
    this.pending.clear();
    due.forEach((t) => t.fn());
    return due.map((t) => t.ms);
  }
}

class FakeBackend implements PartnerBackend {
  user: HostUser | null = null;
  claimError: Error | null = null;
  claims: string[] = [];
  joins = 0;
  leaves = 0;
  sent: DuoMessage[] = [];
  onStatus: ((s: ChannelStatus, detail?: string) => void) | null = null;
  onMessage: ((m: unknown) => void) | null = null;

  async currentUser() {
    return this.user;
  }
  async signIn(email: string, password: string) {
    if (password !== 'right') throw new Error('Wrong email or password.');
    this.user = { id: 'friend', email };
    return this.user;
  }
  async signOut() {
    this.user = null;
  }
  async claim(streamId: string, code: string) {
    this.claims.push(`${streamId}/${code}`);
    if (this.claimError) throw this.claimError;
  }
  joinDuo(_id: string, onStatus: (s: ChannelStatus, d?: string) => void, onMessage: (m: unknown) => void): DuoChannel {
    this.joins += 1;
    this.onStatus = onStatus;
    this.onMessage = onMessage;
    return {
      send: (m) => this.sent.push(m),
      leave: () => {
        this.leaves += 1;
      },
    };
  }
}

const tick = () => new Promise((r) => setImmediate(r));

function setup(backend = new FakeBackend()) {
  const timers = new FakeTimers();
  const states: PartnerState[] = [];
  const messages: unknown[] = [];
  const conn = new PartnerConnection(INVITE, (s) => states.push(s), (m) => messages.push(m), timers);
  return { conn, backend, timers, states, messages };
}

test('signed out: sign in, take the seat, join the duo channel and say hello', async () => {
  const { conn, backend, states } = setup();
  await conn.start(backend);
  assert.equal((conn.state as PartnerState).kind, 'signed-out');
  await conn.signIn('friend@example.test', 'right');
  assert.deepEqual(backend.claims, [`${INVITE.streamId}/${INVITE.code}`]);
  assert.equal((conn.state as PartnerState).kind, 'joining');
  backend.onStatus?.('joined');
  assert.equal((conn.state as PartnerState).kind, 'connected');
  assert.deepEqual(backend.sent, [{ t: 'h', u: 'friend' }]);
  assert.deepEqual(states.map((s) => s.kind), ['signed-out', 'signing-in', 'claiming', 'joining', 'connected']);
});

test('already signed in (a reload): claims straight away', async () => {
  const backend = new FakeBackend();
  backend.user = { id: 'friend', email: null };
  const { conn } = setup(backend);
  await conn.start(backend);
  assert.equal(backend.claims.length, 1);
  assert.equal((conn.state as PartnerState).kind, 'joining');
});

test('a refused claim stops with the reason and never joins the channel', async () => {
  const backend = new FakeBackend();
  backend.user = { id: 'friend', email: null };
  backend.claimError = new ClaimRefused('This invite link is not valid or was already used');
  const { conn, timers } = setup(backend);
  await conn.start(backend);
  assert.equal((conn.state as PartnerState).kind, 'refused');
  assert.equal(backend.joins, 0);
  assert.equal(timers.pending.size, 0, 'no retry');
  assert.match(describePartner(conn.state).detail, /already used\. Ask the host for a new link/);
});

test('a network error while claiming retries with backoff', async () => {
  const backend = new FakeBackend();
  backend.user = { id: 'friend', email: null };
  backend.claimError = new Error("Can't reach GameTime");
  const { conn, timers } = setup(backend);
  await conn.start(backend);
  assert.equal((conn.state as PartnerState).kind, 'reconnecting');
  backend.claimError = null;
  assert.deepEqual(timers.fire(), [1000]);
  await tick();
  assert.equal((conn.state as PartnerState).kind, 'joining');
});

test('a dropped duo channel rejoins without claiming again', async () => {
  const backend = new FakeBackend();
  backend.user = { id: 'friend', email: null };
  const { conn, timers } = setup(backend);
  await conn.start(backend);
  backend.onStatus?.('joined');
  backend.onStatus?.('error', 'Socket closed');
  assert.equal((conn.state as PartnerState).kind, 'reconnecting');
  assert.equal(backend.leaves, 1);
  assert.deepEqual(timers.fire(), [1000]);
  assert.equal(backend.joins, 2);
  backend.onStatus?.('joined');
  assert.equal((conn.state as PartnerState).kind, 'connected');
  assert.equal(backend.claims.length, 1);
});

test('messages arrive only from the current channel, and sends only go out while connected', async () => {
  const backend = new FakeBackend();
  backend.user = { id: 'friend', email: null };
  const { conn, messages } = setup(backend);
  await conn.start(backend);
  conn.send({ t: 'h', u: 'x' });
  assert.equal(backend.sent.length, 0, 'not joined yet');
  backend.onStatus?.('joined');
  const stale = backend.onMessage;
  backend.onStatus?.('error');
  stale?.({ t: 's' });
  assert.equal(messages.length, 0, 'a dropped channel\'s late message is ignored');
});

test('signing out leaves the channel', async () => {
  const backend = new FakeBackend();
  backend.user = { id: 'friend', email: null };
  const { conn } = setup(backend);
  await conn.start(backend);
  backend.onStatus?.('joined');
  await conn.signOut();
  assert.equal((conn.state as PartnerState).kind, 'signed-out');
  assert.equal(backend.leaves, 1);
});

test('without Supabase settings the partner page says so', async () => {
  const { conn } = setup();
  await conn.start(null);
  assert.equal((conn.state as PartnerState).kind, 'unconfigured');
});
