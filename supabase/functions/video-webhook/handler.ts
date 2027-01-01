// `video-webhook` (P3-VID-02, #60): turns the provider's stream start/end events into
// `streams` status changes, so the feed only lists streams that are really live.
//
// IVS reports broadcasts as EventBridge "IVS Stream State Change" events. An EventBridge rule
// sends them to this function through an API destination, whose connection adds a secret header
// (EventBridge can't HMAC-sign requests; a shared secret over HTTPS is what it offers). Anything
// without the right secret is refused. The state rules themselves are in the database function
// `apply_stream_event` (supabase/migrations/20261207000200_apply_stream_event.sql, replaced by
// 20261209000500_unclaimed_broadcasts.sql, 20261230000300_unmatched_broadcast_ends.sql and
// 20261231000100_reconnect_before_end.sql). When it reports an `unclaimed_broadcast` (OBS is
// live on the channel but the streamer has no pending or live stream), this function stops the
// broadcast at IVS so it isn't billed for video nobody can watch (decision 028).
// Dependencies are injected so this runs under `node --test`; `index.ts` wires the real ones.

import { secretsMatch } from '../_shared/secrets.ts';

export { secretsMatch };

export const SECRET_HEADER = 'x-gametime-webhook-secret';

export type StreamEvent = {
  channelId: string;
  event: 'start' | 'end';
  sessionId: string;
  at: string;
};

export type Deps = {
  /** The shared secret the EventBridge connection sends. */
  secret: string;
  /** Calls `apply_stream_event`; returns its outcome, throws on database errors. */
  applyEvent(event: StreamEvent): Promise<string>;
  /** IVS StopStream on the channel; not broadcasting is not an error. */
  stopBroadcast(channelId: string): Promise<void>;
  log(message: string, error?: unknown): void;
};

/** The database outcome that means "nobody tapped Go Live for this broadcast: stop it". */
export const UNCLAIMED = 'unclaimed_broadcast';

/** IVS `detail.event_name` → our event. Others (e.g. "Stream Failure") don't change state. */
const EVENTS: Record<string, StreamEvent['event']> = {
  'Stream Start': 'start',
  'Stream End': 'end',
};

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

type Parsed = { ok: true; event: StreamEvent | null; name: string } | { ok: false };

/** Validates an EventBridge IVS Stream State Change; `event` is null for names we ignore. */
export function parseEvent(body: unknown): Parsed {
  if (typeof body !== 'object' || body === null) return { ok: false };
  const e = body as Record<string, unknown>;
  const detail = e.detail as Record<string, unknown> | undefined;
  const resources = e.resources;
  if (
    e.source !== 'aws.ivs' ||
    e['detail-type'] !== 'IVS Stream State Change' ||
    typeof e.time !== 'string' ||
    Number.isNaN(Date.parse(e.time)) ||
    !Array.isArray(resources) ||
    typeof resources[0] !== 'string' ||
    !resources[0].includes(':channel/') ||
    typeof detail !== 'object' ||
    detail === null ||
    typeof detail.event_name !== 'string' ||
    typeof detail.stream_id !== 'string' ||
    !detail.stream_id
  ) {
    return { ok: false };
  }
  const event = EVENTS[detail.event_name];
  if (!event) return { ok: true, event: null, name: detail.event_name };
  return {
    ok: true,
    name: detail.event_name,
    event: { channelId: resources[0], event, sessionId: detail.stream_id, at: e.time },
  };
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
  const parsed = parseEvent(body);
  if (!parsed.ok) return json(400, { error: 'bad_request' });
  if (!parsed.event) return json(200, { outcome: 'ignored', event_name: parsed.name });

  try {
    const outcome = await deps.applyEvent(parsed.event);
    deps.log(`${parsed.event.event} ${parsed.event.sessionId} on ${parsed.event.channelId}: ${outcome}`);
    if (outcome === UNCLAIMED) {
      // A start nobody tapped Go Live for, or an end that leaves a newer broadcast (OBS reconnected)
      // with no stream. A failed stop is a 500 below, so EventBridge retries; the
      // retry finds the same outcome unless the streamer has tapped Go Live since.
      await deps.stopBroadcast(parsed.event.channelId);
      return json(200, { outcome, stopped: true });
    }
    return json(200, { outcome });
  } catch (error) {
    // A 5xx makes EventBridge retry, and the database function is idempotent.
    deps.log(`video-webhook failed for ${parsed.event.sessionId}`, error);
    return json(500, { error: 'internal_error' });
  }
}
