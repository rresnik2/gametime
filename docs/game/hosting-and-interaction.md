# Ringward: hosting, multiplayer and viewer interaction

- **Status:** design for the build in Phases 2–3 ([decision 010](../decisions/010-game-multiplayer-and-viewers.md))
- **Updated:** Nov 17, 2026 (wording for the fish-in-a-barrel theme; message fields keep the rules' names)
- **Rules:** already in the greybox (`games/ringward/src/game.ts`: `launch()`, duo shields).
  Networking is not built yet; `?viewers=N` and `?duo` simulate it locally.

## Who's in a match

| Role | Where | Does what |
|---|---|---|
| **Host** (the streamer) | The game page in their desktop browser, captured by OBS | Runs the only copy of the rules (authoritative), plays P1 |
| **Partner** (duo, optional) | The game page in a friend's browser, joined by invite link | Sends their shield input, sees the host's state, plays P2 |
| **Raiders** (viewers) | The GameTime app, watching the host's stream | Fire cannonballs from a 12-slot ring; see the result in the stream |

There is no game server. The host's browser is the server; Supabase carries messages.

## Message flow

```
Viewer app ──launch {slot}──▶ Edge Function `ringward-launch` ──broadcast──▶ Host
                              (checks JWT, username, block list,
                               4 s cooldown; service role sends)
Host ──raid events (round start/end, queued/full, final bonk)──▶ Viewer apps
Partner ──input {turn, targetAngle} 30 Hz──▶ Host ──state 20 Hz──▶ Partner
```

- **Channels:** Supabase Realtime broadcast, private, one per live stream:
  `ringward:<stream_id>` (raids) and `ringward-duo:<stream_id>` (host ↔ partner).
- **Who may send** (Realtime Authorization policies on `realtime.messages`, with RLS tests):
  raids topic: only the Edge Function (service role) sends launches, only the stream's owner
  sends raid events; duo topic: only the owner and the invited partner.
- **As built (P2-DATA-08, Nov 29, 2026):** migration
  `supabase/migrations/20261129000000_game_sessions_and_realtime.sql`, tests in
  `supabase/tests/game_sessions.test.sql`. Broadcast only, private channels only:
  | Topic | Receive | Send |
  |---|---|---|
  | `ringward:<stream_id>` | any signed-in user while the stream is live; the owner also while pending | the owner while pending or live |
  | `ringward-duo:<stream_id>` | owner and `game_sessions.partner_id`, stream pending or live | same |

  `game_sessions` (one row per stream of the original game): the host creates it for their own
  pending or live stream and may change only `partner_id` and `raids_enabled`; anyone reads the
  rows of live streams, and host and partner always read their own. Signed-in includes anonymous
  sessions if D4 turns them on; P3-DATA-07 refuses them for launches.
- **The Biosphere Realm (P3-DATA-08, Dec 2, 2026; decisions 017 and 018):** the same model. Migration
  `supabase/migrations/20261208000300_biosphere_sessions_and_realtime.sql`, tests in
  `supabase/tests/biosphere_sessions.test.sql`. Broadcast only, private channels only:
  | Topic | Receive | Send |
  |---|---|---|
  | `biosphere:<stream_id>` | any signed-in user while the stream is live; the owner also while pending | the owner while pending or live |

  The host sends its state (kingdoms, allowed omens, omens on/off); viewer omens come from the
  `biosphere-omen` Edge Function (P3-DATA-09) with the service role. A Biosphere stream's session
  is a `game_sessions` row like Ringward's (the game must have `is_original`, which P3-DATA-06
  sets), with two more host switches: `omens_enabled` (on by default) and `chaos_enabled` (off by
  default; lightning omens need it). The host sets them at insert and may change them later.
