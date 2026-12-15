#!/usr/bin/env node
// Fallback looping stream (P4-VID-01, #79). A person runs this on a computer with ffmpeg during
// demo days; nothing in CI or the app starts it. Steps and the environment it reads are in
// scripts/fallback-loop/README.md.
//
//   node scripts/fallback-loop/run.mjs            # runs until Ctrl+C
//   node scripts/fallback-loop/run.mjs --dry-run  # checks and decisions only: no ffmpeg, no writes
//
// Once a minute it asks `get_live_feed` (public REST API) what's live. Inside FALLBACK_HOURS and
// with fewer than FALLBACK_THRESHOLD (default 2) real streams live, it loops FALLBACK_VIDEO to the
// house account's IVS ingest; outside the hours or once enough real streams are live, it stops.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { checkTitle, decide, ffmpegArgs, houseStream, initialState, keyRedactor, maskKey, parseHours, realStreams, withinHours } from './schedule.mjs';
import { createSupabase, ensureStreamRow } from './supabase.mjs';

const RINGWARD_GAME_ID = '00000000-0000-4000-a000-000000000001';
const dryRun = process.argv.includes('--dry-run');

function env(name, fallback) {
  const value = process.env[name] ?? fallback;
  if (value === undefined || value === '') {
    console.error(`Missing ${name}. See scripts/fallback-loop/README.md.`);
    process.exit(2);
  }
  return value;
}

const config = {
  supabaseUrl: env('SUPABASE_URL'),
  publishableKey: env('SUPABASE_PUBLISHABLE_KEY'),
  video: env('FALLBACK_VIDEO'),
  ingestUrl: env('FALLBACK_INGEST_URL'),
  streamKey: env('FALLBACK_STREAM_KEY'),
  hours: parseHours(env('FALLBACK_HOURS')),
  timeZone: env('FALLBACK_TZ', 'America/Los_Angeles'),
  title: checkTitle(env('FALLBACK_TITLE', 'Ringward replay loop: recorded gameplay, not live play')),
  gameId: env('FALLBACK_GAME_ID', RINGWARD_GAME_ID),
  orientation: env('FALLBACK_ORIENTATION', 'portrait'),
  threshold: Number(env('FALLBACK_THRESHOLD', '2')),
  quietChecks: Number(env('FALLBACK_QUIET_CHECKS', '5')),
  intervalMs: Number(env('FALLBACK_INTERVAL_S', '60')) * 1000,
  houseEmail: process.env.FALLBACK_HOUSE_EMAIL,
  housePassword: process.env.FALLBACK_HOUSE_PASSWORD,
};
if (!['portrait', 'landscape'].includes(config.orientation)) {
  console.error('FALLBACK_ORIENTATION must be portrait or landscape.');
  process.exit(2);
}
if (!dryRun && !fs.existsSync(config.video)) {
  console.error(`FALLBACK_VIDEO not found: ${config.video}`);
  process.exit(2);
}

const supabase = createSupabase({ url: config.supabaseUrl, publishableKey: config.publishableKey });
let session = null;
if (config.houseEmail && config.housePassword) {
  session = await supabase.signIn(config.houseEmail, config.housePassword);
}
const houseUserId = session?.userId ?? env('FALLBACK_HOUSE_USER_ID');

// The key must be the house account's, or the loop would broadcast on someone else's channel while
// its stream row sits on the house account. Only checkable when signed in (stream keys are private).
if (session) {
  const own = await supabase.ownStreamKey(session);
  if (own !== config.streamKey) {
    console.error(own ? 'FALLBACK_STREAM_KEY is not the house account\'s stream key. Not starting.'
      : 'The house account has no stream key yet: open Go Live once as the house account. Not starting.');
    process.exit(2);
  }
} else {
  console.warn('Not signed in as the house account, so the stream key can\'t be checked against it.');
}

const log = (message) => console.log(`${new Date().toISOString()} ${message}`);
let state = initialState;
let ffmpeg = null;
let stopping = false;

