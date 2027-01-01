import { useSyncExternalStore } from 'react';

/** What the feed can finish by itself once it's back on the stream. */
export type StreamAction = 'heart' | 'chat' | 'raid' | 'omen';

export type SignUpPrompt = {
  /** Names what was tapped: "Sign up to follow nova". */
  title: string;
  /** The stream on screen: the feed comes back to it after signing in. */
  streamId?: string;
  /** Finished by the feed on that stream, since its card reloads when the viewer signs in. */
  resume?: StreamAction;
  /** Finished right after signing in, whatever is on screen. Don't rely on the asking screen's state. */
  run?: (viewerId: string) => void;
};

/**
 * `asking`: the sheet is up. `signing-in`: the viewer went on to an auth screen.
 * `signed-in`: they're back, and the action can be finished.
 */
type Stage = 'asking' | 'signing-in' | 'signed-in';
export type PendingAction = SignUpPrompt & { stage: Stage };

let pending: PendingAction | null = null;
const listeners = new Set<() => void>();

function set(next: PendingAction | null) {
  if (next === pending) return;
  pending = next;
  listeners.forEach((listener) => listener());
}

/**
 * Opens the sign-up sheet (`SignUpSheet`) for something only signed-in viewers can do, and
 * remembers it (P3-APP-14). It's finished after they sign up or log in, and forgotten if they
 * don't. Kept in memory only: a restart forgets it.
 */
export function askToSignUp(prompt: SignUpPrompt): void {
  set({ ...prompt, stage: 'asking' });
}

export function forgetPendingAction(): void {
  set(null);
}

/**
 * The viewer chose Sign up or Log in on the sheet. False when they already had: the sheet can still
 * be tapped while it slides away.
 */
export function startSigningIn(): boolean {
  if (pending?.stage !== 'asking') return false;
  set({ ...pending, stage: 'signing-in' });
  return true;
}

/** The viewer closed the sheet, unless they'd already gone on to sign up or log in. */
export function declineSignUp(): void {
  if (pending?.stage === 'asking') set(null);
}

/** The viewer signed in and is leaving the auth screens. */
export function finishSigningIn(): void {
  if (pending?.stage === 'signing-in') set({ ...pending, stage: 'signed-in' });
}

/** The auth screens closed. Without signing in, a later sign-up mustn't finish an old action. */
export function authClosed(): void {
  if (pending?.stage === 'signing-in') set(null);
}

/** Takes the part that runs at once. What the feed still has to do stays. */
export function takeRun(): SignUpPrompt['run'] {
  if (pending?.stage !== 'signed-in' || !pending.run) return undefined;
  const { run, ...rest } = pending;
  set(rest.streamId ? rest : null);
  return run;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function usePendingAction(): PendingAction | null {
  return useSyncExternalStore(subscribe, () => pending, () => null);
}
