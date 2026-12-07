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

## Status (updated Dec 6, 2026)

Update this list in the same PR as the work.

**Done**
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
- [x] **P2-VID-01 StreamPlayer (#24):** `StreamPlayer` in `src/features/player/` plays an HLS URL
  with expo-video on iOS and Android and hls.js on web ([decision
  022](docs/decisions/022-web-playback-hls-js-first.md)); muted autoplay, tap to unmute, loading,
  buffering, error and ended states, and the video's real aspect ratio. Dev screen `/dev/player`.
  Merged Dec 6, 2026 (#149)
- [x] **Feed data: #94, #19, #21, #22:** `streams.orientation`, the ranked `get_feed(mode, cursor,
  page_size, favorite_game_ids)`, `get_profile_counts`, `is_username_available` (sign-up uses it) and
  `get_usually_live` (#22 re-scoped Dec 3, 2026 by decision 023: no schedule card). pgTAP tests in
  `supabase/tests/feed.test.sql`. Merged Dec 6, 2026 (#151). **Not on the hosted database yet:**
  its four migrations wait for `npx supabase db push --remote` (Reece's go-ahead); until then
  production's sign-up username check and the feed RPCs fail
- [x] **P2-APP-02 age gate (#10):** native date wheel at sign-up (three selects on web); Go Live gated
  per G0 (signed out, no birth date, 13–15); a failed under-13 check is remembered on the device
  (`gametime.failedAgeCheck`, decision 023). Adds `@react-native-community/datetimepicker` (#37).
  Merged Dec 6, 2026 (#152)
- [x] **P2-APP-03 onboarding (#11) and P2-DATA-01 device favorites (#18):** `/onboarding` on a
  device's first open (pick 3+ games, no skip); picks stay on the device and go to `favorite_games`
  only for an account signed up on it. Merged Dec 6, 2026 (#153)

**In progress**
- [ ] Sudip's PRs #136–#145, reviewed Dec 3, 2026. Changes requested on #137, #138, #140, #143
  and #145; the rest have small fixes. #144 (sound) is in Phase 2 (decision 021)
- [ ] **Live feed: P2-APP-04 (#12), P2-APP-05 (#13), P2-VID-02 (#25), P2-VID-03 (#26), P2-APP-08 (#16),
  P2-DES-02 (#33)**, PR #154: `src/features/feed/`. Vertical paging list on `get_feed` with a For
  You / Following toggle; only the visible card plays, its neighbours preload paused, the rest have
  no player; pauses when the tab, app or browser tab is out of view; Realtime marks ended streams
  ("Stream ended", follow, next in 5 s, none with reduced motion) and updates viewer counts; haptic
  tick per card on native (`expo-haptics`, a native module for #37); one-time swipe hint (O3). Cold
  start per C0–C2 and decision 023: "Nobody's live" with "Usually live" and Go Live, an "N of M
  live" counter and an end card with 1–2 live; pull to refresh, also on "Nobody's live". Sudip's
  Dec 6, 2026 review fixes are in: an ended last card moves on once (no refresh loop), and a
  refresh goes back to the top card. Still open in #25: time-to-first-frame and 30-swipe memory
  measurements. Known gap: streams that go live after the list loads appear only on refresh
  (Realtime handles UPDATEs of streams already listed)

- [ ] **Profiles: P2-APP-06 (#14)**, draft PR that lands after the live feed (it builds on it);
  #21's RPCs are in the feed-data PR. `src/features/profile/`: P1 own profile (Profile tab, with
  log out and the legal links), P2 `/u/[username]` (Watch live, Follow, games, the last 10
  streams), W4 mini-profile sheet from a feed card's avatar or name (swipe down or tap outside to
  close; Follow stays in step with the card). Watch live and the LIVE badge go back to the feed
  and jump to the stream, fetching it if it isn't loaded. Blocks: either direction shows "This
  profile isn't available" or "You blocked @x". Not in it: peak viewers (no column until #23),
  edit profile (#15), report and block buttons (Phase 3). Tested on the iOS Simulator and the
  Android emulator (Dec 4, 2026). It also fixes a #154 bug: after log in or log out the feed kept
  the old list's active card, so the top card showed another stream's viewer count and didn't play.
  Sudip's Dec 6, 2026 review fixes: Log out and the terms show in every state of the Profile tab
  (a failed load no longer hides them); only the latest profile request sets the screen, and a new
  key never shows the previous person; the profile refreshes when you come back to it; a follow saved
  anywhere updates the feed's cards and "Usually live"; a blocker's name isn't in the bar. Blocks
  now come from the viewer's own `blocks` rows and `has_blocked_me(other)` (migration
  `20261207000100`, answers only for the caller), because #159 removes `public.is_blocked_by()`.
  Needs `db push --remote` after merge
- [ ] **P2-OPS-03 app tests (#38)**, draft PR that lands last (it tests the age gate, live feed and
  profiles PRs, so it's stacked on #156 with #152 merged in). Helpers in `src/test/`: a fake Supabase
  client (`supabase.ts`: answer `rpc()` and `from()` calls per test, read what the app sent, send
  Realtime changes), an
  `expo-router` stand-in, `renderWithApp()` (real `AuthProvider`), row fixtures and a birth-date
  field without the native wheel; `src/test/setup.ts` resets them and mocks AsyncStorage before
  every test. Component tests for sign-up validation, the 13+ screen and the Go Live gate, profiles, the feed
  card (player, follow, stream ended) and the empty states (C0, C2, error, Following signed out and
  empty, a stream ending on the last card). They run in CI's existing "App" job (`npm test`), with
  a 15 s per-test timeout. They caught a #154 bug, fixed there (Dec 6, 2026): on an ended card the
  covered Follow button was still reachable by screen readers. They also check #154's review fixes
  (the countdown moves on once while the feed re-renders, and a reload starts at the top card) and
  #156's (Log out stays when your profile fails to load, the sheet ignores an older streamer's late
  profile, a blocker's name stays hidden, a follow on a profile page reaches the feed)

**Open questions for Reece**
- [ ] **Email confirmation:** the wireframes assume it's off; the hosted project has
  `enable_confirmations = true` (`[remotes.production]` in `supabase/config.toml`). Sign-up
  handles both (it shows "Check your email" when no session comes back). Pick one and fix
  whichever is wrong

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
- #23 viewer counts (Sudip) needs the StreamPlayer from #24 (Reece) to join Presence on
  `stream:<id>`: agree the hook's name and place in #24's PR.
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
