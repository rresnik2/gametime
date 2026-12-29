import { getSupabase } from '@/lib/supabase';

/** A stream's row in `game_sessions`: which original game it runs, and that game's host switches. */
export type GameSession = {
  slug: string | undefined;
  raidsEnabled: boolean;
  omensEnabled: boolean;
  chaosEnabled: boolean;
};

/** The stream's game session, or null when it has none (not an original game, or not connected yet). */
export async function fetchGameSession(streamId: string): Promise<GameSession | null> {
  const { data, error } = await getSupabase()
    .from('game_sessions')
    .select('raids_enabled, omens_enabled, chaos_enabled, streams(games(slug))')
    .eq('stream_id', streamId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return {
    slug: data.streams?.games?.slug,
    raidsEnabled: data.raids_enabled,
    omensEnabled: data.omens_enabled,
    chaosEnabled: data.chaos_enabled,
  };
}

/** What a viewer Edge Function answers (`_shared/viewer-action.ts`, decision 030). */
export type FunctionAnswer = { result: string; request_id?: string; retry_in?: number };

/** Calls a viewer Edge Function. Never throws: a refusal or a failure (`error`) is an answer too. */
export async function callViewerFunction(name: string, body: Record<string, unknown>): Promise<FunctionAnswer> {
  try {
    const { data, error } = await getSupabase().functions.invoke(name, { body });
    // A refusal has a 4xx status, which supabase-js reports as an error holding the response.
    const response = (error as { context?: { json?: () => Promise<unknown> } } | null)?.context;
    const answer = (error ? await response?.json?.() : data) as FunctionAnswer | null | undefined;
    if (typeof answer?.result === 'string') return answer;
    console.warn(`${name} failed`, error);
  } catch (error) {
    console.warn(`${name} failed`, error);
  }
  return { result: 'error' };
}

/**
 * Channels still being left, by topic. The topic is fixed (the host uses the same one), and
 * supabase-js hands back the channel it's leaving if the same topic is opened again too soon.
 */
const leaving = new Map<string, Promise<unknown>>();

/**
 * Listens to a game's host on its stream's private channel: one listener per broadcast event.
 * Signed-in viewers only (Realtime Authorization). `onDrop`: messages may be missed until it's back.
 */
export function joinHostChannel(
  topic: string,
  listeners: Record<string, (payload: unknown) => void>,
  onDrop: () => void,
): () => void {
  const supabase = getSupabase();
  let left = false;
  let leave: (() => Promise<unknown>) | null = null;

  (async () => {
    await leaving.get(topic);
    await supabase.realtime.setAuth();
    if (left) return;
    const channel = supabase.channel(topic, { config: { private: true } });
    for (const [event, listener] of Object.entries(listeners)) {
      channel.on('broadcast', { event }, ({ payload }) => listener(payload));
    }
    channel.subscribe((status: string) => {
      if (!left && status !== 'SUBSCRIBED') onDrop();
    });
    leave = () => supabase.removeChannel(channel);
  })().catch((error) => console.warn('Joining the game channel failed', error));

  return () => {
    left = true;
    if (!leave) return;
    const done: Promise<unknown> = leave()
      .catch(() => undefined)
      .finally(() => {
        if (leaving.get(topic) === done) leaving.delete(topic);
      });
    leaving.set(topic, done);
  };
}
