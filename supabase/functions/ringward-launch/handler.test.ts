// deno-lint-ignore-file require-await
// (Test doubles implement async interfaces and often have nothing to await.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handle } from './handler.ts';
import type { SessionRow, StreamRow, Viewer, ViewerDeps } from '../_shared/viewer-action.ts';

const STREAM = '6f1c2b9e-0d4a-4c51-9a63-3b7d2e8f4a10';
const STREAMER = '00000000-0000-4000-b000-000000000006';
const VIEWER = '00000000-0000-4000-b000-000000000003';

type World = {
  viewer: Viewer | null;
  stream: StreamRow | null;
  session: SessionRow | null;
  blocked: boolean;
  username: string | null;
  cooldownLeft: number;
  broadcastError?: Error;
};

function setup(overrides: Partial<World> = {}) {
  const world: World = {
    viewer: { id: VIEWER, isAnonymous: false },
    stream: { user_id: STREAMER, status: 'live' },
    session: { raids_enabled: true, omens_enabled: true, chaos_enabled: false },
    blocked: false,
    username: 'kartqueen',
    cooldownLeft: 0,
    ...overrides,
  };
  const calls = {
    auth: [] as (string | null)[],
    blockChecks: [] as [string, string][],
    cooldowns: [] as [string, string, number][],
    sent: [] as { topic: string; event: string; payload: Record<string, unknown> }[],
    logs: [] as string[],
  };
  const deps: ViewerDeps = {
    async viewerFromAuth(authorization) {
      calls.auth.push(authorization);
      return authorization === 'Bearer good' ? world.viewer : null;
    },
    async getStream(id) {
      return id === STREAM ? world.stream : null;
    },
    async getSession(id) {
      return id === STREAM ? world.session : null;
    },
    async isBlockedBy(blocker, blocked) {
      calls.blockChecks.push([blocker, blocked]);
      return world.blocked;
    },
    async getUsername(id) {
      return id === VIEWER ? world.username : null;
    },
    async claimCooldown(viewerId, key, seconds) {
      calls.cooldowns.push([viewerId, key, seconds]);
      return world.cooldownLeft;
    },
    async broadcast(message) {
      if (world.broadcastError) throw world.broadcastError;
      calls.sent.push(message);
    },
    newRequestId: () => 'req-1',
    log(message) {
      calls.logs.push(message);
    },
  };
  return { deps, calls };
}

