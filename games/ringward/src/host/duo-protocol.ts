/**
 * Online duo (P2-GAME-08): the messages on `ringward-duo:<stream_id>` and the partner's maths.
 *
 * The host runs the only copy of the rules. The partner sends its shield input about 30 times a
 * second; the host sends a compact snapshot about 20 times a second (well under 1 KB). The partner
 * draws the shards about 100 ms in the past, interpolated between two snapshots, and predicts its
 * own shield from its unacknowledged inputs so it turns the instant a key is pressed.
 *
 * No DOM and no network here, so it's unit tested (duo-protocol.test.ts).
 */
import {
  SHIELD_R,
  createGame,
  stepShield,
  wrapAngle,
  type Game,
  type GameEvent,
  type HitKind,
  type Input,
  type Phase,
  type Shard,
  type ShardState,
} from '../game.ts';

/** Partner → host, at most, while the input is changing. */
export const INPUT_HZ = 30;
/** An unchanged input is resent this often, so the host (PARTNER_SILENT_MS) knows the partner is there. */
export const INPUT_KEEPALIVE_MS = 250;
/** Host → partner during a round. */
export const STATE_HZ = 20;
/** Between rounds an unchanged snapshot is resent this often instead. */
export const STATE_IDLE_MS = 500;
/**
 * Raider counts above this are drawn as this many. The partner rebuilds a game from every
 * snapshot, so a count from the wire must not be able to make it loop for long.
 */
export const MAX_WIRE_RAIDERS = 999;
/** A snapshot claiming to be this far ahead of the host's clock as estimated is dropped. */
export const MAX_CLOCK_JUMP_MS = 2000;
/** Snapshots carry at most this many shards: the ones arriving soonest. */
export const MAX_WIRE_SHARDS = 10;
export const MAX_WIRE_EVENTS = 6;
/** Usernames are at most 20 characters (profiles.username); simulated names are cut to fit. */
export const MAX_WIRE_NAME = 20;
/** The partner draws this far behind the newest snapshot: two snapshots at 20 Hz. */
export const INTERP_DELAY_MS = 100;
/** The host treats a partner it hasn't heard from for this long as gone: P2 idles. */
export const PARTNER_SILENT_MS = 1000;
/** Snapshots used to estimate the host's clock (two seconds' worth). */
const CLOCK_WINDOW = 40;

const PHASES: Phase[] = ['ready', 'playing', 'won', 'lost'];
const STATES: ShardState[] = ['warning', 'flying', 'deflected'];
const KINDS: HitKind[] = ['block', 'perfect', 'crack'];

/** The partner's input. `q` counts up with each message; the host echoes the last one it used. */
export interface InputMessage {
  t: 'i';
  q: number;
  /** The sender's user id; the host ignores input from anyone but its current partner. */
  u: string;
  a: number | null;
  k: number;
}

/** The partner says it's here (after joining, and again if the host goes quiet). */
export interface HelloMessage {
  t: 'h';
  u: string;
}

type WireShard = [id: number, angle: number, dist: number, state: number, warning: number, by?: string];
type WireEvent = [kind: number, angle: number, points: number, age: number];

/** Host → partner, as sent. Short keys keep it small; see `encodeState`. */
export interface StateMessage {
  t: 's';
  /** Host clock, ms. */
  m: number;
  /** Last input `q` the host applied. */
  a: number;
  /** How long (ms) the host had been applying that input. */
  d: number;
  p: number;
  e: number;
  s: number;
  k: number;
  c: number;
  h: number[];
  u: number[];
  x: WireShard[];
  v: WireEvent[];
  /** Raiders: [count, top name, top cracks, top launched], or 0 with none. */
  r: [number, string, number, number] | 0;
  /** Result card: [blocks, perfects, session best, new best 0/1, final bonk by or ''] */
  z: [number, number, number, number, string];
}

export type DuoMessage = InputMessage | HelloMessage | StateMessage;

export interface SnapshotShard {
  id: number;
  angle: number;
  dist: number;
  state: ShardState;
  warning: number;
  by: string | null;
}

