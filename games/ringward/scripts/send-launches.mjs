#!/usr/bin/env node
/**
 * Sends viewer launches to a Ringward host as the service role, standing in for the
 * `ringward-launch` Edge Function (P3-DATA-07) so the host (P2-GAME-07) can be tested without the
 * app. LOCAL SUPABASE ONLY: it refuses any other URL, because the service role key bypasses RLS.
 *
 *   npm run raid:dev -- --stream <stream_id> [--count 10] [--every 700] [--viewers 4]
 *
 * Needs SUPABASE_SERVICE_ROLE_KEY (from `npx supabase status -o env`, as SERVICE_ROLE_KEY) and
 * optionally SUPABASE_URL (default http://127.0.0.1:54321). Plain Node 24, no install.
 */
import { randomUUID } from 'node:crypto';
import { parseArgs } from 'node:util';

const NAMES = ['nova', 'orbitcat', 'kartqueen', 'latte_lord', 'byte_me', 'tiltproof', 'frame_perfect', 'nightowl'];

const { values } = parseArgs({
  options: {
    stream: { type: 'string' },
    count: { type: 'string', default: '10' },
    every: { type: 'string', default: '700' },
    viewers: { type: 'string', default: '4' },
    slot: { type: 'string' },
  },
});

const url = (process.env.SUPABASE_URL ?? 'http://127.0.0.1:54321').replace(/\/$/, '');
const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.SERVICE_ROLE_KEY;

function fail(message) {
  console.error(`send-launches: ${message}`);
  process.exit(1);
}

const host = new URL(url).hostname;
if (!['127.0.0.1', 'localhost', '[::1]', '::1'].includes(host)) {
  fail(`refusing ${url}: this script is for local Supabase only (it uses the service role key).`);
}
if (!key) fail('set SUPABASE_SERVICE_ROLE_KEY (see `npx supabase status -o env`).');
if (!values.stream || !/^[0-9a-f-]{36}$/i.test(values.stream)) fail('pass --stream <stream_id> (a uuid).');

const count = Math.max(1, Number(values.count) || 10);
const every = Math.max(50, Number(values.every) || 700);
const viewers = Math.min(NAMES.length, Math.max(1, Number(values.viewers) || 4));
const fixedSlot = values.slot === undefined ? null : Number(values.slot);

async function send(i) {
  const username = NAMES[i % viewers];
  const payload = {
    request_id: randomUUID(),
    viewer_id: `00000000-0000-4000-8000-${String(i % viewers).padStart(12, '0')}`,
    username,
    slot: fixedSlot ?? Math.floor(Math.random() * 12),
  };
  // Realtime's REST broadcast endpoint: one message on the private stream channel.
  let res;
  try {
    res = await fetch(`${url}/realtime/v1/api/broadcast`, {
      method: 'POST',
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: [{ topic: `ringward:${values.stream}`, event: 'launch', payload, private: true }],
      }),
    });
  } catch {
    fail(`can't reach ${url}. Is local Supabase running (\`npx supabase start\`)?`);
  }
  if (!res.ok) fail(`broadcast failed: ${res.status} ${await res.text()}`);
  console.log(`launch ${i + 1}/${count}: ${username} → slot ${payload.slot}`);
}

for (let i = 0; i < count; i++) {
  await send(i);
  if (i < count - 1) await new Promise((r) => setTimeout(r, every));
}
