import { getSupabase } from '@/lib/supabase';

/** How many recent streams a profile lists. */
export const RECENT_STREAMS = 10;

export type ProfileGame = { id: string; name: string; color: string };

export type ProfileStream = {
  id: string;
  title: string;
  status: 'live' | 'ended';
  startedAt: string | null;
  endedAt: string | null;
  game: ProfileGame;
};

export type Profile = {
  id: string;
  username: string;
  avatarUrl: string | null;
  bio: string | null;
  followerCount: number;
  followingCount: number;
  /** Streams that went live, ever (live now included). */
  streamCount: number;
  games: ProfileGame[];
  /** The stream on air now, if any. */
  live: ProfileStream | null;
  /** Most recent first, live now included. */
  recent: ProfileStream[];
  isFollowed: boolean;
  /** The viewer blocked this person. */
  blockedByViewer: boolean;
  /** This person blocked the viewer. */
  blockedViewer: boolean;
};

type GameRow = { id: string; name: string; color: string } | null;
const toGame = (g: GameRow): ProfileGame => g ?? { id: '', name: 'Unknown game', color: '#7C5CFF' };

/**
 * Everything the profile screens show (P2-APP-06), in parallel reads. Profiles, follows, favorite
 * games and streams are public under RLS (schema v1). Blocks: the viewer's own are their rows in
 * `blocks`; whether this person blocked the viewer comes from `has_blocked_me`, which answers only
 * for the caller (block lists stay private, #158). Resolves to null when there's no such user.
 */
export async function fetchProfile(
  who: { username: string } | { id: string },
  viewerId: string | undefined,
): Promise<Profile | null> {
  const supabase = getSupabase();
  const base = supabase.from('profiles').select('id, username, avatar_url, bio');
  const { data: profile, error } = await ('id' in who
    ? base.eq('id', who.id)
    : base.eq('username', who.username.trim().replace(/^@/, '').toLowerCase())
  ).maybeSingle();
  if (error) throw error;
  if (!profile) return null;

  const id = profile.id;
  const other = viewerId && viewerId !== id ? viewerId : undefined;
  const [counts, streamCount, games, streams, followed, blockedByViewer, blockedViewer] = await Promise.all([
    supabase.rpc('get_profile_counts', { profile_id: id }),
    supabase
      .from('streams')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', id)
      // A Go Live that was cancelled or got no video is `ended` too, with no start.
      .not('started_at', 'is', null)
      .in('status', ['live', 'ended']),
    supabase.from('favorite_games').select('games(id, name, color)').eq('user_id', id),
    supabase
      .from('streams')
      .select('id, title, status, started_at, ended_at, games(id, name, color)')
      .eq('user_id', id)
      .not('started_at', 'is', null)
      .in('status', ['live', 'ended'])
      .order('started_at', { ascending: false })
      .limit(RECENT_STREAMS),
    other
      ? supabase.from('follows').select('followee_id', { count: 'exact', head: true }).eq('follower_id', other).eq('followee_id', id)
      : Promise.resolve({ count: 0, error: null }),
    other
      ? supabase.from('blocks').select('blocked_id', { count: 'exact', head: true }).eq('blocker_id', other).eq('blocked_id', id)
      : Promise.resolve({ count: 0, error: null }),
    other ? supabase.rpc('has_blocked_me', { other: id }) : Promise.resolve({ data: false, error: null }),
  ]);
  for (const r of [counts, streamCount, games, streams, followed, blockedByViewer, blockedViewer]) {
    if (r.error) throw r.error;
  }

  const recent: ProfileStream[] = (streams.data ?? []).map((s) => ({
    id: s.id,
    title: s.title,
    status: s.status === 'live' ? 'live' : 'ended',
    startedAt: s.started_at,
    endedAt: s.ended_at,
    game: toGame(s.games),
  }));

  return {
    id,
    username: profile.username,
    avatarUrl: profile.avatar_url,
    bio: profile.bio,
    followerCount: counts.data?.[0]?.follower_count ?? 0,
    followingCount: counts.data?.[0]?.following_count ?? 0,
    streamCount: streamCount.count ?? 0,
    games: (games.data ?? [])
      .map((row) => row.games)
      .filter((g): g is NonNullable<GameRow> => !!g)
      .sort((a, b) => a.name.localeCompare(b.name)),
    live: recent.find((s) => s.status === 'live') ?? null,
    recent,
    isFollowed: (followed.count ?? 0) > 0,
    blockedByViewer: (blockedByViewer.count ?? 0) > 0,
    blockedViewer: !!blockedViewer.data,
  };
}
