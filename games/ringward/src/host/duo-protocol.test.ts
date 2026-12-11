import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  NO_INPUT,
  autopilotInputs,
  createGame,
  launch,
  nearestShieldIndex,
  startRound,
  stepShield,
  update,
  wrapAngle,
  type Game,
  type Input,
  type Shard,
} from '../game.ts';
import {
  INPUT_HZ,
  INPUT_KEEPALIVE_MS,
  InputHistory,
  MAX_WIRE_RAIDERS,
  MAX_WIRE_SHARDS,
  PARTNER_SILENT_MS,
  STATE_HZ,
  ShardIds,
  SnapshotBuffer,
  decodeInput,
  decodeState,
  encodeInput,
  encodeState,
  interpolate,
  messageBytes,
  predictShield,
  setShieldCount,
  shouldSendInput,
  snapshotToGame,
  type Snapshot,
} from './duo-protocol.ts';

/** Deterministic random numbers (mulberry32). */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const EXTRAS = { hostMs: 1000, ack: 7, ackAgeMs: 20, best: 900, newBest: false };

function playedGame(seconds: number, seed = 1): Game {
  const game = createGame(seeded(seed), { duo: true });
  startRound(game);
  for (let t = 0; t < seconds; t += 1 / 60) update(game, autopilotInputs(game), 1 / 60);
  return game;
}

function shard(over: Partial<Shard>): Shard {
  return { angle: 0, dist: 1, speed: 0.5, state: 'flying', warning: 0, by: null, ...over };
}

test('a state message survives the wire with the values the partner draws', () => {
  const game = playedGame(20);
  launch(game, { slot: 3, by: 'pixelpilot' });
  for (let i = 0; i < 90; i++) update(game, autopilotInputs(game), 1 / 60);
  const ids = new ShardIds();
  const snap = decodeState(JSON.parse(JSON.stringify(encodeState(game, ids, EXTRAS))));
  assert.ok(snap);
  assert.equal(snap.phase, game.phase);
  assert.equal(snap.score, game.score);
  assert.equal(snap.cracks, game.cracks);
  assert.equal(snap.combo, game.combo);
  assert.equal(snap.ack, 7);
  assert.equal(snap.hostMs, 1000);
  assert.equal(snap.best, 900);
  assert.ok(Math.abs(snap.elapsed - game.elapsed) < 0.01);
  snap.shields.forEach((a, i) => assert.ok(Math.abs(a - game.shields[i]) < 0.001));
  assert.deepEqual(snap.hurt, game.hurt);
  assert.equal(snap.shards.length, Math.min(MAX_WIRE_SHARDS, game.shards.length));
  for (const s of snap.shards) {
    const original = game.shards.find((g) => ids.get(g) === s.id);
    assert.ok(original, 'every shard keeps its id');
    assert.ok(Math.abs(original.dist - s.dist) < 0.001);
    assert.equal(original.state, s.state);
    assert.equal(original.by, s.by);
  }
});

test('a worst-case state message stays under 1 KB', () => {
  const game = playedGame(5);
  const name = 'x'.repeat(40); // Longer than any username; cut to 20 on the wire.
  game.shards = Array.from({ length: 30 }, (_, i) =>
    shard({ angle: -3.14159 + i * 0.2, dist: 0.987654, state: i % 3 === 0 ? 'warning' : i % 3 === 1 ? 'flying' : 'deflected', warning: 0.61, by: `${name}${i}` }),
  );
  game.events = Array.from({ length: 12 }, () => ({ kind: 'perfect' as const, angle: -3.14159, points: 125, age: 1.19, by: name }));
  game.score = 999_999;
  game.combo = 999;
  game.elapsed = 119.99;
  game.coreBreaker = name;
  for (let i = 0; i < 500; i++) game.raiders.set(`${name}${i}`, { launched: 99, cracks: 3 });
  const msg = encodeState(game, new ShardIds(), { hostMs: 123_456_789, ack: 999_999, ackAgeMs: 99_999, best: 999_999, newBest: true });
  const bytes = messageBytes(msg);
  assert.ok(bytes < 1024, `${bytes} bytes`);
  assert.equal(msg.x.length, MAX_WIRE_SHARDS);
});

