# 028. Stream caps (Basic, 720p, 4 hours) and cutting off over-cap broadcasts

- **Status:** Decided. Not yet tried against IVS: the AWS account is waiting on verification
- **Date:** Dec 9, 2026 (amended the same day: unclaimed broadcasts; Dec 21, 2026: End stream; and proposed
  Dec 31, 2026: reconnects, below)
- **Decided by:** Sudip (owner of P3-VID-03 #61 and P3-DATA-01 #53); Reece reviews in the PR

## Context
Risk #2 in the product plan is streaming cost. Decision 001 picked Amazon IVS on a budget of
about 125 broadcast hours for the quarter (4 streamers × 3 h a week × 10 weeks, plus a 5-hour
demo day), costed on a **Basic** channel, and left the channel type and the caps to #61.
#53 needs a duration cap to end live streams whose end event never arrives.

Facts from the IVS docs (low-latency user guide, "Streaming configuration" and "Service quotas",
read Dec 9, 2026):
- A Basic channel doesn't transcode: viewers get the streamer's one rendition. Its input is capped
  at 3.5 Mbps above 480p (up to 1080p) and 1.5 Mbps at 480p; over the cap the stream "probably
  will disconnect immediately". This cap is enforced by IVS, not by us.
- IVS takes H.264 video and AAC-LC audio (96–320 Kbps, 44.1 or 48 kHz), asks for CBR and a
  2-second keyframe interval (stream start takes about 6–7 s at 2 s), and accepts up to 60 fps.
- Ingest is `rtmps://<ingest endpoint>:443/app/` with a stream key like `sk_us-west-2_…`.
- IVS has **no maximum broadcast length** setting or quota. A broadcast runs, and is billed, until
  OBS stops or someone calls `StopStream`.

## Decision
**Caps**
- **Channel type Basic, latency mode Low.** `create-live-stream` already creates every channel
  this way (`createChannel` in `supabase/functions/_shared/ivs.ts`, checked by `ivs.test.ts`).
- **720p30 output at 2,500 Kbps video CBR + 128 Kbps AAC audio**, 2-second keyframes, H.264
  Main. About 2.6 Mbps in all, so OBS's bitrate swings stay under Basic's 3.5 Mbps. The canvas
  follows decision 011; `docs/obs-setup.md` has the settings.
- **4 hours maximum per stream.** A normal session is 1–3 h; 125 h for the quarter is about
  $25 of Basic input plus $27–54 of delivery (decision 001), and a forgotten OBS left running
  overnight would otherwise add about 8 h of input per night. A demo-day streamer who needs longer
  starts a new stream. The value is one function, `private.max_stream_duration()`
  (migration `20261209000100_stream_housekeeping.sql`).
- **A pending stream (Go Live, no video) ends after 30 minutes** (`private.pending_stream_timeout()`).

**Housekeeping (#53)**
- pg_cron job `stream-housekeeping` runs `private.run_stream_housekeeping()` every minute, like
  decision 027's viewer counts. It ends pending streams older than 30 minutes and live streams
  past the cap (only those with a provider session, `playback_id`, so the local seed's live
  streams stay live). Each step only updates rows that still match, so it is idempotent.
- **Cutting off the broadcast at IVS:** the same run sends the over-cap channel ARNs through
  `pg_net` to a new Edge Function, `stop-streams`, which calls the existing `stopStream` in
  `_shared/ivs.ts`. It is refused without the header `x-gametime-housekeeping-secret`.
  The job keeps asking for 10 minutes after the cut-off (`private.provider_stop_window()`), which
  retries a failed call and also catches OBS's automatic reconnect, unless the streamer has
  started a new stream in the app since. `StopStream` on an idle channel is a no-op.

## Why
- **pg_net to an Edge Function** keeps the AWS keys in one place (function secrets, #71) and
  reuses the signed IVS client that already has tests. Rejected:
  - calling IVS from SQL: SigV4 signing in plpgsql, and the AWS secret in Vault as well;
  - an EventBridge Scheduler or Lambda in AWS: a second place for the rules, and AWS changes we
    can't make while the account is unverified;
  - rotating the stream key at the cap: it does stop OBS for good, but the streamer then has to
    paste a new key, which breaks decision 006's persistent key;
  - a cron Edge Function that does everything: the rules then aren't in SQL, where the pgTAP tests
    cover the rest of the lifecycle (`apply_stream_event`).
- A shared secret header matches `video-webhook`; the function only stops channels, so the worst
  a leaked secret does is end broadcasts early.

## Consequences
- **Setup, before the job can stop anything on the hosted project (Reece, or Sudip with
  approval):**
  1. Push the migration (`npx supabase db push --remote`); it enables `pg_net` and schedules the
     job. Without the next steps the job still ends rows but sends nothing.
  2. Make a random secret (for example `openssl rand -hex 32`) and keep it in a password manager.
  3. Set it as a function secret: `npx supabase secrets set STREAM_HOUSEKEEPING_SECRET=<value>`
     (the IVS secrets from #71 are needed too).
  4. Deploy: `npx supabase functions deploy stop-streams` (`verify_jwt = false` comes from
     `config.toml`).
  5. In the SQL editor, store the same secret and the project URL in Vault:
     `select vault.create_secret('<value>', 'stream_housekeeping_secret');` and
     `select vault.create_secret('https://ptswfeemhjkbmhgrjdqj.supabase.co', 'project_url');`
  6. Check: `select * from cron.job_run_details where command like '%stream_housekeeping%' order
     by start_time desc limit 5;` and the function's logs after a capped test stream.
- **Not verified live.** Nothing here has run against IVS yet; the first live test (P3-VID-04)
  should run a channel past a temporarily lowered cap and check that OBS is cut off.
- A cut-off OBS reconnects on its own by default and starts a new IVS session that matches no
  stream. The 10-minute stop window catches that, and so does the amendment below at any time.
- The app can tell a capped stream by `ended_at - started_at >= 4 h`; the "Stream ended" copy in
  `docs/obs-setup.md` covers it. Changing the cap means a migration that replaces the function and
  an update to `docs/obs-setup.md`.
- Measured values (time to first frame, latency, the reconnect window) still wait on the live
  test; `docs/obs-setup.md` keeps them marked.

## Amendment (Dec 9, 2026): `video-webhook` stops unclaimed broadcasts
**Context.** Two broadcasts were billed with nobody able to watch them: OBS reconnecting after the
cap's 10-minute stop window, and OBS started before Go Live (#60's known gap: the start event
found no pending stream, so the stream the app made a moment later stayed pending for good).

**Decision.** `apply_stream_event` (replaced by migration `20261209000500_unclaimed_broadcasts.sql`)
tells two "no stream to start" cases apart:
- `unclaimed_broadcast`: the streamer has **no pending or live stream**. `video-webhook` then calls
  IVS `StopStream` on the channel. A failed stop is a 500, so EventBridge retries.
- `no_pending_stream`: the streamer **has** a pending or live stream. This is a delayed start
  from an older broadcast (or one from long before Go Live), and nothing is stopped.

A late repeat of a broadcast already recorded on a stream stays `duplicate` and is never stopped.

**Why this rule.** `StopStream` stops whatever is on the channel right now, not one session, so a
stale start must never reach it while a real stream exists. Comparing the event's IVS stream id
with the channel's current one would be exact, but needs IVS `GetStream`, another IAM permission
and another call on every start. "The streamer has no pending or live stream" needs only the row
the function already locks. The cost is that a stale start can stop a channel that is broadcasting
with no stream in the app, which is a broadcast we want stopped anyway.

**Consequences.**
- OBS started before Go Live is cut off within seconds of its start event. OBS's automatic
  reconnect then starts a new session; once the streamer has tapped Go Live, that start finds
  the pending stream and goes live. If OBS gives up retrying first, the streamer clicks Start
  Streaming again. So tapping Go Live first is still the smooth path, and nothing stays stuck
  in pending (housekeeping ends it after 30 minutes anyway). The cut-off broadcast's end event
  must not end that pending stream: since migration `20261230000300`, a start that no stream took
  is kept in `private.unmatched_broadcasts` and its end is ignored.
- `video-webhook` now needs the IVS secrets (`IVS_AWS_ACCESS_KEY_ID`, `IVS_AWS_SECRET_ACCESS_KEY`,
  optional `IVS_AWS_REGION`) as well as `VIDEO_WEBHOOK_SECRET`. Set them before deploying it
  (`npx supabase secrets set …` applies to every function in the project), and redeploy it with
  `npx supabase functions deploy video-webhook`. It refuses to start without them.
- Not verified live: the first OBS → IVS test (P3-VID-04) should start OBS before Go Live and
  check that it's cut off, then tap Go Live and check that the reconnect goes live.

## Amendment (Dec 21, 2026): End stream stops the broadcast too
**Context.** Reece's review of #193 found one more broadcast billed with nobody watching: a
streamer presses End stream and leaves OBS running. `end_my_stream` ended our row only. The job
stopped channels only at the cap, and the webhook acts only when a broadcast starts.

**Decision.** `end_my_stream` (replaced by migration `20261221000300_end_stream_stops_broadcast.sql`)
records the stream in `private.stream_stop_requests` and posts its channel to `stop-streams` right
away. `private.channels_to_stop()` includes those streams, so the job repeats the request every
minute for the same 10-minute window. OBS reconnecting is an unclaimed broadcast, which the webhook
stops. A streamer with a new pending or live stream is never cut off by the old one's repeats.

**Why.**
- Only streams the streamer ended are stopped, not every ended one: when a connection drops, the
  webhook ends the stream, and there is no broadcast left to stop.
- Asking at once, not on the job's next run, narrows the gap in which a quick new Go Live would
  leave the old broadcast running. If the request can't be queued, the stream still ends.
- Rejected: an Edge Function the app calls, because a closed app or a lost connection would skip it.

**Consequences.**
- No new setup: it uses the same Vault secrets and `stop-streams` deploy as above. Until those are
  done, End stream ends the row and sends nothing.
- If the first request fails and the streamer goes live again within a minute, the old broadcast
  isn't stopped. They have to restart OBS for the new stream to go live, as before.
- Not verified live: the first OBS → IVS test (P3-VID-04) should press End stream with OBS running
  and check that OBS is cut off, and again when it reconnects.

## Amendment (proposed Dec 31, 2026, for Reece to confirm): a reconnect that starts before the old end
**Context.** OBS drops and reconnects, and the new broadcast's start event arrives before the old
one's end. The old stream is still live, so the start is `no_pending_stream`. Then the old end ends
the stream, and the new broadcast ran on, billed, with no stream attached.

**Decision.** The broadcast is stopped. `private.unmatched_broadcasts` now keeps each broadcast's
start and end times (migration `20261231000100_reconnect_before_end.sql`). When an end leaves the
streamer with no pending or live stream while a broadcast that started later hasn't ended,
`apply_stream_event` returns `unclaimed_broadcast`, and `video-webhook` stops the channel.

**Why.**
- In the usual order (end, then start) the same reconnect is already stopped as unclaimed. The
  result shouldn't depend on which event arrives first.
- Nothing is stopped while the streamer has a pending or live stream, the same rule as above.
- Not chosen now: handing the stream to the new broadcast, so a short drop doesn't end it. That
  would be better for streamers, but it needs a grace period for the usual order too, and the
  wireframes' 60 s reconnect window still waits on the live test (`docs/obs-setup.md`).

**Consequences.**
- After a drop the stream ends and OBS is cut off, in either order. The streamer taps Go Live again.
- If the new broadcast's end event never arrives, a repeat of the old end can stop the channel again.
  That happens only with no pending or live stream, so there is nothing to cut off.
- `video-webhook` behaves as before, so this needs only the migration.
- Not verified live: P3-VID-04 should drop OBS's connection and check both the stream and the channel.
