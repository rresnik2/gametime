'use strict';
/* Hosting on GameTime (P3-GAME-08): viewer omens from the stream channel go through the session
   adapter's checks, the host's state goes out when it changes, the switches are saved, and the
   sign-in / stream / channel state machine. The real game runs headless; Supabase is faked. */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { loadBiosphere } = require('./load-headless.cjs');

const { run } = loadBiosphere({ seed: 'gametime-host-test' });
const HOST = run('HOST');
const SESSION = run('SESSION');
const plain = (v) => JSON.parse(JSON.stringify(v));
const kingdoms = () => plain(run('tribes.filter(t=>t.alive&&t.pop>0).map(t=>t.title)'));
const chronicle = () => run('logs[0].m');

/** A session with the host in it and a game host whose messages and saves are recorded. */
function hostedGame() {
  let clock = 0;
  const S = SESSION.create({ now: () => clock });
  S.join({ id: 'host', role: 'host', name: 'Host' });
  const sent = [];
  const saved = [];
  const game = HOST.createGameHost({
    session: S, hostId: 'host', chaos: SESSION.chaos,
    send: (event, payload) => sent.push({ event, payload: plain(payload) }),
    save: (sw) => { saved.push(plain(sw)); },
  });
  return { S, game, sent, saved, later: (ms) => { clock += ms; } };
}

test('the page loads with the host scripts and does nothing until H (no settings, no sign-in)', () => {
  assert.equal(run('typeof HOST_CONFIG'), 'object');
  assert.equal(run('HOST_CONFIG.url'), '', 'the repo copy has no Supabase settings');
  assert.equal(run('typeof HOST_SUPABASE.createBackend'), 'function');
  assert.equal(run('gtHost.state'), null, 'no connection was started');
});

test('omen payloads: only {kind, kingdom, by} with a real GameTime username get through', () => {
  const ok = { kind: 'harvest', kingdom: 'Dominion of Iskizzar', by: 'wren_7' };
  assert.deepEqual(plain(HOST.parseOmen(ok)), ok);
  assert.deepEqual(plain(HOST.parseOmen({ ...ok, name: 'Mallory', extra: 1 })), ok, 'extra fields are left behind');
  for (const by of ['Wren', 'wren 7', '<b>admin</b>', 'ab', 'a'.repeat(21), '', 7, null]) {
    assert.equal(HOST.parseOmen({ ...ok, by }), null, `by=${JSON.stringify(by)}`);
  }
  assert.equal(HOST.parseOmen({ ...ok, kingdom: '' }), null);
  assert.equal(HOST.parseOmen({ ...ok, kingdom: 'x'.repeat(81) }), null);
  assert.equal(HOST.parseOmen({ ...ok, kind: { toString: () => 'harvest' } }), null);
  assert.equal(HOST.parseOmen(null), null);
  assert.equal(HOST.parseOmen([ok]), null);
  assert.equal(HOST.parseOmen('{"kind":"harvest"}'), null);
  const full = { ...ok, request_id: 'req-1', viewer_id: '00000000-0000-4000-8000-000000000001' };
  assert.deepEqual(plain(HOST.parseOmen(full)), full, 'the function’s request_id and viewer_id are kept');
  assert.equal(HOST.parseOmen({ ...ok, request_id: '<x>' }), null);
  assert.equal(HOST.parseOmen({ ...ok, viewer_id: 'v'.repeat(65) }), null);
});

test('with the function’s viewer_id the viewer is keyed by it, and the answer carries request_id', () => {
  const { S, game, sent } = hostedGame();
  const K = kingdoms()[0];
  game.receive({ request_id: 'req-9', viewer_id: 'abc-123', kind: 'rain', kingdom: K, by: 'kit_lark' });
  assert.equal(S.member('viewer:abc-123').name, 'kit_lark');
  assert.deepEqual(sent.at(-1).payload, { request_id: 'req-9', viewer_id: 'abc-123', by: 'kit_lark', kind: 'rain', kingdom: K, result: 'queued' });
  S.tick();
});

