#!/usr/bin/env node
// Live streams without IVS, for demos (decision 033). Runs on the presenter's Mac or
// Windows PC:
//
//   OBS ──RTMP──▶ MediaMTX (127.0.0.1) ──HLS──▶ Cloudflare quick tunnel ──▶ the feed, anywhere
//   replay clips ─ffmpeg loop─▶ the same MediaMTX
//
// and writes the matching `streams` rows in the hosted database through the Supabase CLI (its
// own login; no keys in this script). Stop with Ctrl-C: every demo stream is ended.
//
//   node scripts/demo-live/run.mjs --streamer <username> [--title "…"] [--game ringward]
//                                  [--orientation portrait|landscape] [--no-replays]
//   node scripts/demo-live/run.mjs --clean     # end every demo stream (if a run was killed)
//
// Setup and the OBS settings: scripts/demo-live/README.md.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, '..', '..');
const isWindows = process.platform === 'win32';

/** The repo's own Supabase CLI (a JS file), run with this Node: no shell, so it works on Windows too. */
let supabaseCli = null;
try {
  supabaseCli = join(dirname(createRequire(import.meta.url).resolve('supabase/package.json')), 'dist', 'supabase.js');
} catch {
  // Not installed here (a fresh worktree): fall back to npx below.
}

/** A tool from PATH, or an .exe dropped in scripts/demo-live/bin/ (the easy way on Windows). */
function tool(name) {
  const local = join(here, 'bin', isWindows ? `${name}.exe` : name);
  if (existsSync(local)) return local;
  return spawnSync(isWindows ? 'where' : 'which', [name]).status === 0 ? name : null;
}

const { values: opts } = parseArgs({
  options: {
    streamer: { type: 'string' },
    title: { type: 'string', default: 'Live from OBS' },
    game: { type: 'string', default: 'ringward' },
    orientation: { type: 'string', default: 'portrait' },
    'no-replays': { type: 'boolean', default: false },
    clean: { type: 'boolean', default: false },
  },
});

/** House accounts for the replay loops. No password, so nobody can sign in as them. */
const REPLAYS = [
  {
    username: 'ringward_replay',
    email: 'ringward-replay@gametime.invalid',
    clip: 'ringward.mp4',
    game: 'ringward',
    title: 'Ringward on autopilot: chasing a perfect round (replay)',
    orientation: 'portrait',
    minutesAgo: 23,
  },
  {
    username: 'biosphere_replay',
    email: 'biosphere-replay@gametime.invalid',
    clip: 'biosphere.mp4',
    game: 'the-biosphere-realm',
    title: 'The Biosphere Realm: six kingdoms at war, send an omen (replay)',
    orientation: 'landscape',
    minutesAgo: 41,
  },
];

/** Every stream this script makes plays from a quick tunnel; that is how cleanup finds them. */
const DEMO_URL_PATTERN = 'https://%.trycloudflare.com/%';

