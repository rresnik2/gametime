// The checks every viewer-to-host Edge Function makes before it sends anything to a game's host
// (`ringward-launch` P3-DATA-07; `biosphere-omen` P3-DATA-09). A broadcast payload is whatever
// the client sends, so viewers never send to the host themselves: the function checks who they
// are, then sends for them with the service role, naming them by their real username.
//
// In order, each failure answering { result: <reason> } and nothing sent:
//   signed-out (401)     no valid session in the Authorization header
//   anonymous (403)      an anonymous sign-in (D4): they can watch but not act
//   bad-request (400)    not JSON, or no valid `stream_id`; the game's own field checks follow
//   not-live (409)       the stream doesn't exist or isn't live
//   <game's own> (409)   e.g. raids off; a stream without a game session counts as off
//   blocked (403)        the streamer has blocked this viewer
//   no-profile (403)     the account has no username yet
//   cooldown (429)       too soon after this viewer's last one; `retry_in` says how long
// Success is { result: 'sent', request_id } (200). The host may still refuse it (full queue, no
// round on) and says so on the channel.
//
// Dependencies are injected so this runs under `node --test`; each function's `index.ts` wires
// the real ones (`createViewerDeps` in `viewer-deps.ts`).

export type Viewer = { id: string; isAnonymous: boolean };

export type StreamRow = { user_id: string; status: string };

/** The host's switches in `game_sessions` (Ringward: raids; The Biosphere Realm: omens, chaos). */
export type SessionRow = { raids_enabled: boolean; omens_enabled: boolean; chaos_enabled: boolean };

export type ViewerDeps = {
  /** The caller from the request's Authorization header, or null when it has no valid session. */
  viewerFromAuth(authorization: string | null): Promise<Viewer | null>;
  getStream(streamId: string): Promise<StreamRow | null>;
  getSession(streamId: string): Promise<SessionRow | null>;
  /** Has `blocker` blocked `blocked`? (`blocks`, read with the service role.) */
  isBlockedBy(blocker: string, blocked: string): Promise<boolean>;
  getUsername(userId: string): Promise<string | null>;
  /** `claim_viewer_cooldown`: 0 when claimed, else the seconds left. */
  claimCooldown(viewerId: string, cooldown: string, seconds: number): Promise<number>;
  broadcast(message: { topic: string; event: string; payload: Record<string, unknown> }): Promise<void>;
  newRequestId(): string;
  log(message: string, error?: unknown): void;
};

/** A request the function turns down: the HTTP status and the reason it answers with. */
export class Refusal {
  readonly status: number;
  readonly result: string;

  constructor(status: number, result: string) {
    this.status = status;
    this.result = result;
  }
}

/** What a function adds to the shared checks: its own fields, switches, channel and message. */
export type ViewerAction<Input> = {
  /** Function name, for logs. */
  name: string;
  /** Validates the game's fields of the body (everything but `stream_id`). */
  parse(body: Record<string, unknown>): Input | Refusal;
  /** The host's switches for this action, or null when they allow it. */
  allowed(session: SessionRow | null, input: Input): Refusal | null;
  cooldown: { key: string; seconds: number };
  /** Channel prefix: the topic is `<prefix>:<stream_id>`. */
  channel: string;
  event: string;
  payload(input: Input, sender: { requestId: string; viewerId: string; username: string }): Record<string, unknown>;
};

export const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type',
  'access-control-allow-methods': 'POST, OPTIONS',
};

export function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function readBody(request: Request): Promise<Record<string, unknown> | null> {
  let body: unknown;
  try {
    body = JSON.parse(await request.text());
  } catch {
    return null;
  }
  return typeof body === 'object' && body !== null && !Array.isArray(body) ? body as Record<string, unknown> : null;
}

export async function handleViewerAction<Input>(
  request: Request,
  deps: ViewerDeps,
  action: ViewerAction<Input>,
): Promise<Response> {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (request.method !== 'POST') return json(405, { result: 'method-not-allowed' });

  try {
    const viewer = await deps.viewerFromAuth(request.headers.get('authorization'));
    if (!viewer) return json(401, { result: 'signed-out' });
    if (viewer.isAnonymous) return json(403, { result: 'anonymous' });

    const body = await readBody(request);
    const streamId = body?.stream_id;
    if (!body || typeof streamId !== 'string' || !UUID.test(streamId)) return json(400, { result: 'bad-request' });
    const input = action.parse(body);
    if (input instanceof Refusal) return json(input.status, { result: input.result });

    const stream = await deps.getStream(streamId);
    if (!stream || stream.status !== 'live') return json(409, { result: 'not-live' });

    const off = action.allowed(await deps.getSession(streamId), input);
    if (off) return json(off.status, { result: off.result });

    if (await deps.isBlockedBy(stream.user_id, viewer.id)) return json(403, { result: 'blocked' });

    // The name the host shows comes from the profile; any name in the request is ignored.
    const username = await deps.getUsername(viewer.id);
    if (!username) return json(403, { result: 'no-profile' });

    // Last, so a refused request doesn't use up the viewer's turn.
    const wait = await deps.claimCooldown(viewer.id, action.cooldown.key, action.cooldown.seconds);
    if (wait > 0) return json(429, { result: 'cooldown', retry_in: Math.ceil(wait * 10) / 10 });

    const requestId = deps.newRequestId();
    await deps.broadcast({
      topic: `${action.channel}:${streamId}`,
      event: action.event,
      payload: action.payload(input, { requestId, viewerId: viewer.id, username }),
    });
    return json(200, { result: 'sent', request_id: requestId });
  } catch (error) {
    // Details go to the function log only.
    deps.log(`${action.name} failed`, error);
    return json(500, { result: 'error' });
  }
}
