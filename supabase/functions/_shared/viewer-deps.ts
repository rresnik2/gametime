// Deno only: the real dependencies of `handleViewerAction` (viewer-action.ts), on the service
// role. Not loaded by the Node tests, which inject their own.

import { createClient } from 'jsr:@supabase/supabase-js@2';
import { createBroadcast } from './realtime.ts';
import type { ViewerDeps } from './viewer-action.ts';

function env(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`missing function secret ${name}`);
  return value;
}

export function createViewerDeps(): ViewerDeps {
  const url = env('SUPABASE_URL');
  const serviceRoleKey = env('SUPABASE_SERVICE_ROLE_KEY');
  const admin = createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  return {
    async viewerFromAuth(authorization) {
      const token = authorization?.replace(/^Bearer\s+/i, '');
      if (!token) return null;
      const { data, error } = await admin.auth.getUser(token);
      if (error || !data.user) return null;
      return { id: data.user.id, isAnonymous: data.user.is_anonymous === true };
    },
    async getStream(streamId) {
      const { data, error } = await admin.from('streams').select('user_id, status').eq('id', streamId).maybeSingle();
      if (error) throw error;
      return data;
    },
    async getSession(streamId) {
      const { data, error } = await admin
        .from('game_sessions')
        .select('raids_enabled, omens_enabled, chaos_enabled')
        .eq('stream_id', streamId)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
    async isBlockedBy(blocker, blocked) {
      // The same question as private.is_blocked_by(), which the Data API doesn't serve; the
      // service role reads `blocks` directly.
      const { count, error } = await admin
        .from('blocks')
        .select('blocker_id', { count: 'exact', head: true })
        .eq('blocker_id', blocker)
        .eq('blocked_id', blocked);
      if (error) throw error;
      return (count ?? 0) > 0;
    },
    async getUsername(userId) {
      const { data, error } = await admin.from('profiles').select('username').eq('id', userId).maybeSingle();
      if (error) throw error;
      return data?.username ?? null;
    },
    async claimCooldown(viewerId, cooldown, seconds) {
      const { data, error } = await admin.rpc('claim_viewer_cooldown', { viewer: viewerId, cooldown, seconds });
      if (error) throw error;
      return Number(data);
    },
    broadcast: createBroadcast({ supabaseUrl: url, serviceRoleKey }),
    newRequestId: () => crypto.randomUUID(),
    log(message, error) {
      console.error(message, error);
    },
  };
}
