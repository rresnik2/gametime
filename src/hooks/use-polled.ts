import { useCallback, useEffect, useRef, useState } from 'react';

import { useAuth } from '@/features/auth/session';

/** Live counts are read again this often while the screen is in view (hi-fi D1). */
export const REFRESH_MS = 30_000;

export type Polled<T> = { status: 'loading' | 'error'; data: undefined } | { status: 'ready'; data: T };

const LOADING = { status: 'loading', data: undefined } as const;

/**
 * Who's looking, as part of a `usePolled` key: an account's id, `signed-out`, or undefined while
 * the stored session is still being read.
 */
export function useViewerKey(): string | undefined {
  const { session, loading } = useAuth();
  return loading ? undefined : (session?.user.id ?? 'signed-out');
}

/**
 * Data that's read when a screen comes into view, then every 30 s while it stays there. `key` says
 * what the data is for (the viewer, a game): data for another key never shows, and nothing loads
 * while it's undefined. A refresh that fails keeps what's showing.
 */
export function usePolled<T>(key: string | undefined, inView: boolean, fetcher: () => Promise<T>) {
  const [state, setState] = useState<{ key: string | undefined; result: Polled<T> }>({ key: undefined, result: LOADING });
  const [refreshing, setRefreshing] = useState(false);
  const loadNow = useRef<() => void>(() => undefined);
  const latestFetcher = useRef(fetcher);
  useEffect(() => {
    latestFetcher.current = fetcher;
  });

  useEffect(() => {
    if (key === undefined || !inView) return;
    let current = true;
    let busy = false;
    // One load at a time: on a slow connection the next tick waits instead of piling up.
    const load = async () => {
      if (busy) return;
      busy = true;
      try {
        const data = await latestFetcher.current();
        if (current) setState({ key, result: { status: 'ready', data } });
      } catch (error) {
        console.warn('Loading failed', error);
        if (current) {
          setState((s) =>
            s.key === key && s.result.status === 'ready' ? s : { key, result: { status: 'error', data: undefined } },
          );
        }
      } finally {
        busy = false;
        if (current) setRefreshing(false);
      }
    };

    loadNow.current = load;
    load();
    const timer = setInterval(load, REFRESH_MS);
    return () => {
      current = false;
      loadNow.current = () => undefined;
      clearInterval(timer);
      setRefreshing(false);
    };
  }, [key, inView]);

  /** Pull to refresh. */
  const refresh = useCallback(() => {
    setRefreshing(true);
    loadNow.current();
  }, []);

  /** Try again after an error: back to the skeleton. Does nothing to data that's showing. */
  const retry = useCallback(() => {
    setState((s) => (s.result.status === 'error' ? { ...s, result: LOADING } : s));
    loadNow.current();
  }, []);

  const result: Polled<T> = state.key === key ? state.result : LOADING;
  return { ...result, refreshing, refresh, retry };
}
