/**
 * What the stream player shows, as a pure reducer so it can be tested without a video element.
 * Both video surfaces (expo-video on iOS/Android, <video> on web) translate their own events into
 * these `PlayerEvent`s.
 */

export type PlayerPhase = 'loading' | 'playing' | 'buffering' | 'paused' | 'error' | 'ended';

export type PlayerState = {
  phase: PlayerPhase;
  /** True once a frame has been drawn: after that, waiting for data is buffering, not loading. */
  hasFirstFrame: boolean;
  /**
   * True while the video is actually playing (or trying to, through a stall). A first frame alone
   * isn't playback: a preloaded card draws one while paused.
   */
  isPlaying: boolean;
  /** Waiting for data after playback started. */
  stalled: boolean;
  /** The browser refused to play even muted (e.g. iOS Low Power Mode): the viewer has to tap play. */
  blocked: boolean;
  /** Technical detail for logs; never shown to the viewer. */
  errorDetail?: string;
};

export type PlayerEvent =
  | { type: 'load' }
  | { type: 'firstFrame' }
  | { type: 'playing' }
  | { type: 'waiting' }
  | { type: 'paused' }
  /** play() was refused even while muted. */
  | { type: 'blocked' }
  | { type: 'error'; detail?: string }
  | { type: 'ended' };

export const initialPlayerState: PlayerState = {
  phase: 'loading',
  hasFirstFrame: false,
  isPlaying: false,
  stalled: false,
  blocked: false,
};

const isFinal = (phase: PlayerPhase) => phase === 'error' || phase === 'ended';

export function playerReducer(state: PlayerState, event: PlayerEvent): PlayerState {
  switch (event.type) {
    case 'load':
      return initialPlayerState;
    case 'error':
      return { ...state, phase: 'error', errorDetail: event.detail };
    case 'ended':
      return state.phase === 'error' ? state : { ...state, phase: 'ended' };
  }
  // After an error or the end, only a new source ('load') changes what is shown.
  if (isFinal(state.phase)) return state;
  const next = { ...state };
  switch (event.type) {
    case 'firstFrame':
      next.hasFirstFrame = true;
      break;
    case 'playing':
      next.isPlaying = true;
      next.stalled = false;
      next.blocked = false;
      break;
    case 'waiting':
      next.stalled = true;
      break;
    case 'paused':
      next.isPlaying = false;
      next.stalled = false;
      break;
    case 'blocked':
      next.isPlaying = false;
      next.stalled = false;
      next.blocked = true;
      break;
  }
  return { ...next, phase: phaseOf(next) };
}

/** The phase follows from what has been drawn and whether the video is really playing. */
function phaseOf({ hasFirstFrame, isPlaying, stalled, blocked }: PlayerState): PlayerPhase {
  if (blocked) return 'paused';
  if (!hasFirstFrame) return 'loading';
  if (stalled) return 'buffering';
  return isPlaying ? 'playing' : 'paused';
}

/** What the overlay says for each phase; null shows nothing over the video. */
export function phaseMessage(phase: PlayerPhase): string | null {
  switch (phase) {
    case 'error':
      return 'Stream unavailable, swipe for the next one';
    case 'ended':
      return 'Stream ended';
    default:
      return null;
  }
}

/** Width over height, or null for sizes that can't be a real video (0×0 before metadata loads). */
export function aspectRatioOf(width: number | undefined, height: number | undefined): number | null {
  if (!width || !height || !Number.isFinite(width) || !Number.isFinite(height)) return null;
  return width / height;
}
