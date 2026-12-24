import { fetchDiscoverGames, type DiscoverGame, type LiveStream } from '@/features/discover/api';
import { getSupabase } from '@/lib/supabase';

/** The most rows `get_live_streams` returns at once; the filtered feed pages past them. */
export const GAME_PAGE_STREAMS = 50;

export type GamePageData = { game: DiscoverGame; streams: LiveStream[]; live: number; watching: number };

/** One game with its live counts, or null when there's no such game. */
export async function fetchGameBySlug(slug: string): Promise<DiscoverGame | null> {
  return (await fetchDiscoverGames()).find((g) => g.slug === slug) ?? null;
}

/** The game page's data (P3-APP-09): the game and its live streams, most viewers first. */
export async function fetchGamePage(slug: string): Promise<GamePageData | null> {
  const game = await fetchGameBySlug(slug);
  if (!game) return null;
  const { data, error } = await getSupabase().rpc('get_live_streams', { game: game.game_id, page_size: GAME_PAGE_STREAMS });
  if (error) throw error;
  const streams = data ?? [];
  // Count the rows shown, so the header never disagrees with them; past a full page, the game's totals.
  const all = streams.length < GAME_PAGE_STREAMS;
  return {
    game,
    streams,
    live: all ? streams.length : game.live_count,
    watching: all ? streams.reduce((sum, s) => sum + s.viewer_count, 0) : game.viewer_count,
  };
}
