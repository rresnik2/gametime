import { useEffect, useId, useState } from 'react';

import { useAuth } from '@/features/auth/session';
import { getSupabase, isSupabaseConfigured } from '@/lib/supabase';

/**
 * Whether the signed-in user is live right now, for the Go Live tab's pulsing ring (P3-APP-03).
 * Reads their stream once, then follows their rows in `streams` over Realtime.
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
    let cancelled = false;
    supabase
      .from('streams')
      .select('id')
      .eq('user_id', userId)
      .eq('status', 'live')
      .maybeSingle()
      .then(({ data }) => {
        if (!cancelled) setLive(!!data);
      });
    const channel = supabase
      .channel(`own-live-${userId}-${instance}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'streams', filter: `user_id=eq.${userId}` },
        (payload: { new: unknown }) => {
          const row = payload.new as { user_id?: string; status?: string };
          if (row.user_id !== userId || !row.status) return;
          setLive(row.status === 'live');
        },
      )
      .subscribe();
    return () => {
      cancelled = true;
      supabase.removeChannel(channel);
    };
  }, [userId, instance]);

  return !!userId && live?.userId === userId && live.live;
}
