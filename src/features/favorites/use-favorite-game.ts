import { useCallback, useEffect, useRef, useState } from 'react';

import { useAuth } from '@/features/auth/session';
import { fetchFavoriteGameIds } from '@/features/go-live/api';
import { getSupabase } from '@/lib/supabase';

import { getLocalFavorites, setLocalFavorites } from './store';

/** The viewer's favorite games: the account's, or the device's picks when signed out (decision 004). */
export async function getFavoriteIds(viewerId: string | undefined): Promise<string[]> {
  return viewerId ? fetchFavoriteGameIds(viewerId) : getLocalFavorites();
}

/** Adds or removes one favorite game, on the account or on the device. */
export async function setFavorite(viewerId: string | undefined, gameId: string, favorite: boolean): Promise<void> {
  if (!viewerId) {
    const others = (await getLocalFavorites()).filter((id) => id !== gameId);
    await setLocalFavorites(favorite ? [...others, gameId] : others);
    return;
  }
  const favorites = getSupabase().from('favorite_games');
  const { error } = favorite
    ? await favorites.upsert({ user_id: viewerId, game_id: gameId }, { onConflict: 'user_id,game_id', ignoreDuplicates: true })
    : await favorites.delete().eq('user_id', viewerId).eq('game_id', gameId);
  if (error) throw error;
}

/**
 * "Add to my games" on the game page (P3-APP-09): changes at once and goes back if saving fails.
 * The last favorite can't be removed, as in Edit profile (decision 023: at least 1).
 */
export function useFavoriteGame(gameId: string | undefined) {
  const { session, loading: authLoading } = useAuth();
  const viewerId = session?.user.id;
  const key = !gameId || authLoading ? undefined : `${viewerId ?? ''}:${gameId}`;
  const [state, setState] = useState<{ key?: string; favorite?: boolean; problem?: string }>({});
  const saving = useRef(false);

  useEffect(() => {
    if (!key || !gameId) return;
    let current = true;
    getFavoriteIds(viewerId)
      .then((ids) => current && setState({ key, favorite: ids.includes(gameId) }))
      .catch((error) => console.warn('Loading favorite games failed', error));
    return () => {
      current = false;
    };
  }, [key, gameId, viewerId]);

  const mine = state.key === key ? state : {};
  /** Undefined until it's known. */
  const favorite = mine.favorite;

  const toggle = useCallback(async () => {
    if (!key || !gameId || favorite === undefined || saving.current) return;
    saving.current = true;
    // Only this game's button, for this viewer: they may have moved on while it was saving.
    const show = (next: { favorite: boolean; problem?: string }) =>
      setState((s) => (s.key === key ? { key, ...next } : s));
    show({ favorite: !favorite });
    try {
      if (favorite && !(await getFavoriteIds(viewerId)).some((id) => id !== gameId)) {
        show({ favorite: true, problem: 'Keep at least one game.' });
        return;
      }
      await setFavorite(viewerId, gameId, !favorite);
    } catch (error) {
      console.warn('Saving a favorite game failed', error);
      show({ favorite, problem: "Couldn't save. Try again." });
    } finally {
      saving.current = false;
    }
  }, [key, gameId, viewerId, favorite]);

  return { favorite, problem: mine.problem, toggle };
}
