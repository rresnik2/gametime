import { useCallback, useEffect, useState } from 'react';

import { fetchGameSession, type GameSession } from './api';

/** The session is read again this often: the host may connect the game, or flip a switch, after the viewer arrives. */
export const SESSION_POLL_MS = 30_000;

/** `session` is undefined while loading, null without one. `patch` applies what the host said on its channel. */
export function useGameSession(streamId: string) {
  const [session, setSession] = useState<GameSession | null>();

  useEffect(() => {
    let current = true;
    const load = () =>
      fetchGameSession(streamId)
        .then((loaded) => current && setSession(loaded))
        .catch((error) => console.warn('Loading the game session failed', error));
    load();
    const timer = setInterval(load, SESSION_POLL_MS);
    return () => {
      current = false;
      clearInterval(timer);
    };
  }, [streamId]);

  const patch = useCallback((changes: Partial<GameSession>) => setSession((s) => (s ? { ...s, ...changes } : s)), []);
  return { session, patch };
}
