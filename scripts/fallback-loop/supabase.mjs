// The fallback loop's calls to the public Supabase APIs (REST and Auth), with `fetch` injected so
// the tests run without a network. Only the publishable key and, optionally, the house account's
// own session are used: never the service role.

export function createSupabase({ url, publishableKey, fetch: doFetch = fetch }) {
  const base = url.replace(/\/$/, '');
  const headers = (token) => ({
    apikey: publishableKey,
    authorization: `Bearer ${token ?? publishableKey}`,
    'content-type': 'application/json',
  });

  async function call(path, { method = 'GET', token, body, prefer } = {}) {
    const response = await doFetch(`${base}${path}`, {
      method,
      headers: { ...headers(token), ...(prefer ? { prefer } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    if (!response.ok) {
      let message = text;
      try {
        const parsed = JSON.parse(text);
        message = parsed.message ?? parsed.msg ?? parsed.error_description ?? text;
      } catch {
        // not JSON
      }
      throw new Error(`${method} ${path.split('?')[0]} failed (${response.status}): ${message}`);
    }
    return text ? JSON.parse(text) : null;
  }

  return {
    /** The signed-in account's own stream key, or null (RLS: streamers read only their own). */
    async ownStreamKey(session) {
      const rows = await call(`/rest/v1/stream_keys?select=stream_key&user_id=eq.${encodeURIComponent(session.userId)}`, {
        token: session.accessToken,
      });
      return rows?.[0]?.stream_key ?? null;
    },
    /** Live streams, as the feed sees them (`get_live_feed`, 50 rows at most). */
    liveFeed() {
      return call('/rest/v1/rpc/get_live_feed', { method: 'POST', body: { page_size: 50 } });
    },

    /** The house account's pending or live stream row, or null. Streams are publicly readable. */
    async activeStream(userId) {
      const rows = await call(
        `/rest/v1/streams?select=id,title,status&user_id=eq.${encodeURIComponent(userId)}&status=in.(pending,live)`,
      );
      return rows[0] ?? null;
    },

    /** Signs in the house account (email and password from the environment). */
    async signIn(email, password) {
      const out = await call('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password } });
      return session(out);
    },

    async refresh(current) {
      const out = await call('/auth/v1/token?grant_type=refresh_token', {
        method: 'POST',
        body: { refresh_token: current.refreshToken },
      });
      return session(out);
    },

    /** Creates a pending stream row with this title, as the app's Go Live does. */
    async createStream(token, row) {
      const rows = await call('/rest/v1/streams?select=id,title,status', {
        method: 'POST',
        token,
        body: row,
        prefer: 'return=representation',
      });
      return rows[0];
    },

    async renameStream(token, id, title) {
      await call(`/rest/v1/streams?id=eq.${encodeURIComponent(id)}`, { method: 'PATCH', token, body: { title } });
    },
  };
}

function session(out) {
  return {
    accessToken: out.access_token,
    refreshToken: out.refresh_token,
    expiresAt: Date.now() + (out.expires_in ?? 3600) * 1000,
    userId: out.user?.id,
  };
}

/**
 * Makes sure the house account has a pending or live stream row titled as a replay loop before
 * the broadcast starts, so the video webhook has a row to move to `live` (a broadcast with no
 * pending row stays off the feed, see PR #164).
 * - With a session (house email and password set): creates the row, or renames an existing one.
 * - Without: only checks; a person taps Go Live in the app as the house account first.
 * Returns the row, or null with a reason when there is none to use.
 */
export async function ensureStreamRow({ supabase, userId, session, title, gameId, orientation }) {
  const existing = await supabase.activeStream(userId);
  if (existing) {
    if (existing.title === title) return { row: existing };
    if (session) {
      await supabase.renameStream(session.accessToken, existing.id, title);
      return { row: { ...existing, title } };
    }
    if (/replay loop/i.test(existing.title)) return { row: existing };
    return { row: null, reason: `the house account's ${existing.status} stream is titled ${JSON.stringify(existing.title)}, which doesn't say "replay loop"` };
  }
  if (!session) {
    return { row: null, reason: 'no pending stream: sign in to the app as the house account and tap Go Live with a "replay loop" title' };
  }
  const row = await supabase.createStream(session.accessToken, { user_id: userId, title, game_id: gameId, orientation });
  return { row };
}
