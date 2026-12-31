import { useEffect, useId, useState } from 'react';
import { AppState, Platform } from 'react-native';

import { useAuth } from '@/features/auth/session';
import { getSupabase, isSupabaseConfigured } from '@/lib/supabase';

/**
 * Whether the signed-in user is live right now, for the Go Live tab's pulsing ring (P3-APP-03).
 * Follows their rows in `streams` over Realtime, and reads the stream again each time the channel
 * (re)subscribes and when the app or browser tab comes back: a change missed in between (OBS stopped
 * while the phone was locked) would otherwise leave the ring wrong.
 */
export function useOwnLive(): boolean {
  const { session } = useAuth();
  const userId = session?.user.id;
  // Keyed by user, so a sign-out or a different account never shows the last one's state.
  const [live, setLiveFor] = useState<{ userId: string; live: boolean } | null>(null);
  const instance = useId();

  useEffect(() => {
    if (!userId || !isSupabaseConfigured) return;
    const setLive = (value: boolean) => setLiveFor({ userId, live: value });
    const supabase = getSupabase();
    // Counts reads and Realtime changes, so a read that was overtaken by either is dropped.
    let latest = 0;
    const refetch = () => {
      const request = ++latest;
      supabase
        .from('streams')
        .select('id')
        .eq('user_id', userId)
        .eq('status', 'live')
        .maybeSingle()
        .then(({ data, error }) => {
          if (request === latest && !error) setLive(!!data);
        });
    };
    refetch();
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') refetch();
    });
    const onVisible = () => {
      if (document.visibilityState === 'visible') refetch();
    };
    const web = Platform.OS === 'web' && typeof document !== 'undefined';
    if (web) document.addEventListener('visibilitychange', onVisible);
    const channel = supabase
      .channel(`own-live-${userId}-${instance}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'streams', filter: `user_id=eq.${userId}` },
        (payload: { new: unknown }) => {
          const row = payload.new as { user_id?: string; status?: string };
          if (row.user_id !== userId || !row.status) return;
          latest += 1;
          setLive(row.status === 'live');
        },
      )
      .subscribe((status: string) => {
        if (status === 'SUBSCRIBED') refetch();
      });
    return () => {
      latest += 1;
      appState.remove();
      if (web) document.removeEventListener('visibilitychange', onVisible);
      supabase.removeChannel(channel);
    };
  }, [userId, instance]);

  return !!userId && live?.userId === userId && live.live;
}
