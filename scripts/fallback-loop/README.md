# Fallback looping stream (P4-VID-01, #79)

When no teammate is live, a house account streams a recording of Ringward so the feed is never
empty during demo hours. `run.mjs` does it with ffmpeg, under three rules from the ticket:

- **Only during agreed hours** (`FALLBACK_HOURS`), so it stays within the D1 budget.
- **Off when two or more real streams are live.** Once a minute it calls `get_live_feed` through
  the public REST API (publishable key only). Real streams are every live stream except the house
  account's and any titled "replay loop". After a stop it waits for 5 quiet checks in a row
  (`FALLBACK_QUIET_CHECKS`) before starting again, so it doesn't flap.
- **The title says it's a replay loop.** The title lives on the house account's row in `streams`,
  like every stream's; see [Setting the title](#setting-the-title).

A person runs it on a computer with ffmpeg; nothing starts it automatically. It needs the IVS
channel and webhook to be working (D1, #71), the recording (#81) and a house account.

## What it sends

The OBS caps in [`docs/obs-setup.md`](../../docs/obs-setup.md): H.264 main, 720p (720×1280 portrait,
or 1280×720 with `FALLBACK_ORIENTATION=landscape`), 30 fps, CBR 2,500 Kbps, a keyframe every 2 s,
B-frames off, AAC 128 Kbps at 48 kHz. The recording is scaled and letterboxed to that frame and
looped forever (`-stream_loop -1 -re`). The command it runs is printed with the key masked, and
ffmpeg's own output (which repeats the ingest URL when a connection fails) goes through the same
mask. The key is still on ffmpeg's command line, so anyone else logged in to that computer could see
it in the process list: run it on your own machine. Signed in as the house account, it checks the key
is that account's before starting.

Ctrl+C (or SIGTERM) stops ffmpeg cleanly and exits only once ffmpeg has: SIGINT first, SIGKILL after
10 s. That way nothing keeps broadcasting after the script is gone.

## Setup (once)

1. **House account.** Sign up in the app with an email the team controls and a birth date that
   makes it 16+ (`can_stream`). Suggested username: `gametime_replays`. Its password stays in the
   password manager of whoever runs the loop, never in the repo.
2. **Its ingest.** Signed in as the house account, open Go Live → the stream key screen
   (P3-APP-02) and copy the **server URL** and **stream key**. Until that screen exists, call
   `create-live-stream` with the house account's session (`POST {}`), which returns
   `ingest_url` and `stream_key`.
3. **The recording** from P4-GAME-02 (#81): 10–15 minutes of Ringward recorded at the OBS
   settings, saved on the computer that runs the loop (not in the repo).
4. **ffmpeg** on the PATH (`ffmpeg -version`) and Node 24.

## Environment

Set these in the shell that runs it (never in a committed file). The stream key and password
are secrets: don't paste them in chat or on stream.

| Variable | Required | What |
|---|---|---|
| `SUPABASE_URL` | yes | `https://ptswfeemhjkbmhgrjdqj.supabase.co` (or the local stack) |
| `SUPABASE_PUBLISHABLE_KEY` | yes | The public publishable key (the app's `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`) |
| `FALLBACK_VIDEO` | yes | Path to the recording |
| `FALLBACK_INGEST_URL` | yes | The house account's server URL, `rtmps://<endpoint>:443/app/` |
| `FALLBACK_STREAM_KEY` | yes | The house account's stream key (secret) |
| `FALLBACK_HOURS` | yes | Demo hours, e.g. `Mon-Fri 10:00-14:00; Sat 12:00-16:00` (24-hour, end exclusive, no window across midnight) |
| `FALLBACK_TZ` | no | Time zone of the hours, default `America/Los_Angeles` |
| `FALLBACK_HOUSE_USER_ID` | without email | The house account's profile id (to leave its own stream out of the count) |
| `FALLBACK_HOUSE_EMAIL`, `FALLBACK_HOUSE_PASSWORD` | no | Lets the script create or rename the house account's stream row itself (below) |
| `FALLBACK_TITLE` | no | Default `Ringward replay loop: recorded gameplay, not live play`; must contain "replay loop", 1–140 characters |
| `FALLBACK_GAME_ID` | no | Default Ringward (`00000000-0000-4000-a000-000000000001`, decision 025) |
| `FALLBACK_ORIENTATION` | no | `portrait` (default, Ringward) or `landscape` |
| `FALLBACK_THRESHOLD` | no | Real streams that turn it off, default 2 |
| `FALLBACK_QUIET_CHECKS` | no | Checks below the threshold before it restarts after a stop, default 5 |
| `FALLBACK_INTERVAL_S` | no | Seconds between checks, default 60 |

## Run

```bash
node scripts/fallback-loop/run.mjs --dry-run   # prints each minute's decision; no ffmpeg, no writes
node scripts/fallback-loop/run.mjs             # the real thing; Ctrl+C stops ffmpeg and exits
```

Each minute it logs the decision: "Starting the replay loop (0 real streams live)", "Stopping
the replay loop (2 real streams live)", "No change: outside the hours". If a check fails (no
network), a running loop keeps running, except outside the hours, when it stops anyway.

## Setting the title

The feed shows `streams.title` from the house account's row. The video webhook only moves a
`pending` row to `live` (PR #164), so a broadcast needs a pending row **before** ffmpeg starts,
and that row's title is what viewers see. Two ways:

- **The script sets it** (with `FALLBACK_HOUSE_EMAIL` and `FALLBACK_HOUSE_PASSWORD`): before each
  start it signs in as the house account through Supabase Auth and, through the REST API with
  that session, inserts a pending row (`user_id`, `title`, `game_id`, `orientation`: the columns
  the app's Go Live may set), or renames the house account's existing pending or live row to
  `FALLBACK_TITLE`. It can restart on its own all day.
- **A person sets it in the app:** sign in as the house account, Go Live, title it with "replay
  loop" in it (for example "Ringward replay loop: recorded gameplay, not live play"), pick
  Ringward and portrait, then start the script. It refuses to start while the house account has no
  pending or live row, or one whose title doesn't say "replay loop". After a stop (the broadcast
  ended, so the webhook ended the row) it waits until someone taps Go Live again.

Either way, if the house stream is ever live under a title without "replay loop" (for example
someone renamed it), the script stops the broadcast and exits with code 1.

## Cost

IVS Basic charges for input by the hour plus each viewer-hour of delivery (decision 001: input
$0.20/h; delivery $0.036/h SD, $0.072/h HD). Four demo hours a day for five days is at most 20
input hours, about $4, plus delivery. Keep `FALLBACK_HOURS` to the agreed demo hours and record
the real usage in the P4-OPS-04 cost check (#88).

## Tests

`npm run test:scripts` runs `schedule.test.mjs`: hours parsing and time zones, which streams count
as real, the start/stop threshold and the quiet-check wait, the title check, the ffmpeg arguments
and the stream-row logic with a fake Supabase.
