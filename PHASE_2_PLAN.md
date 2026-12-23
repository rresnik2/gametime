# GameTime — Phase 2 Plan: Watch the feed (Weeks 3–5)

**Dates:** Mon Nov 30 – Fri Dec 18, 2026. **Goal** (from [docs/backlog.md](docs/backlog.md)): a
viewer opens the app, picks games, lands in a live (seeded) stream, swipes between streams on iOS,
Android and web, and can sign up and see profiles.

The tickets, with acceptance criteria, are in [docs/backlog.md](docs/backlog.md) → Phase 2 and the
GitHub milestone "Phase 2: Watch the feed" (29 issues since the scope cut; 36 were filed). **The issues are the source of truth for
owner and progress**; this file holds the order, the status summary and the risks. Phase 1's open
items stay in [PHASE_1_PLAN.md](PHASE_1_PLAN.md) and are not tracked here.

Phase 2 started Nov 30, 2026 without waiting for the Phase 1 gate: the feed runs on seed streams
the whole phase, so only Sudip's streaming spike (D1) reaches into it. The Phase 1 gate demo is
Fri Dec 4, 2026, inside week 3.

---

## Status (updated Dec 16, 2026)

Update this list in the same PR as the work.

**Done**
- [x] **Demo video** (Dec 16, 2026, [decision 035](docs/decisions/035-demo-video.md)): `demo/moonshot-demo.mp4`,
  86 s with narration (macOS voice Zoe (Premium)) and burned-in captions, built by `node demo/build.mjs` from the local stack and the
  replay clips; linked from the GameTime (Artifact 5) card on the portfolio, which serves its own copy
- [x] **Demo streams without IVS** (Dec 12, 2026, [decision 033](docs/decisions/033-demo-streams-without-ivs.md)):
  `scripts/demo-live/` streams OBS and two looping replays into the production feed from the presenter's Mac or Windows PC
  for the Dec 13 demo, while `gametime-streaming` waits on AWS verification. Temporary
- [x] **Migrations `20261209000100`–`000700` pushed to the hosted project** (Dec 12, 2026). The Edge
  Functions `stop-streams`, `ringward-launch`, `biosphere-omen` and the updated `video-webhook` are
  not deployed yet (they need their secrets)
- [x] **D1 decided** (Dec 7, 2026, [decision 001](docs/decisions/001-streaming-provider.md)):
  Amazon IVS, on cost. `blocked:D1` is off #40, #59, #60, #61, #71, #79 and #88. The rest of the
  spike (Sudip: OBS ingest, start/end events, latency, Android) is still open, and the channel type
  (Basic, as costed) is set in #61
