import { getSupabase } from '@/lib/supabase';

import type { FeedMode, FeedRow } from './feed-list';

export const FEED_PAGE_SIZE = 10;

/** One page of the ranked feed (`get_feed`, P2-DATA-02). */
export async function fetchFeedPage(options: {
  mode: FeedMode;
  cursor: string | null;
  favoriteGameIds: string[];
}): Promise<FeedRow[]> {
  const { data, error } = await getSupabase().rpc('get_feed', {
    mode: options.mode,
    cursor: options.cursor ?? undefined,
    page_size: FEED_PAGE_SIZE,
    favorite_game_ids: options.favoriteGameIds.length ? options.favoriteGameIds : undefined,
  });
  if (error) throw error;
  return data ?? [];
}

export async function setFollowing(followerId: string, followeeId: string, follow: boolean): Promise<void> {
  const follows = getSupabase().from('follows');
  const { error } = follow
    ? await follows.insert({ follower_id: followerId, followee_id: followeeId })
    : await follows.delete().eq('follower_id', followerId).eq('followee_id', followeeId);
  // 23505: already following (a double tap), which is the state we wanted.
  if (error && error.code !== '23505') throw error;
}
