import { getSupabase } from '@/lib/supabase';

import type { FeedMode, FeedRow } from './feed-list';

export const FEED_PAGE_SIZE = 10;

/** One page of the ranked feed (`get_feed`, P2-DATA-02). */
export async function fetchFeedPage(options: {
  mode: FeedMode;
  cursor: string | null;
  favoriteGameIds: string[];
}): Promise<FeedRow[]> {
  const mark = followMark();
  const { data, error } = await getSupabase().rpc('get_feed', {
    mode: options.mode,
    cursor: options.cursor ?? undefined,
    page_size: FEED_PAGE_SIZE,
    favorite_game_ids: options.favoriteGameIds.length ? options.favoriteGameIds : undefined,
  });
  if (error) throw error;
  return withFollowsSince(data ?? [], mark);
}

/** One page of a game's live streams, most viewers first, as feed rows (P3-APP-09's filtered feed). */
export async function fetchGameFeedPage(gameId: string, cursor: string | null): Promise<FeedRow[]> {
  const mark = followMark();
  const { data, error } = await getSupabase().rpc('get_live_streams', {
    game: gameId,
    cursor: cursor || undefined,
    page_size: FEED_PAGE_SIZE,
  });
  if (error) throw error;
  return withFollowsSince((data ?? []).map((row) => ({ ...row, score: 0 })), mark);
}

/**
 * One live stream as a feed row, for opening the feed at a stream that isn't in the loaded pages
 * (a profile's LIVE badge, P2-APP-06). Null if it isn't live any more.
 */
export async function fetchFeedRow(streamId: string, viewerId: string | undefined): Promise<FeedRow | null> {
  const mark = followMark();
  const supabase = getSupabase();
  const { data: s, error } = await supabase
    .from('streams')
    .select(
      'id, user_id, title, status, playback_id, playback_url, viewer_count, started_at, orientation, game_id, games(name, color), profiles(username, avatar_url)',
    )
    .eq('id', streamId)
    .maybeSingle();
  if (error) throw error;
  if (!s || s.status !== 'live' || !s.playback_url) return null;
  let isFollowed = false;
  if (viewerId && viewerId !== s.user_id) {
    const { count, error: followError } = await supabase
      .from('follows')
      .select('followee_id', { count: 'exact', head: true })
      .eq('follower_id', viewerId)
      .eq('followee_id', s.user_id);
    if (followError) throw followError;
    isFollowed = (count ?? 0) > 0;
  }
  const row: FeedRow = {
    stream_id: s.id,
    streamer_id: s.user_id,
    streamer_username: s.profiles?.username ?? '',
    streamer_avatar_url: s.profiles?.avatar_url ?? '',
    title: s.title,
    game_id: s.game_id,
    game_name: s.games?.name ?? '',
    game_color: s.games?.color ?? '#7C5CFF',
    playback_id: s.playback_id ?? '',
    playback_url: s.playback_url,
    viewer_count: s.viewer_count,
    started_at: s.started_at ?? '',
    orientation: s.orientation,
    is_followed: isFollowed,
    score: 0,
    next_cursor: '',
  };
  return withFollowsSince([row], mark)[0];
}

type FollowListener = (followeeId: string, followed: boolean) => void;
const followListeners = new Set<FollowListener>();
/** Every follow and unfollow saved since the app started, in order. */
const savedFollows: { followeeId: string; followed: boolean }[] = [];

/** Take one before asking for rows, and pass it to `withFollowsSince` with the answer. */
export function followMark(): number {
  return savedFollows.length;
}

/**
 * Rows with the follows saved since `mark`. A list asked for before a follow can be answered after
 * it; signing up to follow someone does exactly that, because the feed reloads at the same moment.
 */
export function withFollowsSince<Row extends { streamer_id: string; is_followed: boolean }>(rows: Row[], mark: number): Row[] {
  const since = new Map(savedFollows.slice(mark).map((f) => [f.followeeId, f.followed]));
  if (since.size === 0) return rows;
  return rows.map((row) => ({ ...row, is_followed: since.get(row.streamer_id) ?? row.is_followed }));
}

/**
 * Calls `listener` after any follow or unfollow is saved, wherever it was made (a feed card, the
 * mini-profile, a profile page), so every list on screen shows the same state. Returns the unsubscribe.
 */
export function onFollowSaved(listener: FollowListener): () => void {
  followListeners.add(listener);
  return () => {
    followListeners.delete(listener);
  };
}

export async function setFollowing(followerId: string, followeeId: string, follow: boolean): Promise<void> {
  const follows = getSupabase().from('follows');
  const { error } = follow
    ? await follows.insert({ follower_id: followerId, followee_id: followeeId })
    : await follows.delete().eq('follower_id', followerId).eq('followee_id', followeeId);
  // 23505: already following (a double tap), which is the state we wanted.
  if (error && error.code !== '23505') throw error;
  savedFollows.push({ followeeId, followed: follow });
  for (const listener of followListeners) listener(followeeId, follow);
}
