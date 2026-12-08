/**
 * Round flow across a play session: the best score and when a restart is allowed. No DOM, so it's
 * unit tested. Nothing is saved (decision 002): the best score lasts until the tab is reloaded.
 */
import type { Game, Phase } from './game.ts';

/** After a round ends, Space, Enter and click wait this long, so a frantic click doesn't skip the result card. */
export const RESULT_LOCKOUT_MS = 600;

export interface Session {
  /** The best score of a finished round in this session. */
  best: number;
  /** True when the round that just ended beat the session's previous best. */
  newBest: boolean;
}

export function createSession(): Session {
  return { best: 0, newBest: false };
}

/**
 * Call once when a round ends. Autopilot rounds pass `counted: false`, so attract mode and the OBS
 * test never set the best score.
 */
export function recordRound(session: Session, game: Game, counted: boolean): void {
  session.newBest = counted && game.score > session.best;
  if (session.newBest) session.best = game.score;
}

/** Call when a round starts, so a stale "new best" never shows on the next card. */
export function clearRoundResult(session: Session): void {
  session.newBest = false;
}

/**
 * Whether a restart input starts a new round now.
 * - `instant` (the R key): always, even mid-round, so the host can bail out of a bad round with one key.
 * - Space, Enter or click: only from the title or result card, and not in the result lockout.
 */
export function canRestart(phase: Phase, msSinceEnd: number, instant: boolean): boolean {
  if (instant) return true;
  if (phase === 'playing') return false;
  return phase === 'ready' || msSinceEnd >= RESULT_LOCKOUT_MS;
}