const log = (...a) => console.log(new Date().toLocaleTimeString(), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** A SQL literal with dollar quoting, so titles and URLs need no escaping. */
function lit(value) {
  const s = String(value);
  if (s.includes('$q$')) throw new Error(`can't quote ${s}`);
  return `$q$${s}$q$`;
}

/** Runs SQL on the hosted project with the CLI's login and returns the rows. */
function sql(statement, { readOnly = false } = {}) {
  const args = ['supabase', 'db', 'query', '--remote', '--output-format', 'json'];
  args.push(readOnly ? '--read-only' : '--yes', statement);
  const r = supabaseCli
    ? spawnSync(process.execPath, [supabaseCli, ...args.slice(1)], { cwd: repoRoot, encoding: 'utf8' })
    : spawnSync('npx', args, { cwd: repoRoot, encoding: 'utf8' });
  if (r.error) throw new Error(`couldn't run the Supabase CLI; run npm install first (${r.error.message})`);
  let out;
  try {
    out = JSON.parse(r.stdout);
  } catch {
    throw new Error(`supabase db query failed:\n${r.stderr || r.stdout}`);
  }
  if (out.error) throw new Error(`supabase db query: ${out.error.message}`);
  // A person's terminal gets a bare array of rows; an agent's shell gets { rows, boundary, warning }.
  if (Array.isArray(out)) return out;
  return out.rows ?? [];
}

function endDemoStreams(where = 'true') {
  const rows = sql(`
    update public.streams set status = 'ended', ended_at = now()
    where status in ('pending', 'live') and playback_url like ${lit(DEMO_URL_PATTERN)} and (${where})
    returning id`);
  return rows.length;
}

if (opts.clean) {
  log(`ended ${endDemoStreams()} demo stream(s)`);
  process.exit(0);
}

const bins = {};
for (const name of ['mediamtx', 'cloudflared', 'ffmpeg']) {
  bins[name] = tool(name);
  if (!bins[name]) {
    console.error(isWindows
      ? `${name} isn't installed; see "Windows" in scripts/demo-live/README.md`
      : `${name} isn't installed: brew install mediamtx cloudflared ffmpeg`);
    process.exit(1);
  }
}
const replays = opts['no-replays'] ? [] : REPLAYS;
for (const r of replays) {
  if (!existsSync(join(here, 'clips', r.clip))) {
    console.error(`missing scripts/demo-live/clips/${r.clip} (see README), or pass --no-replays`);
    process.exit(1);
  }
}

// Check the database side before starting anything.
let streamerId = null;
if (opts.streamer) {
  const [p] = sql(`select id from public.profiles where username = ${lit(opts.streamer.toLowerCase())}`, {
    readOnly: true,
  });
  if (!p) {
    console.error(`No GameTime account "${opts.streamer}". Sign up on the site first, or leave out --streamer.`);
    process.exit(1);
  }
  streamerId = p.id;
}
const games = Object.fromEntries(
  sql('select slug, id from public.games', { readOnly: true }).map((g) => [g.slug, g.id]),
);
for (const slug of [opts.game, ...replays.map((r) => r.game)]) {
  if (!games[slug]) {
    console.error(`unknown game slug "${slug}"; one of: ${Object.keys(games).join(', ')}`);
    process.exit(1);
  }
}
if (!['portrait', 'landscape'].includes(opts.orientation)) {
  console.error('--orientation is portrait or landscape');
  process.exit(1);
}

const children = [];
function run(cmd, args, name) {
  const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
  children.push(child);
  child.on('exit', (code) => {
    if (!stopping) log(`${name} exited (${code})`);
  });
  return child;
}

let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  log('ending demo streams…');
  try {
    log(`ended ${endDemoStreams()} demo stream(s)`);
  } catch (e) {
    console.error(String(e), '\nRun `node scripts/demo-live/run.mjs --clean` to end them.');
  }
  for (const c of children) c.kill('SIGTERM');
  process.exit(0);
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

// 1. MediaMTX.
const mtx = run(bins.mediamtx, [join(here, 'mediamtx.yml')], 'mediamtx');
// The control API logs "path not found" for every poll before OBS connects; skip that noise.
const mtxLog = (d) => {
  for (const line of String(d).split('\n')) {
    if (line.trim() && !/path not found|MoQ/.test(line)) process.stderr.write(`[mediamtx] ${line}\n`);
  }
};
mtx.stderr.on('data', mtxLog);
mtx.stdout.on('data', mtxLog);
for (let i = 0; ; i++) {
  try {
    await fetch('http://127.0.0.1:9997/v3/paths/list');
    break;
  } catch {
    if (i > 50) throw new Error("MediaMTX didn't start (is another copy running?)");
    await sleep(200);
  }
}
log('MediaMTX is up');

// 2. The replay loops.
for (const r of replays) {
  const ff = run(
    bins.ffmpeg,
    ['-hide_banner', '-loglevel', 'error', '-re', '-stream_loop', '-1', '-i', join(here, 'clips', r.clip),
      '-c', 'copy', '-f', 'flv', `rtmp://127.0.0.1:1935/${r.username}`],
    `replay ${r.username}`,
  );
  ff.stderr.on('data', (d) => process.stderr.write(`[${r.username}] ${d}`));
}

// 3. The tunnel. Quick tunnels need no Cloudflare account; the URL changes every run.
const tunnel = run(bins.cloudflared, ['tunnel', '--no-autoupdate', '--url', 'http://127.0.0.1:8888'], 'cloudflared');
const base = await new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('no tunnel URL after 60 s')), 60_000);
  tunnel.stderr.on('data', (d) => {
    const m = String(d).match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
    if (m) {
      clearTimeout(timer);
      resolve(m[0]);
    }
  });
});
log(`tunnel: ${base}`);
const hlsUrl = (path) => `${base}/${path}/index.m3u8`;

