/**
 * The host's Supabase side: the same project as the GameTime app, with the public URL and
 * publishable key (`VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`). RLS and the Realtime
 * policies from P2-DATA-08 decide what the streamer may do; nothing here needs a secret.
 *
 * Loaded with a dynamic import only when those settings exist, so solo play never downloads it.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

import type { ChannelHandle, ChannelStatus, HostBackend, HostStream, HostUser } from './host.ts';

const GAME_SLUG = 'ringward';

/**
 * The sign-in is kept for this tab only (sessionStorage), so a reload mid-stream doesn't sign the
 * host out, but nothing outlives the tab (decision 002: no saves of the game's own). Storage can
 * be blocked (private windows, some OBS browser sources); then it lasts until the page reloads.
 */
function tabStorage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> {
  const memory = new Map<string, string>();
  const session = (): Storage | null => {
    try {
      return window.sessionStorage;
    } catch {
      return null;
    }
  };
  return {
    getItem: (k) => {
      try {
        return session()?.getItem(k) ?? memory.get(k) ?? null;
      } catch {
        return memory.get(k) ?? null;
      }
    },
    setItem: (k, v) => {
      memory.set(k, v);
      try {
        session()?.setItem(k, v);
      } catch {
        // Memory only.
      }
    },
    removeItem: (k) => {
      memory.delete(k);
      try {
        session()?.removeItem(k);
      } catch {
        // Memory only.
      }
    },
  };
}

function toUser(user: { id: string; email?: string | null }): HostUser {
  return { id: user.id, email: user.email ?? null };
}

/** Supabase auth errors, in words a streamer can act on. */
function signInMessage(status: number | undefined, text: string): string {
  if (/invalid login credentials/i.test(text)) return 'Wrong email or password.';
  if (/email not confirmed/i.test(text)) return 'Confirm your email first (check your inbox), then sign in.';
  if (status === 429) return 'Too many tries. Wait a minute and try again.';
  if (/fetch|network/i.test(text)) return "Can't reach GameTime. Check your connection.";
  return text || 'Sign-in failed.';
}

/** Errors that mean the session is gone for good (sign in again), not a network failure. */
function isAuthEnded(error: { status?: number; name?: string }): boolean {
  return error.name === 'AuthSessionMissingError' || (error.status !== undefined && error.status >= 400 && error.status < 500);
}

/** `client` is shared with online duo (duo-supabase.ts), so both use the same sign-in. */
export function createSupabaseBackend(url: string, key: string): HostBackend & { client: SupabaseClient } {
  const client: SupabaseClient = createClient(url, key, {
    auth: {
      storage: tabStorage(),
      storageKey: 'ringward.host-auth',
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
    },
  });
  let gameId: string | null = null;

  async function ringwardGameId(): Promise<string> {
    if (gameId) return gameId;
    const { data, error } = await client.from('games').select('id').eq('slug', GAME_SLUG).maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) throw new Error('Ringward is missing from the games list');
    gameId = data.id as string;
    return gameId;
  }

  return {
    client,

    async currentUser() {
      // getSession refreshes an expired token first. A revoked or expired refresh token clears
      // the session (null, and SIGNED_OUT fires); a network failure is an error, not a sign-out.
      const { data, error } = await client.auth.getSession();
      if (data.session) return toUser(data.session.user);
      if (error && !isAuthEnded(error)) throw new Error(error.message || "Can't reach GameTime");
      return null;
    },

    onSignedOut(onSignedOut) {
      const { data } = client.auth.onAuthStateChange((event) => {
        // SIGNED_OUT covers a revoked or expired refresh token and a sign-out in another tab
        // sharing this storage. Defer: Supabase holds a lock while it calls listeners.
        if (event === 'SIGNED_OUT') setTimeout(onSignedOut, 0);
      });
      return () => data.subscription.unsubscribe();
    },

    async signIn(email, password) {
      const { data, error } = await client.auth.signInWithPassword({ email, password });
      if (error || !data.user) throw new Error(signInMessage(error?.status, error?.message ?? ''));
      return toUser(data.user);
    },

    async signOut() {
      // Local scope: signs out this tab only, not the streamer's app sessions elsewhere.
      await client.auth.signOut({ scope: 'local' });
    },

    async findStream(userId) {
      const game = await ringwardGameId();
      // A live stream wins, however many newer drafts there are; else the newest pending one
      // (created in the app, OBS not sending yet) lets the host connect before going live, which
      // the channel policies allow for the owner.
      const newest = async (status: HostStream['status']): Promise<HostStream | null> => {
        const { data, error } = await client
          .from('streams')
          .select('id, title, status')
          .eq('user_id', userId)
          .eq('game_id', game)
          .eq('status', status)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (error) throw new Error(error.message);
        return (data as HostStream | null) ?? null;
      };
      return (await newest('live')) ?? (await newest('pending'));
    },

    async ensureSession(streamId, userId) {
      // ON CONFLICT DO NOTHING: reuses the row if this stream already has one.
      const { error } = await client
        .from('game_sessions')
        .upsert({ stream_id: streamId, host_id: userId }, { onConflict: 'stream_id', ignoreDuplicates: true });
      if (error) throw new Error(error.message);
      const row = await client.from('game_sessions').select('raids_enabled').eq('stream_id', streamId).single();
      if (row.error) throw new Error(row.error.message);
      return { raidsEnabled: row.data.raids_enabled !== false };
    },

    async setRaidsEnabled(streamId, enabled) {
      const { error } = await client.from('game_sessions').update({ raids_enabled: enabled }).eq('stream_id', streamId);
      if (error) throw new Error(error.message);
    },

    joinChannel(streamId, onStatus, onMessage): ChannelHandle {
      const channel = client.channel(`ringward:${streamId}`, { config: { private: true } });
      let left = false;
      // Viewer launches from the `ringward-launch` Edge Function (P3-DATA-07).
      channel.on('broadcast', { event: 'launch' }, (msg) => {
        if (!left) onMessage('launch', msg.payload);
      });
      void (async () => {
        // Private channels check the user's JWT against the Realtime policies.
        const { data } = await client.auth.getSession();
        await client.realtime.setAuth(data.session?.access_token ?? null);
        if (left) return;
        channel.subscribe((status, err) => {
          if (left) return;
          const map: Record<string, ChannelStatus | undefined> = {
            SUBSCRIBED: 'joined',
            CHANNEL_ERROR: 'error',
            TIMED_OUT: 'error',
            CLOSED: 'closed',
          };
          const s = map[status];
          if (s) onStatus(s, err?.message || (status === 'TIMED_OUT' ? 'Timed out joining the channel' : undefined));
        });
      })().catch((err: unknown) => {
        if (!left) onStatus('error', err instanceof Error ? err.message : 'Channel error');
      });
      return {
        leave() {
          left = true;
          void client.removeChannel(channel);
        },
        send(event, payload) {
          if (left) return;
          void channel.send({ type: 'broadcast', event, payload });
        },
      };
    },
  };
}