- [x] **P2-GAME-03 Ringward round flow (#29):** title card with the keyboard and mouse controls, a
  result card with the score and the best score this session ("NEW BEST!" when it's beaten), R to
  restart at once, even mid-round. The best score is kept in memory only (`src/session.ts`); the
  old `localStorage` best is gone, per decision 002's no saves of its own. Autopilot rounds don't count
- [x] **P2-APP-01 sign-up, log-in, log-out (#9):** email and password with username (live
  availability check) and birth date, terms checkbox, under-13 screen with no account, mapped
  errors, session kept across restarts; Profile tab's signed-out and signed-in states. Tested on
  web, the iOS Simulator and an Android emulator against local Supabase
- [x] **D4 decided** (Nov 30, 2026, Phase 1, [decision 004](docs/decisions/004-anonymous-viewing.md)):
  local storage. Signed-out favorites stay on the device and are copied to `favorite_games` at
  sign-up; anonymous sign-ins stay off. `blocked:D4` is off #11 and #18; #18 is now only the
  favorites store and `migrateToProfile()`, and #19 takes the device's favorites as a parameter for
  signed-out callers
- [x] **The Biosphere Realm's MVP scope** (Nov 30, 2026, [decision 018](docs/decisions/018-biosphere-mvp-scope.md)):
  public build plus viewer omens, filed as Phase 3 tickets #127–#132 (8 points Sudip, 2 Reece);
  Ringward keeps priority. Sudip confirms in review
- [x] **P2-DES-03 terms and guidelines (#34):** Terms of Service and Community Guidelines (an
  unreviewed class-project draft) in `docs/legal/` and in the app, linked from sign-up and the Profile
  tab. Merged Nov 30, 2026 (#133)
- [x] **Sound in, online duo parked** (Dec 3, 2026, [decision 021](docs/decisions/021-sound-in-phase-2-duo-parked.md)):
  Ringward's sound (#64, PR #144) joins Phase 2; online duo (#105, PR #146) stays in Phase 3 and its
  PR is a draft until then
- [x] **Scope cut** (Nov 29, 2026): #93, #17, #15, #20, #32, #35 (Reece) and #105 (Sudip) moved to
  the Phase 3 milestone ([decision 016](docs/decisions/016-phase-2-scope-cut.md))
- [x] **P3-GAME-02 Ringward sound (#64):** every sound synthesised in code with Web Audio (no audio
  files to license), cues for the warning, block, perfect, BONK, start, win, lose and FRENZY!, a
  ragtime music bed that speeds up in FRENZY!, a limiter for OBS, M to mute and - / = for volume
  (session only), `?sound` for an OBS browser source. Merged Dec 7, 2026 (#144). Left: one listen
  with OBS capturing (levels out of the red, `?sound` starts with no click)
- [x] **Block lists private again (#158):** `is_blocked_by()` moved from `public` (callable by anyone
  over the Data API) to a `private` schema the API doesn't serve; the chat policy, `get_feed` and
  `get_usually_live` call the new one. Merged Dec 7, 2026 (#159); pushed to the hosted project Dec 8, 2026
- [x] **Sudip's PRs merged Dec 7, 2026:** #136 (#27 Ringward setup), #138 (#36 CI and previews),
  #142 (#29 round flow) and #144 (#64 sound)
- [x] **Email confirmation back on** (Dec 8, 2026, [decision 026](docs/decisions/026-email-confirmation-on.md),
  replacing 024 from the same day): on for the hosted project, against bot sign-ups. **Left:** a
  custom SMTP provider; Supabase's built-in sender only mails the org's team members, so others
  can't finish signing up until then. CAPTCHA (Turnstile or hCaptcha) is a possible follow-up
- [x] **P2-OPS-02 development build (#37):** closed Dec 8, 2026 without an EAS build. The team
  uses local development builds (`npx expo run:ios` / `run:android`, as tested Dec 3, 2026); the
  README quickstart says Expo Go can't run the app. `npm run build:dev` stays for install links
- [x] **P3-VID-01 create-ingest (#59), merged Dec 8, 2026 (#163)** (a Phase 3 ticket started early
  while D1 waits on AWS account verification): `create-live-stream` Edge Function. `POST {}` returns the caller's
  `{ ingest_url, stream_key, playback_url }`, creating an IVS Basic low-latency channel on first use;
  `POST { "action": "reset" }` stops any live broadcast and rotates the key. 16+ only (`can_stream`);
  IVS is called with SigV4 from the function's own secrets. New `stream_keys.ingest_url` and
  `playback_url` columns; Node tests (`npm run test:functions`, AWS's SigV4 test vectors) and pgTAP
  tests in `supabase/tests/stream_keys.test.sql`. **Not yet run against IVS or deployed:** needs D1's
  channel access and the IAM secrets (#71); its migration was pushed Dec 8, 2026
- [x] **P3-VID-02 video webhook (#60), merged Dec 8, 2026 (#164):** `video-webhook` Edge
  Function takes IVS "Stream State Change" events from an EventBridge API destination, refuses any
  request without the shared secret header, and calls `apply_stream_event`, which moves the
  streamer's `streams` row `pending → live → ended` (sets `started_at`, `ended_at`, `playback_id` =
  IVS stream id, `playback_url`). Repeats, end-before-start and delayed events from older
  broadcasts are no-ops; pgTAP tests in `supabase/tests/stream_events.test.sql`, Node tests on
  example payloads. The old gap (a broadcast started before Go Live left the stream pending) is
  closed by #184 (unclaimed broadcasts, in PHASE_3_PLAN.md); the OBS guide matches it since #182.
  **Not yet live:** needs the EventBridge connection and API destination in AWS (approval),
  `VIDEO_WEBHOOK_SECRET` (#71) and recorded payloads from D1; its migration was pushed Dec 8, 2026
- [x] **P2-VID-01 StreamPlayer (#24):** `StreamPlayer` in `src/features/player/` plays an HLS URL
  with expo-video on iOS and Android and hls.js on web ([decision
  022](docs/decisions/022-web-playback-hls-js-first.md)); muted autoplay, tap to unmute, loading,
  buffering, error and ended states, and the video's real aspect ratio. Dev screen `/dev/player`.
  Merged Dec 6, 2026 (#149)
- [x] **Feed data: #94, #19, #21, #22:** `streams.orientation`, the ranked `get_feed(mode, cursor,
  page_size, favorite_game_ids)`, `get_profile_counts`, `is_username_available` (sign-up uses it) and
  `get_usually_live` (#22 re-scoped Dec 3, 2026 by decision 023: no schedule card). pgTAP tests in
  `supabase/tests/feed.test.sql`. Merged Dec 6, 2026 (#151); pushed to the hosted project Dec 8, 2026
- [x] **P2-APP-02 age gate (#10):** native date wheel at sign-up (three selects on web); Go Live gated
  per G0 (signed out, no birth date, 13–15); a failed under-13 check is remembered on the device
  (`gametime.failedAgeCheck`, decision 023). Adds `@react-native-community/datetimepicker`.
  Merged Dec 6, 2026 (#152)
- [x] **P2-APP-03 onboarding (#11) and P2-DATA-01 device favorites (#18):** `/onboarding` on a
  device's first open (pick 3+ games, no skip); picks stay on the device and go to `favorite_games`
  only for an account signed up on it. Merged Dec 6, 2026 (#153)
- [x] **Live feed: P2-APP-04 (#12), P2-APP-05 (#13), P2-VID-03 (#26), P2-APP-08 (#16), P2-DES-02
  (#33), and P2-VID-02 (#25) except its measurements**, merged Dec 8, 2026 (#154, with Reece's
  admin override; Sudip's Dec 6 review fixes are in, his re-review wasn't waited for):
  `src/features/feed/`. Vertical paging list on `get_feed` with a For You / Following toggle; only
  the visible card plays, its neighbours preload paused, the rest have no player; pauses when the
  tab, app or browser tab is out of view; Realtime marks ended streams ("Stream ended", follow, next
  in 5 s, none with reduced motion) and updates viewer counts; haptic tick per card on native
  (`expo-haptics`); one-time swipe hint (O3). Cold start per C0–C2 and decision 023: "Nobody's live"
  with "Usually live" and Go Live, an "N of M live" counter and an end card with 1–2 live; pull to
  refresh. Still open in #25: time-to-first-frame and 30-swipe memory measurements. Known gap:
  streams that go live after the list loads appear only on refresh
- [x] **Profiles: P2-APP-06 (#14)**, merged Dec 8, 2026 (#156, with Reece's admin override; Sudip's
  Dec 6 review fixes are in, his re-review wasn't waited for). `src/features/profile/`: P1 own
  profile (Profile tab, with log out and the legal links in every state), P2 `/u/[username]` (Watch
  live, Follow, games, the last 10 streams), W4 mini-profile sheet from a feed card's avatar or name.
  Watch live and the LIVE badge jump to the stream in the feed. Blocks: either direction shows "This
  profile isn't available" or "You blocked @x", from the viewer's own `blocks` rows and
  `has_blocked_me(other)` (migration `20261208000100`, answers only for the caller). Only the latest
  profile request sets the screen; a follow saved anywhere updates the feed and "Usually live". Not
  in it: peak viewers (#23), edit profile (#15), report and block buttons (Phase 3). Tested on the
  iOS Simulator and the Android emulator (Dec 4, 2026). Its migration was pushed to the hosted project Dec 8, 2026
- [x] **P2-OPS-03 app tests (#38)**, merged Dec 8, 2026 (#157, with Reece's admin override). Helpers
  in `src/test/`: a fake Supabase client (`supabase.ts`: answer `rpc()` and `from()` calls per test,
  read what the app sent, send Realtime changes), an `expo-router` stand-in, `renderWithApp()` (real
  `AuthProvider`), row fixtures and a birth-date field without the native wheel; `src/test/setup.ts`
  resets them and mocks AsyncStorage before every test. Component tests for sign-up validation, the
  13+ screen and the Go Live gate, profiles, the feed card (player, follow, stream ended) and the
  empty states (C0, C2, error, Following signed out and empty, a stream ending on the last card),
  plus #154's and #156's review fixes. They run in CI's "App" job (`npm test`), 15 s per-test timeout
- [x] **Launch games list** (Dec 8, 2026, [decision 025](docs/decisions/025-launch-games-list.md)):
  Ringward and The Biosphere Realm (`is_original`) plus nine genres; Kart Racing's colour is now
  `#B388FF`. **P3-DATA-06 (#58)** merged Dec 8, 2026 (#140): migration
  `20261208000200_production_games.sql` adds `games.play_url` (Ringward's is set; Biosphere's waits
  for #130) and inserts the list with ids shared with the seed. Pushed to the hosted project Dec 8,
  2026, which unblocks onboarding there (it had no games). Cover art waits on P3-GAME-01
- [x] **P3-DATA-08 The Biosphere Realm's session channel and Realtime policies (#128)**, merged
  Dec 8, 2026 (#141; Phase 3 ticket, started early): `game_sessions.omens_enabled` /
  `chaos_enabled` and the `biosphere:<stream_id>` channel policies, with pgTAP tests
  ([as built](docs/game/hosting-and-interaction.md)). Its check, `private.can_use_biosphere_channel`,
  is in `private`, not `public` (#158's rule). Migration `20261208000300`, pushed to the hosted
  project Dec 8, 2026
- [x] **P3-DATA-07 `ringward-launch` Edge Function (#107)**, merged Dec 11, 2026 (#176; Phase 3 ticket,
  started early; [decision 030](docs/decisions/030-viewer-functions.md), proposed): a signed-in,
  non-anonymous viewer sends `{ stream_id, slot }`; the function checks the stream is live, raids
  are on, the streamer hasn't blocked them, slot 0–11 and a 4 s cooldown that survives cold
  starts (`claim_viewer_cooldown`, migration `20261209000300`, pgTAP in
  `supabase/tests/viewer_cooldowns.test.sql`), then sends the host's `launch` message on
  `ringward:<stream_id>` with the username from `profiles`. Node tests for every refusal and a
  spoofed name. Migration on the hosted project (checked Dec 12, 2026). **Left (Reece):** deploy the
  function (README → "Edge Functions", from #173); no secrets of its own. The app's Raid sheet (P3-APP-15) calls it
- [x] **P3-DATA-09 `biosphere-omen` Edge Function (#129)**, merged Dec 11, 2026 (#179): same checks as `ringward-launch` (shared `_shared/viewer-action.ts`), plus omens on,
  lightning only with chaos on, the adapter's five kinds and a 5 s cooldown (the adapter's
  `viewerCooldownMs`); sends `omen` `{ request_id, viewer_id, kind, kingdom, by }` on
  `biosphere:<stream_id>`. Node tests for every refusal and a spoofed name. **Left:** deploy
  (Reece); the Biosphere host doesn't listen on the channel yet
  (P3-GAME-08, #132) and the app's Omen sheet (P3-APP-16) isn't built

- [x] **Ringward's channel check moved to `private`** (Dec 8, 2026): `can_use_ringward_channel`
  was `security definer` in `public`, callable over the Data API with any user's id. Migration
  `20261208000500` moves it, like #158 and #141; logic unchanged, Ringward's channel tests pass.
  Pushed to the hosted project Dec 8, 2026

- [x] **P3-OPS-01 Edge Functions in CI and deploy (#70)**, merged Dec 11, 2026 (#173; Phase 3 ticket, started
  early): CI job "Edge Functions (Deno lint, check)" runs `deno lint` and `deno check` on
  `supabase/functions/` (Deno 2.5, `denoland/setup-deno@v2`; not a required check), next to the
  Node tests in the App job. README → "Edge Functions" is the deploy runbook with each function's
  secrets. Deploys and `secrets set` are Reece's (Sudip isn't in the Supabase org); nothing is
  deployed yet

**In progress**
- [ ] **P2-GAME-06 Ringward host sign-in (#103)**, in review (#143): host panel (H) signs in with the
  GameTime account, finds the streamer's Ringward stream (live first, else the newest pending),
  creates its `game_sessions` row and joins `ringward:<stream_id>`; reconnects with backoff without
  touching the round. Dec 9, 2026: Reece's Dec 3 review fixed (a revoked or expired session goes
  back to sign-in, the stream is re-checked every 30 s while connected). Production needs the
  `ringward` games row, which #140 added and was pushed Dec 8, 2026. Unit tested with a fake
  backend; **left:** one end-to-end run against local or hosted Supabase before merge
- [ ] **P2-GAME-07 Ringward viewer raids (#104)**, in review (#145, on top of #143): launches on
  `ringward:<stream_id>` go through `launch()`; the host broadcasts results, round start/end, final
  bonk and top raiders; raids switch on the host panel saved to `game_sessions.raids_enabled`;
  `npm run raid:dev` sends fake launches against local Supabase. Dec 9, 2026: Reece's Dec 3 review
  fixed (a viewer named `__proto__` could skip the cooldown and fill the queue: per-viewer state is
  now in `Map`s; cooldown by viewer id; state resent after each rejoin; raids saves serialised).
  Dec 21, 2026: Reece's second review fixed (`shots.ts` uses the `Map`; the raids checkbox leaves the
  game its keys). Unit tested, and run end to end against local Supabase that day: names on the
  cannonballs, `queued`, `cooldown` and `raids-off` results, `raids` and `round` messages seen by a
  second signed-in viewer, and the switch saved to the row. **Left:** merge after #143
- [ ] **P3-GAME-06 The Biosphere Realm public build (#130)**, merged Dec 11, 2026 (#139):
  `build-web.mjs` bundles the engine next to the game, `vercel.json` for its own Vercel project, CI
  builds it and runs `npm run test:games` on every PR (the "Engine" job has no path filter). The
  "Claude rules" bridge is only called from localhost or with `?bridge`. **Left:** Reece (or Sudip in
  a browser) creates the Vercel project (steps in AGENTS.md "Where things live"), the URL goes in
  `AGENTS.md`, and a follow-up migration sets the row's `games.play_url` (left null by `20261208000200`)
- [x] **P3-GAME-08 Biosphere host sign-in and viewer omens (#132)** (#181, in the Dec 22, 2026 batch): H opens a host panel in its own window (out of the OBS capture, [decision 031](docs/decisions/031-biosphere-host-panel.md));
  sign-in, stream, `game_sessions` row, `biosphere:<stream_id>`; omens `{ request_id, viewer_id, kind, kingdom, by }` (#179's payload) go
  through the session adapter; `state` goes out when it changes; the switches save to
  `omens_enabled` / `chaos_enabled`; `npm run omens:dev` sends omens to local Supabase. Run end to end on
  local Supabase Dec 20, 2026. **Left:** once deployed, `SUPABASE_URL` /
  `SUPABASE_PUBLISHABLE_KEY` in the Biosphere Vercel project (Reece, with #130)
- [ ] **P2-GAME-05 Playtest #1 (#31)**, Reece's since Dec 8, 2026: the kit is ready in
  [docs/game/playtests.md](docs/game/playtests.md) (goals, checklist, script, run sheet, 5-second
  check, observer sheet, questions, findings template). **Left:** run it with 3–5 classmates before
  Dec 15 and fill in the findings. The phone viewer can now watch in the app through decision
  033's demo setup (kit updated Dec 12, 2026); real raids and the app's own Go Live wait for playtest #2
- [x] **P2-DATA-06 Viewer counts (#23)**, merged Dec 8, 2026 (#169; reassigned to Reece that day, with #31):
  heartbeats every 20 s from the card on screen, a pg_cron snapshot every 30 s into
  `streams.viewer_count` and the new `peak_viewer_count` ([decision 027](docs/decisions/027-viewer-counts-from-heartbeats.md),
  replacing 003: the server can't read Presence). Migration `20261208000400` pushed to the hosted
  project Dec 8, 2026 (it enables `pg_cron` there)
- [ ] **P2-VID-02 Feed playback lifecycle (#25)**: one player plays, neighbours preload, the rest
  are released, and playback pauses when hidden (all built in #154). Dec 8, 2026: a dev-only
  timer logs `[feed] first frame N ms` after each swipe (`src/features/feed/first-frame-timer.ts`);
  30-swipe runs on Chrome, the iPhone 17e simulator and the Android emulator are in the PR. Memory
  levels off on all three. Dec 8, 2026: Android's paused neighbours buffered 50 s each (ExoPlayer's
  default) and starved the card on screen; they now keep 4 s and the playing one 20 s
  (`video-surface.tsx`, Android only). Emulator after a swipe, 3 × 30 swipes each: median 163 → 93
  ms, p90 1.35 s → 347 ms, PSS about 470 → 430 MB. The emulator has 1 vCPU, which inflates its
  tail. **Left:** the same run on a real mid-range Android and an iPhone. Landscape joining moved
  to Phase 3 with #93
- [ ] **Sudip's PRs still open** (Dec 11, 2026): #143 and #145 (approved Dec 11, 2026; each needs
  one end-to-end run against a real Supabase stack before merging; when #143 lands, its `isTyping`
  guard goes before the sound keys in `main.ts`), #146 (online duo: Phase 3, decision 021)

- [ ] **P2-GAME-04 stream readability pass (#30)**, in #188 (merged Dec 11, 2026): portrait is declared;
  checked in the browser at phone size (a 1080×1920 capture in a 390 px feed card, a 1920×1080 one
  fitted to the card and full screen on a landscape phone) and fixed the HUD's contrast, the
  bubbles and the status line under the app's caption (design doc → Readability pass). **Left
  (Sudip, in person):** streaming through OBS into the app on a phone, and the 5-second test with
  someone who hasn't seen the game

**Not built, and not in any ticket yet**
- A contact channel for the GameTime team (the terms say "ask the GameTime team to take another
  look" about enforcement, but there is no address or form). Needed before strangers use the app
- "Forgot password?" on log-in. Small (Supabase `resetPasswordForEmail` plus a reset screen); not
  in the MVP column. Add a ticket if the team wants it before demo day

---

## Order of work

Points: S = 1, M = 2, L = 4 (decision 015). Critical path: **P2-VID-01 → P2-APP-04 → P2-VID-02**.

### Reece (app)

| Week | Tickets |
|---|---|
| 3 (Nov 30–Dec 4) | ~~#9 P2-APP-01~~ · #34 P2-DES-03 terms and guidelines (in review) · **#24 P2-VID-01 StreamPlayer** · #37 P2-OPS-02 dev build with `expo-video` (ask before EAS) · #94 P2-DATA-07 `streams.orientation` (Sudip reviews: it's the `streams` handoff) |
| 4 (Dec 7–11) | **#12 P2-APP-04 live feed** (on `get_live_feed` first) · #19 P2-DATA-02 ranked feed · #26 P2-VID-03 stream ended · #10 P2-APP-02 age gate (date wheel, Go Live gates) · #11 + #18 onboarding (D4: local favorites) |
| 5 (Dec 14–18) | **#25 P2-VID-02 playback lifecycle** · #22 P2-DATA-05 + #33 P2-DES-02 + #16 P2-APP-08 cold-start states (the #1 product risk) · #21 P2-DATA-04 + #14 P2-APP-06 profiles · #13 P2-APP-05 For You / Following · #38 P2-OPS-03 app tests |

That's 32 points. Moved to Phase 3 (13 points, [decision
016](docs/decisions/016-phase-2-scope-cut.md)): #93 landscape join, #17 web/tablet layout, #15 edit
profile, #20 avatars bucket, #32 and #35 high-fidelity mockups. Screens build from the approved
wireframes and `src/theme/tokens.ts`.

### Sudip (game and streaming backend)

| Week | Tickets |
|---|---|
| 3 | Finish the Phase 1 streaming spike (D1: OBS ingest, start/end webhook, Android) · close #27 P2-GAME-01, #36 P2-OPS-01 (after Reece verifies the Vercel project) and #28 P2-GAME-02 (60 fps on the OBS machine) · #102 P2-DATA-08 game sessions and Realtime policies |
| 4 | #29 P2-GAME-03 round flow · #103 P2-GAME-06 host sign-in · #30 P2-GAME-04 readability through OBS into the app (needs D1 and #24) · start #23 P2-DATA-06 viewer counts (needs #24's player to join Presence) |
| 5 | #104 P2-GAME-07 viewer raids · #23 P2-DATA-06 finished · #31 P2-GAME-05 playtest #1 |

20 points plus the spike. #105 P2-GAME-08 online duo moved to Phase 3 (decision 016); local
keyboard duo stays.

### Handoffs between the two halves
- #94 `streams.orientation` (Reece) changes the `streams` table: Sudip reviews.
- #23 viewer counts (Reece since Dec 8, 2026) adds `streams.peak_viewer_count` and a heartbeat
  table: Sudip reviews the `streams` change.
- #30 readability needs the D1 spike (Sudip) and the player in the app (#24, Reece).
- Every PR needs the other person's approval (1 required review), so review within a day.

---

## Risks
- **Reece's load.** Even after the cut (decision 016), Reece has ~10 points a week plus Phase 1's
  gate demo (Dec 4), wireframe review, prototype and hosting checks. If week 3 ends without #24 merged, cut more.
- **D1 spike slipping** delays Sudip's OBS readability check (#30) and the viewer-count job (#23).
  The feed itself doesn't wait: it plays seed streams.
- **New native modules** (`expo-video`, `expo-haptics`, `@react-native-community/datetimepicker`) need a new development build; EAS build credits are
  limited, so batch native changes into one build (#37).