test('an omen goes through the adapter, waits for the tick, and the Chronicle names the viewer as sent', () => {
  const { S, game, sent } = hostedGame();
  const K = kingdoms()[0];
  const r = game.receive({ kind: 'harvest', kingdom: K, by: 'wren_7', name: 'Mallory' });
  assert.equal(r.result, 'queued');
  assert.deepEqual(sent.at(-1), { event: 'omen_result', payload: { by: 'wren_7', kind: 'harvest', kingdom: K, result: 'queued' } });
  assert.equal(S.member('viewer:wren_7').role, 'viewer');
  S.tick();
  assert.match(chronicle(), new RegExp(`wren_7 sent harvest to the ${K}`));
  assert.doesNotMatch(chronicle(), /Mallory/);
});

test('malformed omens are dropped: nothing reaches the game or the channel', () => {
  const { S, game, sent } = hostedGame();
  const K = kingdoms()[0];
  assert.equal(game.receive({ kind: 'harvest', kingdom: K, by: '<b>Admin</b>' }).result, 'dropped');
  assert.equal(game.receive({ kind: 'harvest', by: 'wren_7' }).result, 'dropped');
  assert.equal(game.receive('harvest').result, 'dropped');
  assert.equal(sent.length, 0);
  assert.equal(S.members('viewer').length, 0);
  assert.equal(S.pending().length, 0);
});

test('the adapter refuses what a viewer may not do: unknown kingdoms and kinds, chaos, omens off, cooldown', () => {
  const { S, game, later } = hostedGame();
  const [K] = kingdoms();
  assert.match(game.receive({ kind: 'harvest', kingdom: 'Kingdom of Nowhere', by: 'moss' }).reason, /not a valid kingdom/);
  assert.match(game.receive({ kind: 'plague', kingdom: K, by: 'moss' }).reason, /not a valid kind/);
  later(10_000);
  assert.match(game.receive({ kind: 'lightning', kingdom: K, by: 'quill' }).reason, /not a valid kind/, 'lightning needs chaos');
  S.control('host', 'chaos', { on: true });
  later(10_000);
  assert.equal(game.receive({ kind: 'lightning', kingdom: K, by: 'quill' }).result, 'queued');
  assert.match(game.receive({ kind: 'rain', kingdom: K, by: 'quill' }).reason, /cooling down/);
  S.control('host', 'set', { key: 'viewersEnabled', value: false });
  later(10_000);
  assert.match(game.receive({ kind: 'rain', kingdom: K, by: 'nell' }).reason, /switched viewer actions off/);
  S.tick();
});

test('state for the app’s sheet: kingdoms, allowed omens, switches; sent when it changes', () => {
  const { S, game, sent } = hostedGame();
  assert.equal(game.syncState(), true);
  const first = sent.at(-1);
  assert.equal(first.event, 'state');
  assert.deepEqual(first.payload.kingdoms.map((k) => k.name), kingdoms());
  assert.ok(first.payload.kingdoms.every((k) => typeof k.people === 'string'));
  assert.deepEqual(first.payload.omens, ['rain', 'harvest', 'festival', 'herd']);
  assert.equal(first.payload.omens_enabled, true);
  assert.equal(first.payload.chaos_enabled, false);
  assert.equal(first.payload.paused, false);
  assert.equal(game.syncState(), false, 'nothing changed: nothing sent');
  S.control('host', 'chaos', { on: true });
  assert.equal(game.syncState(), true);
  assert.deepEqual(sent.at(-1).payload.omens, ['rain', 'harvest', 'festival', 'herd', 'lightning']);
  assert.equal(sent.at(-1).payload.chaos_enabled, true);
  assert.equal(game.syncState(true), true, 'forced (keepalive for viewers who join late)');
  S.control('host', 'chaos', { on: false });
});

test('switches: the saved ones win on the first connect; the host’s changes are saved after that', () => {
  const { S, game, saved } = hostedGame();
  S.control('host', 'chaos', { on: true });
  assert.deepEqual(saved, [], 'not connected: nothing to save to');
  game.connected('stream-1', { omens_enabled: false, chaos_enabled: false });
  assert.equal(S.settings().viewersEnabled, false, 'omens off, as saved in game_sessions');
  assert.equal(SESSION.chaos(), false);
  assert.deepEqual(saved, [], 'applying the saved switches does not write them back');
  S.control('host', 'set', { key: 'viewersEnabled', value: true });
  assert.deepEqual(saved.at(-1), { omens_enabled: true, chaos_enabled: false });
  S.control('host', 'chaos', { on: true });
  assert.deepEqual(saved.at(-1), { omens_enabled: true, chaos_enabled: true });
  game.disconnected();
  S.control('host', 'chaos', { on: false });
  assert.equal(saved.length, 2, 'offline: not saved');
  game.connected('stream-1', { omens_enabled: true, chaos_enabled: true });
  assert.deepEqual(saved.at(-1), { omens_enabled: true, chaos_enabled: false }, 'a reconnect saves what the host set meanwhile');
  assert.equal(SESSION.chaos(), false, 'and keeps it');
  game.stop();
});

