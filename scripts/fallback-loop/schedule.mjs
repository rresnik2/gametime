// Pure logic for the fallback loop (P4-VID-01, #79): demo hours, which live streams count as
// real, and whether the loop should be on. No I/O here, so `npm run test:scripts` covers it.

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Titles that mark a stream as a recording, never as live play. */
export const REPLAY_TITLE = /replay loop/i;

/**
 * Parses demo hours such as "Mon-Fri 10:00-14:00; Sat 12:00-16:30" into windows.
 * Days are a single day, a range (Mon-Fri) or a comma list (Mon,Wed,Fri). Times are 24-hour
 * local times in the configured time zone; the end is exclusive and must be after the start
 * (no windows across midnight).
 */
export function parseHours(spec) {
  if (typeof spec !== 'string' || !spec.trim()) throw new Error('FALLBACK_HOURS is empty');
  return spec
    .split(';')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const match = /^([A-Za-z,-]+)\s+(\d{1,2}):(\d{2})-(\d{1,2}):(\d{2})$/.exec(part);
      if (!match) throw new Error(`can't read hours "${part}" (want e.g. "Mon-Fri 10:00-14:00")`);
      const [, dayText, h1, m1, h2, m2] = match;
      const start = minutes(h1, m1, part);
      const end = minutes(h2, m2, part);
      if (end <= start) throw new Error(`hours "${part}" end before they start`);
      return { days: parseDays(dayText, part), start, end };
    });
}

function minutes(h, m, part) {
  const hour = Number(h);
  const minute = Number(m);
  if (hour > 24 || minute > 59 || (hour === 24 && minute > 0)) throw new Error(`bad time in "${part}"`);
  return hour * 60 + minute;
}

function dayIndex(name, part) {
  const index = DAYS.findIndex((d) => d.toLowerCase() === name.toLowerCase());
  if (index < 0) throw new Error(`unknown day "${name}" in "${part}" (use ${DAYS.join(', ')})`);
  return index;
}

function parseDays(text, part) {
  const days = new Set();
  for (const item of text.split(',')) {
    const [from, to] = item.split('-');
    const a = dayIndex(from, part);
    if (to === undefined) {
      days.add(a);
      continue;
    }
    const b = dayIndex(to, part);
    for (let d = a; ; d = (d + 1) % 7) {
      days.add(d);
      if (d === b) break;
    }
  }
  return days;
}

/** Day of week (0 = Sunday) and minutes since midnight of `date` in `timeZone`. */
export function localTime(date, timeZone) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(date)
      .map((p) => [p.type, p.value]),
  );
  return { day: DAYS.indexOf(parts.weekday), minute: Number(parts.hour) * 60 + Number(parts.minute) };
}

export function withinHours(date, windows, timeZone) {
  const { day, minute } = localTime(date, timeZone);
  return windows.some((w) => w.days.has(day) && minute >= w.start && minute < w.end);
}

/**
 * Live streams that count as real play: not the house account's, and not titled as a replay
 * loop (so a second house account or a teammate's own loop never keeps this one off the air).
 * `rows` are `get_live_feed` rows.
 */
export function realStreams(rows, houseUserId) {
  return rows.filter((row) => row.streamer_id !== houseUserId && !REPLAY_TITLE.test(row.title ?? ''));
}

/** The house account's live row, if the feed lists one. */
export function houseStream(rows, houseUserId) {
  return rows.find((row) => row.streamer_id === houseUserId) ?? null;
}

export const initialState = { running: false, quietChecks: 0, heldOff: false };

/**
 * One check, once a minute. Returns the next state and what to do:
 * - 'start'  inside the hours and fewer than `threshold` real streams live
 * - 'stop'   outside the hours, or `threshold` or more real streams live
 * - 'none'   nothing changes
 * After a stop for real streams, the loop waits for `quietChecks` checks in a row below the
 * threshold before starting again, so one streamer dropping for a minute doesn't flap it.
 */