/** A decoded state message. */
export interface Snapshot {
  hostMs: number;
  ack: number;
  ackAgeMs: number;
  phase: Phase;
  elapsed: number;
  score: number;
  combo: number;
  cracks: number;
  shields: number[];
  hurt: number[];
  shards: SnapshotShard[];
  events: GameEvent[];
  raiders: { count: number; top: { by: string; cracks: number; launched: number } | null };
  blocks: number;
  perfects: number;
  best: number;
  newBest: boolean;
  coreBreaker: string | null;
}

const r3 = (x: number): number => Math.round(x * 1000) / 1000;
const r2 = (x: number): number => Math.round(x * 100) / 100;
const cut = (name: string): string => name.slice(0, MAX_WIRE_NAME);

/** Stable small ids for the host's shard objects, so the partner can match them across snapshots. */
export class ShardIds {
  private ids = new WeakMap<Shard, number>();
  private next = 1;
  get(shard: Shard): number {
    let id = this.ids.get(shard);
    if (id === undefined) {
      id = this.next;
      this.next = this.next >= 9999 ? 1 : this.next + 1;
      this.ids.set(shard, id);
    }
    return id;
  }
}

/** Seconds until a shard reaches the shields; deflected ones sort last. */
function eta(s: Shard): number {
  if (s.state === 'deflected') return Infinity;
  return (s.state === 'warning' ? s.warning : 0) + (s.dist - SHIELD_R) / Math.max(1e-6, s.speed);
}

export interface StateExtras {
  hostMs: number;
  ack: number;
  /** How long the host has been applying input `ack`. */
  ackAgeMs: number;
  best: number;
  newBest: boolean;
}

export function encodeState(game: Game, ids: ShardIds, extras: StateExtras): StateMessage {
  const shards = game.shards
    .filter((s) => s.state !== 'gone')
    .sort((a, b) => eta(a) - eta(b))
    .slice(0, MAX_WIRE_SHARDS)
    .map((s): WireShard => {
      const w: WireShard = [ids.get(s), r3(s.angle), r3(s.dist), STATES.indexOf(s.state), r2(Math.max(0, s.warning))];
      if (s.by) w.push(cut(s.by));
      return w;
    });
  const events = game.events
    .slice(-MAX_WIRE_EVENTS)
    .map((e): WireEvent => [KINDS.indexOf(e.kind), r3(e.angle), e.points, r2(e.age)]);
  let top: [string, { launched: number; cracks: number }] | null = null;
  for (const [by, r] of game.raiders) {
    if (!top || r.cracks > top[1].cracks || (r.cracks === top[1].cracks && r.launched > top[1].launched)) top = [by, r];
  }
  return {
    t: 's',
    m: Math.round(extras.hostMs),
    a: extras.ack,
    d: Math.max(0, Math.round(extras.ackAgeMs)),
    p: PHASES.indexOf(game.phase),
    e: r2(game.elapsed),
    s: game.score,
    k: game.combo,
    c: game.cracks,
    h: game.shields.map(r3),
    u: [...game.hurt],
    x: shards,
    v: events,
    r: top ? [Math.min(MAX_WIRE_RAIDERS, game.raiders.size), cut(top[0]), top[1].cracks, top[1].launched] : 0,
    z: [game.blocks, game.perfects, extras.best, extras.newBest ? 1 : 0, game.coreBreaker ? cut(game.coreBreaker) : ''],
  };
}

/** UTF-8 size of a message as JSON, as Realtime carries it. */
export function messageBytes(msg: DuoMessage): number {
  return new TextEncoder().encode(JSON.stringify(msg)).length;
}

const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const isNumArray = (x: unknown): x is number[] => Array.isArray(x) && x.every(isNum);