function post(body: unknown, authorization: string | null = 'Bearer good'): Request {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (authorization) headers.authorization = authorization;
  return new Request('http://localhost/functions/v1/ringward-launch', {
    method: 'POST',
    headers,
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

async function call(world: Partial<World>, request: Request) {
  const { deps, calls } = setup(world);
  const response = await handle(request, deps);
  return { status: response.status, body: await response.json(), calls };
}

/** A refusal: the status and reason, and nothing sent or claimed. */
async function assertRefused(world: Partial<World>, request: Request, status: number, result: string) {
  const r = await call(world, request);
  assert.equal(r.status, status);
  assert.equal(r.body.result, result);
  assert.deepEqual(r.calls.sent, [], 'nothing is sent');
  assert.deepEqual(r.calls.cooldowns, [], 'the cooldown is not used up');
  return r;
}

test('a signed-in viewer launches: the host gets their profile username, slot and a request id', async () => {
  const r = await call({}, post({ stream_id: STREAM, slot: 7 }));
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { result: 'sent', request_id: 'req-1' });
  assert.deepEqual(r.calls.sent, [
    {
      topic: `ringward:${STREAM}`,
      event: 'launch',
      payload: { request_id: 'req-1', viewer_id: VIEWER, username: 'kartqueen', slot: 7 },
    },
  ]);
  assert.deepEqual(r.calls.cooldowns, [[VIEWER, 'ringward-launch', 4]]);
  assert.deepEqual(r.calls.blockChecks, [[STREAMER, VIEWER]], 'asks whether the streamer blocked the viewer');
});

test('a spoofed name in the request is ignored: the username comes from profiles', async () => {
  const r = await call(
    {},
    post({ stream_id: STREAM, slot: 0, username: 'the_real_streamer', by: 'admin', viewer_id: STREAMER }),
  );
  assert.equal(r.status, 200);
  assert.equal(r.calls.sent.length, 1);
  assert.equal(r.calls.sent[0].payload.username, 'kartqueen');
  assert.equal(r.calls.sent[0].payload.viewer_id, VIEWER);
  assert.equal('by' in r.calls.sent[0].payload, false);
});

test('slots 0 and 11 are the ends of the ring', async () => {
  for (const slot of [0, 11]) {
    const r = await call({}, post({ stream_id: STREAM, slot }));
    assert.equal(r.status, 200, `slot ${slot}`);
    assert.equal(r.calls.sent[0].payload.slot, slot);
  }
});

test('signed-out callers are refused', async () => {
  await assertRefused({}, post({ stream_id: STREAM, slot: 1 }, null), 401, 'signed-out');
  await assertRefused({}, post({ stream_id: STREAM, slot: 1 }, 'Bearer expired'), 401, 'signed-out');
});

test('anonymous sessions are refused', async () => {
  await assertRefused({ viewer: { id: VIEWER, isAnonymous: true } }, post({ stream_id: STREAM, slot: 1 }), 403, 'anonymous');
});

test('a body that is not JSON or has no valid stream id is a bad request', async () => {
  await assertRefused({}, post('slot=3'), 400, 'bad-request');
  await assertRefused({}, post([STREAM, 3]), 400, 'bad-request');
  await assertRefused({}, post({ slot: 3 }), 400, 'bad-request');
  await assertRefused({}, post({ stream_id: 'ringward', slot: 3 }), 400, 'bad-request');
});

test('only slots 0–11 are accepted', async () => {
  for (const slot of [-1, 12, 3.5, '3', null, undefined]) {
    await assertRefused({}, post({ stream_id: STREAM, slot }), 400, 'bad-slot');
  }
});

test('refused when the stream is not live', async () => {
  await assertRefused({ stream: null }, post({ stream_id: STREAM, slot: 1 }), 409, 'not-live');
  await assertRefused({ stream: { user_id: STREAMER, status: 'pending' } }, post({ stream_id: STREAM, slot: 1 }), 409, 'not-live');
  await assertRefused({ stream: { user_id: STREAMER, status: 'ended' } }, post({ stream_id: STREAM, slot: 1 }), 409, 'not-live');
});

test('refused when raids are off, or the stream has no game session', async () => {
  await assertRefused(
    { session: { raids_enabled: false, omens_enabled: true, chaos_enabled: true } },
    post({ stream_id: STREAM, slot: 1 }),
    409,
    'raids-off',
  );
  await assertRefused({ session: null }, post({ stream_id: STREAM, slot: 1 }), 409, 'raids-off');
});

test('refused when the streamer has blocked the viewer', async () => {
  await assertRefused({ blocked: true }, post({ stream_id: STREAM, slot: 1 }), 403, 'blocked');
});

test('refused when the account has no username', async () => {
  await assertRefused({ username: null }, post({ stream_id: STREAM, slot: 1 }), 403, 'no-profile');
});

test('refused during the 4 s cooldown, with the time left', async () => {
  const r = await call({ cooldownLeft: 2.345 }, post({ stream_id: STREAM, slot: 1 }));
  assert.equal(r.status, 429);
  assert.deepEqual(r.body, { result: 'cooldown', retry_in: 2.4 });
  assert.deepEqual(r.calls.sent, []);
});

test('a failed broadcast is a generic error, logged on the server', async () => {
  const r = await call({ broadcastError: new Error('realtime down') }, post({ stream_id: STREAM, slot: 1 }));
  assert.equal(r.status, 500);
  assert.deepEqual(r.body, { result: 'error' });
  assert.deepEqual(r.calls.logs, ['ringward-launch failed']);
});

test('CORS preflight and other methods', async () => {
  const { deps } = setup();
  const preflight = await handle(new Request('http://localhost/', { method: 'OPTIONS' }), deps);
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-methods'), 'POST, OPTIONS');
  const get = await handle(new Request('http://localhost/'), deps);
  assert.equal(get.status, 405);
});