export function decide(state, { inHours, realCount }, { threshold = 2, quietChecks = 5 } = {}) {
  const busy = realCount >= threshold;
  if (!inHours) {
    return { state: { running: false, quietChecks: 0, heldOff: false }, action: state.running ? 'stop' : 'none', reason: 'outside the hours' };
  }
  if (busy) {
    return {
      state: { running: false, quietChecks: 0, heldOff: true },
      action: state.running ? 'stop' : 'none',
      reason: `${realCount} real streams live`,
    };
  }
  if (state.running) return { state, action: 'none', reason: 'running' };
  const quiet = state.quietChecks + 1;
  if (state.heldOff && quiet < quietChecks) {
    return { state: { ...state, quietChecks: quiet }, action: 'none', reason: `waiting (${quiet}/${quietChecks} quiet checks)` };
  }
  return { state: { running: true, quietChecks: 0, heldOff: false }, action: 'start', reason: `${realCount} real streams live` };
}

/** The title is set on the app's stream row; refuse anything that doesn't say it's a replay. */
export function checkTitle(title) {
  if (typeof title !== 'string' || !REPLAY_TITLE.test(title)) {
    throw new Error(`stream title must say "replay loop" (got ${JSON.stringify(title)})`);
  }
  if (title.length < 1 || title.length > 140) throw new Error('stream title must be 1–140 characters');
  return title;
}

/**
 * ffmpeg arguments: loop the recording forever at the OBS caps in docs/obs-setup.md (720p,
 * 30 fps, CBR 2500 Kbps, 2 s keyframes, H.264 main, AAC 128 Kbps 48 kHz), letterboxed to the
 * orientation's 720p frame. B-frames are off, the safe choice for low-latency HLS until D1
 * confirms what IVS accepts.
 */
export function ffmpegArgs({ video, ingestUrl, streamKey, orientation = 'portrait' }) {
  const [w, h] = orientation === 'landscape' ? [1280, 720] : [720, 1280];
  const target = ingestUrl.endsWith('/') ? `${ingestUrl}${streamKey}` : `${ingestUrl}/${streamKey}`;
  return [
    '-hide_banner', '-loglevel', 'warning', '-nostdin',
    '-re', '-stream_loop', '-1', '-i', video,
    '-vf', `scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2,fps=30`,
    '-c:v', 'libx264', '-preset', 'veryfast', '-profile:v', 'main', '-pix_fmt', 'yuv420p',
    '-b:v', '2500k', '-minrate', '2500k', '-maxrate', '2500k', '-bufsize', '5000k',
    '-x264-params', 'nal-hrd=cbr', '-bf', '0',
    '-g', '60', '-keyint_min', '60', '-sc_threshold', '0',
    '-c:a', 'aac', '-b:a', '128k', '-ar', '48000', '-ac', '2',
    '-f', 'flv', target,
  ];
}

/** For logs: the same arguments with the stream key hidden. */
export function maskKey(args, streamKey) {
  return args.map((a) => (streamKey && a.includes(streamKey) ? a.replace(streamKey, '••••••••') : a));
}

/**
 * Hides the stream key in ffmpeg's own output, which repeats the ingest URL when a connection fails.
 * ffmpeg writes progress lines ending in `\r`, so output is passed on a line at a time (split at
 * `\r` or `\n`) and a key can never be split across two writes. `push` returns what can be written
 * now; `flush` returns the rest.
 */
export function keyRedactor(streamKey) {
  let pending = '';
  const redact = (text) => (streamKey ? text.split(streamKey).join('••••••••') : text);
  return {
    push(chunk) {
      pending += chunk;
      const end = Math.max(pending.lastIndexOf('\n'), pending.lastIndexOf('\r'));
      if (end < 0) return '';
      const ready = pending.slice(0, end + 1);
      pending = pending.slice(end + 1);
      return redact(ready);
    },
    flush() {
      const rest = pending;
      pending = '';
      return redact(rest);
    },
  };
}