/* ---------- the connection state machine, with a fake backend and hand-run timers ---------- */
function fakeTimers() {
  const due = new Map();
  let n = 0;
  return {
    setTimeout: (fn, ms) => { due.set(++n, { fn, ms }); return n; },
    clearTimeout: (id) => { due.delete(id); },
    pending: () => [...due.values()].map((t) => t.ms),
    runAll: async () => { const all = [...due.values()]; due.clear(); for (const t of all) await t.fn(); await flush(); },
  };
}
const flush = () => new Promise((r) => setImmediate(r));
const USER = { id: 'u1', email: 'host@example.test' };
const STREAM = { id: '11111111-2222-4333-8444-555555555555', title: 'Gods at play', status: 'live' };

function fakeBackend(over = {}) {
  const b = {
    user: null, stream: STREAM, switches: { omens_enabled: true, chaos_enabled: false },
    channels: [], ended: null, ensured: [],
    currentUser: async () => b.user,
    onSignedOut: (fn) => { b.ended = fn; return () => {}; },
    signIn: async (email, password) => {
      if (password !== 'right') throw new Error('Wrong email or password.');
      b.user = USER; return USER;
    },
    signOut: async () => { b.user = null; },
    findStream: async () => b.stream,
    ensureSession: async (streamId, userId) => { b.ensured.push([streamId, userId]); return b.switches; },
    joinChannel: (streamId, onStatus, onOmen) => {
      const ch = { streamId, onStatus, onOmen, sent: [], left: false, send: (e, p) => ch.sent.push([e, p]), leave: () => { ch.left = true; } };
      b.channels.push(ch);
      return ch;
    },
    ...over,
  };
  return b;
}

test('connection: no settings means host features stay off', async () => {
  const c = HOST.createConnection(() => {}, fakeTimers());
  await c.start(null);
  assert.equal(c.state.kind, 'unconfigured');
  assert.match(HOST.describeState(c.state).detail, /plays as usual/);
});

test('connection: sign in, wait for a stream, create the session row, join biosphere:<stream_id>', async () => {
  const timers = fakeTimers();
  const b = fakeBackend({ stream: null });
  const seen = [];
  const c = HOST.createConnection((s) => seen.push(s.kind), timers);
  await c.start(b);
  assert.equal(c.state.kind, 'signed-out');
  await c.signIn(' ', '');
  assert.match(c.state.error, /Enter your GameTime email/);
  await c.signIn('host@example.test', 'wrong');
  assert.equal(c.state.error, 'Wrong email or password.');
  await c.signIn('host@example.test', 'right');
  assert.equal(c.state.kind, 'no-stream');
  assert.deepEqual(timers.pending(), [HOST.NO_STREAM_RECHECK_MS]);
  b.stream = STREAM;
  await timers.runAll();
  assert.equal(c.state.kind, 'joining');
  assert.deepEqual(b.ensured, [[STREAM.id, USER.id]]);
  assert.deepEqual(plain(c.state.switches), b.switches);
  assert.equal(c.send('state', {}), false, 'nothing is sent before the channel is joined');
  b.channels[0].onStatus('joined');
  assert.equal(c.state.kind, 'connected');
  assert.match(HOST.describeState(c.state).detail, /biosphere:11111111/);
  assert.equal(c.send('state', { a: 1 }), true);
  assert.deepEqual(b.channels[0].sent, [['state', { a: 1 }]]);
  const omens = [];
  c.onOmen = (p) => omens.push(p);
  b.channels[0].onOmen({ kind: 'rain' });
  assert.deepEqual(omens, [{ kind: 'rain' }]);
  assert.ok(seen.includes('finding-stream') && seen.includes('signing-in'));
});

