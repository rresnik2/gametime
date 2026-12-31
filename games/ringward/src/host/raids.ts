/**
 * Viewer raids on the host (P2-GAME-07). Launch requests arrive on `ringward:<stream_id>` from the
 * `ringward-launch` Edge Function (P3-DATA-07), which attaches the viewer's real username and
 * enforces blocks; only the service role and the stream's owner may send on that channel, so a
 * viewer can't fake one. The host still runs every request through the rules' `launch()` (round
 * running, valid slot, cooldown, queue of 8) and broadcasts what happened.
 *
 * No DOM or network: messages go out through `send`, so this is unit tested.
 *
 * Messages (payloads use snake_case, like the database):
 * - in  `launch`        { request_id, viewer_id, username, slot }
 * - out `launch_result` { request_id, viewer_id, result, place?, retry_in? }
 * - out `round`         { state: 'started', round, ends_in } |
 *                       { state: 'ended', round, outcome, score, core_breaker, top_raiders } |
 *                       { state: 'waiting', round? }: no round is on (`round`: the last one played)
 *   `started` or `waiting` is repeated every REPEAT_SECONDS, for viewers who arrive later.
 * - out `raids`         { enabled }
 */
import {
  ROUND_SECONDS,
  cooldownLeft,
  launch,
  topRaiders,
  type Game,
  type LaunchResult,
  type Phase,
} from '../game.ts';

/** Longest username kept from a message; the screen shortens further (12 characters). */
export const MAX_USERNAME = 32;

/** How often the round is repeated: a viewer who just arrived knows within this long if one is on. */
export const REPEAT_SECONDS = 10;

export interface LaunchMessage {
  requestId: string;
  viewerId: string;
  username: string;
  slot: number;
}

export type RaidResult = LaunchResult | 'raids-off';

export interface LaunchReply {
  request_id: string;
  viewer_id: string;
  result: RaidResult;
  /** Place in the queue when queued: 1 spawns next. */
  place?: number;
  /** Seconds until this viewer may launch again, when refused for cooldown. */
  retry_in?: number;
}

export type RoundOutcome = 'won' | 'lost' | 'viewers-won' | 'restarted';

export type Send = (event: string, payload: Record<string, unknown>) => void;

/**
 * Control and invisible formatting characters: C0 and C1 controls, zero-width and direction
 * marks (U+200B–U+200F), embeddings and overrides (U+202A–U+202E), isolates (U+2066–U+2069),
 * the Arabic letter mark (U+061C) and the byte-order mark / zero-width no-break space (U+FEFF).
 */
