// Edge Function entry (Deno). The logic and its tests are in handler.ts; this file only wires
// Supabase to it. Called by EventBridge, not the app, so it takes no Supabase JWT
// (`verify_jwt = false` in supabase/config.toml) and checks its own secret instead:
//   VIDEO_WEBHOOK_SECRET  the value the EventBridge connection sends in x-gametime-webhook-secret
//                         (Supabase function secret; the same value in the AWS connection)
//   IVS_AWS_ACCESS_KEY_ID, IVS_AWS_SECRET_ACCESS_KEY, IVS_AWS_REGION (optional, default
//   us-west-2)            to stop unclaimed broadcasts (decision 028), as for create-live-stream (#71)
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
const secret = env('VIDEO_WEBHOOK_SECRET');
const ivs = createIvsClient({
  region: Deno.env.get('IVS_AWS_REGION') ?? 'us-west-2',
  credentials: {
    accessKeyId: env('IVS_AWS_ACCESS_KEY_ID'),
    secretAccessKey: env('IVS_AWS_SECRET_ACCESS_KEY'),
  },
});

Deno.serve((request) =>
  handle(request, {
    secret,
    async applyEvent(event) {
      const { data, error } = await admin.rpc('apply_stream_event', {
        channel_id: event.channelId,
        event: event.event,
        session_id: event.sessionId,
        event_at: event.at,
      });
      if (error) throw error;
      return String(data);
    },
    async stopBroadcast(channelId) {
      await ivs.stopStream(channelId);
    },
    log(message, error) {
      if (error) console.error(message, error);
      else console.log(message);
    },
  }),
);
