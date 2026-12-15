// deno-lint-ignore-file require-await
// (Test doubles implement async interfaces and often have nothing to await.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createIvsClient, ingestUrl, IvsError } from './ivs.ts';

type Call = { url: string; init: RequestInit };

function fakeFetch(responses: Response[]) {
  const calls: Call[] = [];
  const fn = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const next = responses.shift();
    if (!next) throw new Error('unexpected fetch');
    return next;
  }) as unknown as typeof fetch;
  return { fn, calls };
}

const credentials = { accessKeyId: 'AKIDEXAMPLE', secretAccessKey: 'secret' };

test('createChannel posts a signed Basic low-latency CreateChannel', async () => {
  const { fn, calls } = fakeFetch([
    Response.json({
      channel: { arn: 'arn:ch', ingestEndpoint: 'abc.global-contribute.live-video.net', playbackUrl: 'https://p/x.m3u8' },
      streamKey: { arn: 'arn:key', value: 'sk_us-west-2_secret' },
    }),
  ]);
  const ivs = createIvsClient({ region: 'us-west-2', credentials, fetch: fn });

  const out = await ivs.createChannel('gametime-u1', { app: 'gametime' });

  assert.equal(out.channel.arn, 'arn:ch');
  assert.equal(out.streamKey.value, 'sk_us-west-2_secret');
  assert.equal(calls[0].url, 'https://ivs.us-west-2.amazonaws.com/CreateChannel');
  const headers = calls[0].init.headers as Record<string, string>;
  assert.match(headers.authorization, /^AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE\/\d{8}\/us-west-2\/ivs\/aws4_request/);
  assert.equal(headers.host, undefined);
  assert.deepEqual(JSON.parse(calls[0].init.body as string), {
    name: 'gametime-u1',
    type: 'BASIC',
    latencyMode: 'LOW',
    authorized: false,
    tags: { app: 'gametime' },
  });
});

test('errors carry the IVS error type and message', async () => {
  const { fn } = fakeFetch([
    new Response(JSON.stringify({ message: 'Your account is pending verification.' }), {
      status: 403,
      headers: { 'x-amzn-ErrorType': 'PendingVerification:http://internal.amazon.com/coral/' },
    }),
  ]);
  const ivs = createIvsClient({ region: 'us-west-2', credentials, fetch: fn });

  await assert.rejects(ivs.createChannel('x', {}), (error: unknown) => {
    assert.ok(error instanceof IvsError);
    assert.equal(error.type, 'PendingVerification');
    assert.equal(error.status, 403);
    assert.match(error.message, /pending verification/);
    return true;
  });
});

test('stopStream ignores a channel that is not broadcasting', async () => {
  const { fn } = fakeFetch([
    new Response('{"message":"not live"}', { status: 404, headers: { 'x-amzn-ErrorType': 'ChannelNotBroadcasting' } }),
  ]);
  const ivs = createIvsClient({ region: 'us-west-2', credentials, fetch: fn });
  await ivs.stopStream('arn:ch');
});

test('stopStream still throws other errors', async () => {
  const { fn } = fakeFetch([
    new Response('{"message":"denied"}', { status: 403, headers: { 'x-amzn-ErrorType': 'AccessDeniedException' } }),
  ]);
  const ivs = createIvsClient({ region: 'us-west-2', credentials, fetch: fn });
  await assert.rejects(ivs.stopStream('arn:ch'), IvsError);
});

test('empty success bodies (204) parse as nothing', async () => {
  const { fn } = fakeFetch([new Response(null, { status: 204 })]);
  const ivs = createIvsClient({ region: 'us-west-2', credentials, fetch: fn });
  await ivs.deleteStreamKey('arn:key');
});

test('ingestUrl is the RTMPS server OBS needs', () => {
  assert.equal(ingestUrl('abc.global-contribute.live-video.net'), 'rtmps://abc.global-contribute.live-video.net:443/app/');
});