/** A state message from the wire, checked; null if it's malformed. */
export function decodeState(raw: unknown): Snapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Partial<StateMessage>;
  if (m.t !== 's' || !isNum(m.m) || !isNum(m.a) || !isNum(m.d) || !isNum(m.p) || !PHASES[m.p]) return null;
  if (!isNum(m.e) || !isNum(m.s) || !isNum(m.k) || !isNum(m.c) || !isNumArray(m.h) || !isNumArray(m.u)) return null;
  if (m.h.length < 1 || m.h.length > 2 || m.u.length > m.h.length || !Array.isArray(m.x) || !Array.isArray(m.v) || !Array.isArray(m.z)) return null;
  const shards: SnapshotShard[] = [];
  for (const w of m.x.slice(0, MAX_WIRE_SHARDS)) {
    if (!Array.isArray(w) || !isNum(w[0]) || !isNum(w[1]) || !isNum(w[2]) || !isNum(w[3]) || !STATES[w[3]] || !isNum(w[4])) return null;
    shards.push({ id: w[0], angle: w[1], dist: w[2], state: STATES[w[3]], warning: w[4], by: typeof w[5] === 'string' ? cut(w[5]) : null });
  }
  const events: GameEvent[] = [];
  for (const w of m.v.slice(0, MAX_WIRE_EVENTS)) {
    if (!Array.isArray(w) || !isNum(w[0]) || !KINDS[w[0]] || !isNum(w[1]) || !isNum(w[2]) || !isNum(w[3])) return null;
    events.push({ kind: KINDS[w[0]], angle: w[1], points: w[2], age: w[3], by: null });
  }
  const r = m.r;
  const raiders =
    Array.isArray(r) && isNum(r[0]) && typeof r[1] === 'string' && isNum(r[2]) && isNum(r[3])
      ? {
          count: Math.max(1, Math.min(MAX_WIRE_RAIDERS, Math.floor(r[0]))),
          top: { by: cut(r[1]), cracks: r[2], launched: r[3] },
        }
      : { count: 0, top: null };
  const [blocks, perfects, best, newBest, breaker] = m.z;
  return {
    hostMs: m.m,
    ack: m.a,
    ackAgeMs: m.d,
    phase: PHASES[m.p],
    elapsed: m.e,
    score: m.s,
    combo: m.k,
    cracks: m.c,
    shields: m.h,
    hurt: m.u,
    shards,
    events,
    raiders,
    blocks: isNum(blocks) ? blocks : 0,
    perfects: isNum(perfects) ? perfects : 0,
    best: isNum(best) ? best : 0,
    newBest: newBest === 1,
    coreBreaker: typeof breaker === 'string' && breaker ? cut(breaker) : null,
  };
}

/** An input message from the wire as the host's `Input`, or null if it's malformed. */
export function decodeInput(raw: unknown): { seq: number; user: string; input: Input } | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Partial<InputMessage>;
  if (m.t !== 'i' || !isNum(m.q) || typeof m.u !== 'string' || !isNum(m.k)) return null;
  if (m.a !== null && !isNum(m.a)) return null;
  const turn = Math.sign(m.k);
  return { seq: m.q, user: m.u, input: { targetAngle: m.a === null ? null : wrapAngle(m.a), turn } };
}

/**
 * Whether the partner sends this frame: at most INPUT_HZ times a second, and only when the input
 * changed or INPUT_KEEPALIVE_MS has passed. Skipping an unchanged input is safe: the host keeps
 * applying the last one, and the partner's history keeps adding time under the same number.
 */
export function shouldSendInput(last: Input | null, next: Input, sinceLastMs: number): boolean {
  if (sinceLastMs < 1000 / INPUT_HZ - 2) return false;
  if (!last || sinceLastMs >= INPUT_KEEPALIVE_MS) return true;
  const angle = (a: number | null) => (a === null ? null : r3(a));
  return angle(last.targetAngle) !== angle(next.targetAngle) || Math.sign(last.turn) !== Math.sign(next.turn);
}

