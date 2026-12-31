import * as Haptics from 'expo-haptics';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Platform } from 'react-native';

import { useAuth } from '@/features/auth/session';
import { askToSignUp } from '@/features/auth/sign-up-prompt';
import { getSupabase, isSupabaseConfigured } from '@/lib/supabase';

/** At most one heart per this many ms, however fast the viewer taps (hi-fi W3). */
export const REACTION_THROTTLE_MS = 300;
/** Other viewers' hearts are added to the count this often, so a busy stream doesn't re-render the feed for each. */
export const COUNT_FLUSH_MS = 500;

export type Reactions = {
  /** Hearts on this stream so far; undefined until it's known. Approximate while hearts are arriving. */
  count: number | undefined;
  /** The viewer has sent a heart since opening this stream. */
  sent: boolean;
  signedIn: boolean;
  /** Sends a heart. False when it didn't: too soon after the last one, or signed out (asks to sign up). */
  react: () => boolean;
  /** Calls back for each heart another viewer sends. Returns the function that stops it. */
  onHeart: (listener: () => void) => () => void;
};

async function fetchCount(streamId: string): Promise<number> {
  const { count, error } = await getSupabase()
    .from('reactions')
    .select('id', { count: 'exact', head: true })
    .eq('stream_id', streamId);
  if (error) throw error;
  return count ?? 0;
}

type State = { streamId: string; count: number | undefined; sent: boolean };

/**
 * One stream's hearts (P3-APP-06): the count, the viewer's own, and everyone else's over Realtime
 * (`reactions` is in the publication). Only while `active` (the card on screen), like chat. Your
 * own heart counts at once and is taken back if saving it fails.
 */
export function useReactions(streamId: string, active: boolean): Reactions {
  const { session } = useAuth();
  const viewerId = session?.user.id;
  const [state, setState] = useState<State>({ streamId, count: undefined, sent: false });
  const listeners = useRef(new Set<() => void>());
  const lastSent = useRef(0);
  const viewerRef = useRef(viewerId);
  useEffect(() => {
    viewerRef.current = viewerId;
  }, [viewerId]);
  const instance = useId();

  /** Changes this stream's state, starting it if the last one was for another stream. */
  const update = useCallback(
    (change: (s: State) => State) =>
      setState((s) => change(s.streamId === streamId ? s : { streamId, count: undefined, sent: false })),
    [streamId],
  );
  const add = useCallback(
    (by: number) => update((s) => (s.count === undefined ? s : { ...s, count: Math.max(0, s.count + by) })),
    [update],
  );

  useEffect(() => {
    if (!active || !isSupabaseConfigured) return;
    let live = true;
    let waiting = 0;

    const load = () =>
      fetchCount(streamId)
        .then((count) => {
          if (!live) return;
          waiting = 0;
          update((s) => ({ ...s, count }));
        })
        .catch((error) => console.warn('Loading the heart count failed', error));

    const supabase = getSupabase();
    const channel = supabase
      .channel(`reactions-${streamId}-${instance}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'reactions', filter: `stream_id=eq.${streamId}` },
        (payload) => {
          const row = payload.new as { stream_id: string; user_id: string };
          // The viewer's own hearts were counted and shown when they were sent.
          if (!live || row.stream_id !== streamId || row.user_id === viewerRef.current) return;
          waiting += 1;
          listeners.current.forEach((listener) => listener());
        },
      )
      // Read again after a (re)connect: hearts sent while it was down never arrive.
      .subscribe((status: string) => {
        if (live && status === 'SUBSCRIBED') load();
      });
    load();
    const flush = setInterval(() => {
      if (waiting === 0) return;
      add(waiting);
      waiting = 0;
    }, COUNT_FLUSH_MS);

    return () => {
      live = false;
      clearInterval(flush);
      supabase.removeChannel(channel);
    };
  }, [active, streamId, instance, update, add]);

  const react = useCallback(() => {
    if (!active) return false;
    if (!viewerId) {
      askToSignUp({ title: 'Sign up to send hearts', streamId, resume: 'heart' });
      return false;
    }
    const now = Date.now();
    if (now - lastSent.current < REACTION_THROTTLE_MS) return false;
    lastSent.current = now;
    update((s) => ({ ...s, sent: true }));
    add(1);
    if (Platform.OS !== 'web') Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
    (async () => {
      const { error } = await getSupabase().from('reactions').insert({ stream_id: streamId, user_id: viewerId });
      if (error) throw error;
    })().catch((error) => {
      console.warn('Sending a heart failed', error);
      // Not `add()`: the viewer may have swiped on, and that would reset the next stream's count.
      setState((s) =>
        s.streamId === streamId && s.count !== undefined ? { ...s, count: Math.max(0, s.count - 1) } : s,
      );
    });
    return true;
  }, [active, viewerId, streamId, update, add]);

  const onHeart = useCallback((listener: () => void) => {
    const all = listeners.current;
    all.add(listener);
    return () => {
      all.delete(listener);
    };
  }, []);

  const mine = state.streamId === streamId;
  const count = mine ? state.count : undefined;
  const sent = mine && state.sent;
  return useMemo(
    () => ({ count, sent, signedIn: !!viewerId, react, onHeart }),
    [count, sent, viewerId, react, onHeart],
  );
}
