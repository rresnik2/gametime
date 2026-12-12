// `stop-streams` (P3-DATA-01, #53, decision 028): cuts off IVS broadcasts that the database has
// already ended at the duration cap. IVS keeps ingesting (and billing) whatever OBS sends, so
// ending the row isn't enough.
//
// Called only by the pg_cron job `stream-housekeeping` through pg_net
// (`private.run_stream_housekeeping()`), never by the app: it takes no Supabase JWT
// (`verify_jwt = false` in supabase/config.toml) and checks a shared secret header instead.
//
// POST { "channel_arns": ["arn:aws:ivs:…:channel/…", …] } → { stopped, failed }
// Stopping a channel that isn't broadcasting is not an error, so repeats are harmless.
// Dependencies are injected so this runs under `node --test`; `index.ts` wires the real ones.

import { secretsMatch } from '../_shared/secrets.ts';
import type { IvsClient } from '../_shared/ivs.ts';

export const SECRET_HEADER = 'x-gametime-housekeeping-secret';

/** More than this in one request is refused (IVS allows 5 StopStream calls a second). */
export const MAX_CHANNELS = 20;

export type Deps = {
  /** The shared secret the database sends (Vault `stream_housekeeping_secret`). */
  secret: string;
  ivs: Pick<IvsClient, 'stopStream'>;
  log(message: string, error?: unknown): void;
};

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

const CHANNEL_ARN = /^arn:aws:ivs:[a-z0-9-]+:\d{12}:channel\/[A-Za-z0-9]+$/;

/** The channel ARNs to stop, de-duplicated, or null if the body isn't a valid request. */
export function parseChannels(body: unknown): string[] | null {
  if (typeof body !== 'object' || body === null) return null;
  const arns = (body as { channel_arns?: unknown }).channel_arns;
  if (!Array.isArray(arns) || arns.length > MAX_CHANNELS) return null;
  if (!arns.every((arn) => typeof arn === 'string' && CHANNEL_ARN.test(arn))) return null;
  return [...new Set(arns as string[])];
}

export async function handle(request: Request, deps: Deps): Promise<Response> {
  if (request.method !== 'POST') return json(405, { error: 'method_not_allowed' });
  if (!(await secretsMatch(request.headers.get(SECRET_HEADER), deps.secret))) {
    return json(401, { error: 'unauthorized' });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json(400, { error: 'bad_request' });
  }
  const arns = parseChannels(body);
  if (!arns) return json(400, { error: 'bad_request' });

  const stopped: string[] = [];
  const failed: string[] = [];
  // One at a time: well under IVS's 5 calls a second for the few channels a run sends.
  for (const arn of arns) {
    try {
      await deps.ivs.stopStream(arn);
      stopped.push(arn);
    } catch (error) {
      failed.push(arn);
      deps.log(`stop-streams could not stop ${arn}`, error);
    }
  }
  if (stopped.length) deps.log(`stop-streams stopped ${stopped.join(', ')}`);
  // The job asks again every minute while the stream is inside its stop window, so a failure
  // here is retried by the next run.
  return json(failed.length ? 502 : 200, { stopped, failed });
}
