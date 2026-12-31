import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';

import { useAuth } from '@/features/auth/session';
import { getLocalFavorites } from '@/features/favorites/store';
import { getSupabase, isSupabaseConfigured } from '@/lib/supabase';

import { onBlockChange } from '@/features/safety/api';

import { fetchFeedPage, fetchGameFeedPage, FEED_PAGE_SIZE, onFollowSaved } from './api';
import { appendPage, applyStreamUpdate, dropEnded, type FeedItem, type FeedMode, type FeedRow } from './feed-list';

export type FeedStatus = 'loading' | 'ready' | 'error' | 'signed-out';

/** A page without the streamers whose last change since it was requested was a block. */
function withoutBlockedSince(page: FeedRow[], changes: { userId: string; blocked: boolean }[]): FeedRow[] {
  if (!changes.length) return page;
  const last = new Map(changes.map((c) => [c.userId, c.blocked]));
  return page.filter((row) => !last.get(row.streamer_id));
}

/**
 * The Live tab's list (P2-APP-04): pages of `get_feed` for the mode, kept up to date by Realtime
 * (`streams` is in the publication): viewer counts change and ended streams are marked
 * (P2-VID-03). Signed-out viewers send their device's favorite games (decision 004).
 * With a `gameId` it's that game's live streams instead, and the mode doesn't matter (P3-APP-09).
 * `live` is false while the Live tab is out of view; the Realtime channel is closed then.
 * The returned object and its functions keep their identity between renders.
 */
export function useFeed(mode: FeedMode, live = true, gameId?: string) {
  const { session, loading: authLoading } = useAuth();
  const signedIn = !!session;
  const [items, setItems] = useState<FeedItem[]>([]);
  const [status, setStatus] = useState<FeedStatus>('loading');
  // Whether the loaded list is the signed-in viewer's: for a moment after signing in it isn't yet.
  const [forViewer, setForViewer] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const loadingMore = useRef(false);
  const generation = useRef(0);
  // Streamers blocked (true) or unblocked here, in order. A page requested before a block can be
  // answered after it, so each request leaves out whoever was blocked while it was on its way.
  const blockLog = useRef<{ userId: string; blocked: boolean }[]>([]);
  // Counts full loads. Each one shows the skeleton and then a new list scrolled to the top, so
  // anything remembered about the old list (the active card) is stale.
  const [listKey, setListKey] = useState(0);

  const load = useCallback(
    /** Resolves true when the list was replaced with a fresh first page. */
    async (kind: 'initial' | 'refresh'): Promise<boolean> => {
      if (authLoading) return false;
      const gen = ++generation.current;
      if (!gameId && mode === 'following' && !signedIn) {
        setItems([]);
        setStatus('signed-out');
        setRefreshing(false);
        return false;
      }
      if (kind === 'initial') {
        setStatus('loading');
        setListKey((k) => k + 1);
      } else setRefreshing(true);
      try {
        const favoriteGameIds = signedIn ? [] : await getLocalFavorites();
        const asked = blockLog.current.length;
        const page = gameId
          ? await fetchGameFeedPage(gameId, null)
          : await fetchFeedPage({ mode, cursor: null, favoriteGameIds });
        if (gen !== generation.current) return false;
        setItems(withoutBlockedSince(page, blockLog.current.slice(asked)));
        setHasMore(page.length === FEED_PAGE_SIZE);
        setForViewer(signedIn);
        setStatus('ready');
        return true;
      } catch (error) {
        if (gen !== generation.current) return false;
        console.warn('Loading the feed failed', error);
        if (kind === 'initial') setStatus('error');
        return false;
      } finally {
        if (gen === generation.current) setRefreshing(false);
      }
    },
    [mode, signedIn, authLoading, gameId],
  );

  const loadMore = useCallback(async () => {
    const last = items[items.length - 1];
    if (!hasMore || loadingMore.current || status !== 'ready' || !last) return;
    loadingMore.current = true;
    const gen = generation.current;
    try {
      const favoriteGameIds = signedIn ? [] : await getLocalFavorites();
      const asked = blockLog.current.length;
      const page = gameId
        ? await fetchGameFeedPage(gameId, last.next_cursor)
        : await fetchFeedPage({ mode, cursor: last.next_cursor, favoriteGameIds });
      if (gen !== generation.current) return;
      const shown = withoutBlockedSince(page, blockLog.current.slice(asked));
      setItems((current) => appendPage(current, shown));
      setHasMore(page.length === FEED_PAGE_SIZE);
    } catch (error) {
      console.warn('Loading more of the feed failed', error);
    } finally {
      loadingMore.current = false;
    }
  }, [items, hasMore, status, mode, signedIn, gameId]);

  useEffect(() => {
    // Fetching is the point of this effect; state updates arrive after the request.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load('initial');
  }, [load]);

  // supabase-js hands back the existing channel for a topic it already has, and adding a listener
  // to a subscribed channel throws. So each mounted feed gets its own topic.
  const instance = useId();
  useEffect(() => {
    if (!isSupabaseConfigured || !live) return;
    const supabase = getSupabase();
    const channel = supabase
      .channel(`feed-streams-${mode}-${instance}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'streams' }, (payload) => {
        const row = payload.new as { id: string; status: string; viewer_count?: number };
        setItems((current) => applyStreamUpdate(current, row));
      })
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [mode, instance, live]);

  /** Removes ended streams that are no longer on screen. */
  const pruneEnded = useCallback((onScreenId: string | undefined) => {
    setItems((current) => dropEnded(current, onScreenId));
  }, []);

  const setFollowed = useCallback((streamerId: string, followed: boolean) => {
    setItems((current) => current.map((i) => (i.streamer_id === streamerId ? { ...i, is_followed: followed } : i)));
  }, []);

  /** Puts a stream at the top of the list (or leaves it where it is): the profile's LIVE badge. */
  const showStream = useCallback((row: FeedRow) => {
    setItems((current) => (current.some((i) => i.stream_id === row.stream_id) ? current : [row, ...current]));
  }, []);

  // A follow saved anywhere else (a profile page) shows on this feed's cards too.
  useEffect(() => onFollowSaved(setFollowed), [setFollowed]);

  // Blocking a streamer takes their streams out of the feed at once (`get_feed` leaves them out
  // from the next load); the card on screen gives way to the next one (P3-APP-11).
  useEffect(
    () =>
      onBlockChange((userId, blocked) => {
        blockLog.current.push({ userId, blocked });
        if (blocked) setItems((current) => current.filter((i) => i.streamer_id !== userId));
      }),
    [],
  );

  /** The player reached the end of the stream (an HLS end tag) before Realtime reported it. */
  const markEnded = useCallback((streamId: string) => {
    setItems((current) => applyStreamUpdate(current, { id: streamId, status: 'ended' }));
  }, []);

  const refresh = useCallback(() => load('refresh'), [load]);
  const retry = useCallback(() => load('initial'), [load]);

  return useMemo(
    () => ({ items, hasMore, status, forViewer, listKey, refreshing, refresh, retry, loadMore, markEnded, pruneEnded, setFollowed, showStream }),
    [items, hasMore, status, forViewer, listKey, refreshing, refresh, retry, loadMore, markEnded, pruneEnded, setFollowed, showStream],
  );
}
