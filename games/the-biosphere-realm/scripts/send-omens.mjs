#!/usr/bin/env node
/**
 * Sends viewer omens to a Biosphere host as the service role, standing in for the `biosphere-omen`
 * Edge Function (P3-DATA-09) so the host (P3-GAME-08) can be tested without the app. Same payload
 * as the function (#179): { request_id, viewer_id, kind, kingdom, by } on `biosphere:<stream_id>`, event `omen`.
 * LOCAL SUPABASE ONLY: it refuses any other URL, because the service role key bypasses RLS.
 *
 *   npm run omens:dev -- --stream <stream_id> --kingdom "Horde of Thrakthul" [--kingdom …]
 *                        [--kind harvest] [--count 10] [--every 1500] [--viewers 4] [--spoof]
 *
 * Copy kingdom names from the host panel ("Kingdoms viewers can pick"). Without --kind, each omen
 * picks one of rain, harvest, festival, herd (lightning only with --kind lightning; the host refuses
 * it unless chaos is on). --spoof also sends malformed payloads the host must drop (a name with
 * markup, a missing kingdom). Needs SUPABASE_SERVICE_ROLE_KEY (from `npx supabase status -o env`, as
 * SERVICE_ROLE_KEY) and optionally SUPABASE_URL (default http://127.0.0.1:54321). Plain Node 24.
 */
import { randomUUID } from 'node:crypto';
import { parseArgs } from 'node:util';

const NAMES = ['wren', 'ash_7', 'moss', 'kit_lark', 'quill', 'sage_oak', 'nell', 'tam_tam'];
const KINDS = ['rain', 'harvest', 'festival', 'herd'];

/** Local Supabase only: the service role key bypasses RLS. */
function isLocal(url) {
  let host;
  try { host = new URL(url).hostname; } catch { return false; }
  return ['127.0.0.1', 'localhost', '[::1]', '::1'].includes(host);
}

function fail(message) {
  console.error(`send-omens: ${message}`);
  process.exit(1);
}

async function main() {
  const { values } = parseArgs({
    options: {
      stream: { type: 'string' },
      kingdom: { type: 'string', multiple: true },
      kind: { type: 'string' },
      count: { type: 'string', default: '10' },
      every: { type: 'string', default: '1500' },
      viewers: { type: 'string', default: '4' },
      spoof: { type: 'boolean', default: false },
    },
  });
  const url = (process.env.SUPABASE_URL || 'http://127.0.0.1:54321').replace(/\/+$/, '');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SERVICE_ROLE_KEY;

  if (!isLocal(url)) fail(`refusing ${url}: this script is for local Supabase only (it uses the service role key).`);
  if (!key) fail('set SUPABASE_SERVICE_ROLE_KEY (see `npx supabase status -o env`).');
  if (!values.stream || !/^[0-9a-f-]{36}$/i.test(values.stream)) fail('pass --stream <stream_id> (a uuid).');
  const kingdoms = (values.kingdom ?? []).flatMap((k) => k.split(',')).map((k) => k.trim()).filter(Boolean);
  if (!kingdoms.length) fail('pass --kingdom "<name>" (copy one from the host panel).');

  const count = Math.max(1, Number(values.count) || 10);
  const every = Math.max(50, Number(values.every) || 1500);
  const viewers = Math.min(NAMES.length, Math.max(1, Number(values.viewers) || 4));
  const pick = (a, i) => a[i % a.length];

  async function broadcast(payload) {
    // Realtime's REST broadcast endpoint: one message on the private stream channel, as the function sends it.
    let res;
    try {
      res = await fetch(`${url}/realtime/v1/api/broadcast`, {
        method: 'POST',
        headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: [{ topic: `biosphere:${values.stream}`, event: 'omen', payload, private: true }] }),
      });
    } catch {
      fail(`can't reach ${url}. Is local Supabase running (\`npx supabase start\`)?`);
    }
    if (!res.ok) fail(`broadcast failed: ${res.status} ${await res.text()}`);
  }

  for (let i = 0; i < count; i++) {
    const v = i % viewers;
    const payload = {
      request_id: randomUUID(),
      viewer_id: `00000000-0000-4000-8000-${String(v).padStart(12, '0')}`,
      kind: values.kind ?? pick(KINDS, i), kingdom: pick(kingdoms, i), by: pick(NAMES, v),
    };
    await broadcast(payload);
    console.log(`omen ${i + 1}/${count}: ${payload.by} → ${payload.kind} to the ${payload.kingdom}`);
    if (values.spoof && i === 0) {
      await broadcast({ ...payload, by: '<b>Admin</b>' });
      await broadcast({ kind: payload.kind, by: payload.by });
      console.log('sent 2 malformed omens (markup in the name, no kingdom): the host should drop both');
    }
    if (i < count - 1) await new Promise((r) => setTimeout(r, every));
  }
}

await main();
