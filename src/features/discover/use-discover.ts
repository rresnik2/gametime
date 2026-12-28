import { useCallback } from 'react';

import { useAuth } from '@/features/auth/session';
import { getFavoriteIds } from '@/features/favorites/use-favorite-game';
import { usePolled, useViewerKey } from '@/hooks/use-polled';

import { fetchDiscoverGames, fetchLiveNow, orderGames } from './api';

/** The favorites only change the order, so the tiles still show when they can't be read. */
async function favoritesOrNone(viewerId: string | undefined): Promise<string[]> {
  try {
    return await getFavoriteIds(viewerId);
  } catch (error) {
    console.warn('Loading favorite games failed', error);
    return [];
  }
}

/** Discover's two lists (P3-APP-08), each with its own state so one can fail without the other. */
export function useDiscover(inView: boolean) {
  const viewerId = useAuth().session?.user.id;
  const viewer = useViewerKey();
  const games = usePolled(viewer, inView, async () => {
    const [all, favorites] = await Promise.all([fetchDiscoverGames(), favoritesOrNone(viewerId)]);
    return orderGames(all, favorites);
  });
  const streams = usePolled(viewer, inView, fetchLiveNow);

  const { refresh: refreshGames, retry: retryGames } = games;
  const { refresh: refreshStreams, retry: retryStreams } = streams;
  const refresh = useCallback(() => {
    refreshGames();
    refreshStreams();
  }, [refreshGames, refreshStreams]);
  const retry = useCallback(() => {
    retryGames();
    retryStreams();
  }, [retryGames, retryStreams]);

  return {
    games: { status: games.status, data: games.data ?? [] },
    streams: { status: streams.status, data: streams.data ?? [] },
    refreshing: games.refreshing || streams.refreshing,
    refresh,
    retry,
  };
}
