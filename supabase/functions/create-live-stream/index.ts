// Edge Function entry (Deno). The logic and its tests are in handler.ts; this file only wires
// Supabase and IVS to it. Secrets (Supabase function secrets, never the repo or the app):
//   IVS_AWS_ACCESS_KEY_ID, IVS_AWS_SECRET_ACCESS_KEY  IAM user in `gametime-streaming` limited to
//                                                      the IVS calls in _shared/ivs.ts (P3-OPS-02)
//   IVS_AWS_REGION                                     optional, default us-west-2
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by the platform.

import { createClient } from 'jsr:@supabase/supabase-js@2';
import { createIvsClient } from '../_shared/ivs.ts';
import { handle } from './handler.ts';

function env(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`missing function secret ${name}`);
  return value;
}

const admin = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), {
  auth: { persistSession: false, autoRefreshToken: false },
});

const ivs = createIvsClient({
  region: Deno.env.get('IVS_AWS_REGION') ?? 'us-west-2',
  credentials: {
    accessKeyId: env('IVS_AWS_ACCESS_KEY_ID'),
    secretAccessKey: env('IVS_AWS_SECRET_ACCESS_KEY'),
  },
});

const COLUMNS = 'provider_stream_id, stream_key, ingest_url, playback_url';

Deno.serve((request) =>
  handle(request, {
    async userIdFromAuth(authorization) {
      const token = authorization?.replace(/^Bearer\s+/i, '');
      if (!token) return null;
      const { data, error } = await admin.auth.getUser(token);
      return error || !data.user ? null : data.user.id;
    },
    async canStream(userId) {
      const { data, error } = await admin.rpc('can_stream', { uid: userId });
      if (error) throw error;
      return data === true;
    },
    async getKey(userId) {
      const { data, error } = await admin.from('stream_keys').select(COLUMNS).eq('user_id', userId).maybeSingle();
      if (error) throw error;
      return data;
    },
    async insertKey(userId, row) {
      const { error } = await admin.from('stream_keys').insert({ user_id: userId, ...row });
      if (error?.code === '23505') return 'conflict';
      if (error) throw error;
      return 'inserted';
    },
    async updateStreamKey(userId, streamKey) {
      const { error } = await admin.from('stream_keys').update({ stream_key: streamKey }).eq('user_id', userId);
      if (error) throw error;
    },
    ivs,
    log(message, error) {
      console.error(message, error);
    },
  }),
);
