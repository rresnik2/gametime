// Edge Function entry (Deno). The logic and its tests are in handler.ts; this file only wires IVS
// to it. Called by the database's pg_cron job through pg_net, not the app, so it takes no
// Supabase JWT (`verify_jwt = false` in supabase/config.toml) and checks its own secret instead.
// Secrets (Supabase function secrets, never the repo or the app):
//   STREAM_HOUSEKEEPING_SECRET  the value the job sends in x-gametime-housekeeping-secret (the
//                               same value as the Vault secret `stream_housekeeping_secret`)
//   IVS_AWS_ACCESS_KEY_ID, IVS_AWS_SECRET_ACCESS_KEY, IVS_AWS_REGION (optional, default
//   us-west-2)                  as for create-live-stream (#71)

import { createIvsClient } from '../_shared/ivs.ts';
import { handle } from './handler.ts';

function env(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`missing function secret ${name}`);
  return value;
}

const secret = env('STREAM_HOUSEKEEPING_SECRET');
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
    ivs,
    log(message, error) {
      if (error) console.error(message, error);
      else console.log(message);
    },
  }),
);
