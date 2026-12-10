/**
 * The host's side of online duo (P2-GAME-08): the partner seat, the partner's input for shield 2,
 * and the 20 Hz state messages. No DOM and no network: messages come in through `receive()` and
 * go out through the `send` callback, so it's unit tested (duo-host.test.ts).
 *
 * Seat rules:
 * - The seat is open while an invite is out or a partner is set. Then shield 2 belongs to the
 *   online partner, and the game switches to duo at the next round (setShieldCount).
 * - The partner's input drives shield 2 while it keeps arriving. After `PARTNER_SILENT_MS` without
 *   a message, shield 2 gets NO_INPUT: it stays where it is and the round goes on.
 * - With the seat closed, `p2Input()` returns null and main.ts uses the local arrow keys (`?duo`).
 * - Only input carrying the current partner's user id counts, so a removed partner's tab that's
 *   still open can't steer. (The id is the sender's own claim; the channel policy is what keeps
 *   strangers out.)
 */
import { NO_INPUT, type Game, type Input } from '../game.ts';
import {
  PARTNER_SILENT_MS,
  STATE_HZ,
  STATE_IDLE_MS,
  ShardIds,
  decodeInput,
  encodeState,
  type DuoMessage,
} from './duo-protocol.ts';

export interface Partner {
  id: string;
  username: string;
}

export type SeatStatus =
  | { kind: 'closed' }
  | { kind: 'invited' }
  | { kind: 'waiting'; partner: Partner }
  | { kind: 'playing'; partner: Partner }
  | { kind: 'silent'; partner: Partner };

export class DuoHost {
  partner: Partner | null = null;
  invited = false;
  private input: Input = NO_INPUT;
  private ack = 0;
  /** When input `ack` arrived. */
  private ackAt = 0;
  private lastHeard = -Infinity;
  private lastSent = -Infinity;
  /** The last snapshot sent, without its clock fields, to skip unchanged ones between rounds. */
  private lastBody = '';
  private readonly ids = new ShardIds();
  private readonly send: (msg: DuoMessage) => void;
  /** Called when someone who isn't the known partner says hello: look up the session's partner. */
  private readonly onStranger: (userId: string) => void;

  constructor(send: (msg: DuoMessage) => void, onStranger: (userId: string) => void = () => {}) {
    this.send = send;
    this.onStranger = onStranger;
  }

  get seatOpen(): boolean {
    return this.invited || this.partner !== null;
  }

  setPartner(partner: Partner | null): void {
    if (partner?.id !== this.partner?.id) {
      this.input = NO_INPUT;
      this.lastHeard = -Infinity;
      this.ack = 0;
    }
    this.partner = partner;
    if (partner) this.invited = false;
  }

  /** A message from the duo channel. */
  receive(raw: unknown, now: number): void {
    if (!raw || typeof raw !== 'object') return;
    const t = (raw as { t?: unknown }).t;
    if (t === 'h') {
      const user = (raw as { u?: unknown }).u;
      if (typeof user !== 'string') return;
      if (user === this.partner?.id) {
        // A hello starts a new partner page (it numbers its input from 1 again).
        this.lastHeard = now;
        this.ack = 0;
      }
      else this.onStranger(user);
      return;
    }
    const msg = decodeInput(raw);
    if (!msg || msg.user !== this.partner?.id) return;
    this.lastHeard = now;
    if (msg.seq <= this.ack) return; // Out of order or repeated: keep the newer input.
    this.ack = msg.seq;
    this.ackAt = now;
    this.input = msg.input;
  }

  /** Shield 2's input: null when the seat is closed (local keys), NO_INPUT when the partner is quiet. */
  p2Input(now: number): Input | null {
    if (!this.seatOpen) return null;
    return now - this.lastHeard <= PARTNER_SILENT_MS ? this.input : NO_INPUT;
  }

  status(now: number): SeatStatus {
    if (this.partner) {
      if (this.lastHeard === -Infinity) return { kind: 'waiting', partner: this.partner };
      return now - this.lastHeard <= PARTNER_SILENT_MS
        ? { kind: 'playing', partner: this.partner }
        : { kind: 'silent', partner: this.partner };
    }
    return this.invited ? { kind: 'invited' } : { kind: 'closed' };
  }

  /**
   * Call once per frame after `update()`. While a partner is set it sends a snapshot every
   * 1/STATE_HZ s during a round; between rounds only when something changed, or every
   * STATE_IDLE_MS so the partner knows the host is there. That keeps the duo channel's Realtime
   * messages down (decision 020).
   */
  afterFrame(game: Game, now: number, best: number, newBest: boolean): boolean {
    if (!this.partner || now - this.lastSent < 1000 / STATE_HZ - 2) return false;
    const msg = encodeState(game, this.ids, { hostMs: now, ack: this.ack, ackAgeMs: now - this.ackAt, best, newBest });
    const body = JSON.stringify({ ...msg, m: 0, d: 0 });
    if (game.phase !== 'playing' && body === this.lastBody && now - this.lastSent < STATE_IDLE_MS) return false;
    this.lastSent = now;
    this.lastBody = body;
    this.send(msg);
    return true;
  }
}