test('a typical mid-round message is a few hundred bytes', () => {
  const bytes = messageBytes(encodeState(playedGame(60), new ShardIds(), EXTRAS));
  assert.ok(bytes < 500, `${bytes} bytes`);
});

test('with more shards than fit, the ones arriving soonest are sent', () => {
  const game = createGame(seeded(2), { duo: true });
  game.shards = Array.from({ length: 14 }, (_, i) => shard({ dist: 0.3 + i * 0.05 }));
  game.shards.push(shard({ state: 'deflected', dist: 0.5 }));
  const snap = decodeState(encodeState(game, new ShardIds(), EXTRAS));
  assert.ok(snap);
  const dists = snap.shards.map((s) => s.dist);
  assert.deepEqual(dists, game.shards.slice(0, MAX_WIRE_SHARDS).map((s) => Math.round(s.dist * 1000) / 1000));
});

test('shard ids stay the same for the same shard and differ between shards', () => {
  const ids = new ShardIds();
  const a = shard({});
  const b = shard({});
  assert.equal(ids.get(a), ids.get(a));
  assert.notEqual(ids.get(a), ids.get(b));
});

test('malformed state messages are refused', () => {
  const good = encodeState(playedGame(3), new ShardIds(), EXTRAS);
  assert.ok(decodeState(good));
  assert.equal(decodeState(null), null);
  assert.equal(decodeState('s'), null);
  assert.equal(decodeState({ ...good, t: 'i' }), null);
  assert.equal(decodeState({ ...good, p: 9 }), null);
  assert.equal(decodeState({ ...good, h: [] }), null);
  assert.equal(decodeState({ ...good, h: [1, 2, 3] }), null);
  assert.equal(decodeState({ ...good, x: [[1, 0, 0.5, 7, 0]] }), null);
  assert.equal(decodeState({ ...good, s: 'lots' }), null);
});

test('inputs survive the wire; turn is clamped and angles wrapped', () => {
  const msg = decodeInput(JSON.parse(JSON.stringify(encodeInput(4, 'u2', { targetAngle: 1.23456, turn: 0 }))));
  assert.deepEqual(msg, { seq: 4, user: 'u2', input: { targetAngle: 1.235, turn: 0 } });
  assert.equal(decodeInput({ t: 'i', q: 1, u: 'u', a: null, k: 5 })?.input.turn, 1);
  assert.ok(Math.abs((decodeInput({ t: 'i', q: 1, u: 'u', a: 7, k: 0 })?.input.targetAngle ?? 0) - wrapAngle(7)) < 1e-9);
  assert.equal(decodeInput({ t: 'i', q: 'x', u: 'u', a: null, k: 0 }), null);
  assert.equal(decodeInput({ t: 'i', q: 1, a: null, k: 0 }), null);
  assert.equal(decodeInput({ t: 'i', q: 1, u: 'u', a: 'left', k: 0 }), null);
});

function snapAt(hostMs: number, shards: Snapshot['shards'], shields = [0, Math.PI / 2]): Snapshot {
  const base = decodeState(encodeState(createGame(seeded(1), { duo: true }), new ShardIds(), EXTRAS))!;
  return { ...base, hostMs, shards, shields };
}

test('interpolation moves shards between snapshots and wraps angles the short way', () => {
  const a = snapAt(0, [{ id: 1, angle: 3.1, dist: 0.8, state: 'flying', warning: 0, by: null }], [3.1, 0]);
  const b = snapAt(50, [{ id: 1, angle: -3.1, dist: 0.6, state: 'flying', warning: 0, by: null }], [-3.1, 0]);
  const mid = interpolate(a, b, 0.5);
  assert.ok(Math.abs(mid.shards[0].dist - 0.7) < 1e-9);
  assert.ok(Math.abs(Math.abs(mid.shards[0].angle) - Math.PI) < 1e-9, 'across ±π, not through 0');
  assert.ok(Math.abs(Math.abs(mid.shields[0]) - Math.PI) < 1e-9);
  assert.equal(mid.hostMs, 25);
});

