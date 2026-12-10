// Sends one message on a private Realtime broadcast channel through Realtime's HTTP endpoint
// (`POST /realtime/v1/api/broadcast`). With the service role key it bypasses the channel's
// Realtime Authorization policies, which is how the viewer functions send on channels only the
// streamer may send on. Web APIs only, so it runs under Deno and Node.

export type BroadcastMessage = {
  /** The channel's topic as the clients name it, e.g. `ringward:<stream_id>`. */
  topic: string;
  event: string;
  payload: Record<string, unknown>;
};

export type Broadcast = (message: BroadcastMessage) => Promise<void>;

export class BroadcastError extends Error {
  readonly status: number;

  // No parameter properties: Node's type stripping (the tests) only takes erasable TypeScript.
  constructor(status: number, body: string) {
    super(`Realtime broadcast failed: ${status} ${body.slice(0, 200)}`);
    this.name = 'BroadcastError';
    this.status = status;
  }
}

export function createBroadcast(options: {
  supabaseUrl: string;
  serviceRoleKey: string;
  fetch?: typeof fetch;
}): Broadcast {
  const doFetch = options.fetch ?? fetch;
  const url = `${options.supabaseUrl.replace(/\/+$/, '')}/realtime/v1/api/broadcast`;
  return async ({ topic, event, payload }) => {
    const response = await doFetch(url, {
      method: 'POST',
      headers: {
        apikey: options.serviceRoleKey,
        authorization: `Bearer ${options.serviceRoleKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ messages: [{ topic, event, payload, private: true }] }),
    });
    if (!response.ok) throw new BroadcastError(response.status, await response.text());
    // Drain the body so the connection is released.
    await response.body?.cancel();
  };
}
