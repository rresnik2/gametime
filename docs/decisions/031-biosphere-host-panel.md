# 031. The Biosphere Realm hosts from a panel in its own window, with supabase-js vendored

- **Status:** Proposed (Sudip, in the P3-GAME-08 PR; Reece confirms in review)
- **Date:** Dec 9, 2026
- **Decided by:** Sudip, for #132

## Context
P3-GAME-08 (#132) makes The Biosphere Realm's page host a GameTime stream the way Ringward's does
(P2-GAME-06): sign in with the streamer's account, find their stream, create or reuse its
`game_sessions` row, join `biosphere:<stream_id>` and take viewer omens. Ringward is a Vite app, so
it imports `@supabase/supabase-js` from npm, reads `VITE_SUPABASE_*` at build time, and keeps its
host panel out of the stream by placing it outside the 9:16 column that a portrait OBS crop keeps.
The Biosphere Realm is a plain static page with no install step (decision 014, P3-GAME-06), it
streams landscape and full screen, so a panel anywhere on the page would be captured.

## Decision
- **The host panel opens in a window of its own** (H). An OBS Window Capture of the game window
  never shows the streamer's email, the sign-in form or the switches. The connection lives in the
  game page; closing the panel's window keeps it, and H opens it again.
- **supabase-js 2.119.0's browser build is vendored** in `games/the-biosphere-realm/vendor/` (MIT,
  licence next to it), the version the app uses, and loaded only when the streamer opens the panel
  or a sign-in is already kept in the tab. No CDN at runtime and no install step.
- **The public settings come from the build:** `build-web.mjs` writes `src/host-config.js` from
  `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` and refuses a secret or service-role key. The repo
  copy is empty, so host features stay off until a build has them.
- **Messages on `biosphere:<stream_id>`:** in `omen` `{ request_id, viewer_id, kind, kingdom, by }` (from `biosphere-omen`,
  P3-DATA-09); out `state` (kingdoms, allowed omens, `omens_enabled`, `chaos_enabled`, `paused`, sent
  when it changes and every 15 s) and `omen_result`. Each omen goes through the session adapter
  (`src/session.js`) as a viewer action; a `by` that isn't a valid username is dropped.

## Why
- A window of its own is the only placement that a full-screen landscape capture can't catch; an
  in-page panel would rely on the streamer remembering to hide it before going live.
- Vendoring keeps the "no install" build and works offline against local Supabase. A CDN would add
  a third party that can run code in the streamer's signed-in page; a bundler would add an install
  and a build step to a game that has neither.
- Rejected: asking for the URL and key in the panel (streamers shouldn't need them), and putting
  them in the URL (easy to leak into a stream).

## Consequences
- Pop-ups must be allowed for the game's site (the page says so when the browser blocks it).
- Updating supabase-js means replacing the vendored file by hand; keep it on the app's version.
- If Ringward moves onto the shared engine (decision 014, still open), both games could share this
  host code.
