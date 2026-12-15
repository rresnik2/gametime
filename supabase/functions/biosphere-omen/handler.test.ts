import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handle, OMEN_KINDS } from './handler.ts';
import { assertRefused as refused, call as callWith, post, STREAM, STREAMER, VIEWER, type World } from '../_shared/test-deps.ts';

const call = (world: Partial<World>, request: Request) => callWith(handle, world, request);
const assertRefused = (world: Partial<World>, request: Request, status: number, result: string) =>
  refused(handle, world, request, status, result);

const KINGDOM = 'Dwarven Kingdom of Khazrum';
const CHAOS_ON = { raids_enabled: true, omens_enabled: true, chaos_enabled: true };
const omen = (fields: Record<string, unknown> = {}) => post({ stream_id: STREAM, kind: 'rain', kingdom: KINGDOM, ...fields });

test('a signed-in viewer sends an omen: the host gets kind, kingdom, their profile username and a request id', async () => {
  const r = await call({}, omen({ kind: 'harvest' }));
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { result: 'sent', request_id: 'req-1' });
  assert.deepEqual(r.calls.sent, [
    {
      topic: `biosphere:${STREAM}`,
      event: 'omen',
      payload: { request_id: 'req-1', viewer_id: VIEWER, kind: 'harvest', kingdom: KINGDOM, by: 'kartqueen' },
    },
  ]);
  assert.deepEqual(r.calls.cooldowns, [[VIEWER, 'biosphere-omen', 5]]);
  assert.deepEqual(r.calls.blockChecks, [[STREAMER, VIEWER]]);
});

test('a spoofed name in the request is ignored: `by` comes from profiles', async () => {
  const r = await call({}, omen({ by: 'the_streamer', username: 'admin', viewer_id: STREAMER }));
  assert.equal(r.status, 200);
  assert.equal(r.calls.sent[0].payload.by, 'kartqueen');
  assert.equal(r.calls.sent[0].payload.viewer_id, VIEWER);
  assert.equal('username' in r.calls.sent[0].payload, false);
});

test('every non-chaos omen goes through with chaos off; lightning needs chaos on', async () => {
  for (const kind of OMEN_KINDS.filter((k) => k !== 'lightning')) {
    const r = await call({}, omen({ kind }));
    assert.equal(r.status, 200, kind);
  }
  const lightning = await call({ session: CHAOS_ON }, omen({ kind: 'lightning' }));
  assert.equal(lightning.status, 200);
  assert.equal(lightning.calls.sent[0].payload.kind, 'lightning');
});

test('the kingdom is trimmed and otherwise passed on for the host to check', async () => {
  const r = await call({}, omen({ kingdom: `  ${KINGDOM} ` }));
  assert.equal(r.calls.sent[0].payload.kingdom, KINGDOM);
});

test('signed-out callers are refused', async () => {
  await assertRefused({}, post({ stream_id: STREAM, kind: 'rain', kingdom: KINGDOM }, null), 401, 'signed-out');
  await assertRefused({}, post({ stream_id: STREAM, kind: 'rain', kingdom: KINGDOM }, 'Bearer expired'), 401, 'signed-out');
});

test('anonymous sessions are refused', async () => {
  await assertRefused({ viewer: { id: VIEWER, isAnonymous: true } }, omen(), 403, 'anonymous');
});

test('a body without a valid stream id is a bad request', async () => {
  await assertRefused({}, post('omen=rain'), 400, 'bad-request');
  await assertRefused({}, post({ kind: 'rain', kingdom: KINGDOM }), 400, 'bad-request');
});

test('only the adapter\'s omen kinds are accepted', async () => {
  for (const kind of ['flood', 'Rain', '', null, 3, undefined]) {
    await assertRefused({}, omen({ kind }), 400, 'bad-omen');
  }
});

test('the kingdom must be a short, visible name', async () => {
  for (const kingdom of ['', '   ', null, 7, 'x'.repeat(65), 'Elven‮Realm', 'Line\nbreak']) {
    await assertRefused({}, omen({ kingdom }), 400, 'bad-kingdom');
  }
});

test('refused when the stream is not live', async () => {
  await assertRefused({ stream: null }, omen(), 409, 'not-live');
  await assertRefused({ stream: { user_id: STREAMER, status: 'pending' } }, omen(), 409, 'not-live');
  await assertRefused({ stream: { user_id: STREAMER, status: 'ended' } }, omen(), 409, 'not-live');
});

test('refused when omens are off, or the stream has no game session', async () => {
  await assertRefused({ session: { ...CHAOS_ON, omens_enabled: false } }, omen(), 409, 'omens-off');
  await assertRefused({ session: null }, omen(), 409, 'omens-off');
});

test('lightning is refused while chaos is off', async () => {
  await assertRefused({}, omen({ kind: 'lightning' }), 409, 'chaos-off');
});

test('refused when the streamer has blocked the viewer', async () => {
  await assertRefused({ blocked: true }, omen(), 403, 'blocked');
});

test('refused when the account has no username', async () => {
  await assertRefused({ username: null }, omen(), 403, 'no-profile');
});

test('refused during the cooldown, with the time left', async () => {
  const r = await call({ cooldownLeft: 4.01 }, omen());
  assert.equal(r.status, 429);
  assert.deepEqual(r.body, { result: 'cooldown', retry_in: 4.1 });
  assert.deepEqual(r.calls.sent, []);
});

test('a failed broadcast is a generic error, logged on the server', async () => {
  const r = await call({ broadcastError: new Error('realtime down') }, omen());
  assert.equal(r.status, 500);
  assert.deepEqual(r.body, { result: 'error' });
  assert.deepEqual(r.calls.logs, ['biosphere-omen failed']);
});
