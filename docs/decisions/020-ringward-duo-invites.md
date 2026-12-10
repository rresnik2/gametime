# 020. Ringward duo invites: one-time codes claimed through a database function

- **Status:** Proposed (in PR #146, parked until Phase 3 by [decision 021](021-sound-in-phase-2-duo-parked.md); decided when #146 merges)
- **Date:** Dec 2, 2026
- **Decided by:** Sudip (game owner), in the P2-GAME-08 PR (#105); Reece reviews the migration

## Context
Online duo (P2-GAME-08) says "the host panel makes an invite link; a signed-in partner who opens it
is saved as `game_sessions.partner_id`". The P2-DATA-08 schema lets only the host update
`game_sessions`, and only the host and `partner_id` may use `ringward-duo:<stream_id>`, so a friend
can neither save themselves as the partner nor ask the host to do it before they are the partner.

## Decision
- A new table `ringward_invites` (one row per session: `stream_id`, `code`) that clients can't read
  or write at all, and three `security definer` functions
  (migration `20261209000100_ringward_duo_invites.sql`, tests `supabase/tests/ringward_invites.test.sql`):
  - `create_ringward_invite(stream_id)`: the host of a pending or live stream gets a fresh
    64-character random code; the previous code stops working. A code expires 24 hours after it
    was made (added Dec 9, 2026 after Reece's review).
  - `claim_ringward_partner(stream_id, code)`: a signed-in, non-anonymous user who isn't the host
    becomes `partner_id` while the stream is pending or live and the code matches. The code is
    used up; the same partner opening the link again (a reload) succeeds without it. A newer link
    claimed by someone else replaces the partner.
  - `remove_ringward_partner(stream_id)`: the host clears the partner and any unused code.
- The link is the game page with `?join=<stream_id>&code=<code>`.

## Why
- It matches the ticket: opening the link signed in is all the partner does.
- The codes are not a column of `game_sessions` because anyone may read the sessions of live
  streams (the app needs `raids_enabled`), which would publish the code.
- One-time codes mean a link that leaks after it was used lets nobody in.
- Rejected: the host typing the partner's username into the panel (an extra step for the
  streamer, mid-stream, and usernames are public, so it proves nothing about who opens the link);
  a column-level `select` revoke on `game_sessions` (breaks `select *` for every client).

## Consequences
- The migration must be pushed to the hosted project after the PR merges.
- Realtime checks channel policies when a client joins (and on token refresh), so a removed
  partner's already-open tab can stay subscribed until it reconnects. The host ignores input that
  doesn't carry the current partner's user id; that id is the sender's own claim, so a removed
  partner who edits their client could still steer P2 until their token refreshes (at most an hour).
  Acceptable for a friend's seat in a game; revisit if duo ever has stakes.
- **Realtime budget** (checked against Supabase's docs Dec 9, 2026): each broadcast counts as one
  message sent plus one per subscriber that receives it, so every duo message counts twice. Free
  includes 2 million messages a month and allows 100 messages a second per project; Pro includes
  5 million ($2.50 per extra million) and 2,500 a second. Duo sends the host's snapshots at 20 Hz
  during a round and the partner's input at up to 30 Hz while it changes, so a round can reach
  about 100 counted messages a second, the whole Free per-second limit, which raids share.
  Between rounds the host sends only changed snapshots (or every 500 ms), and the partner sends
  only changed input (or every 250 ms), so a still partner and the title card cost about 12 a
  second. An hour of steady duo play is roughly 360,000 counted messages, so Free covers about
  5–6 hours of duo a month. **Before duo ships (Phase 3), Reece decides** whether that fits the plan
  or duo's rates come down (for example 15 Hz snapshots).
