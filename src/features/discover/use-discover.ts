import { useCallback, useEffect, useRef, useState } from 'react';

import { useAuth } from '@/features/auth/session';
import { getLocalFavorites } from '@/features/favorites/store';
import { fetchFavoriteGameIds } from '@/features/go-live/api';

import { fetchDiscoverGames, fetchLiveNow, orderGames, type DiscoverGame, type LiveStream } from './api';

/** Live counts are read again this often while Discover is on screen (hi-fi D1). */
export const REFRESH_MS = 30_000;

export type Section<T> = { status: 'loading' | 'ready' | 'error'; data: T[] };

type State = { viewer: string | undefined; games: Section<DiscoverGame>; streams: Section<LiveStream> };

const LOADING = { status: 'loading' as const, data: [] };
const SIGNED_OUT = 'signed-out';

/** The favorites only change the order, so the tiles still show when they can't be read. */
async function favoriteIds(viewerId: string | undefined): Promise<string[]> {
  try {
    return await (viewerId ? fetchFavoriteGameIds(viewerId) : getLocalFavorites());
  } catch (error) {
    console.warn('Loading favorite games failed', error);
    return [];
  }
}

/**
 * Discover's two lists (P3-APP-08), each with its own state so one can fail without the other.
 * Read when the tab comes on screen, then every 30 s while it stays there. A refresh that fails
 * keeps what's showing. What one account saw (block filtering, favorites) never shows for the next.
 */
export function useDiscover(inView: boolean) {
  const { session, loading: authLoading } = useAuth();
  const viewerId = session?.user.id;
  const viewer = authLoading ? undefined : (viewerId ?? SIGNED_OUT);
  const [state, setState] = useState<State>({ viewer: undefined, games: LOADING, streams: LOADING });
  const [refreshing, setRefreshing] = useState(false);
  const loadNow = useRef<() => void>(() => undefined);

  useEffect(() => {
    if (!viewer || !inView) return;
    let current = true;
    let busy = false;

    const update = (change: (s: State) => Partial<State>) => {
      if (!current) return;
      setState((s) => {
        const mine = s.viewer === viewer ? s : { viewer, games: LOADING, streams: LOADING };
        return { ...mine, ...change(mine) };
      });
    };
    const loadGames = async () => {
      try {
        const [games, favorites] = await Promise.all([fetchDiscoverGames(), favoriteIds(viewerId)]);
        update(() => ({ games: { status: 'ready', data: orderGames(games, favorites) } }));
      } catch (error) {
        console.warn('Loading the games failed', error);
        update((s) => (s.games.status === 'ready' ? {} : { games: { status: 'error', data: [] } }));
      }
    };
    const loadStreams = async () => {
      try {
        const streams = await fetchLiveNow();
        update(() => ({ streams: { status: 'ready', data: streams } }));
      } catch (error) {
        console.warn('Loading the live streams failed', error);
        update((s) => (s.streams.status === 'ready' ? {} : { streams: { status: 'error', data: [] } }));
      }
    };
    // One load at a time: on a slow connection the next tick waits instead of piling up.
    const load = async () => {
      if (busy) return;
      busy = true;
      await Promise.all([loadGames(), loadStreams()]);
      busy = false;
      if (current) setRefreshing(false);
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
  }, [viewer, viewerId, inView]);

  /** Pull to refresh. */
  const refresh = useCallback(() => {
    setRefreshing(true);
    loadNow.current();
  }, []);

  /** Try again: whatever failed goes back to its skeleton. */
  const retry = useCallback(() => {
    setState((s) => ({
      ...s,
      games: s.games.status === 'error' ? LOADING : s.games,
      streams: s.streams.status === 'error' ? LOADING : s.streams,
    }));
    loadNow.current();
  }, []);

  const mine = state.viewer === viewer;
  return {
    games: mine ? state.games : (LOADING as Section<DiscoverGame>),
    streams: mine ? state.streams : (LOADING as Section<LiveStream>),
    refreshing,
    refresh,
    retry,
  };
}