test('shards that appear or vanish switch over halfway, and a bounce comes from the nearer snapshot', () => {
  const a = snapAt(0, [
    { id: 1, angle: 0, dist: 0.6, state: 'flying', warning: 0, by: null },
    { id: 2, angle: 1, dist: 0.3, state: 'flying', warning: 0, by: null },
  ]);
  const b = snapAt(50, [
    { id: 1, angle: 0, dist: 0.52, state: 'deflected', warning: 0, by: null },
    { id: 3, angle: 2, dist: 1, state: 'warning', warning: 0.6, by: null },
  ]);
  const early = interpolate(a, b, 0.25);
  assert.deepEqual(early.shards.map((s) => s.id).sort(), [1, 2]);
  assert.equal(early.shards.find((s) => s.id === 1)?.state, 'flying');
  const late = interpolate(a, b, 0.75);
  assert.deepEqual(late.shards.map((s) => s.id).sort(), [1, 3]);
  assert.equal(late.shards.find((s) => s.id === 1)?.state, 'deflected');
});

test('the buffer draws 100 ms behind the host clock, whatever the latency', () => {
  const buffer = new SnapshotBuffer();
  const latency = 75;
  const offset = 5000; // The partner's clock started earlier than the host's.
  for (let host = 0; host <= 500; host += 50) {
    buffer.push(snapAt(host, [{ id: 1, angle: 0, dist: 1 - host / 1000, state: 'flying', warning: 0, by: null }]), host + offset + latency);
  }
  const local = 400 + offset + latency;
  assert.equal(buffer.renderTime(local), 300);
  const view = buffer.sample(local + 25)!;
  assert.ok(Math.abs(view.hostMs - 325) < 1e-9);
  assert.ok(Math.abs(view.shards[0].dist - 0.675) < 1e-9);
});

test('the buffer ignores late or duplicate snapshots and starts over when the host reloads', () => {
  const buffer = new SnapshotBuffer();
  buffer.push(snapAt(1000, []), 10);
  buffer.push(snapAt(1050, []), 60);
  buffer.push(snapAt(1020, []), 70);
  assert.equal(buffer.latest?.hostMs, 1050);
  buffer.push(snapAt(30, []), 100);
  assert.equal(buffer.latest?.hostMs, 30);
  assert.equal(buffer.renderTime(100), -70, 'the clock estimate starts over too');
});

test('with nothing pending, the predicted shield is the host\'s', () => {
  assert.equal(predictShield([0.5, 2], 1, []), 2);
});

test('prediction replays unacknowledged input with the game\'s own rules', () => {
  const history = new InputHistory();
  const turn: Input = { targetAngle: null, turn: 1 };
  history.add(1, turn, 1 / 60);
  history.add(1, turn, 1 / 60);
  history.add(2, turn, 1 / 60);
  history.add(3, { targetAngle: 1, turn: 0 }, 1 / 60);
  history.acknowledge(2);
  assert.equal(history.pending.length, 2);
  history.acknowledge(2, 0);
  const shields = [-Math.PI / 2, Math.PI / 2];
  let expected = stepShield(shields, 1, turn, 1 / 60);
  expected = stepShield([shields[0], expected], 1, { targetAngle: 1, turn: 0 }, 1 / 60);
  assert.ok(Math.abs(predictShield(shields, 1, history.pending) - expected) < 1e-9);
});

test('prediction respects the other shield (they are solid to each other)', () => {
  const history = new InputHistory();
  history.add(1, { targetAngle: null, turn: -1 }, 1);
  const p1 = 0;
  const predicted = predictShield([p1, Math.PI / 2], 1, history.pending);
  assert.ok(predicted >= 1.2, `stopped at ${predicted}`);
});

