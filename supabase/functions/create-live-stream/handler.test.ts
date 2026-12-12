// deno-lint-ignore-file require-await
// (Test doubles implement async interfaces and often have nothing to await.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { channelName, handle, type Deps, type StreamKeyRow } from './handler.ts';
import { IvsError } from '../_shared/ivs.ts';

const USER = '00000000-0000-4000-8000-000000000001';

type World = {
  rows: Map<string, StreamKeyRow & Record<string, unknown>>;
  ivsCalls: string[];
  logs: string[];
  deps: Deps;
};

function world(overrides: Partial<Deps> = {}, options: { adult?: boolean } = {}): World {
  const rows = new Map<string, StreamKeyRow & Record<string, unknown>>();
  const ivsCalls: string[] = [];
  const logs: string[] = [];
  let keyNumber = 0;
  const deps: Deps = {
    userIdFromAuth: async (auth) => (auth === 'Bearer good' ? USER : null),
    canStream: async () => options.adult ?? true,
    getKey: async (userId) => rows.get(userId) ?? null,
    insertKey: async (userId, row) => {
      if (rows.has(userId)) return 'conflict';
      rows.set(userId, { ...row });
      return 'inserted';
    },
    updateStreamKey: async (userId, streamKey) => {
      rows.get(userId)!.stream_key = streamKey;
    },
    ivs: {
      createChannel: async (name) => {
        ivsCalls.push(`CreateChannel ${name}`);
        return {
          channel: { arn: `arn:ch:${name}`, ingestEndpoint: 'abc.global-contribute.live-video.net', playbackUrl: 'https://play/x.m3u8' },
          streamKey: { arn: 'arn:key:0', value: 'sk_0' },
        };
      },
      deleteChannel: async (arn) => {
        ivsCalls.push(`DeleteChannel ${arn}`);
      },
      listStreamKeys: async (arn) => {
        ivsCalls.push(`ListStreamKeys ${arn}`);
        return [{ arn: `arn:key:${keyNumber}` }];
      },
      deleteStreamKey: async (arn) => {
        ivsCalls.push(`DeleteStreamKey ${arn}`);
      },
      createStreamKey: async (arn) => {
        keyNumber += 1;
        ivsCalls.push(`CreateStreamKey ${arn}`);
        return { arn: `arn:key:${keyNumber}`, value: `sk_${keyNumber}` };
      },
      stopStream: async (arn) => {
        ivsCalls.push(`StopStream ${arn}`);
      },
    },
    log: (message) => {
      logs.push(message);
    },
    ...overrides,
  };
  return { rows, ivsCalls, logs, deps };
}

function post(body?: unknown, auth = 'Bearer good') {
  return new Request('http://localhost/functions/v1/create-live-stream', {
    method: 'POST',
    headers: { authorization: auth, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

test('first call creates a channel and stores the ingest', async () => {
  const w = world();
  const response = await handle(post(), w.deps);

  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), {
    ingest_url: 'rtmps://abc.global-contribute.live-video.net:443/app/',
    stream_key: 'sk_0',
    playback_url: 'https://play/x.m3u8',
  });
  assert.deepEqual(w.ivsCalls, [`CreateChannel ${channelName(USER)}`]);
  const row = w.rows.get(USER)!;
  assert.equal(row.provider, 'ivs');
  assert.equal(row.provider_stream_id, `arn:ch:${channelName(USER)}`);
  assert.equal(response.headers.get('cache-control'), 'no-store');
});

test('later calls return the stored ingest without touching the provider', async () => {
  const w = world();
  await handle(post(), w.deps);
  w.ivsCalls.length = 0;

  const response = await handle(post({}), w.deps);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).stream_key, 'sk_0');
  assert.deepEqual(w.ivsCalls, []);
});

test('a lost race deletes the extra channel and returns the winning row', async () => {
  const w = world();
  const winner = {
    provider: 'ivs',
    provider_stream_id: 'arn:ch:winner',
    stream_key: 'sk_winner',
    ingest_url: 'rtmps://w:443/app/',
    playback_url: 'https://play/w.m3u8',
  };
  let reads = 0;
  w.deps.getKey = async () => (reads++ === 0 ? null : winner);
  w.deps.insertKey = async () => 'conflict';

  const response = await handle(post(), w.deps);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).stream_key, 'sk_winner');
  assert.deepEqual(w.ivsCalls, [`CreateChannel ${channelName(USER)}`, `DeleteChannel arn:ch:${channelName(USER)}`]);
});

test('reset stops the stream, replaces the key and stores it', async () => {
  const w = world();
  await handle(post(), w.deps);
  w.ivsCalls.length = 0;
  const arn = `arn:ch:${channelName(USER)}`;

  const response = await handle(post({ action: 'reset' }), w.deps);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).stream_key, 'sk_1');
  assert.equal(w.rows.get(USER)!.stream_key, 'sk_1');
  assert.deepEqual(w.ivsCalls, [`StopStream ${arn}`, `ListStreamKeys ${arn}`, 'DeleteStreamKey arn:key:0', `CreateStreamKey ${arn}`]);
});

test('reset without a key is a 404', async () => {
  const w = world();
  const response = await handle(post({ action: 'reset' }), w.deps);
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { error: 'no_stream_key' });
  assert.deepEqual(w.ivsCalls, []);
});

test('signed-out callers get 401 and nothing happens', async () => {
  const w = world();
  const response = await handle(post({}, 'Bearer bad'), w.deps);
  assert.equal(response.status, 401);
  assert.equal(w.rows.size, 0);
  assert.deepEqual(w.ivsCalls, []);
});

test('callers under 16 get 403 and nothing happens', async () => {
  const w = world({}, { adult: false });
  for (const body of [{}, { action: 'reset' }]) {
    const response = await handle(post(body), w.deps);
    assert.equal(response.status, 403);
    assert.deepEqual(await response.json(), { error: 'not_old_enough' });
  }
  assert.equal(w.rows.size, 0);
  assert.deepEqual(w.ivsCalls, []);
});

test('unknown actions and bad JSON are 400s', async () => {
  const w = world();
  assert.equal((await handle(post({ action: 'delete' }), w.deps)).status, 400);
  const bad = new Request('http://localhost/', { method: 'POST', headers: { authorization: 'Bearer good' }, body: '{' });
  assert.equal((await handle(bad, w.deps)).status, 400);
});

test('only POST and CORS preflight are allowed', async () => {
  const w = world();
  assert.equal((await handle(new Request('http://localhost/', { method: 'GET' }), w.deps)).status, 405);
  const preflight = await handle(new Request('http://localhost/', { method: 'OPTIONS' }), w.deps);
  assert.equal(preflight.status, 204);
  assert.match(preflight.headers.get('access-control-allow-headers')!, /authorization/);
});

test('provider failures are a generic 502, with details only in the log', async () => {
  const w = world();
  w.deps.ivs.createChannel = async () => {
    throw new IvsError('PendingVerification', 403, 'Your account is pending verification.');
  };
  const response = await handle(post(), w.deps);
  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), { error: 'provider_error' });
  assert.equal(w.rows.size, 0);
  assert.equal(w.logs.length, 1);
});

test('channel names fit IVS rules', () => {
  assert.match(channelName(USER), /^[A-Za-z0-9_-]{1,128}$/);
});
