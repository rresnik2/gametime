// `create-live-stream` (P3-VID-01, decision 006): gives a streamer their persistent ingest.
//
// POST {}                    → the caller's ingest, created with the provider on first use
// POST { "action": "reset" } → rotates the caller's stream key (and cuts off a live broadcast)
//
// Both answer { ingest_url, stream_key, playback_url }. Only signed-in users who are 16+
// (`can_stream`) get one. The provider secret and the service role stay on the server.
// Dependencies are injected so this runs under `node --test`; `index.ts` wires the real ones.

import { ingestUrl, type IvsClient } from '../_shared/ivs.ts';

export const PROVIDER = 'ivs';

export type StreamKeyRow = {
  provider_stream_id: string;
  stream_key: string;
  ingest_url: string | null;
  playback_url: string | null;
};

export type NewStreamKeyRow = StreamKeyRow & { provider: string; playback_id: string | null };

export type Deps = {
  /** The signed-in user's id from the request's Authorization header, or null. */
  userIdFromAuth(authorization: string | null): Promise<string | null>;
  canStream(userId: string): Promise<boolean>;
  getKey(userId: string): Promise<StreamKeyRow | null>;
  /** 'conflict' when the user already has a row (another request created it first). */
  insertKey(userId: string, row: NewStreamKeyRow): Promise<'inserted' | 'conflict'>;
  updateStreamKey(userId: string, streamKey: string): Promise<void>;
  ivs: Pick<IvsClient, 'createChannel' | 'deleteChannel' | 'listStreamKeys' | 'deleteStreamKey' | 'createStreamKey' | 'stopStream'>;
  log(message: string, error?: unknown): void;
};

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type',
  'access-control-allow-methods': 'POST, OPTIONS',
};

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
}

function view(row: StreamKeyRow) {
  return { ingest_url: row.ingest_url, stream_key: row.stream_key, playback_url: row.playback_url };
}

/** IVS channel names allow [A-Za-z0-9-_], up to 128 characters. */
export function channelName(userId: string): string {
  return `gametime-${userId}`;
}

async function readAction(request: Request): Promise<'get' | 'reset' | null> {
  const text = await request.text();
  if (!text.trim()) return 'get';
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof body !== 'object' || body === null) return null;
  const action = (body as { action?: unknown }).action;
  if (action === undefined || action === 'get') return 'get';
  if (action === 'reset') return 'reset';
  return null;
}

async function getOrCreate(deps: Deps, userId: string): Promise<Response> {
  const existing = await deps.getKey(userId);
  if (existing) return json(200, view(existing));

  const { channel, streamKey } = await deps.ivs.createChannel(channelName(userId), {
    app: 'gametime',
    user_id: userId,
  });
  const row: NewStreamKeyRow = {
    provider: PROVIDER,
    provider_stream_id: channel.arn,
    stream_key: streamKey.value,
    ingest_url: ingestUrl(channel.ingestEndpoint),
    playback_url: channel.playbackUrl,
    playback_id: null,
  };

  if ((await deps.insertKey(userId, row)) === 'conflict') {
    // Two first Go Lives at once: keep the row that won and drop the extra channel.
    try {
      await deps.ivs.deleteChannel(channel.arn);
    } catch (error) {
      deps.log(`could not delete duplicate channel ${channel.arn}`, error);
    }
    const winner = await deps.getKey(userId);
    if (!winner) throw new Error('stream key row vanished after a conflict');
    return json(200, view(winner));
  }
  return json(201, view(row));
}

async function reset(deps: Deps, userId: string): Promise<Response> {
  const existing = await deps.getKey(userId);
  if (!existing) return json(404, { error: 'no_stream_key' });

  const channelArn = existing.provider_stream_id;
  // Whoever has the old key may be live on it right now; deleting a key doesn't stop them.
  await deps.ivs.stopStream(channelArn);
  // A channel holds one key, so remove every key before making the new one.
  for (const key of await deps.ivs.listStreamKeys(channelArn)) {
    await deps.ivs.deleteStreamKey(key.arn);
  }
  const fresh = await deps.ivs.createStreamKey(channelArn);
  await deps.updateStreamKey(userId, fresh.value);
  return json(200, view({ ...existing, stream_key: fresh.value }));
}

export async function handle(request: Request, deps: Deps): Promise<Response> {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (request.method !== 'POST') return json(405, { error: 'method_not_allowed' });

  const userId = await deps.userIdFromAuth(request.headers.get('authorization'));
  if (!userId) return json(401, { error: 'not_signed_in' });

  const action = await readAction(request);
  if (!action) return json(400, { error: 'bad_request' });

  if (!(await deps.canStream(userId))) return json(403, { error: 'not_old_enough' });

  try {
    return action === 'reset' ? await reset(deps, userId) : await getOrCreate(deps, userId);
  } catch (error) {
    // Details go to the function log only; the client gets a generic error.
    deps.log(`create-live-stream ${action} failed for ${userId}`, error);
    return json(502, { error: 'provider_error' });
  }
}