export function encodeInput(seq: number, user: string, input: Input): InputMessage {
  return { t: 'i', q: seq, u: user, a: input.targetAngle === null ? null : r3(input.targetAngle), k: Math.sign(input.turn) };
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpAngle(a: number, b: number, t: number): number {
  return wrapAngle(a + wrapAngle(b - a) * t);
}

/**
 * The view between two snapshots at fraction t (0 = a, 1 = b). Shards in both are interpolated;
 * a shard that changed state (bounced) or appears in only one snapshot comes from the nearer one.
 */
export function interpolate(a: Snapshot, b: Snapshot, t: number): Snapshot {
  const f = Math.max(0, Math.min(1, t));
  const near = f < 0.5 ? a : b;
  const before = new Map(a.shards.map((s) => [s.id, s]));
  const shards: SnapshotShard[] = [];
  for (const sb of b.shards) {
    const sa = before.get(sb.id);
    if (sa && sa.state === sb.state) {
      shards.push({ ...sb, angle: lerpAngle(sa.angle, sb.angle, f), dist: lerp(sa.dist, sb.dist, f), warning: lerp(sa.warning, sb.warning, f) });
    } else if (!sa) {
      if (f >= 0.5) shards.push(sb);
    } else {
      shards.push(f < 0.5 ? sa : sb);
    }
  }
  // Shards that are gone by b (a bonk, or out past the rim) stay until halfway.
  if (f < 0.5) {
    const after = new Set(b.shards.map((s) => s.id));
    for (const sa of a.shards) if (!after.has(sa.id)) shards.push(sa);
  }
  return {
    ...near,
    hostMs: lerp(a.hostMs, b.hostMs, f),
    elapsed: a.phase === b.phase ? lerp(a.elapsed, b.elapsed, f) : near.elapsed,
    shields: b.shields.map((s, i) => (a.shields[i] === undefined ? s : lerpAngle(a.shields[i], s, f))),
    shards,
  };
}

/**
 * The partner's buffer of recent snapshots. It estimates the host's clock from the fastest
 * recent arrival and draws `INTERP_DELAY_MS` behind it, so jitter up to that much is smoothed.
 */
export class SnapshotBuffer {
  private snaps: Snapshot[] = [];
  private diffs: number[] = [];
  /** Local time the newest snapshot arrived, or -Infinity. */
  lastArrival = -Infinity;

  push(snap: Snapshot, localMs: number): void {
    const newest = this.snaps[this.snaps.length - 1];
    // A snapshot far ahead of the host clock as estimated isn't the host's (a host's clock only
    // runs at the same speed as ours): drop it rather than let it stall the view.
    if (newest && localMs - snap.hostMs < Math.min(...this.diffs) - MAX_CLOCK_JUMP_MS) return;
    // A host that reloaded starts its clock again: start over rather than mix the two.
    if (newest && snap.hostMs < newest.hostMs - 1000) {
      this.snaps = [];
      this.diffs = [];
    } else if (newest && snap.hostMs <= newest.hostMs) {
      return; // Late or duplicate.
    }
    this.snaps.push(snap);
    if (this.snaps.length > 20) this.snaps.shift();
    this.diffs.push(localMs - snap.hostMs);
    if (this.diffs.length > CLOCK_WINDOW) this.diffs.shift();
    this.lastArrival = localMs;
  }

  get latest(): Snapshot | null {
    return this.snaps[this.snaps.length - 1] ?? null;
  }

  /** The host time being drawn at local time `localMs`. */
  renderTime(localMs: number): number {
    return localMs - Math.min(...this.diffs) - INTERP_DELAY_MS;
  }

  /** The interpolated view at local time `localMs`, or null before the first snapshot. */
  sample(localMs: number): Snapshot | null {
    const n = this.snaps.length;
    if (n === 0) return null;
    const t = this.renderTime(localMs);
    if (t <= this.snaps[0].hostMs) return this.snaps[0];
    for (let i = n - 1; i > 0; i--) {
      const a = this.snaps[i - 1];
      const b = this.snaps[i];
      if (t >= a.hostMs) {
        if (t >= b.hostMs) return ageEvents(b, t);
        return ageEvents(interpolate(a, b, (t - a.hostMs) / (b.hostMs - a.hostMs)), t);
      }
    }
    return this.snaps[0];
  }
}

/** Advances popup ages to the drawn time, so they fade smoothly between snapshots. */
function ageEvents(snap: Snapshot, hostMs: number): Snapshot {
  const extra = Math.max(0, (hostMs - snap.hostMs) / 1000);
  if (extra === 0) return snap;
  return { ...snap, events: snap.events.map((e) => ({ ...e, age: e.age + extra })).filter((e) => e.age < 1.2) };
}

interface HistoryEntry {
  seq: number;
  input: Input;
  /** Seconds this input was held on the partner's screen. */
  dt: number;
  /** Seconds of it the host had already applied at the last snapshot. */
  applied: number;
}

/**
 * The partner's inputs the host hasn't finished applying. Each frame adds the input last sent and
 * the frame's duration under that message's number; a snapshot's `ack` drops the older ones, and
 * says how much of input `ack` itself the host has applied.
 *
 * The partner drives its own shield with the input it last sent, not the live keys, so its
 * timeline is the host's shifted by the trip: that keeps the prediction exact under steady lag.
 */
export class InputHistory {
  private entries: HistoryEntry[] = [];

  add(seq: number, input: Input, dt: number): void {
    const last = this.entries[this.entries.length - 1];
    if (last && last.seq === seq) {
      last.input = input;
      last.dt += dt;
    } else {
      this.entries.push({ seq, input, dt, applied: 0 });
    }
    // At most two seconds' worth: if the host stops acknowledging, don't grow forever.
    while (this.entries.length > INPUT_HZ * 2) this.entries.shift();
  }

  acknowledge(ack: number, appliedMs = 0): void {
    this.entries = this.entries.filter((e) => e.seq >= ack);
    if (this.entries[0]?.seq === ack) this.entries[0].applied = appliedMs / 1000;
  }

  get pending(): readonly HistoryEntry[] {
    return this.entries;
  }
}

/**
 * The partner's own shield: the host's last confirmed angle, replayed through every input the host
 * hasn't applied yet with the same rules (`stepShield`), against the other shield where the host
 * last had it. With no lag this is exactly the host's answer; with lag it's what the host will
 * reach once those inputs arrive.
 */
export function predictShield(
  hostShields: readonly number[],
  index: number,
  pending: readonly HistoryEntry[],
): number {
  const shields = [...hostShields];
  for (const e of pending) {
    let left = e.dt - e.applied;
    while (left > 1e-9) {
      const dt = Math.min(1 / 60, left);
      shields[index] = stepShield(shields, index, e.input, dt);
      left -= dt;
    }
  }
  return shields[index];
}

/**
 * A `Game` the renderer can draw from a snapshot. The partner never runs `update()` on it; it's
 * rebuilt every frame.
 */
export function snapshotToGame(snap: Snapshot): Game {
  const game = createGame(() => 0.5, { duo: snap.shields.length > 1 });
  game.phase = snap.phase;
  game.elapsed = snap.elapsed;
  game.score = snap.score;
  game.combo = snap.combo;
  game.cracks = snap.cracks;
  game.shields = [...snap.shields];
  game.hurt = [...snap.hurt];
  game.shards = snap.shards.map((s) => ({ angle: s.angle, dist: s.dist, speed: 0, state: s.state, warning: s.warning, by: s.by }));
  game.events = snap.events.map((e) => ({ ...e }));
  game.blocks = snap.blocks;
  game.perfects = snap.perfects;
  game.coreBreaker = snap.coreBreaker;
  // The renderer only counts raiders and names the leader; the rest are placeholders.
  const { top } = snap.raiders;
  const count = Math.min(MAX_WIRE_RAIDERS, snap.raiders.count);
  if (top) game.raiders.set(top.by, { launched: top.launched, cracks: top.cracks });
  for (let i = top ? 1 : 0; i < count; i++) game.raiders.set(`\u0000${i}`, { launched: 0, cracks: 0 });
  return game;
}

/**
 * Turns the host's game into a duo game or back between rounds. A round in progress keeps its
 * shields; the change waits until it ends. Returns whether it changed anything.
 */
export function setShieldCount(game: Game, duo: boolean): boolean {
  if (game.phase === 'playing' || (game.shields.length > 1) === duo) return false;
  if (duo) {
    game.shields = [game.shields[0], wrapAngle(game.shields[0] + Math.PI)];
    game.hurt = [game.hurt[0] ?? 0, 0];
  } else {
    game.shields = [game.shields[0]];
    game.hurt = [game.hurt[0] ?? 0];
  }
  return true;
}