- **As built (P3-DATA-09, Dec 9, 2026):** `supabase/functions/biosphere-omen/`, the same checks
  as `ringward-launch` below. The app calls `POST /functions/v1/biosphere-omen` with the viewer's
  session and `{ stream_id, kind, kingdom }`; `kind` is one of the adapter's omens (`rain`,
  `harvest`, `festival`, `herd`, `lightning`). Refusals beyond Ringward's: `bad-omen`,
  `bad-kingdom` (400: empty, over 64 characters, or control and direction characters),
  `omens-off` (409; also with no `game_sessions` row), `chaos-off` (409: lightning while
  `chaos_enabled` is off); cooldown 5 s per viewer, the adapter's `viewerCooldownMs`. It sends
  event `omen` with `{ request_id, viewer_id, kind, kingdom, by }`, `by` being the username
  from `profiles`. The host must still check the kingdom against its living kingdoms and run the
  request through the adapter's `omen` action (its own cooldown and budget). The host side is
  below (P3-GAME-08, #132); the app's Omen sheet is P3-APP-16
  (`src/features/omens/`).

  **The host page (P3-GAME-08, Dec 9, 2026; [decision 031](../decisions/031-biosphere-host-panel.md)):**
  H opens the host panel in its own window (out of the OBS capture). Messages, payloads in snake_case:
  | Event | Direction | Payload |
  |---|---|---|
  | `omen` | in, from `biosphere-omen` | `{ request_id, viewer_id, kind, kingdom, by }`, `by` the viewer's username from `profiles` (the ids are optional; the viewer is keyed by `viewer_id`, else `by`) |
  | `state` | out, when it changes and every 15 s | `{ kingdoms: [{ name, people }], omens: [kind], omens_enabled, chaos_enabled, paused }` |
  | `omen_result` | out, for each well-formed omen | `{ request_id?, viewer_id?, by, kind, kingdom, result: 'queued' \| 'refused', reason? }` |

  Each omen goes through the session adapter (`games/the-biosphere-realm/src/session.js`) as the
  viewer `viewer:<viewer_id>` (or `viewer:<by>`): kingdom and kind from its lists (lightning only with chaos), the engine's
  per-viewer cooldown and audience budget, a paused world refuses. A `by` that isn't a valid
  username (`^[a-z0-9_]{3,20}$`) drops the message, so the Chronicle shows only names as the function
  sent them. The panel's switches write `omens_enabled` / `chaos_enabled`; on the first connect to a
  stream the saved values win.
- **Why an Edge Function for launches:** a broadcast payload is whatever the client sends, so a
  name in it could be faked or offensive. The function attaches the viewer's real username from
  `profiles`, refuses viewers the streamer has blocked (`public.is_blocked_by()`), and enforces
  the cooldown. Anonymous viewers (D4) can watch but not raid.
- **The host still validates everything** with `launch()`: round running, valid slot, cooldown,
  queue of at most 8. Refusals go back as raid events so the app can say "raid full".

- **As built (P2-GAME-06, Dec 2, 2026):** `games/ringward/src/host/`. Press H for the host
  panel; it signs in with the GameTime account (session kept in `sessionStorage`, this tab only),
  picks the streamer's live Ringward stream (else their pending one, so they can connect before
  OBS sends), upserts its `game_sessions` row (`on conflict do nothing`) and joins
  `ringward:<stream_id>` as a private channel. Drops retry with backoff (1 s doubling to 30 s) and
  re-find the stream; offline waits for the `online` event. Dec 9, 2026: a retry checks the
  session first, and Supabase's `SIGNED_OUT` event (revoked, expired, or signed out in another
  tab) sends the panel back to sign-in instead of retrying against RLS forever. While connected it
  re-checks every 30 s for the live stream (else the newest pending one) and moves to it if the
  stream ended or a newer one went live.
- **As built (P2-GAME-07, Dec 2, 2026):** `games/ringward/src/host/raids.ts`. Messages on
  `ringward:<stream_id>` (snake_case payloads):
  | Event | From | Payload |
  |---|---|---|
  | `launch` | Edge Function (service role) | `request_id`, `viewer_id`, `username`, `slot` (0–11) |
  | `launch_result` | host | `request_id`, `viewer_id`, `result` (`queued`, `cooldown`, `full`, `not-playing`, `bad-slot`, `raids-off`), `place` when queued (1 spawns next), `retry_in` seconds on cooldown |
  | `round` | host | `{state: 'started', round, ends_in}` or `{state: 'ended', round, outcome (won, lost, viewers-won, restarted), score, core_breaker, top_raiders: [{username, launched, cracks}]}` or `{state: 'waiting', round?}` (no round is on; `round` is the last one played) |
  | `raids` | host | `enabled`, when the host panel's switch changes |

  The host drops malformed launches, strips control and direction characters from usernames and
  keeps at most 32 characters (the screen shows 12). The cooldown is keyed by `viewer_id`, so a
  rename mid-round doesn't reset it; per-viewer state in the rules is in `Map`s, so names such as
  `__proto__` are ordinary keys (Dec 9, 2026 review fix). After every join or rejoin the host
  resends `raids` and `round` (`started` or `waiting`), because messages sent while disconnected are
  dropped. It also repeats `round` every 10 s (Dec 23, 2026), so a viewer who arrives mid-round or
  between rounds knows within that time whether one is on. `npm run raid:dev` in `games/ringward` sends launches as the service role against local
  Supabase, without the app or the Edge Function below.
