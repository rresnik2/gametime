# 020. Ringward duo invites: one-time codes claimed through a database function

- **Status:** Decided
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
  (migration `20261203000000_ringward_duo_invites.sql`, tests `supabase/tests/ringward_invites.test.sql`):
  - `create_ringward_invite(stream_id)`: the host of a pending or live stream gets a fresh
    64-character random code; the previous code stops working.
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
