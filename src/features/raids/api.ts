import { getSupabase } from '@/lib/supabase';

/** The ring's slots, clockwise from 12 o'clock (`RAID_SLOTS` and `slotAngle()` in games/ringward/src/game.ts). */
export const RAID_SLOTS = 12;
/** Seconds between one viewer's throws (`ringward-launch`, decision 030). */
export const RAID_COOLDOWN_SECONDS = 4;

export type RaidSession = { raidsEnabled: boolean };

/**
 * The stream's Ringward session, or null when it has none. The Biosphere Realm's streams have rows
 * in the same table, with `raids_enabled` on by default, so the game is checked too.
 */
export async function fetchRaidSession(streamId: string): Promise<RaidSession | null> {
  const { data, error } = await getSupabase()
    .from('game_sessions')
    .select('raids_enabled, streams(games(slug))')
    .eq('stream_id', streamId)
    .maybeSingle();
  if (error) throw error;
  if (!data || data.streams?.games?.slug !== 'ringward') return null;
  return { raidsEnabled: data.raids_enabled };
}

/** What `ringward-launch` answers (`_shared/viewer-action.ts`); anything else counts as `error`. */
export type LaunchAnswer =
  | { result: 'sent'; request_id: string }
  | { result: 'cooldown'; retry_in?: number }
  | { result: 'signed-out' | 'anonymous' | 'not-live' | 'raids-off' | 'blocked' | 'no-profile' | 'error' };

const REFUSALS = ['signed-out', 'anonymous', 'not-live', 'raids-off', 'blocked', 'no-profile'] as const;

/** Asks for a cannonball from `slot`. Never throws: a refusal or a failure is an answer too. */
export async function launchRaid(streamId: string, slot: number): Promise<LaunchAnswer> {
  try {
    const { data, error } = await getSupabase().functions.invoke('ringward-launch', { body: { stream_id: streamId, slot } });
    // A refusal has a 4xx status, which supabase-js reports as an error holding the response.
    const response = (error as { context?: { json?: () => Promise<unknown> } } | null)?.context;
    const answer = (error ? await response?.json?.() : data) as
      | { result?: string; request_id?: string; retry_in?: number }
      | null
      | undefined;
    if (answer?.result === 'sent' && answer.request_id) return { result: 'sent', request_id: answer.request_id };
    if (answer?.result === 'cooldown') return { result: 'cooldown', retry_in: answer.retry_in };
    const refusal = REFUSALS.find((r) => r === answer?.result);
    if (refusal) return { result: refusal };
    console.warn('A raid failed', answer?.result ?? error);
  } catch (error) {
    console.warn('A raid failed', error);
  }
  return { result: 'error' };
}

/** What the host broadcasts on `ringward:<stream_id>` (games/ringward/src/host/raids.ts). */
export type LaunchResult = {
  request_id: string;
  viewer_id: string;
  result: 'queued' | 'cooldown' | 'full' | 'not-playing' | 'bad-slot' | 'raids-off';
  place?: number;
  retry_in?: number;
};
export type RoundMessage =
  | { state: 'started'; round: number; ends_in: number }
  | { state: 'ended'; round: number }
  /** Repeated between rounds; `round` is the last one played, if any. */
  | { state: 'waiting'; round?: number };
export type RaidsMessage = { enabled: boolean };

export type RaidChannelHandlers = {
  onLaunchResult: (message: LaunchResult) => void;
  onRound: (message: RoundMessage) => void;
  onRaids: (message: RaidsMessage) => void;
  /** The channel dropped: messages may be missed until it's back. */
  onDrop: () => void;
};

/**
 * Channels still being left, by topic. The topic is fixed (the host uses the same one), and
 * supabase-js hands back the channel it's leaving if the same topic is opened again too soon.
 */
const leaving = new Map<string, Promise<unknown>>();

/** Listens to a Ringward stream's host. Signed-in viewers only (Realtime Authorization). */
export function joinRaidChannel(streamId: string, handlers: RaidChannelHandlers): () => void {
  const topic = `ringward:${streamId}`;
  const supabase = getSupabase();
  let left = false;
  let leave: (() => Promise<unknown>) | null = null;

  (async () => {
    await leaving.get(topic);
    await supabase.realtime.setAuth();
    if (left) return;
    const channel = supabase
      .channel(topic, { config: { private: true } })
      .on('broadcast', { event: 'launch_result' }, ({ payload }) => handlers.onLaunchResult(payload as LaunchResult))
      .on('broadcast', { event: 'round' }, ({ payload }) => handlers.onRound(payload as RoundMessage))
      .on('broadcast', { event: 'raids' }, ({ payload }) => handlers.onRaids(payload as RaidsMessage))
      .subscribe((status: string) => {
        if (!left && status !== 'SUBSCRIBED') handlers.onDrop();
      });
    leave = () => supabase.removeChannel(channel);
  })().catch((error) => console.warn('Joining the raid channel failed', error));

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
