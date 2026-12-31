import { useCallback, useEffect, useState } from 'react';

import { useAuth } from '@/features/auth/session';
import { getLocalFavorites } from '@/features/favorites/store';
import type { Database } from '@/lib/database.types';
import { onBlockChange, onBlockUndone } from '@/features/safety/api';
import { getSupabase } from '@/lib/supabase';

import { onFollowSaved } from './api';

export type UsuallyLiveRow = Database['public']['Functions']['get_usually_live']['Returns'][number];

/**
 * "Usually live" streamers for the cold-start screens (P2-DATA-05, decision 023). With a `gameId`,
 * only those who last streamed that game (its page, P3-APP-09): the query has no game filter, so
 * this asks for the most it gives and keeps the matching ones.
 */
export function useUsuallyLive(enabled: boolean, gameId?: string) {
  const { session } = useAuth();
  const signedIn = !!session;
  const [rows, setRows] = useState<UsuallyLiveRow[]>([]);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    let current = true;
    (async () => {
      const favorites = signedIn ? [] : await getLocalFavorites();
      const { data, error } = await getSupabase().rpc('get_usually_live', {
        max_rows: gameId ? 20 : 5,
        favorite_game_ids: favorites.length ? favorites : undefined,
      });
      if (error) throw error;
      if (current) setRows((data ?? []).filter((row) => !gameId || row.game_id === gameId).slice(0, 5));
    })().catch((error) => console.warn('Loading "Usually live" failed', error));
    return () => {
      current = false;
    };
  }, [enabled, signedIn, gameId, reloadKey]);

  const setFollowed = useCallback((streamerId: string, followed: boolean) => {
    setRows((r) => r.map((row) => (row.streamer_id === streamerId ? { ...row, is_followed: followed } : row)));
  }, []);

  useEffect(() => onFollowSaved(setFollowed), [setFollowed]);

  // Someone blocked here leaves the list at once; the next load leaves them out too (P3-APP-11).
  useEffect(
    () =>
      onBlockChange((userId, blocked) => {
        if (blocked) setRows((r) => r.filter((row) => row.streamer_id !== userId));
      }),
    [],
  );

  useEffect(() => onBlockUndone(() => setReloadKey((k) => k + 1)), []);

  return { rows, setFollowed };
}