async function waitForPlaylist(url) {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(url);
      if (res.ok) return true;
    } catch {}
    await sleep(2000);
  }
  return false;
}

// 4. Replay rows, once their playlists answer through the tunnel.
if (replays.length) {
  if (!(await waitForPlaylist(hlsUrl(replays[0].username)))) {
    console.error('The tunnel never served the replay playlist.');
    await stop();
  }
  endDemoStreams();
  for (const r of replays) {
    sql(`
      insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
        raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
        confirmation_token, recovery_token, email_change, email_change_token_new)
      select '00000000-0000-0000-0000-000000000000', gen_random_uuid(), 'authenticated', 'authenticated',
        ${lit(r.email)}, '', now(), '{"provider": "email", "providers": ["email"]}',
        jsonb_build_object('username', ${lit(r.username)}, 'birth_date', '2000-01-01'), now(), now(), '', '', '', ''
      where not exists (select 1 from auth.users where email = ${lit(r.email)})`);
    sql(`
      insert into public.streams (user_id, title, game_id, status, playback_url, orientation, started_at)
      select p.id, ${lit(r.title)}, ${lit(games[r.game])}, 'live', ${lit(hlsUrl(r.username))},
        ${lit(r.orientation)}, now() - interval '${r.minutesAgo} minutes'
      from public.profiles p where p.username = ${lit(r.username)}`);
    log(`live: ${r.username} → ${hlsUrl(r.username)}`);
  }
}

// 5. The presenter's stream: live while OBS publishes, ended 15 s after it stops.
if (streamerId) {
  const path = opts.streamer.toLowerCase();
  console.log(`
  OBS → Settings → Stream:  Service "Custom…"
        Server      rtmp://127.0.0.1:1935
        Stream Key  ${path}
  Then Start Streaming. You appear in the feed a few seconds later. Ctrl-C here ends everything.
`);
  let live = false;
  let lastSeen = 0;
  for (;;) {
    let ready = false;
    try {
      const res = await fetch(`http://127.0.0.1:9997/v3/paths/get/${path}`);
      if (res.ok) {
        const p = await res.json();
        ready = p.online === true || p.ready === true;
      }
    } catch {}
    if (ready) lastSeen = Date.now();
    if (ready && !live) {
      if (await waitForPlaylist(hlsUrl(path))) {
        endDemoStreams(`user_id = ${lit(streamerId)}`);
        sql(`update public.streams set status = 'ended', ended_at = now()
             where user_id = ${lit(streamerId)} and status in ('pending', 'live')`);
        sql(`
          insert into public.streams (user_id, title, game_id, status, playback_url, orientation, started_at)
          values (${lit(streamerId)}, ${lit(opts.title)}, ${lit(games[opts.game])}, 'live',
            ${lit(hlsUrl(path))}, ${lit(opts.orientation)}, now())`);
        live = true;
        log(`you're live: ${hlsUrl(path)}`);
      }
    } else if (!ready && live && Date.now() - lastSeen > 15_000) {
      endDemoStreams(`user_id = ${lit(streamerId)}`);
      live = false;
      log('OBS stopped: your stream ended');
    }
    await sleep(3000);
  }
} else {
  log('replays are live. Ctrl-C ends them.');
  await new Promise(() => {});
}
