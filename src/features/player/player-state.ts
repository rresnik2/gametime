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
  /** Technical detail for logs; never shown to the viewer. */
  errorDetail?: string;
};

export type PlayerEvent =
  | { type: 'load' }
  | { type: 'firstFrame' }
  | { type: 'playing' }
  | { type: 'waiting' }
  | { type: 'paused' }
  | { type: 'error'; detail?: string }
  | { type: 'ended' };

export const initialPlayerState: PlayerState = { phase: 'loading', hasFirstFrame: false };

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
  switch (event.type) {
    case 'firstFrame':
      return { ...state, hasFirstFrame: true, phase: state.phase === 'loading' ? 'playing' : state.phase };
    case 'playing':
      // Some platforms report "playing" before the first frame is drawn; keep the loading cover.
      return { ...state, phase: state.hasFirstFrame ? 'playing' : 'loading' };
    case 'waiting':
      return { ...state, phase: state.hasFirstFrame ? 'buffering' : 'loading' };
    case 'paused':
      return { ...state, phase: state.hasFirstFrame ? 'paused' : state.phase };
  }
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
