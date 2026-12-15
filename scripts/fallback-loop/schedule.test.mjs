import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkTitle, decide, ffmpegArgs, houseStream, initialState, keyRedactor, localTime, maskKey, parseHours, realStreams, withinHours } from './schedule.mjs';
import { ensureStreamRow } from './supabase.mjs';

const TZ = 'America/Los_Angeles';
// Wed Dec 9, 2026 in Los Angeles (UTC-8): 10:00 local = 18:00Z.
const at = (iso) => new Date(iso);

test('parseHours reads day ranges, lists and single days', () => {
  const [weekdays, weekend] = parseHours('Mon-Fri 10:00-14:00; Sat,Sun 12:30-16:00');
  assert.deepEqual([...weekdays.days].sort(), [1, 2, 3, 4, 5]);
  assert.equal(weekdays.start, 600);
  assert.equal(weekdays.end, 840);
  assert.deepEqual([...weekend.days].sort(), [0, 6]);
  assert.equal(weekend.start, 750);
  assert.deepEqual([...parseHours('Fri-Mon 09:00-10:00')[0].days].sort(), [0, 1, 5, 6]);
});

test('parseHours refuses what it cannot read', () => {
  assert.throws(() => parseHours(''), /empty/);
  assert.throws(() => parseHours('weekdays 10-14'), /can't read/);
  assert.throws(() => parseHours('Mon 14:00-10:00'), /end before/);
  assert.throws(() => parseHours('Mon 22:00-02:00'), /end before/);
  assert.throws(() => parseHours('Funday 10:00-11:00'), /unknown day/);
  assert.throws(() => parseHours('Mon 10:75-11:00'), /bad time/);
});

test('localTime uses the configured time zone', () => {
  assert.deepEqual(localTime(at('2026-12-09T18:00:00Z'), TZ), { day: 3, minute: 600 });
  // 02:00Z on Thursday is still Wednesday evening in Los Angeles.
  assert.deepEqual(localTime(at('2026-12-10T02:00:00Z'), TZ), { day: 3, minute: 1080 });
});

test('withinHours: start inclusive, end exclusive, right days only', () => {
  const hours = parseHours('Mon-Fri 10:00-14:00');
  assert.equal(withinHours(at('2026-12-09T17:59:00Z'), hours, TZ), false); // 09:59
  assert.equal(withinHours(at('2026-12-09T18:00:00Z'), hours, TZ), true); // 10:00
  assert.equal(withinHours(at('2026-12-09T21:59:00Z'), hours, TZ), true); // 13:59
  assert.equal(withinHours(at('2026-12-09T22:00:00Z'), hours, TZ), false); // 14:00
  assert.equal(withinHours(at('2026-12-12T19:00:00Z'), hours, TZ), false); // Saturday 11:00
});

const HOUSE = 'house-id';
const row = (streamer_id, title = 'Ringward ranked') => ({ streamer_id, title });

test('realStreams leaves out the house account and anything titled as a replay loop', () => {
  const rows = [row(HOUSE, 'Ringward replay loop'), row('a'), row('b', 'My REPLAY LOOP'), row('c')];
  assert.deepEqual(realStreams(rows, HOUSE).map((r) => r.streamer_id), ['a', 'c']);
  assert.equal(houseStream(rows, HOUSE).title, 'Ringward replay loop');
  assert.equal(houseStream([row('a')], HOUSE), null);
});

test('decide starts inside the hours with fewer than two real streams', () => {
  assert.equal(decide(initialState, { inHours: true, realCount: 0 }).action, 'start');
  assert.equal(decide(initialState, { inHours: true, realCount: 1 }).action, 'start');
  assert.equal(decide(initialState, { inHours: true, realCount: 2 }).action, 'none');
  assert.equal(decide(initialState, { inHours: false, realCount: 0 }).action, 'none');
});

test('decide stops at two or more real streams, and outside the hours', () => {
  const running = { running: true, quietChecks: 0, heldOff: false };
  assert.equal(decide(running, { inHours: true, realCount: 2 }).action, 'stop');
  assert.equal(decide(running, { inHours: true, realCount: 5 }).action, 'stop');
  assert.equal(decide(running, { inHours: true, realCount: 1 }).action, 'none');
  const outside = decide(running, { inHours: false, realCount: 0 });
  assert.equal(outside.action, 'stop');
  assert.equal(outside.state.running, false);
});

test('decide waits for quiet checks before restarting after a stop for real streams', () => {
  const opts = { threshold: 2, quietChecks: 3 };
  let { state, action } = decide({ running: true, quietChecks: 0, heldOff: false }, { inHours: true, realCount: 2 }, opts);
  assert.equal(action, 'stop');
  const actions = [];
  for (const realCount of [1, 1, 2, 1, 0, 1]) {
    ({ state, action } = decide(state, { inHours: true, realCount }, opts));
    actions.push(action);
  }
  // Two quiet checks, then busy again resets the count; three quiet checks in a row restart it.
  assert.deepEqual(actions, ['none', 'none', 'none', 'none', 'none', 'start']);
});

test('decide honours a custom threshold', () => {
  assert.equal(decide({ running: true, quietChecks: 0, heldOff: false }, { inHours: true, realCount: 2 }, { threshold: 3 }).action, 'none');
});

test('checkTitle insists the title says replay loop', () => {
  assert.equal(checkTitle('Ringward replay loop: recorded gameplay'), 'Ringward replay loop: recorded gameplay');
  assert.throws(() => checkTitle('Ringward live!'), /replay loop/);
  assert.throws(() => checkTitle(undefined), /replay loop/);
  assert.throws(() => checkTitle(`replay loop ${'x'.repeat(140)}`), /1–140/);
});

test('ffmpegArgs loops the file at the OBS caps and masks the key in logs', () => {
  const args = ffmpegArgs({ video: 'clip.mp4', ingestUrl: 'rtmps://abc.global-contribute.live-video.net:443/app/', streamKey: 'sk_secret' });
  const after = (flag) => args[args.indexOf(flag) + 1];
  assert.equal(after('-stream_loop'), '-1');
  assert.ok(args.includes('-re'));
  assert.match(after('-vf'), /^scale=720:1280:/);
  assert.equal(after('-b:v'), '2500k');
  assert.equal(after('-maxrate'), '2500k');
  assert.equal(after('-g'), '60'); // 2 s at 30 fps
  assert.equal(after('-b:a'), '128k');
  assert.equal(after('-ar'), '48000');
  assert.equal(args.at(-1), 'rtmps://abc.global-contribute.live-video.net:443/app/sk_secret');
  assert.match(ffmpegArgs({ video: 'v', ingestUrl: 'rtmps://x/app', streamKey: 'k', orientation: 'landscape' }).join(' '), /scale=1280:720:.* rtmps:\/\/x\/app\/k$/);
  const masked = maskKey(args, 'sk_secret').join(' ');
  assert.doesNotMatch(masked, /sk_secret/);
  assert.match(masked, /app\/••••••••$/);
});

function fakeSupabase(active) {
  const calls = [];
  return {
    calls,
    activeStream: async () => active,
    renameStream: async (...a) => calls.push(['rename', ...a]),
    createStream: async (token, r) => {
      calls.push(['create', token, r]);
      return { id: 'new', status: 'pending', title: r.title };
    },
  };
}

const TITLE = 'Ringward replay loop';
const args = (supabase, session) => ({ supabase, userId: HOUSE, session, title: TITLE, gameId: 'g', orientation: 'portrait' });

test('ensureStreamRow creates a pending row with the replay title when signed in', async () => {
  const supabase = fakeSupabase(null);
  const { row } = await ensureStreamRow(args(supabase, { accessToken: 't' }));
  assert.equal(row.title, TITLE);
  assert.deepEqual(supabase.calls, [['create', 't', { user_id: HOUSE, title: TITLE, game_id: 'g', orientation: 'portrait' }]]);
});

test('ensureStreamRow renames an existing row when signed in, and only checks when not', async () => {
  const signedIn = fakeSupabase({ id: 's1', status: 'pending', title: 'Testing' });
  assert.equal((await ensureStreamRow(args(signedIn, { accessToken: 't' }))).row.title, TITLE);
  assert.deepEqual(signedIn.calls, [['rename', 't', 's1', TITLE]]);

  const wrong = await ensureStreamRow(args(fakeSupabase({ id: 's1', status: 'pending', title: 'Testing' })));
  assert.equal(wrong.row, null);
  assert.match(wrong.reason, /doesn't say "replay loop"/);

  const ok = await ensureStreamRow(args(fakeSupabase({ id: 's1', status: 'pending', title: 'Old replay loop' })));
  assert.equal(ok.row.id, 's1');

  const none = await ensureStreamRow(args(fakeSupabase(null)));
  assert.equal(none.row, null);
  assert.match(none.reason, /tap Go Live/);
});

test('ffmpeg output never shows the stream key, even split across writes', () => {
  const r = keyRedactor('sk_secret');
  const url = 'rtmps://abc.global-contribute.live-video.net:443/app/sk_secret';
  // ffmpeg's error when the ingest refuses the connection, arriving in three pieces
  let out = r.push(`[tls] Error in the pull function.\n${url.slice(0, 50)}`);
  out += r.push(`${url.slice(50)}: I/O er`);
  out += r.push('ror\nframe=  120 fps= 30\r');
  out += r.flush();
  assert.doesNotMatch(out, /sk_secret/);
  assert.equal(out, '[tls] Error in the pull function.\nrtmps://abc.global-contribute.live-video.net:443/app/••••••••: I/O error\nframe=  120 fps= 30\r');
  // progress lines (\r) pass through as they come
  assert.equal(r.push('frame=  150\r'), 'frame=  150\r');
  assert.equal(r.push('no newline yet'), '');
  assert.equal(r.flush(), 'no newline yet');
});
