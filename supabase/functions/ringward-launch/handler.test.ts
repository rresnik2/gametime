import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handle } from './handler.ts';
import { assertRefused as refused, call as callWith, post, setup, STREAM, STREAMER, VIEWER, type World } from '../_shared/test-deps.ts';

const call = (world: Partial<World>, request: Request) => callWith(handle, world, request);
const assertRefused = (world: Partial<World>, request: Request, status: number, result: string) =>
  refused(handle, world, request, status, result);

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