/**
 * Host and partner over a link with `oneWayMs` each way: the host simulates at 60 fps, the
 * partner sends input at 30 Hz and receives snapshots at 20 Hz. Returns how often the partner's
 * prediction matched where the host's shield ended up, and P2's blocks.
 */
function simulateLink(oneWayMs: number, seconds: number, seed: number, p2: 'autopilot' | 'sweep') {
  const host = createGame(seeded(seed), { duo: true });
  startRound(host);
  const ids = new ShardIds();
  const buffer = new SnapshotBuffer();
  const history = new InputHistory();
  type Packet = { due: number; deliver: () => void };
  const wire: Packet[] = [];
  let hostInput: Input = NO_INPUT;
  let ack = 0;
  let ackAt = 0;
  let sent: Input = NO_INPUT;
  let seq = 0;
  let lastInput = -Infinity;
  let lastState = -Infinity;
  const predictions: { at: number; angle: number }[] = [];
  const hostAngles: { at: number; angle: number }[] = [];
  let p2Blocks = 0;
  const step = 1000 / 60;
  for (let now = 0; now < seconds * 1000; now += step) {
    // Deliver what has arrived.
    for (let i = wire.length - 1; i >= 0; i--) if (wire[i].due <= now) wire.splice(i, 1)[0].deliver();
    // Partner: view, input, prediction.
    const view = buffer.sample(now);
    const viewGame = view ? snapshotToGame(view) : null;
    let input: Input = NO_INPUT;
    if (p2 === 'autopilot' && viewGame) input = autopilotInputs(viewGame)[1] ?? NO_INPUT;
    if (p2 === 'sweep') input = { targetAngle: null, turn: Math.floor(now / 700) % 2 ? 1 : -1 };
    if (shouldSendInput(seq > 0 ? sent : null, input, now - lastInput)) {
      seq += 1;
      lastInput = now;
      sent = input;
      const msg = decodeInput(JSON.parse(JSON.stringify(encodeInput(seq, 'p', input))))!;
      wire.push({ due: now + oneWayMs, deliver: () => { hostInput = msg.input; ack = msg.seq; ackAt = now + oneWayMs; } });
    }
    history.add(seq, sent, step / 1000);
    const latest = buffer.latest;
    if (latest) predictions.push({ at: now, angle: predictShield(latest.shields, 1, history.pending) });
    // Host.
    const before = host.events.length;
    const hostInputs = autopilotInputs(host);
    if (p2 === 'sweep') hostInputs[0] = NO_INPUT; // P1 holds still, so only the prediction is measured.
    hostInputs[1] = hostInput;
    update(host, hostInputs, step / 1000);
    for (const e of host.events.slice(before)) if (e.kind !== 'crack' && nearestShieldIndex(host, e.angle) === 1) p2Blocks += 1;
    hostAngles.push({ at: now, angle: host.shields[1] });
    if (now - lastState >= 1000 / STATE_HZ - 2) {
      lastState = now;
      const msg = JSON.parse(JSON.stringify(encodeState(host, ids, { hostMs: now, ack, ackAgeMs: now - ackAt, best: 0, newBest: false })));
      wire.push({ due: now + oneWayMs, deliver: () => {
        const snap = decodeState(msg)!;
        buffer.push(snap, now + oneWayMs);
        history.acknowledge(snap.ack, snap.ackAgeMs);
      } });
    }
  }
  // A prediction made at time T should match the host's shield one trip later, once the inputs
  // the partner had sent by T have arrived.
  let close = 0;
  let total = 0;
  for (const p of predictions) {
    const later = hostAngles.find((h) => h.at >= p.at + oneWayMs);
    if (!later) continue;
    total += 1;
    if (Math.abs(wrapAngle(later.angle - p.angle)) < 0.1) close += 1;
  }
  return { matched: close / total, p2Blocks, cracks: host.cracks, phase: host.phase };
}

test('at 150 ms round trip the partner\'s predicted shield matches where the host puts it', () => {
  const r = simulateLink(75, 20, 3, 'sweep');
  assert.ok(r.matched > 0.95, `matched ${(r.matched * 100).toFixed(1)}%`);
});

