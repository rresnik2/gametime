/**
 * Feedback effects (P3-GAME-03): what changed this frame and how far along each effect is.
 * No canvas code, so it's unit tested; render.ts draws from it.
 *
 * Effects are keyed to the renderer's clock (`now`, seconds), not the round clock, so they keep
 * playing on the result card after the rules stop.
 */
import { MAX_CRACKS, multiplier, timeLeft, type Game, type GameEvent, type HitKind, type Phase } from './game.ts';

/** How long each effect lasts, in seconds. */
export const FX_SECONDS = {
  /** Sparks off the shield. */
  spark: 0.35,
  /** The comic burst behind BONK! and the splash around the fish. */
  bonk: 0.5,
  /** A bubble in the HUD bursting. */
  bubble: 0.45,
  /** The "x3!" pop when the multiplier goes up. */
  multiplier: 0.7,
  /** Result banner dropping in, then confetti or stars falling. */
  roundEnd: 2.6,
} as const;

/** The last seconds of a round, when the timer pulses. */
export const FINAL_COUNTDOWN_SECONDS = 10;

export interface Burst {
  kind: HitKind;
  angle: number;
  /** `now` when it happened. */
  at: number;
}

export interface Fx {
  bursts: Burst[];
  /** Events already turned into bursts (the rules keep each event for 1.2 s). */
  seen: WeakSet<GameEvent>;
  phase: Phase;
  /** `now` when the phase last changed, or -Infinity before the first change. */
  phaseAt: number;
  mult: number;
  /** `now` when the multiplier last went up. */
  multAt: number;
  cracks: number;
  /** HUD bubble that just burst (0-based from the left), and when. */
  bubble: number;
  bubbleAt: number;
}

export function createFx(): Fx {
  return {
    bursts: [],
    seen: new WeakSet(),
    phase: 'ready',
    phaseAt: -Infinity,
    mult: 1,
    multAt: -Infinity,
    cracks: 0,
    bubble: -1,
    bubbleAt: -Infinity,
  };
}

/** Call once per frame before drawing: picks up new hits, a multiplier rise and phase changes. */
export function trackFx(fx: Fx, game: Game, now: number): void {
  for (const e of game.events) {
    if (fx.seen.has(e)) continue;
    fx.seen.add(e);
    // An event from a few frames ago (a slow frame, or a page that just woke up) starts late.
    fx.bursts.push({ kind: e.kind, angle: e.angle, at: now - e.age });
  }
  fx.bursts = fx.bursts.filter((b) => now - b.at < Math.max(FX_SECONDS.spark, FX_SECONDS.bonk));

  if (game.phase !== fx.phase) {
    fx.phase = game.phase;
    fx.phaseAt = now;
  }

  const mult = game.phase === 'playing' ? multiplier(game.combo) : 1;
  if (mult > fx.mult) fx.multAt = now;
  fx.mult = mult;

  if (game.cracks > fx.cracks) {
    // Bubbles pop from the right, so the one that just went is MAX_CRACKS - cracks.
    fx.bubble = MAX_CRACKS - game.cracks;
    fx.bubbleAt = now;
  }
  fx.cracks = game.cracks;
}

/** 0 → 1 over `seconds`, clamped; -1 if it hasn't started or is long over (skip drawing). */
export function progress(now: number, at: number, seconds: number): number {
  const t = (now - at) / seconds;
  return t < 0 || t > 1 ? -1 : t;
}

/** Ease out with a little overshoot, for pops: 0 → about 1.1 → 1. */
export function easeOutBack(t: number): number {
  const c = 1.7;
  const u = Math.min(1, Math.max(0, t)) - 1;
  return 1 + (c + 1) * u * u * u + c * u * u;
}

/** Size of a score pop over its life (t from 0 to 1): it punches in big, then settles. */
export function popScale(t: number): number {
  if (t < 0.15) return 0.6 + (1.35 - 0.6) * (t / 0.15);
  if (t < 0.3) return 1.35 - 0.35 * ((t - 0.15) / 0.15);
  return 1;
}

/** Seconds since the round ended, or -1 while it isn't over (or ended too long ago to animate). */
export function sinceRoundEnd(fx: Fx, game: Game, now: number): number {
  if (game.phase !== 'won' && game.phase !== 'lost') return -1;
  const t = now - fx.phaseAt;
  return t >= 0 && t <= FX_SECONDS.roundEnd ? t : -1;
}

/** 0 outside the last ten seconds; inside them, a pulse from 0 to 1 once a second, on the tick. */
export function countdownPulse(game: Game): number {
  if (game.phase !== 'playing') return 0;
  const left = timeLeft(game);
  if (left > FINAL_COUNTDOWN_SECONDS || left <= 0) return 0;
  const frac = left - Math.floor(left);
  // The timer shows whole seconds rounded up, so a new number appears as frac wraps to ~1.
  return Math.max(0, (frac - 0.6) / 0.4);
}
