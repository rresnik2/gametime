import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useAuth } from '@/features/auth/session';
import { getLocalFavorites } from '@/features/favorites/store';
import { getSupabase, isSupabaseConfigured } from '@/lib/supabase';

import { fetchFeedPage, FEED_PAGE_SIZE } from './api';
import { appendPage, applyStreamUpdate, dropEnded, type FeedItem, type FeedMode } from './feed-list';

export type FeedStatus = 'loading' | 'ready' | 'error' | 'signed-out';

/**
 * The Live tab's list (P2-APP-04): pages of `get_feed` for the mode, kept up to date by Realtime
 * (`streams` is in the publication): viewer counts change and ended streams are marked
 * (P2-VID-03). Signed-out viewers send their device's favorite games (decision 004).
 * `live` is false while the Live tab is out of view; the Realtime channel is closed then.
 * The returned object and its functions keep their identity between renders.
 */
export function useFeed(mode: FeedMode, live = true) {
  const { session, loading: authLoading } = useAuth();
  const signedIn = !!session;
  const [items, setItems] = useState<FeedItem[]>([]);
  const [status, setStatus] = useState<FeedStatus>('loading');
  const [refreshing, setRefreshing] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const loadingMore = useRef(false);
  const generation = useRef(0);

  const load = useCallback(
    /** Resolves true when the list was replaced with a fresh first page. */
    async (kind: 'initial' | 'refresh'): Promise<boolean> => {
      if (authLoading) return false;
      const gen = ++generation.current;
      if (mode === 'following' && !signedIn) {
        setItems([]);
        setStatus('signed-out');
        setRefreshing(false);
        return false;
      }
      if (kind === 'initial') setStatus('loading');
      else setRefreshing(true);
      try {
        const favoriteGameIds = signedIn ? [] : await getLocalFavorites();
        const page = await fetchFeedPage({ mode, cursor: null, favoriteGameIds });
        if (gen !== generation.current) return false;
        setItems(page);
        setHasMore(page.length === FEED_PAGE_SIZE);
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
    [mode, signedIn, authLoading],
  );

  const loadMore = useCallback(async () => {
    const last = items[items.length - 1];
    if (!hasMore || loadingMore.current || status !== 'ready' || !last) return;
    loadingMore.current = true;
    const gen = generation.current;
    try {
      const favoriteGameIds = signedIn ? [] : await getLocalFavorites();
      const page = await fetchFeedPage({ mode, cursor: last.next_cursor, favoriteGameIds });
      if (gen !== generation.current) return;
      setItems((current) => appendPage(current, page));
      setHasMore(page.length === FEED_PAGE_SIZE);
    } catch (error) {
      console.warn('Loading more of the feed failed', error);
    } finally {
      loadingMore.current = false;
    }
  }, [items, hasMore, status, mode, signedIn]);

  useEffect(() => {
    // Fetching is the point of this effect; state updates arrive after the request.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load('initial');
  }, [load]);

  useEffect(() => {
    if (!isSupabaseConfigured || !live) return;
    const supabase = getSupabase();
    const channel = supabase
      .channel(`feed-streams-${mode}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'streams' }, (payload) => {
        const row = payload.new as { id: string; status: string; viewer_count?: number };
        setItems((current) => applyStreamUpdate(current, row));
      })
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [mode, live]);

  /** Removes ended streams that are no longer on screen. */
  const pruneEnded = useCallback((onScreenId: string | undefined) => {
    setItems((current) => dropEnded(current, onScreenId));
  }, []);

  const setFollowed = useCallback((streamerId: string, followed: boolean) => {
    setItems((current) => current.map((i) => (i.streamer_id === streamerId ? { ...i, is_followed: followed } : i)));
  }, []);

  /** The player reached the end of the stream (an HLS end tag) before Realtime reported it. */
  const markEnded = useCallback((streamId: string) => {
    setItems((current) => applyStreamUpdate(current, { id: streamId, status: 'ended' }));
  }, []);

  const refresh = useCallback(() => load('refresh'), [load]);
  const retry = useCallback(() => load('initial'), [load]);

  return useMemo(
    () => ({ items, status, refreshing, refresh, retry, loadMore, markEnded, pruneEnded, setFollowed }),
    [items, status, refreshing, refresh, retry, loadMore, markEnded, pruneEnded, setFollowed],
  );
}