test('at 150 ms round trip the partner still blocks about as well as with no lag', () => {
  let near = 0;
  let lagged = 0;
  for (const seed of [11, 12, 13, 14]) {
    near += simulateLink(0, 45, seed, 'autopilot').p2Blocks;
    lagged += simulateLink(75, 45, seed, 'autopilot').p2Blocks;
  }
  assert.ok(near > 20, `no-lag blocks ${near}`);
  assert.ok(lagged >= near * 0.8, `blocks with lag ${lagged} vs ${near} without`);
});

test('the host\'s game becomes duo or solo only between rounds', () => {
  const game = createGame(seeded(1));
  assert.equal(setShieldCount(game, true), true);
  assert.equal(game.shields.length, 2);
  assert.equal(game.hurt.length, 2);
  startRound(game);
  assert.equal(game.shields.length, 2, 'the round starts as duo');
  assert.equal(setShieldCount(game, false), false, 'not mid-round');
  game.phase = 'won';
  assert.equal(setShieldCount(game, false), true);
  assert.equal(game.shields.length, 1);
  assert.equal(setShieldCount(game, false), false, 'nothing to change');
});

test('the partner\'s drawable game has the raider count and leader the HUD shows', () => {
  const game = playedGame(2);
  game.raiders = new Map([
    ['a', { launched: 3, cracks: 0 }],
    ['b', { launched: 1, cracks: 2 }],
    ['c', { launched: 5, cracks: 1 }],
  ]);
  const view = snapshotToGame(decodeState(encodeState(game, new ShardIds(), EXTRAS))!);
  assert.equal(view.raiders.size, 3);
  assert.deepEqual(view.raiders.get('b'), { launched: 1, cracks: 2 });
  assert.equal(view.shields.length, 2);
});

test('a hostile state message cannot make the partner loop or stall', () => {
  const game = playedGame(2);
  game.raiders.set('a', { launched: 1, cracks: 0 });
  const wire = encodeState(game, new ShardIds(), EXTRAS);
  const huge = decodeState({ ...wire, r: [1e12, 'a', 0, 1] })!;
  assert.equal(huge.raiders.count, MAX_WIRE_RAIDERS, 'the raider count is clamped');
  assert.equal(snapshotToGame(huge).raiders.size, MAX_WIRE_RAIDERS);
  assert.equal(decodeState({ ...wire, u: Array(1e5).fill(0) }), null, 'more hurt entries than shields is refused');

  const buffer = new SnapshotBuffer();
  const snap = (hostMs: number) => ({ ...decodeState(wire)!, hostMs });
  buffer.push(snap(1000), 5000);
  buffer.push(snap(1050), 5050);
  buffer.push(snap(1e12), 5100); // Far in the future: not the host's.
  assert.equal(buffer.latest?.hostMs, 1050, 'a far-future snapshot is dropped');
  buffer.push(snap(1100), 5100);
  assert.equal(buffer.latest?.hostMs, 1100, 'the host carries on');
});

test('the partner skips unchanged input but keeps the host hearing from it', () => {
  const still = { targetAngle: 1.2345, turn: 0 };
  assert.equal(shouldSendInput(null, still, 40), true, 'the first input always goes');
  assert.equal(shouldSendInput(still, still, 40), false, 'unchanged: skipped');
  assert.equal(shouldSendInput(still, { ...still, turn: 1 }, 40), true, 'a key press goes at once');
  assert.equal(shouldSendInput(still, { ...still, targetAngle: 1.3 }, 40), true, 'a mouse move goes');
  assert.equal(shouldSendInput(still, { ...still, turn: 1 }, 10), false, `never more than ${INPUT_HZ} a second`);
  assert.equal(shouldSendInput(still, still, INPUT_KEEPALIVE_MS), true, 'unchanged input is resent as a keepalive');
  assert.ok(INPUT_KEEPALIVE_MS < PARTNER_SILENT_MS / 2, 'well inside the silence timeout');
});
