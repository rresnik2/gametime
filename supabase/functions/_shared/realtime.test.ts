// deno-lint-ignore-file require-await
// (Test doubles implement async interfaces and often have nothing to await.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BroadcastError, createBroadcast } from './realtime.ts';

test('broadcast posts one private message to Realtime with the service role key', async () => {
  const requests: { url: string; init: RequestInit }[] = [];
  const broadcast = createBroadcast({
    supabaseUrl: 'https://example.supabase.co/',
    serviceRoleKey: 'service-key',
    fetch: async (url, init) => {
      requests.push({ url: String(url), init: init ?? {} });
      return new Response('', { status: 202 });
    },
  });

  await broadcast({ topic: 'ringward:abc', event: 'launch', payload: { slot: 3 } });

  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, 'https://example.supabase.co/realtime/v1/api/broadcast');
  assert.equal(requests[0].init.method, 'POST');
  const headers = requests[0].init.headers as Record<string, string>;
  assert.equal(headers.apikey, 'service-key');
  assert.equal(headers.authorization, 'Bearer service-key');
  assert.deepEqual(JSON.parse(String(requests[0].init.body)), {
    messages: [{ topic: 'ringward:abc', event: 'launch', payload: { slot: 3 }, private: true }],
  });
});

test('a refused broadcast throws with the status', async () => {
  const broadcast = createBroadcast({
    supabaseUrl: 'https://example.supabase.co',
    serviceRoleKey: 'service-key',
    fetch: async () => new Response('{"message":"invalid key"}', { status: 401 }),
  });
  await assert.rejects(
    broadcast({ topic: 't', event: 'e', payload: {} }),
    (error: unknown) => error instanceof BroadcastError && error.status === 401,
  );
});
