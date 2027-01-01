# GameTime — Phase 3 Plan: Go live and chat (Weeks 6–8)

**Dates:** Mon Dec 21, 2026 – Fri Jan 8, 2027, straight through the holidays
([decision 032](docs/decisions/032-phase-3-dates-and-scope.md)). **Goal** (from
[docs/backlog.md](docs/backlog.md)): a 16+ user streams from OBS, viewers find the stream in the
feed or through Discover, chat, react, follow, report and block, and the streamer controls chat
filters. (Sharing a stream is cut to v2 by decision 032.)

The tickets, with acceptance criteria, are in [docs/backlog.md](docs/backlog.md) → Phase 3 and the
GitHub milestone "Phase 3: Go live and chat" (47 open after decision 032: 45 from before, plus two
new ones; it includes the 7 tickets moved in from Phase 2 by [decision
016](docs/decisions/016-phase-2-scope-cut.md)). **The issues are the source of truth for owner and
progress**; this file holds the order, the status summary and the risks. Phase 2's open items stay
in [PHASE_2_PLAN.md](PHASE_2_PLAN.md) until it ends on Dec 18, 2026; whatever is still open then
moves here.

Critical path: **D1 (IVS channel) → P3-VID-01 deployed → P3-VID-02 wired to EventBridge →
P3-APP-01/02/03 → P3-VID-04 end-to-end OBS test.** The app half doesn't wait on AWS: Go Live
setup, the key screen and the dashboard can be built on the local stack (a stubbed
`create-live-stream` answer, and `apply_stream_event` called with the service role). Only the
end-to-end test (#62), playtest #2 (#67) and the Biosphere readability check (#131) need a real
IVS channel.

---

## Status (updated Dec 28, 2026)

Update this list in the same PR as the work. Sudip's PRs opened before this plan record their
Phase 3 work in PHASE_2_PLAN.md; from Dec 21, 2026, Phase 3 work is recorded here.

**Decided**
- [x] **Dates, scope and the AWS cut-off** (Dec 10, 2026, [decision 032](docs/decisions/032-phase-3-dates-and-scope.md)):
  straight through Dec 21, 2026 – Jan 8, 2027; #48 search results and #50 share cut to v2; two new
  tickets for Reece, custom SMTP (#186) and a contact channel (#185); if `gametime-streaming` isn't
  verified by Fri Dec 18, 2026, escalate to AWS Support and decide between waiting and Mux

**Done before the phase started** (Phase 3 tickets started early; details in PHASE_2_PLAN.md)
- [x] **P3-DATA-08 (#128)** Biosphere session channel and Realtime policies, merged and pushed Dec 8, 2026
- [x] **P3-GAME-02 (#64)** Ringward sound, moved into Phase 2 (decision 021), merged Dec 7, 2026
- [x] **P3-GAME-04 (#66)** Ringward production deploy and `play_url`, closed Dec 8, 2026
- [x] **P3-VID-01 (#59) and P3-VID-02 (#60): code merged Dec 8, 2026** (#163, #164), migrations
  pushed. Both reopened: **not deployed or run against IVS** (needs the IVS channel, #71's secrets
  and the EventBridge destination)
- [x] **P3-DATA-06 (#58)** games list merged and pushed Dec 8, 2026; reopened for cover art. Ringward's is in #188
  (merged Dec 11, 2026; migration `20261209000700` is on the hosted project); The Biosphere Realm's comes later

**Merged Dec 11, 2026** (Sudip's PRs, reviewed and merged by Reece). Their five migrations
(`20261209000100`, `000200`, `000300`, `000500`, `000700`) are on the hosted project (checked Dec 12,
2026). **Edge Functions:** `ringward-launch` and `biosphere-omen` are deployed (Dec 28, 2026); both refuse
signed-out callers, and no real launch or omen has been sent in production yet. `create-live-stream`,
`video-webhook` and `stop-streams` are **not deployed**: they wait for the IVS secrets (#180)
- [x] #173 Edge Functions in CI and the deploy runbook (#70)
- [x] #174 **P3-VID-03 stream caps (#61, part) and P3-DATA-01 stream housekeeping (#53)** (Dec 9, 2026,
  Phase 3 tickets started early; [decision 028](docs/decisions/028-stream-caps-and-housekeeping.md)):
  Basic low-latency channels (already what `create-live-stream` creates), 720p30 at 2,500 Kbps,
  4 hours per stream; `docs/obs-setup.md` matches. pg_cron job `stream-housekeeping` (every
  minute) ends pending streams after 30 min and live streams past the cap, and asks the new
  `stop-streams` Edge Function (through `pg_net`) to call IVS `StopStream` so OBS is cut off.
  pgTAP tests in `supabase/tests/stream_housekeeping.test.sql`, Node tests for `stop-streams`.
  **Left:** deploy `stop-streams`, set `STREAM_HOUSEKEEPING_SECRET` and the
  two Vault secrets (steps in decision 028; Reece, or Sudip with approval); a live test that the
  cap really cuts OBS off, and the measured values in `docs/obs-setup.md` (P3-VID-04, after AWS
  verification)
- [x] #184 **Unclaimed broadcasts stopped (follow-up to #60 and #53)** (Dec 9, 2026, decision 028's
  amendment): when a start event finds the streamer has no pending or live stream,
  `apply_stream_event` returns `unclaimed_broadcast` and `video-webhook` calls IVS `StopStream`,
  so OBS started before Go Live, or reconnecting after the cap, isn't billed; a delayed start while
  a stream is pending or live stops nothing. Migration `20261209000500`, pgTAP and Node tests.
  **Left:** `video-webhook` needs the IVS secrets (#71) when deployed; check it in the live test
- [x] #175 **P3-DATA-05 stream summary stats (#57)** (Dec 9, 2026, Phase 3 ticket started early):
  `get_stream_summary(stream_id)` returns duration, peak viewers, new followers during the
  stream, chat and reaction counts, for the streamer only (anyone else gets `42501`). Security
  invoker in `public`, because every table it reads is public. Migration `20261209000200`, pgTAP
  tests in `supabase/tests/stream_summary.test.sql`, `database.types.ts` updated by hand. The
  summary screen (P3-APP-04, #42) is #217, merged Dec 24, 2026
- [x] #176 `ringward-launch` (#107; decision 030) and #179 `biosphere-omen` (#129)
- [x] #182 OBS guide (#68): `docs/obs-setup.md` has the error copy (wrong key or server, waiting
  for OBS, disconnected, time limit) with the stream status behind each, what happens when OBS
  starts before Go Live (#184 cuts it off; OBS's retry goes live once Go Live is tapped), and an
  exact screenshot spec. Left: Sudip takes the 10 screenshots
- [x] #139 Biosphere deploy (#130); left: Reece creates its Vercel project
- [x] #190 Biosphere stream view for phones (#131) and cover art (#58). Left: the
  OBS-to-phone run and the 5-second test (Sudip, in person); the `cover_art_url` migration once
  #130's URL exists
- [x] #188 Ringward final art, title screen and logo, cover art (#63, closes it), feedback effects
  (#65: left, tuning from playtest #1's findings) and Phase 2's readability pass (#30). Opened Dec 10, 2026
- [x] **P3-APP-01 Go Live setup (#39), Reece's ticket taken by Sudip Dec 10, 2026** while Reece was away (#191):
  title, game picker (favorites first, `?game=` pre-fill), orientation; creates a `pending` stream or
  resumes the one already pending or live. The dashboard (#41) is #193
- [x] **P3-APP-02 stream key and OBS guide (#40)**, Sudip (#192): server and key from
  `create-live-stream`, show/copy/reset, the seven OBS steps for the picked orientation. Copy is web only;
  the OBS screenshots (#68) and the D1 values (bitrate, maximum length) are still to come
- [x] #183 cost check (#88, Phase 4 ticket started early): `docs/cost-usage-check.md`, read-only IVS
  and Supabase usage scripts, projection to demo day, AWS Budgets steps; left: run it once IVS has
  usage, Reece checks the budget and spend cap

**Dec 22, 2026 batch:** #177, #180, #181, #198, #199, #201, #204, #210 and #213, each approved by Reece,
merged as one PR to save Vercel deployments; ticked below.

**Hosted database:** every migration up to `20261221000300` is on the hosted project (Dec 28, 2026), so the
built-in chat filter (`20261221000100`) is on for every stream in production

**Sudip's PRs** (reviewed Dec 11, 2026; stacked PRs merge bottom first, and check each
one's base is `main` before merging, see AGENTS.md)
- [x] **P3-APP-13 chat filter settings (#51), merged Dec 28, 2026, Reece's ticket taken by Sudip Dec 13, 2026 (#203):**
  `/settings/chat-filters` (hi-fi P6) with the two switches, each saved at once (flips back with "Couldn't save. Try again."
  on failure), and a "Chat filters for my streams" row in Settings for 16+ accounts. The live
  dashboard's stream card links there too ("Chat filters", X4)
- [x] **P3-APP-06 reactions (#44)**, merged Dec 28, 2026, Reece's ticket taken by Sudip Dec 23, 2026 (#222):
  `src/features/reactions/` (hi-fi W3). Double-tap the video or tap (or hold) the rail's heart; others' hearts
  float up over Realtime. **Left:** a run against a real Supabase and a check on a phone (gestures, haptics)
- [x] **P3-APP-15 Raid button and sheet (#106)**, merged Dec 28, 2026, Reece's ticket taken by Sudip Dec 23, 2026 (#223):
  `src/features/raids/` (hi-fi RD1 to RD6). Left: a try against a real host and on a phone; the joined landscape view when #93 builds it
- [x] **P3-APP-16 Omen button and sheet (#127)**, merged Dec 28, 2026, Reece's ticket taken by Sudip Dec 24, 2026 (#225):
  `src/features/omens/` (hi-fi OM1 to OM4). Left: a try against a real host and on a phone; the joined landscape view when #93 builds it
- [ ] **P3-APP-11 report and block (#49), Reece's ticket taken by Sudip Dec 13, 2026 (#202, merged Dec 24, 2026; #49 stays open for what's left):** report a
  stream (the rail's new ⋯), a person (⋯ on their profile) or a chat message (long-press) with hi-fi R1–R3's reasons,
  details and "Also block"; block with B1's confirm; blocked streamers leave the feed and their chat goes at once;
  Settings (gear on your profile) with Blocked accounts (unblock, Undo), the terms and Log out. The chat filter
  row is #203 (#51). **Left:** the contact row (#185), the "Blocked nova · Undo" toast, a run against a real Supabase, and a
  check on an iPhone (Report, Block and View profile open from the menu; the keyboard doesn't cover the details box)
- [x] **P3-DATA-02 chat filters (#54), Reece's ticket taken by Sudip Dec 13, 2026:** `chat_filters`
  (built-in list on, links allowed by default; RLS: the streamer's own row only) and an insert trigger on
  `chat_messages` that refuses filtered messages with "Not sent: blocked by the streamer's chat filters".
  How the list matches is [decision 034](docs/decisions/034-built-in-chat-filter.md). Migration
  `20261221000100`, pgTAP tests in `supabase/tests/chat_filters.test.sql`. The settings screen is #51
- [x] #180 function secrets and IVS webhook runbook (#71 stays open until it's run; decision 029, proposed):
  [docs/streaming-setup.md](docs/streaming-setup.md) and `scripts/streaming-setup/`, run by a person:
  IAM user `gametime-edge-functions` limited to the IVS calls in `_shared/ivs.ts`, the function
  secrets via `supabase secrets set`, the deploy of `create-live-stream`, `video-webhook` and
  `stop-streams`, and a new EventBridge rule `gametime-ivs-stream-state` to the
  `video-webhook` API destination (the spike's rule only logs). Local secrets in
  `supabase/functions/.env` from `.env.example`. Nothing run yet: after AWS verification, Sudip or
  Reece runs the AWS steps and Reece the Supabase step
- [x] #181 Biosphere host sign-in and omens (#132; decision 031); Sudip ran it end to end on local
  Supabase on Dec 20, 2026
- [x] #193 live dashboard (P3-APP-03, #41), merged Dec 22, 2026
- [x] #215 End stream also stops the broadcast at IVS (follow-up to #193's review; decision
  028's Dec 21, 2026 amendment), merged Dec 28, 2026. Migration `20261221000300` is on the hosted project.
  **Left:** it stops nothing until `stop-streams` is deployed and its secrets and the two Vault secrets are
  set (#180's runbook); `stop-streams` refuses more than 20 channels in one request, so send them in batches
- [ ] Phase 2's #143 host sign-in (#103) → #145 raids (#104) → #146 online duo (#105, Phase 3,
  draft). #143 and #145 need one local end-to-end run before merging
- [x] **P3-APP-09 game page and filtered feed (#47)**, merged Dec 28, 2026, Reece's ticket taken by Sudip Dec 23, 2026
  (#220): `src/features/games/` (hi-fi D3, D3b, D4). The game's live streams, "Play it" for GameTime's own games,
  "Add to my games", and "Go live with <game>". A stream opens the feed filtered to the game, starting there.
  **Left:** a run against a real Supabase and a check on a phone
- [x] **P3-APP-08 Discover tab (#46)**, merged Dec 28, 2026, Reece's ticket taken by Sudip Dec 23, 2026 (#219):
  `src/features/discover/` (hi-fi D1, D1b; wireframe X2). "Live now" row (top 20 by viewers; a card opens the
  feed at that stream) and the game tiles: originals, then favorites, then by live count. Read again every 30 s
  while the tab is on screen. Tiles open the game page (#47). **Left:** a run
  against a real Supabase and a check on a phone
- [x] **P3-DATA-03 Discover RPCs (#55)**, merged Dec 24, 2026 (#211), Reece's ticket taken by Sudip Dec 20, 2026:
  `get_discover_games()` for the game tiles and `get_live_streams(game, cursor, page_size)` for the
  "live now" row and the game page, with the feed's block filtering. Migration `20261221000200`,
  pgTAP tests in `supabase/tests/discover.test.sql`. The Discover tab (#46) and the game
  page (#47) use them
- [x] **P3-APP-07 follow and unfollow (#45)**, Reece's ticket taken by Sudip Dec 20, 2026. Most of it
  shipped with #154 and #156 (the buttons on the feed card, mini-profile and profile, optimistic
  counts, the Following feed). #210 adds the rest: a light haptic on iOS and Android, one shared
  `toggleFollow` in `src/features/feed/follow.ts` that ignores a second tap on the same streamer
  while the first write is in flight, and profile screens that show a follow saved elsewhere.
  Signed out, follow still opens sign-up; the sign-up sheet is #52
- [x] **P2-DATA-03 avatars bucket (#20)**, merged Dec 21, 2026 (#212). Reece's ticket (moved to
  Phase 3 by decision 016) taken by Sudip Dec 20, 2026: public `avatars` bucket, 2 MB, images only,
  users write only `<their id>/…`.
  Migration `20261220000200`, pgTAP tests in `supabase/tests/avatars.test.sql`. **Left:** edit
  profile (#15) uploads to it
- [x] **P2-APP-07 edit profile (#15)**, Reece's ticket (moved to Phase 3 by decision 016) taken by
  Sudip Dec 20, 2026 (PR #213): `/profile/edit` (wireframe P3) with photo, username,
  bio (160) and favorite games (at least 1, decision 023). Photos are cropped square, resized to
  512 px JPEG and uploaded to `avatars/<id>/<time>.jpg`; a photo that's replaced or never saved is
  deleted. Save shows the change on every profile on screen at once and rolls back with a message
  if it fails. The profile row and the games are separate requests: what's saved is tracked after each,
  so a partial save never deletes the live photo, and the screen can't be left while saving. New native modules `expo-image-picker` and `expo-image-manipulator`: **iOS and
  Android need a new development build** (EAS, Reece) before Change photo works there
- [x] #177 fallback loop (#79, Phase 4 ticket started early):
  `scripts/fallback-loop/`, ffmpeg loop to a house account during set hours, off at 2+ real live
  streams, "replay loop" title on its stream row, Node tests; left: the recording (#81), a house
  account and a live test
- #189 share a stream (#50) was closed unmerged Dec 12, 2026 (cut to v2 by decision 032); its
  branch `feat/share-stream` stays

Each of these PRs edits PHASE_2_PLAN.md and AGENTS.md, so each merge leaves the next a small
notes conflict.

**In review: Reece's tickets taken by Sudip (Dec 12–13, 2026)**
- [x] **P2-APP-09 web and tablet feed (#17)**, Sudip, Dec 31, 2026: from 768 px a portrait stream sits in a
  centered 9:16 frame, uncropped; on web, one stream per ↑ ↓ key or wheel flick. The chat column came with #43.
  Then hi-fi X1's row of actions under the video, ▲ ▼ buttons and sound on the video, from 1024 px where it fits;
  M for sound, C for chat, and docked chat collapses. **Left for later:** X5's chat under the video on tablets, and
  "Full screen" (#93)
- [x] **P3-APP-05 chat (#43)**, Sudip: collapsed overlay (W1), panel (W2) and a docked column from
  1024 px, history plus Realtime for the card on screen, blocked accounts hidden, the 300-character
  limit, signed-out and ended states, and a filter's rejection shown to the sender. Built from the
  wireframes and tokens, then matched to #35's hi-fi (#199): the rail's Chat button, and `colors.primaryText`
  (#9B82FF, the hi-fi's readable violet). Reece's Dec 21, 2026 review is fixed.
  **Left:** a check on an Android phone (the keyboard doesn't cover the message box or close after a
  send; back works with a profile open over the chat), the joined landscape view's lower-left placement (needs #93), long-press → report
  (#49), and the ☺ emoji picker (the system keyboard has emoji)

**In review: high-fidelity mockups**
- [x] #35 P2-DES-04 hi-fi Go Live, chat, Discover, safety and raids (Sudip, Dec 13, 2026):
  [docs/hifi/index.html](docs/hifi/index.html), every checklist item drawn, search results marked v2
  (decision 032). Proposes three contrast colours (`primaryFill`, `primaryText`, `liveFill`) and a
  few changes to the built Go Live screens; Reece's answers to the open questions in
  [docs/hifi/REVIEW.md](docs/hifi/REVIEW.md) decide what the app tickets build

**Not started:** the rest of Reece's Phase 3 tickets.

**Not built, and not in any ticket yet**
- "Forgot password?" on log-in (carried from PHASE_2_PLAN.md)

---

## Order of work

Points: S = 1, M = 2, L = 4 (decision 015). After decision 032, Reece holds 50 points (48 kept
plus the two new S tickets) and Sudip 31, much of Sudip's already in review.

### Reece (app, design, QA)

| Week | Tickets |
|---|---|
| 6 (Dec 21–25) | **Review Sudip's open PRs first** (the rest merged Dec 11, 2026): #180, #143 → #145, #181, #193, #177. **Admin:** add Sudip to the Supabase org (a Phase 1 leftover; until then every hosted deploy and secret is Reece's), the Biosphere Vercel project (#139). **Tickets:** #186 P3-OPS-05 custom SMTP · #185 P3-APP-17 contact channel · #35 P2-DES-04 hi-fi Go Live, chat, Discover, safety (decision 016: first, the screens below need it) · #54 P3-DATA-02 chat filters · **#43 P3-APP-05 chat** (on seed streams) · **#39 P3-APP-01 Go Live setup** |
| 7 (Dec 28–Jan 1) | **#40 P3-APP-02 stream key and OBS guide** (copy from #182) · **#41 P3-APP-03 live dashboard** · #42 P3-APP-04 summary (on #175) · #44 P3-APP-06 reactions · #49 P3-APP-11 report and block · #51 P3-APP-13 filter settings · #56 P3-DATA-04 moderation runbook · #52 P3-APP-14 signed-out prompts · #45 P3-APP-07 follow (partly built in #154/#156: check what's left) |
| 8 (Jan 4–8) | #55 P3-DATA-03 Discover RPCs (game tiles and live counts; no search results) · #46 P3-APP-08 Discover · #47 P3-APP-09 game page · #106 P3-APP-15 Raid sheet · #127 P3-APP-16 Omen sheet · #93 P2-APP-10 landscape join · #72 P3-OPS-03 web smoke test · #69 P3-DES-02 usability test · #73 P3-OPS-04 preview builds (only with Reece's go-ahead: EAS credits) · then #17 web/tablet layout, #15 + #20 edit profile and avatars, #32 hi-fi for the Phase 2 screens |

Weeks 6–8 hold 12, 13 and 25 points. Phase 2's pace was about that, but week 8 is too full: **if
week 7 ends with #41 not merged, the next cuts are** #32, then #17, then #15 + #20, then #93 (a
new scope decision). The safety tickets (#54, #49, #56) and #186 stay ahead of the usability test.

### Sudip (game and streaming backend)

| Week | Tickets |
|---|---|
| 6 (Dec 21–25) | Answer reviews on the queue above · **finish D1** as soon as AWS verifies `gametime-streaming`: IVS channel, OBS ingest, start/end events, latency, Android · with Reece, run #180's runbook (#71) and deploy the functions (#70) · close Phase 2's #28 (60 fps on the OBS machine) and #30 (readability through OBS) |
| 7 (Dec 28–Jan 1) | **#62 P3-VID-04 end-to-end OBS test** (needs #41) · #68 OBS screenshots · #63 P3-GAME-01 final art and title screen · #65 P3-GAME-03 tuning from playtest #1 · #105 online duo (#146) |
| 8 (Jan 4–8) | **#67 P3-GAME-05 playtest #2** through the real Go Live path · #131 P3-GAME-07 Biosphere readability · #58 cover art in the games list |

### Handoffs between the two halves
- Go Live (#39–#41, Reece) calls `create-live-stream` and watches `streams.status`, which the
  webhook sets (Sudip). Until #184 merges, the guide must say to tap Go Live before starting OBS.
- #42 summary (Reece) reads `get_stream_summary` from #175 (Sudip).
- #106 Raid and #127 Omen sheets (Reece) call #176 and #179 (Sudip) and read the host's channel state.
- #62 and #67 need Reece's dashboard (#41) and a real IVS channel.
- Every PR needs the other person's approval (1 required review), so review within a day.

---

## Risks
- **AWS account verification.** `gametime-streaming` was still pending on Dec 9, 2026, so there is
  no IVS channel, no deployed `create-live-stream` and no webhook. Everything end-to-end (#62, #67,
  #131, Phase 2's #30) waits on it; the app half doesn't. Cut-off Fri Dec 18, 2026 (decision 032).
- **Reece's load.** 50 points over three holiday weeks, plus a 15-PR review queue and every hosted
  deploy and secret while Sudip isn't in the Supabase org. Watch week 7; the next cuts are listed above.
- **Review queue and notes conflicts.** Sudip's PRs are stacked and all edit the same notes files;
  each merge costs a small conflict fix on the next.
- **Holidays.** Christmas (Fri Dec 25) and New Year's Day (Fri Jan 1) fall in weeks 6 and 7, and
  reviews may take longer than a day.
- **Sign-ups.** Production email only reaches Supabase org members until #186's SMTP provider is
  set up (decision 026), which blocks outside testers in #67 and #69.
- **Safety before strangers.** Chat goes in front of people for the first time: chat filters
  (#54), report and block (#49), the moderation runbook (#56) and a contact channel (#185) land
  before the usability test.
- **EAS credits.** #73 preview builds only with a person's go-ahead; batch native changes.
