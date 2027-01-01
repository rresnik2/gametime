// deno-lint-ignore-file require-await
// (Test doubles implement async interfaces and often have nothing to await.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { handle, parseEvent, secretsMatch, SECRET_HEADER, type Deps, type StreamEvent } from './handler.ts';

const fixture = (name: string) =>
  JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), 'utf8')) as Record<string, unknown>;

const SECRET = 'test-secret-value';

function world(apply?: Deps['applyEvent']) {
  const applied: StreamEvent[] = [];
  const stopped: string[] = [];
  const logs: string[] = [];
  const deps: Deps = {
    secret: SECRET,
    applyEvent:
      apply ??
      (async (event) => {
        applied.push(event);
        return event.event === 'start' ? 'live' : 'ended';
      }),
    stopBroadcast: async (channelId) => {
      stopped.push(channelId);
    },
    log: (message) => {
      logs.push(message);
    },
  };
  return { deps, applied, stopped, logs };
}

function post(body: unknown, secret: string | null = SECRET) {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (secret !== null) headers[SECRET_HEADER] = secret;
  return new Request('http://localhost/functions/v1/video-webhook', {
    method: 'POST',
    headers,
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

test('Stream Start applies a start with the channel, session and event time', async () => {
  const w = world();
  const response = await handle(post(fixture('stream-start')), w.deps);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { outcome: 'live' });
  assert.deepEqual(w.applied, [
    {
      channelId: 'arn:aws:ivs:us-west-2:123456789012:channel/AbCdef1G2hij',
      event: 'start',
      sessionId: 'st-1A2b3c4D5e6F78ghij9Klmn',
      at: '2026-12-07T20:12:36Z',
    },
  ]);
});

test('Stream End applies an end', async () => {
  const w = world();
  const response = await handle(post(fixture('stream-end')), w.deps);
  assert.equal(response.status, 200);
  assert.equal(w.applied[0].event, 'end');
  assert.equal(w.applied[0].at, '2026-12-07T20:52:10Z');
});

test('Stream Failure and other event names are acknowledged and ignored', async () => {
  const w = world();
  const response = await handle(post(fixture('stream-failure')), w.deps);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { outcome: 'ignored', event_name: 'Stream Failure' });
  assert.deepEqual(w.applied, []);
});

test('missing or wrong secrets are refused before anything is read', async () => {
  for (const secret of [null, '', 'wrong', `${SECRET}x`]) {
    const w = world();
    const response = await handle(post(fixture('stream-start'), secret), w.deps);
    assert.equal(response.status, 401, `secret ${JSON.stringify(secret)}`);
    assert.deepEqual(w.applied, []);
  }
});

test('an unset server secret refuses everything', async () => {
  const w = world();
  w.deps.secret = '';
  assert.equal((await handle(post(fixture('stream-start'), ''), w.deps)).status, 401);
});

test('events that are not IVS stream state changes are 400s', async () => {
  const start = fixture('stream-start');
  const detail = start.detail as Record<string, unknown>;
  const bad = [
    '{',
    [],
    { ...start, source: 'aws.s3' },
    { ...start, 'detail-type': 'IVS Recording State Change' },
    { ...start, time: 'yesterday' },
    { ...start, resources: [] },
    { ...start, resources: ['arn:aws:ivs:us-west-2:123456789012:stream-key/x'] },
    { ...start, detail: { ...detail, stream_id: '' } },
    { ...start, detail: { channel_name: 'x' } },
  ];
  for (const body of bad) {
    const w = world();
    const response = await handle(post(body), w.deps);
    assert.equal(response.status, 400, JSON.stringify(body).slice(0, 80));
    assert.deepEqual(w.applied, []);
  }
});

test('database errors are a 500 so EventBridge retries', async () => {
  const w = world(async () => {
    throw new Error('connection reset');
  });
  const response = await handle(post(fixture('stream-start')), w.deps);
  assert.equal(response.status, 500);
  assert.equal(w.logs.length, 1);
});

test('the outcome from the database is passed through (duplicates are fine)', async () => {
  const w = world(async () => 'duplicate');
  const response = await handle(post(fixture('stream-end')), w.deps);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { outcome: 'duplicate' });
});

test('an unclaimed broadcast (no Go Live in the app) is stopped at IVS', async () => {
  const w = world(async () => 'unclaimed_broadcast');
  const response = await handle(post(fixture('stream-start')), w.deps);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { outcome: 'unclaimed_broadcast', stopped: true });
  assert.deepEqual(w.stopped, ['arn:aws:ivs:us-west-2:123456789012:channel/AbCdef1G2hij']);
});

test('an end that leaves a newer broadcast unclaimed (OBS reconnected first) stops it too', async () => {
  const w = world(async () => 'unclaimed_broadcast');
  const response = await handle(post(fixture('stream-end')), w.deps);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { outcome: 'unclaimed_broadcast', stopped: true });
  assert.deepEqual(w.stopped, ['arn:aws:ivs:us-west-2:123456789012:channel/AbCdef1G2hij']);
});

test('no other outcome stops anything (a delayed start while live is no_pending_stream)', async () => {
  for (const outcome of ['live', 'duplicate', 'no_pending_stream', 'unknown_channel', 'ended', 'no_matching_stream']) {
    const w = world(async () => outcome);
    const response = await handle(post(fixture('stream-start')), w.deps);
    assert.equal(response.status, 200, outcome);
    assert.deepEqual(await response.json(), { outcome });
    assert.deepEqual(w.stopped, [], outcome);
  }
});

test('a failed stop is a 500 so EventBridge retries', async () => {
  const w = world(async () => 'unclaimed_broadcast');
  w.deps.stopBroadcast = async () => {
    throw new Error('IVS ThrottlingException (429)');
  };
  const response = await handle(post(fixture('stream-start')), w.deps);
  assert.equal(response.status, 500);
  assert.ok(w.logs.some((line) => line.includes('failed')));
});

test('only POST is allowed', async () => {
  const w = world();
  const response = await handle(new Request('http://localhost/', { method: 'GET' }), w.deps);
  assert.equal(response.status, 405);
});

test('secretsMatch compares exactly', async () => {
  assert.equal(await secretsMatch('abc', 'abc'), true);
  assert.equal(await secretsMatch('abc', 'abd'), false);
  assert.equal(await secretsMatch('ab', 'abc'), false);
  assert.equal(await secretsMatch(null, 'abc'), false);
});

test('parseEvent keeps the first resource as the channel', () => {
  const parsed = parseEvent(fixture('stream-start'));
  assert.ok(parsed.ok && parsed.event);
  assert.equal(parsed.event.channelId, 'arn:aws:ivs:us-west-2:123456789012:channel/AbCdef1G2hij');
});