- **As built (P3-DATA-07, Dec 9, 2026):** `supabase/functions/ringward-launch/` with the shared
  checks in `_shared/viewer-action.ts` ([decision 030](../decisions/030-viewer-functions.md)).
  The app calls `POST /functions/v1/ringward-launch` with the viewer's session and
  `{ stream_id, slot }`. Answers `{ result: 'sent', request_id }` (200) or a refusal:
  `signed-out` (401), `anonymous` (403), `bad-request` / `bad-slot` (400), `not-live`,
  `raids-off` (409; also when the stream has no `game_sessions` row), `blocked`, `no-profile`
  (403), `cooldown` with `retry_in` seconds (429, 4 s per viewer, kept in Postgres so it
  survives cold starts), `error` (500). It sends the `launch` event the host reads
  (`request_id`, `viewer_id`, `username` from `profiles`, `slot`) through Realtime's HTTP
  broadcast endpoint with the service role; any name in the request is ignored. The host's
  `launch_result` carries the same `request_id`.

## Why raids stay fair at any audience size
A viewer's shot **replaces** the next cannonball the game would have fired; it never adds one.
Timing comes from the wave table, so 0, 10 or 10,000 viewers make the same difficulty, and
spam can't overwhelm the streamer. With no viewers (cold start), the game spawns everything
itself. Unit tests cover this ("viewers launching constantly cannot make a round unwinnable").

## Stream delay
Viewers watch the stream a few seconds behind the host (D1: about 2–5 s in low-latency mode,
10 s or more in standard HLS). The design absorbs it:
- Viewers pick **where** (a slot), never **when**, so being late can't make a launch "miss".
- The app answers instantly ("queued, 3rd in line", slot lights up, cooldown ring), and the
  stream shows the outcome a few seconds later with the viewer's name on the cannonball.
- Bonk credits and the "final bonk by" viewer appear on the result card in the stream.
- **Risk:** if D1 picks standard latency, raids feel sluggish. Prefer the low-latency mode.

## Duo partner
- The host panel on the game page makes an invite link; the partner opens it signed in. (No app
  change needed: host and partner are both at a desktop.)
- The partner sends input at 30 Hz; the host simulates and sends compact state at 20 Hz
  (two shield angles, at most ~10 cannonballs, score, bonks, timer: well under 1 KB).
- The partner's own shield is predicted locally so it feels instant; cannonballs are interpolated.
  Shields are solid to each other, so players split the ring.
- Without a partner, duo also works on one keyboard (P1 mouse/A-D, P2 arrows).

## In the GameTime app
When the playing stream's game is Ringward, the action rail gets a **Raid** button that opens a
bottom sheet: the 12-slot ring (same layout as the rim ticks in the game), a cooldown ring, and
"your cannonball is Nth in line". Slots are 44 pt targets. Built in P3-APP-15 (`src/features/raids/`): between
rounds the button stays and the sheet waits for the next one (hi-fi RD5). Until the host has said
whether a round is on, the sheet accepts a throw and learns it from the host's answer.

## Hosting
- The game is a static Vite build on its own Vercel project (README → "Deploying the game to
  Vercel"), with `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` set there.
- The host signs in on the game page with their GameTime account; the page finds their live
  stream (`streams.status = 'live'`, `game_id` = Ringward) to name the channels. Offline or
  signed out, solo and local duo still work.
- Streamer controls, on the game page's host panel (kept out of the capture): raids on/off, remove the partner.

## Who builds what (keeps the game owner near 6 weeks)
| Work | Owner | When |
|---|---|---|
| Full game loop (P2-GAME-02), host sign-in (P2-GAME-06), raids on the host (P2-GAME-07), online duo (P2-GAME-08) | F (game) | Weeks 3–5 |
| `game_sessions` and Realtime policies with RLS tests (P2-DATA-08), `ringward-launch` Edge Function (P3-DATA-07) | C (backend) | Weeks 4–6 |
| Raid button and sheet in the app (P3-APP-15; designed in P2-DES-04) | B (app) | Weeks 6–7 |
| Art, sound, polish (reduced), stream tests with the team | F | Weeks 6–8 |

**Cut to make room:** matchmaking (invite link only), leaderboards, persistent per-viewer stats,
cannonball skins, and a mobile version of the game. "Play with me" (viewers joining the streamer's
own games) stays v2.
