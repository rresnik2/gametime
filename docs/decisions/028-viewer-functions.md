# 028. Viewer actions go through Edge Functions with a cooldown in Postgres

- **Status:** Proposed (Sudip, in PR for #107; Reece confirms in review)
- **Date:** Dec 9, 2026
- **Decided by:** Sudip (owner of P3-DATA-07 and P3-DATA-09)

## Context
Viewers act on a game's host through Realtime (a Ringward launch, later a Biosphere omen), but a
broadcast payload is whatever the client sends, so viewers can't send to the host themselves
(decision 010, docs/game/hosting-and-interaction.md). The tickets ask for an Edge Function that
checks the viewer and sends for them, with a per-viewer cooldown. An Edge Function instance can
start cold for any request, so a cooldown kept in memory would reset at random.

## Decision
- One shared pipeline, `supabase/functions/_shared/viewer-action.ts`, runs the checks in a fixed
  order (signed in, not anonymous, request fields, stream live, the host's switch, not blocked,
  has a username, cooldown) and answers `{ result }` with a reason; each function only adds its
  fields, switch, channel and message.
- The cooldown lives in `private.viewer_cooldowns`, claimed atomically by
  `public.claim_viewer_cooldown(viewer, cooldown, seconds)` (service role only, security
  invoker). It's claimed last, so a refused request doesn't use up the viewer's turn.
- The function sends with Realtime's HTTP broadcast endpoint and the service role key, which
  bypasses the channel's send policy (only the streamer may send there).
- The message is the one the host already reads. For Ringward that's event `launch` with
  `{ request_id, viewer_id, username, slot }` (PR #145, `raids.ts`), so the issue's
  `{ slot, by }` is sent as `username`; `request_id` lets the app match the host's
  `launch_result`. The Biosphere Realm has no host listener yet, so `biosphere-omen` follows
  its ticket: event `omen` (the adapter's action) with `{ request_id, viewer_id, kind, kingdom,
  by }`.

## Why
- A table survives cold starts and many instances; one upsert with a `where` clause makes two
  requests at once claim it only once. It's all SQL, so pgTAP covers it.
- Rejected: an in-memory map (resets on cold start, not shared between instances); Realtime
  Presence or a KV service (not testable in the database tests, one more thing to run).
- Reading `blocks` with the service role answers the same question as `private.is_blocked_by()`,
  which the Data API doesn't serve.

## Consequences
- Every viewer action costs a few database round trips; fine for a class demo.
- The cooldowns table keeps one row per viewer and function; nothing deletes old rows. Small, but
  a cleanup job could be added if it grows.
- If the broadcast fails after the cooldown is claimed, the viewer waits out the cooldown anyway.
- The host still checks everything again (round on, queue, its own cooldown).