const INVISIBLE = /[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g;

/** Trims, drops control and formatting characters, and caps the length. */
export function cleanUsername(raw: string): string {
  const visible = raw.replace(INVISIBLE, '').trim();
  return [...visible].slice(0, MAX_USERNAME).join('');
}

/** Validates an incoming `launch` payload; anything malformed is dropped (null). */
export function parseLaunch(payload: unknown): LaunchMessage | null {
  if (!payload || typeof payload !== 'object') return null;
  const p = payload as Record<string, unknown>;
  if (typeof p.request_id !== 'string' || !p.request_id || p.request_id.length > 64) return null;
  if (typeof p.viewer_id !== 'string' || !p.viewer_id || p.viewer_id.length > 64) return null;
  if (typeof p.username !== 'string' || typeof p.slot !== 'number') return null;
  const username = cleanUsername(p.username);
  if (!username) return null;
  return { requestId: p.request_id, viewerId: p.viewer_id, username, slot: p.slot };
}

/** Runs one launch request through the rules and says what happened. */
export function handleLaunch(game: Game, msg: LaunchMessage, raidsEnabled: boolean): LaunchReply {
  const base = { request_id: msg.requestId, viewer_id: msg.viewerId };
  if (!raidsEnabled) return { ...base, result: 'raids-off' };
  // The cooldown is keyed by viewer id, so a rename mid-round doesn't reset it.
  const request = { slot: msg.slot, by: msg.username, viewerId: msg.viewerId };
  const result = launch(game, request);
  if (result === 'queued') return { ...base, result, place: game.raidQueue.length };
  if (result === 'cooldown') {
    return { ...base, result, retry_in: Math.round(cooldownLeft(game, request) * 10) / 10 };
  }
  return { ...base, result };
}

function outcome(game: Game): RoundOutcome {
  if (game.phase === 'won') return 'won';
  return game.coreBreaker !== null ? 'viewers-won' : 'lost';
}

/**
 * Watches the game frame by frame and talks to the channel. `raidsEnabled` is read on every
 * request, so the host panel's switch takes effect at once.
 */
export class RaidHost {
  private readonly game: Game;
  private readonly send: Send;
  private readonly raidsEnabled: () => boolean;
  private phase: Phase;
  private elapsed: number;
  private round = 0;
  private scoreBefore = 0;
  /** When the round was last sent (ms, `afterUpdate`'s clock). */
  private sentAt: number | null = null;

  constructor(game: Game, send: Send, raidsEnabled: () => boolean) {
    this.game = game;
    this.send = send;
    this.raidsEnabled = raidsEnabled;
    this.phase = game.phase;
    this.elapsed = game.elapsed;
  }

  /** For every `launch` message from the channel. Returns the reply it sent, or null if dropped. */
  onLaunch(payload: unknown): LaunchReply | null {
    const msg = parseLaunch(payload);
    if (!msg) return null;
    const reply = handleLaunch(this.game, msg, this.raidsEnabled());
    this.send('launch_result', { ...reply });
    return reply;
  }

  /**
   * Call after every `update()`: announces rounds starting and ending, and repeats what's true now.
   * `now` is a real clock in ms, because the game's own stands still between rounds.
   */
  afterUpdate(now: number = performance.now()): void {
    const { game } = this;
    const restarted = this.phase === 'playing' && game.phase === 'playing' && game.elapsed < this.elapsed;
    if (restarted) this.ended('restarted', this.scoreBefore);
    else if (this.phase === 'playing' && game.phase !== 'playing') this.ended(outcome(game), game.score);
    if ((this.phase !== 'playing' || restarted) && game.phase === 'playing') {
      this.round += 1;
      this.sendRound();
      this.sentAt = now;
    } else if (this.phase === 'playing' && game.phase !== 'playing') {
      this.sentAt = now; // `ended` went out just now.
    }
    this.sentAt ??= now;
    if (now - this.sentAt >= REPEAT_SECONDS * 1000) {
      this.sendRound();
      this.sentAt = now;
    }
    this.phase = game.phase;
    this.elapsed = game.elapsed;
    this.scoreBefore = game.score;
  }

  /** When the host flips the raids switch. */
  raidsChanged(enabled: boolean): void {
    this.send('raids', { enabled });
  }

  /**
   * After every (re)join of the channel: messages sent while the host wasn't connected were
   * dropped, so send what's true now (the raids switch, and whether a round is on).
   */
  resync(raidsEnabled: boolean): void {
    this.send('raids', { enabled: raidsEnabled });
    this.sendRound();
  }

  /** Whether a round is on right now. */
  private sendRound(): void {
    const { game, round } = this;
    if (game.phase === 'playing') {
      this.send('round', { state: 'started', round, ends_in: Math.round(ROUND_SECONDS - game.elapsed) });
    } else {
      this.send('round', round > 0 ? { state: 'waiting', round } : { state: 'waiting' });
    }
  }

  private ended(result: RoundOutcome, score: number): void {
    const restarted = result === 'restarted';
    this.send('round', {
      state: 'ended',
      round: this.round,
      outcome: result,
      score,
      // A restart throws the round away, so nobody gets the final bonk.
      core_breaker: restarted ? null : this.game.coreBreaker,
      top_raiders: restarted
        ? []
        : topRaiders(this.game).map((r) => ({ username: r.by, launched: r.launched, cracks: r.cracks })),
    });
  }
}
