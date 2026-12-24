import { getSupabase } from '@/lib/supabase';

export const TITLE_MAX = 140;

export type StreamOrientation = 'landscape' | 'portrait';

/** A streamer's current stream: the one `streams_one_active_per_user` allows (pending or live). */
export type ActiveStream = {
  id: string;
  title: string;
  status: 'pending' | 'live' | 'ended';
  orientation: StreamOrientation;
  gameId: string;
  gameName: string;
  gameColor: string;
  /** One of GameTime's own games (decision 017): the OBS guide adds its capture tip. */
  gameIsOriginal: boolean;
  /** When the webhook saw the first video (live streams), for the dashboard's timer. */
  startedAt: string | null;
  viewerCount: number;
};

const ACTIVE_COLUMNS = 'id, title, status, orientation, game_id, started_at, viewer_count, games(name, color, is_original)';

type ActiveRow = {
  id: string;
  title: string;
  status: string;
  orientation: StreamOrientation;
  game_id: string;
  started_at?: string | null;
  viewer_count?: number;
  games: { name: string; color: string; is_original?: boolean } | null;
};

function toActive(row: ActiveRow): ActiveStream {
  return {
    id: row.id,
    title: row.title,
    status: row.status === 'live' || row.status === 'ended' ? row.status : 'pending',
    orientation: row.orientation,
    gameId: row.game_id,
    gameName: row.games?.name ?? '',
    gameColor: row.games?.color ?? '#7C5CFF',
    gameIsOriginal: row.games?.is_original ?? false,
    startedAt: row.started_at ?? null,
    viewerCount: row.viewer_count ?? 0,
  };
}

/** The user's pending or live stream, if they have one (P3-APP-01: resume it instead of a new one). */
export async function fetchActiveStream(userId: string): Promise<ActiveStream | null> {
  const { data, error } = await getSupabase()
    .from('streams')
    .select(ACTIVE_COLUMNS)
    .eq('user_id', userId)
    .in('status', ['pending', 'live'])
    .maybeSingle();
  if (error) throw error;
  return data ? toActive(data as ActiveRow) : null;
}

/** One stream of the user's, as it is now (the dashboard refetches it after missing Realtime updates). */
export async function fetchStream(streamId: string): Promise<ActiveStream | null> {
  const { data, error } = await getSupabase().from('streams').select(ACTIVE_COLUMNS).eq('id', streamId).maybeSingle();
  if (error) throw error;
  return data ? toActive(data as ActiveRow) : null;
}

/** The title as it will be saved: trimmed, and an error message if it can't be. */
export function titleError(title: string): string | null {
  const trimmed = title.trim();
  if (!trimmed) return 'Give your stream a title.';
  if (trimmed.length > TITLE_MAX) return `Keep it to ${TITLE_MAX} characters.`;
  return null;
}

/**
 * Creates the stream as `pending` (it goes live when OBS connects, P3-VID-02). If the user already
 * has a pending or live stream, the unique index refuses the insert (23505), and that stream is
 * returned instead with `resumed: true`.
 */
export async function createStream(input: {
  userId: string;
  title: string;
  gameId: string;
  orientation: StreamOrientation;
}): Promise<{ stream: ActiveStream; resumed: boolean }> {
  const { data, error } = await getSupabase()
    .from('streams')
    .insert({
      user_id: input.userId,
      title: input.title.trim(),
      game_id: input.gameId,
      orientation: input.orientation,
    })
    .select(ACTIVE_COLUMNS)
    .single();
  if (error?.code === '23505') {
    const existing = await fetchActiveStream(input.userId);
    if (existing) return { stream: existing, resumed: true };
  }
  if (error) throw error;
  return { stream: toActive(data as ActiveRow), resumed: false };
}

/** The account's favorite games, to list first in the game picker. */
export async function fetchFavoriteGameIds(userId: string): Promise<string[]> {
  const { data, error } = await getSupabase().from('favorite_games').select('game_id').eq('user_id', userId);
  if (error) throw error;
  return (data ?? []).map((r) => r.game_id);
}

/**
 * Ends this stream (`end_my_stream(target)`, the dashboard's End stream), and only this one: a
 * dashboard showing an old stream never ends a newer one. Clients can't write `status`; the function
 * does. Resolves to the stream's id, or null when there was nothing to end (it had already ended,
 * or it isn't the caller's).
 */
export async function endMyStream(streamId: string): Promise<string | null> {
  const { data, error } = await getSupabase().rpc('end_my_stream', { target: streamId });
  if (error) throw error;
  return data ?? null;
}

/** A finished stream's numbers, for its streamer only (P3-APP-04). */
export type StreamSummary = {
  /** Null when the stream never went live. */
  durationSeconds: number | null;
  peakViewers: number;
  newFollowers: number;
  chatMessages: number;
  reactions: number;
};

/** `get_stream_summary` (P3-DATA-05): refused with 42501 for anyone but the streamer. */
export async function fetchStreamSummary(streamId: string): Promise<StreamSummary> {
  const { data, error } = await getSupabase().rpc('get_stream_summary', { stream_id: streamId });
  if (error) throw error;
  const row = data?.[0];
  if (!row) throw new Error('get_stream_summary returned nothing');
  return {
    // The generated type says number, but it is null for a stream that never went live.
    durationSeconds: row.duration_seconds as number | null,
    peakViewers: row.peak_viewer_count,
    newFollowers: row.new_follower_count,
    chatMessages: row.chat_message_count,
    reactions: row.reaction_count,
  };
}
