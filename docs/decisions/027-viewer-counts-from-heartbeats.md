# 027. Viewer counts from heartbeats, not Realtime Presence

- **Status:** Decided
- **Date:** Dec 8, 2026
- **Decided by:** Reece (owner of #23 since Dec 8, 2026), as the ticket's spike fallback.
  Replaces [003](003-viewer-count.md)

## Context
Decision 003 planned to count viewers with Realtime Presence on each stream's channel and write a
snapshot to `streams.viewer_count`. The ticket's spike asked whether the server can read Presence.
It can't, except by joining the channel like a client: Supabase documents Presence only for
subscribers, with no HTTP endpoint for a channel's state. A once-a-minute job would have to open a
WebSocket and join every live stream's channel, which is slow, uses Realtime connections and
can't be tested in the database tests.

## Decision
- The player on screen calls `public.heartbeat_stream(target_stream, anon_key)` every 20 s
  (`src/features/feed/viewer-heartbeat.ts`). Signed in, the viewer is the user; signed out, a
  random id the device keeps. A viewer counts on one stream at a time; a streamer watching their
  own stream doesn't count; only live streams take heartbeats.
- Rows live in `public.stream_viewers` (no client access). A pg_cron job runs
  `private.snapshot_viewer_counts()` every 30 s: viewers seen in the last 45 s become
  `streams.viewer_count`, the highest count is kept in `streams.peak_viewer_count` (for the
  end-of-stream summary, P3-APP-04), and older rows are deleted.
- The card's count updates from the snapshot: the feed already applies `streams` updates it
  receives over Realtime. So a card's count can lag by up to about a minute.

## Why
- All SQL, so the pgTAP tests cover it (`supabase/tests/viewer_counts.test.sql`), and no extra
  service or connection.
- Only changed rows are updated, so Realtime sends nothing when counts hold steady.

## Consequences
- **Signed-out viewers can inflate a count:** anyone can send heartbeats with made-up ids. Fine
  for a class project; if it matters, count signed-in viewers only or rate-limit by IP in an Edge
  Function.
- Each viewer sends 3 requests a minute while watching; that's within the free plan for a class
  demo, and the interval is one constant.
- A stream nobody has watched keeps its count, so the local seed's counts (1,243 and so on) stay
  until someone watches that stream locally. Real streams start at 0.
- If live Presence is wanted later (avatars of who's watching, chat), it can sit beside this.
