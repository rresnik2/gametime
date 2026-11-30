# GameTime — Phase 2 Plan: Watch the feed (Weeks 3–5)

**Dates:** Mon Nov 30 – Fri Dec 18, 2026. **Goal** (from [docs/backlog.md](docs/backlog.md)): a
viewer opens the app, picks games, lands in a live (seeded) stream, swipes between streams on iOS,
Android and web, and can sign up and see profiles.

The tickets, with acceptance criteria, are in [docs/backlog.md](docs/backlog.md) → Phase 2 and the
GitHub milestone "Phase 2: Watch the feed" (36 issues). **The issues are the source of truth for
owner and progress**; this file holds the order, the status summary and the risks. Phase 1's open
items stay in [PHASE_1_PLAN.md](PHASE_1_PLAN.md) and are not tracked here.

Phase 2 started Nov 30, 2026 without waiting for the Phase 1 gate: the feed runs on seed streams
the whole phase, so only Sudip's streaming spike (D1) and decision D4 reach into it.

---

## Status (updated Nov 29, 2026)

Update this list in the same PR as the work.

**Done**
- [x] **P2-APP-01 sign-up, log-in, log-out (#9):** email and password with username (live
  availability check) and birth date, terms checkbox, under-13 screen with no account, mapped
  errors, session kept across restarts; Profile tab's signed-out and signed-in states. Tested on
  web, the iOS Simulator and an Android emulator against local Supabase

**In progress**
- (none)

**Open questions for Reece**
- [ ] **Scope cut** (proposed below, not decided): Reece's Phase 2 tickets total 45 points against
  Sudip's 24, on top of Reece's Phase 1 leftovers
- [ ] **Email confirmation:** the wireframes assume it's off; the hosted project has
  `enable_confirmations = true` (`[remotes.production]` in `supabase/config.toml`). Sign-up
  handles both (it shows "Check your email" when no session comes back). Pick one and fix
  whichever is wrong
- [ ] **D4 anonymous viewing** (Phase 1 item, [decision 004](docs/decisions/004-anonymous-viewing.md))
  blocks P2-APP-03 onboarding (#11) and P2-DATA-01 (#18). Needed by Dec 7 to keep onboarding in
  this phase

**Not built, and not in any ticket yet**
- "Forgot password?" on log-in. Small (Supabase `resetPasswordForEmail` plus a reset screen); not
  in the MVP column. Add a ticket if the team wants it before demo day

---

## Order of work

Points: S = 1, M = 2, L = 4 (decision 015). Critical path: **P2-VID-01 → P2-APP-04 → P2-VID-02**.

### Reece (app)

| Week | Tickets |
|---|---|
| 3 (Nov 30–Dec 4) | ~~#9 P2-APP-01~~ · #34 P2-DES-03 terms and guidelines (replaces the `legal/terms` placeholder) · **#24 P2-VID-01 StreamPlayer** · #37 P2-OPS-02 dev build with `expo-video` (ask before EAS) · #94 P2-DATA-07 `streams.orientation` (Sudip reviews: it's the `streams` handoff) |
| 4 (Dec 7–11) | **#12 P2-APP-04 live feed** (on `get_live_feed` first) · #19 P2-DATA-02 ranked feed · #26 P2-VID-03 stream ended · #10 P2-APP-02 age gate (date wheel, Go Live gates) · #11 + #18 onboarding, if D4 is decided |
| 5 (Dec 14–18) | **#25 P2-VID-02 playback lifecycle** · #22 P2-DATA-05 + #33 P2-DES-02 + #16 P2-APP-08 cold-start states (the #1 product risk) · #21 P2-DATA-04 + #14 P2-APP-06 profiles · #13 P2-APP-05 For You / Following · #38 P2-OPS-03 app tests |

That's 32 points (29 without onboarding). **Proposed to move to Phase 3, Reece decides** (13
points): #93 P2-APP-10 landscape join (L; Ringward is portrait, so only OBS landscape games need
it), #17 P2-APP-09 web/tablet layout (already "cut first"), #15 P2-APP-07 edit profile and #20
P2-DATA-03 avatars bucket, #32 P2-DES-01 and #35 P2-DES-04 high-fidelity mockups (build from the
approved wireframes and the tokens instead).

### Sudip (game and streaming backend)

| Week | Tickets |
|---|---|
| 3 | Finish the Phase 1 streaming spike (D1: OBS ingest, start/end webhook, Android) · close #27 P2-GAME-01, #36 P2-OPS-01 (after Reece verifies the Vercel project) and #28 P2-GAME-02 (60 fps on the OBS machine) · #102 P2-DATA-08 game sessions and Realtime policies |
| 4 | #29 P2-GAME-03 round flow · #103 P2-GAME-06 host sign-in · #30 P2-GAME-04 readability through OBS into the app (needs D1 and #24) · start #23 P2-DATA-06 viewer counts (needs #24's player to join Presence) |
| 5 | #104 P2-GAME-07 viewer raids · #23 P2-DATA-06 finished · #31 P2-GAME-05 playtest #1 |

20 points plus the spike. **Proposed to move to Phase 3 or v2:** #105 P2-GAME-08 online duo (L,
already "cut first"; local keyboard duo stays), as decision 015 suggests.

### Handoffs between the two halves
- #94 `streams.orientation` (Reece) changes the `streams` table: Sudip reviews.
- #23 viewer counts (Sudip) needs the StreamPlayer from #24 (Reece) to join Presence on
  `stream:<id>`: agree the hook's name and place in #24's PR.
- #30 readability needs the D1 spike (Sudip) and the player in the app (#24, Reece).
- Every PR needs the other person's approval (1 required review), so review within a day.

---

## Risks
- **Reece's load.** Even after the proposed cut, Reece has ~10 points a week plus Phase 1's D4,
  wireframe review, prototype and hosting checks. If week 3 ends without #24 merged, cut more.
- **D1 spike slipping** delays Sudip's OBS readability check (#30) and the viewer-count job (#23).
  The feed itself doesn't wait: it plays seed streams.
- **New native modules** (`expo-video`) need a new development build; EAS build credits are
  limited, so batch native changes into one build (#37).
