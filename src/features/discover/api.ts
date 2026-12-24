import type { Database } from '@/lib/database.types';
import { getSupabase } from '@/lib/supabase';

/** A game with its live counts (`get_discover_games`, P3-DATA-03), busiest first. */
export type DiscoverGame = Database['public']['Functions']['get_discover_games']['Returns'][number];

/** A live stream (`get_live_streams`, P3-DATA-03), most viewers first. */
export type LiveStream = Database['public']['Functions']['get_live_streams']['Returns'][number];

/** How many streams the "Live now" row shows: the top ones, not every one. */
export const LIVE_NOW_COUNT = 20;

export async function fetchDiscoverGames(): Promise<DiscoverGame[]> {
  const { data, error } = await getSupabase().rpc('get_discover_games');
  if (error) throw error;
  return data ?? [];
}

export async function fetchLiveNow(): Promise<LiveStream[]> {
  const { data, error } = await getSupabase().rpc('get_live_streams', { page_size: LIVE_NOW_COUNT });
  if (error) throw error;
  return data ?? [];
}

/**
 * The tiles' order (hi-fi D1): GameTime's own games, then the viewer's favorites, then the rest.
 * Inside each group the server's order stays: by live streams, then viewers, then name.
 */
export function orderGames(games: DiscoverGame[], favoriteIds: readonly string[]): DiscoverGame[] {
  const favorites = new Set(favoriteIds);
  const group = (g: DiscoverGame) => (g.is_original ? 0 : favorites.has(g.game_id) ? 1 : 2);
  return [...games].sort((a, b) => group(a) - group(b));
}
