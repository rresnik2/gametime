import { useCallback, useEffect, useId, useRef, useState } from 'react';

import { useAuth } from '@/features/auth/session';
import { getLocalFavorites } from '@/features/favorites/store';
import { getSupabase, isSupabaseConfigured } from '@/lib/supabase';

import { fetchFeedPage, FEED_PAGE_SIZE } from './api';
import { appendPage, applyStreamUpdate, dropEnded, type FeedItem, type FeedMode, type FeedRow } from './feed-list';

export type FeedStatus = 'loading' | 'ready' | 'error' | 'signed-out';

/**
 * The Live tab's list (P2-APP-04): pages of `get_feed` for the mode, kept up to date by Realtime
 * (`streams` is in the publication): viewer counts change and ended streams are marked
 * (P2-VID-03). Signed-out viewers send their device's favorite games (decision 004).
 */
export function useFeed(mode: FeedMode) {
  const { session, loading: authLoading } = useAuth();
  const signedIn = !!session;
  const [items, setItems] = useState<FeedItem[]>([]);
  const [status, setStatus] = useState<FeedStatus>('loading');
  const [refreshing, setRefreshing] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const loadingMore = useRef(false);
  const generation = useRef(0);
  // Counts full loads. Each one shows the skeleton and then a new list scrolled to the top, so
  // anything remembered about the old list (the active card) is stale.
  const [listKey, setListKey] = useState(0);

  const load = useCallback(
    async (kind: 'initial' | 'refresh') => {
      if (authLoading) return;
      const gen = ++generation.current;
      if (mode === 'following' && !signedIn) {
        setItems([]);
        setStatus('signed-out');
        return;
      }
      if (kind === 'initial') {
        setStatus('loading');
        setListKey((k) => k + 1);
      } else setRefreshing(true);
      try {
        const favoriteGameIds = signedIn ? [] : await getLocalFavorites();
        const page = await fetchFeedPage({ mode, cursor: null, favoriteGameIds });
        if (gen !== generation.current) return;
        setItems(page);
        setHasMore(page.length === FEED_PAGE_SIZE);
        setStatus('ready');
      } catch (error) {
        if (gen !== generation.current) return;
        console.warn('Loading the feed failed', error);
        if (kind === 'initial') setStatus('error');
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

  // supabase-js hands back the existing channel for a topic it already has, and adding a listener
  // to a subscribed channel throws. So each mounted feed gets its own topic.
  const instance = useId();
  useEffect(() => {
    if (!isSupabaseConfigured) return;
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
  }, [mode, instance]);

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

  /** The player reached the end of the stream (an HLS end tag) before Realtime reported it. */
  const markEnded = useCallback((streamId: string) => {
    setItems((current) => applyStreamUpdate(current, { id: streamId, status: 'ended' }));
  }, []);

  return { items, status, listKey, markEnded, refreshing, refresh: () => load('refresh'), retry: () => load('initial'), loadMore, pruneEnded, setFollowed, showStream };
}