test('connection: a dropped channel retries with backoff and ignores the old channel', async () => {
  const timers = fakeTimers();
  const b = fakeBackend({ user: USER });
  const c = HOST.createConnection(() => {}, timers);
  const omens = [];
  c.onOmen = (p) => omens.push(p);
  await c.start(b);
  b.channels[0].onStatus('joined');
  b.channels[0].onStatus('error', 'socket closed');
  assert.equal(c.state.kind, 'reconnecting');
  assert.equal(c.state.attempt, 1);
  assert.equal(b.channels[0].left, true);
  assert.deepEqual(timers.pending(), [HOST.retryDelayMs(1)]);
  b.channels[0].onOmen({ kind: 'late' });
  assert.deepEqual(omens, [], 'an omen from the old channel is ignored');
  await timers.runAll();
  b.channels[1].onStatus('joined');
  assert.equal(c.state.kind, 'connected');
  assert.equal(HOST.retryDelayMs(1), 1000);
  assert.equal(HOST.retryDelayMs(3), 4000);
  assert.equal(HOST.retryDelayMs(10), 30000);
});

test('connection: offline waits for the online event; a sign-in ended elsewhere stops hosting', async () => {
  const timers = fakeTimers();
  const b = fakeBackend({ user: USER });
  const c = HOST.createConnection(() => {}, timers);
  await c.start(b);
  b.channels[0].onStatus('joined');
  c.setOnline(false);
  assert.equal(c.state.kind, 'reconnecting');
  assert.equal(c.state.error, 'Offline');
  c.setOnline(true);
  await flush();
  b.channels[1].onStatus('joined');
  assert.equal(c.state.kind, 'connected');
  b.ended();
  assert.equal(c.state.kind, 'signed-out');
  assert.equal(c.state.error, HOST.SESSION_ENDED);
  assert.equal(b.channels[1].left, true);
});

test('connection: a stream that ends moves the host to the newer one', async () => {
  const timers = fakeTimers();
  const b = fakeBackend({ user: USER });
  const c = HOST.createConnection(() => {}, timers);
  await c.start(b);
  b.channels[0].onStatus('joined');
  assert.deepEqual(timers.pending(), [HOST.STREAM_RECHECK_MS]);
  b.stream = { ...STREAM, id: '99999999-2222-4333-8444-555555555555' };
  await timers.runAll();
  assert.equal(b.channels[0].left, true);
  assert.equal(b.channels[1].streamId, b.stream.id);
});

/* ---------- the dev script ---------- */
const script = path.join(__dirname, '..', 'scripts', 'send-omens.mjs');
function runScript(env, args) {
  try {
    execFileSync(process.execPath, [script, ...args], { env: { ...process.env, SUPABASE_URL: '', SUPABASE_SERVICE_ROLE_KEY: '', SERVICE_ROLE_KEY: '', ...env }, stdio: 'pipe' });
    return { code: 0, err: '' };
  } catch (e) {
    return { code: e.status, err: String(e.stderr) };
  }
}

test('send-omens refuses anything but local Supabase, and needs a key, a stream and a kingdom', () => {
  const stream = ['--stream', STREAM.id, '--kingdom', 'Dominion of Iskizzar'];
  let r = runScript({ SUPABASE_URL: 'https://abcd.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k' }, stream);
  assert.equal(r.code, 1);
  assert.match(r.err, /local Supabase only/);
  r = runScript({ SUPABASE_URL: 'http://127.0.0.1.example.com:54321', SUPABASE_SERVICE_ROLE_KEY: 'k' }, stream);
  assert.match(r.err, /local Supabase only/);
  r = runScript({ SUPABASE_URL: 'http://127.0.0.1:54321' }, stream);
  assert.match(r.err, /SUPABASE_SERVICE_ROLE_KEY/);
  r = runScript({ SUPABASE_SERVICE_ROLE_KEY: 'k' }, ['--stream', 'nope', '--kingdom', 'X']);
  assert.match(r.err, /--stream/);
  r = runScript({ SUPABASE_SERVICE_ROLE_KEY: 'k' }, ['--stream', STREAM.id]);
  assert.match(r.err, /--kingdom/);
});
