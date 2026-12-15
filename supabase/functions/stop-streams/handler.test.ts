// deno-lint-ignore-file require-await
// (Test doubles implement async interfaces and often have nothing to await.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handle, parseChannels, MAX_CHANNELS, SECRET_HEADER, type Deps } from './handler.ts';

const SECRET = 'test-housekeeping-secret';
const A = 'arn:aws:ivs:us-west-2:123456789012:channel/AbCdef1G2hij';
const B = 'arn:aws:ivs:us-west-2:123456789012:channel/ZyXwvu9T8srq';

function world(stop?: Deps['ivs']['stopStream']) {
  const stopped: string[] = [];
  const logs: string[] = [];
  const deps: Deps = {
    secret: SECRET,
    ivs: {
      stopStream:
        stop ??
        (async (arn) => {
          stopped.push(arn);
        }),
    },
    log: (message) => {
      logs.push(message);
    },
  };
  return { deps, stopped, logs };
}

function post(body: unknown, secret: string | null = SECRET) {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (secret !== null) headers[SECRET_HEADER] = secret;
  return new Request('http://localhost/functions/v1/stop-streams', {
    method: 'POST',
    headers,
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

test('stops every channel it is given, once each', async () => {
  const w = world();
  const response = await handle(post({ channel_arns: [A, B, A] }), w.deps);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { stopped: [A, B], failed: [] });
  assert.deepEqual(w.stopped, [A, B]);
});

test('an empty list does nothing', async () => {
  const w = world();
  const response = await handle(post({ channel_arns: [] }), w.deps);
  assert.equal(response.status, 200);
  assert.deepEqual(w.stopped, []);
});

test('missing or wrong secrets are refused before anything is stopped', async () => {
  for (const secret of [null, '', 'wrong', `${SECRET}x`]) {
    const w = world();
    const response = await handle(post({ channel_arns: [A] }, secret), w.deps);
    assert.equal(response.status, 401, `secret ${JSON.stringify(secret)}`);
    assert.deepEqual(w.stopped, []);
  }
});

test('an unset server secret refuses everything', async () => {
  const w = world();
  w.deps.secret = '';
  const response = await handle(post({ channel_arns: [A] }, ''), w.deps);
  assert.equal(response.status, 401);
  assert.deepEqual(w.stopped, []);
});

test('only POST is accepted', async () => {
  const w = world();
  const response = await handle(new Request('http://localhost/functions/v1/stop-streams'), w.deps);
  assert.equal(response.status, 405);
});

test('bad bodies are refused', async () => {
  const bodies: unknown[] = [
    'not json',
    null,
    {},
    { channel_arns: 'x' },
    { channel_arns: [42] },
    { channel_arns: ['arn:aws:ivs:us-west-2:123456789012:stream-key/abc'] },
    { channel_arns: ['arn:aws:s3:::bucket'] },
    { channel_arns: Array.from({ length: MAX_CHANNELS + 1 }, () => A) },
  ];
  for (const body of bodies) {
    const w = world();
    const response = await handle(post(body), w.deps);
    assert.equal(response.status, 400, JSON.stringify(body));
    assert.deepEqual(w.stopped, []);
  }
});

test('a failed stop is reported (502) and the others still run', async () => {
  const w = world(async (arn) => {
    if (arn === A) throw new Error('IVS ThrottlingException (429): slow down');
    w.stopped.push(arn);
  });
  const response = await handle(post({ channel_arns: [A, B] }), w.deps);
  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), { stopped: [B], failed: [A] });
  assert.ok(w.logs.some((line) => line.includes(A)));
});

test('parseChannels accepts IVS channel ARNs only', () => {
  assert.deepEqual(parseChannels({ channel_arns: [A] }), [A]);
  assert.equal(parseChannels({ channel_arns: ['arn:test:channel/scroller'] }), null);
});