function startFfmpeg() {
  const args = ffmpegArgs(config);
  log(`ffmpeg ${maskKey(args, config.streamKey).join(' ')}`);
  if (dryRun) return;
  // The key is on ffmpeg's command line (that's how ffmpeg takes an RTMPS URL), and ffmpeg repeats it
  // in its errors, so its output goes through the redactor rather than straight to the terminal.
  ffmpeg = spawn('ffmpeg', args, { stdio: ['ignore', 'pipe', 'pipe'] });
  for (const [from, to] of [[ffmpeg.stdout, process.stdout], [ffmpeg.stderr, process.stderr]]) {
    const redactor = keyRedactor(config.streamKey);
    from.setEncoding('utf8');
    from.on('data', (chunk) => to.write(redactor.push(chunk)));
    from.on('end', () => to.write(redactor.flush()));
  }
  ffmpeg.on('exit', (code, signal) => {
    log(`ffmpeg exited (${signal ?? code})`);
    ffmpeg = null;
    // An unexpected exit (network, ingest refused): the next check starts it again if it should run.
    if (state.running && !stopping) state = { ...state, running: false };
  });
}

/** Stops ffmpeg; resolves once it has exited. SIGINT first, SIGKILL if it hasn't gone in 10 s. */
function stopFfmpeg() {
  if (!ffmpeg) return Promise.resolve();
  stopping = true;
  const child = ffmpeg;
  return new Promise((resolve) => {
    const kill = setTimeout(() => child.kill('SIGKILL'), 10_000);
    child.once('exit', () => {
      clearTimeout(kill);
      stopping = false;
      resolve();
    });
    child.kill('SIGINT'); // ffmpeg finishes the FLV stream cleanly on SIGINT; IVS then reports Stream End
  });
}

async function check() {
  if (session && session.expiresAt - Date.now() < 5 * 60_000) session = await supabase.refresh(session);
  const rows = await supabase.liveFeed();
  const real = realStreams(rows, houseUserId);
  const mine = houseStream(rows, houseUserId);
  if (mine && !/replay loop/i.test(mine.title ?? '')) {
    log(`The house stream is live as ${JSON.stringify(mine.title)}, which doesn't say "replay loop". Stopping.`);
    await stopFfmpeg();
    process.exitCode = 1;
    return false;
  }
  const inHours = withinHours(new Date(), config.hours, config.timeZone);
  const next = decide(state, { inHours, realCount: real.length }, config);
  if (next.action === 'start') {
    const { row, reason } = dryRun
      ? { row: { title: config.title } }
      : await ensureStreamRow({ supabase, userId: houseUserId, session, ...config });
    if (!row) {
      log(`Not starting: ${reason}.`);
      return true;
    }
    log(`Starting the replay loop (${next.reason}) as ${JSON.stringify(row.title)}.`);
    startFfmpeg();
  } else if (next.action === 'stop') {
    log(`Stopping the replay loop (${next.reason}).`);
    stopFfmpeg();
  } else {
    log(`No change: ${next.reason}${inHours ? '' : ' (outside the hours)'}; ${real.length} real live.`);
  }
  state = next.state;
  return true;
}

// The script exits only once ffmpeg has, so a slow ffmpeg can't outlive it and keep broadcasting
// (costing IVS time, with the house stream still in the feed). A second Ctrl+C doesn't skip this.
let shuttingDown = false;
async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  log('Shutting down.');
  await stopFfmpeg();
  process.exit(process.exitCode ?? 0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

log(`Fallback loop ${dryRun ? '(dry run) ' : ''}for house account ${houseUserId}; threshold ${config.threshold} real streams.`);
for (;;) {
  try {
    if (!(await check())) break;
  } catch (error) {
    // A failed check keeps a running loop on until a check succeeds, except outside the hours,
    // which don't need the network to know.
    log(`Check failed: ${error.message}`);
    if (ffmpeg && !withinHours(new Date(), config.hours, config.timeZone)) {
      log('Stopping the replay loop (outside the hours).');
      stopFfmpeg();
      state = initialState;
    }
  }
  await new Promise((resolve) => setTimeout(resolve, config.intervalMs));
}
