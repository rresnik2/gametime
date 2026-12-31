# GameTime — notes for agents and teammates

GameTime is a vertical, swipe-to-discover feed of live gaming streams (iOS, Android and web from
one Expo codebase). Read these first:

- `GameTime — Product Plan.pdf`: the product plan (vision, MVP scope, roadmap)
- [PHASE_2_PLAN.md](PHASE_2_PLAN.md): the current phase (Nov 30 – Dec 18, 2026): order of work, **status** and risks
- [PHASE_3_PLAN.md](PHASE_3_PLAN.md): the next phase, Go live and chat (drafted Dec 10, 2026; dates in its heading): order of work, **status** and risks
- [PHASE_1_PLAN.md](PHASE_1_PLAN.md): Phase 1, still open until its gate; its **status** section lists what's left
- [docs/backlog.md](docs/backlog.md): Phases 2–4 tickets by phase and workstream, plus the v2 stretch list
- [docs/decisions/](docs/decisions/): decisions already made, and why
- [README.md](README.md): setup and commands

## Rule: always update the handover notes

The handover notes are how the next person or agent picks up the work without re-discovering
it. **Every PR must leave them accurate.** A PR that changes what's true about the project but
not the notes is incomplete, the same as a PR with failing tests.

The handover notes are:

| File | Holds |
|---|---|
| `AGENTS.md` (this file) | How we work, where things live, tooling pitfalls |
| `PHASE_2_PLAN.md` → **Status** (Phase 1's leftovers: `PHASE_1_PLAN.md`) | What's done and what's open |
| `docs/decisions/NNN-short-name.md` | One record per decision: context, decision, why, consequences |
| `README.md` | Setup and commands a human runs |

### Directions for any agent (or person)

Before you finish a task, and before you open or update a PR, go through this list and update
every note that's now wrong or incomplete, **in the same PR as the work**:

1. **Did you finish or start a tracked item?** Tick or add it in the plan's Status section, and
   update the "updated" date in its heading.
2. **Did you or the user make a decision** (a choice between options, a scope change, a vendor,
   a name, a region, an account)? Add `docs/decisions/NNN-short-name.md` using the next free
   number and the format of the existing records, then link it from the Status section. If it
   replaces an older decision, mark the old record "Superseded by NNN".
3. **Did something cost time** (a CLI default, a confusing error, a workaround, a test that
   caught a real bug)? Add one bullet to "Tooling pitfalls" below: the symptom, the cause, and
   what to do instead.
4. **Did an account, service, URL, ID, environment variable or workflow change?** Update
   "Where things live" or "How we work" below.
5. **Did a command or setup step change?** Update `README.md`.
6. **Is anything in the notes now false?** Fix or delete it. Stale notes are worse than none.

Rules for writing the notes:

- Write facts, not a diary: what is true now and what to do, not the story of how you got there.
- Use absolute dates ("Nov 15, 2026"), never "today" or "last week".
- **Never put secrets in the notes:** no passwords, tokens, secret keys or personal details. Say
  where a secret lives (for example "the maintainer's macOS Keychain"), never its value.
- Keep entries short. If a note needs more than a few lines, it probably belongs in a decision
  record.
- If you're unsure whether something is worth noting, note it.

If a task ends without a PR (for example, a change made directly in a dashboard), still update
the notes: open a small `docs/…` PR for them.

## How we work

- **`main` is protected.** Work on a branch (`feat/…`, `fix/…`, `chore/…`, `docs/…`, `ci/…`),
  open a PR, and squash-merge it once both required checks pass:
  "App (lint, typecheck, test, web build)" and "Database (migrations, seed, RLS tests)",
  and the other person has approved it (1 approval required since Nov 29, 2026). GitHub deletes
  a PR's branch when it merges. History is linear; don't merge-commit or force-push.
- **Before opening a PR:** `npm run lint`, `npm run typecheck`, `npm test`. If you touched
  `supabase/`, also `npm run db:reset`, `npm run db:test` and `npm run db:types` (CI fails if
  `src/lib/database.types.ts` is stale).
- **Open PRs get an automated check every day** (since Dec 21, 2026): a local scheduled task,
  `gametime-daily-pr-check`, runs in the Claude desktop app on Reece's Mac at about 3:13 AM (at the
  next launch if the app was closed) under Reece's GitHub login. It posts one comment-only review per
  new commit on non-draft PRs, labeled as automated; merges `main` into Reece's and Sudip's PR
  branches to fix clear conflicts, so pull before you push; and squash-merges their PRs only with the
  other person's approval on the latest commit, all checks green, no serious findings and no change
  requests or open threads. To keep a PR from merging, make it a draft or leave a thread unresolved.
  It never approves, and its review doesn't count as the other person's. Its instructions are in
  `~/.claude/scheduled-tasks/gametime-daily-pr-check/SKILL.md` on that Mac, not in the repo; Reece
  can pause or edit it under Scheduled in the app.
- **Scope is frozen at the MVP column** of the product plan, plus decision 010 (viewer raids
  and a duo mode in Ringward) and decision 017 (The Biosphere Realm ships too). v2 work (Play
  with me, clips, squads, push, mobile capture, a third game) goes in the "Stretch (v2)" list in `docs/backlog.md`, not in a PR.
- **Who owns what** ([decision 015](docs/decisions/015-team-and-ownership.md)): the team is
  Reece and Sudip. Reece owns the app (`src/`, the app's migrations, design, QA, release); Sudip
  owns the game and the streaming backend (`games/`, `supabase/functions/`, the game's and the
  stream lifecycle's migrations). The `streams` table and the game's channel messages are the
  handoff points: change them in a PR the other person reviews. An issue's assignee is its owner.
- **Backlog:** the tickets in `docs/backlog.md` are filed as GitHub issues #9–#90, #93–#94,
  #102–#107 and #127–#132 (milestones "Phase 2/3/4: …", labels `ws:*`, `size:*`, `blocked:*`). **The issues are the source of truth**
  for owner and progress. To add a ticket, add it to the file in the same format, then run
  `scripts/create-backlog-issues.sh` (dry run, validates) and `--apply`, which files only the new
  IDs. Re-scoping or cutting a ticket: edit the file and the issue by hand; the script never edits.
  When a `blocked:*` decision is made, remove that label from its issues.
- **Never start an EAS build** unless a person asks; the free plan has limited build credits.
- **Never push seed data to production.** `supabase/seed.sql` is local-only test data.
- **The games list is a migration,** not seed data (`20261208000200_production_games.sql`, P3-DATA-06).
  The seed upserts the same rows by the same fixed ids, which its streams and the pgTAP tests use.
  To change the list or a game's `play_url`/`cover_art_url`, add a new migration and update the
  seed's games insert to match.
- **Schema changes are new migrations** (`npx supabase migration new <name>`). Never edit a
  migration that has been pushed to the hosted project. Add RLS tests in `supabase/tests/` for
  any new table or policy.
- **Add packages with `npx expo install`**, not `npm install`.
- **Every change to the wireframes gets a review pass** before it is committed: screenshot the
  frames you touched, check them against the brief, fix, repeat until a pass finds nothing, and
  log it in `docs/wireframes/REVIEW.md` (the steps are at the top of that file).

## Where things live

| Thing | Where |
|---|---|
| GitHub | `rresnik2/gametime` (public) |
| Web hosting | Vercel project `gametime`, production at https://gametime-gold.vercel.app; every PR gets a preview. A new dynamic page (`src/app/…/[x].tsx`) needs a rewrite in `vercel.json`, or opening its link directly is a 404; `scripts/web-links/rewrites.test.mjs` checks |
| Native builds | Expo project `@rresniks-team/gametime`; profiles in `eas.json` |
| Database | Supabase project `ptswfeemhjkbmhgrjdqj` (us-west-1), GameTime org |
| Streaming provider (spike) | AWS member account `gametime-streaming`, region us-west-2 (IVS). Sign in at the access portal https://ssoins-7223101eef75d471.portal.us-east-1.app.aws with your AWS Builder ID (Identity Center lives in us-east-1), pick `gametime-streaming`, then switch the console to us-west-2; never the management account or root. The organization also holds an unrelated project's account: give GameTime people access to `gametime-streaming` only, by assigning them to that account in Identity Center (Multi-account permissions → AWS accounts), not by adding them to an existing `<account ID>-AdministratorAccess` group ([decision 019](docs/decisions/019-aws-account-for-streaming.md)) |
| App IDs | iOS bundle ID and Android package `com.rresnik2.gametime` |
| Design tokens | `src/theme/tokens.ts` (from the product plan's Theming section): the app's palette, a work in progress and not strict. Games don't use it: each game has its own theme and palette. White text goes on `primaryFill`/`liveFill`, violet text is `primaryText`, and text over video sits on `scrim` (decision 036); `src/theme/__tests__/contrast.test.ts` measures them |
| Brand mark and logo | `assets/brand/mark.svg` (source of truth) and `logo.svg` (mark + wordmark, generated); previews in `docs/brand/` |
| App icons, splash, favicon | Generated by `npm run icons` (`scripts/generate-icons.mjs`) into `assets/images/` and the iOS Icon Composer icon `assets/app.icon/`; never edit those files by hand |
| Wireframes | `docs/wireframes/index.html`: one self-contained page, every MVP screen by flow, plus open product questions. Preview with the `wireframes` config in `.claude/launch.json`; add `?real` to see phones at 100%. Review log: `docs/wireframes/REVIEW.md` |
| Game mockups | `docs/game/mockups/index.html`: mid-fidelity mockups of the three top game concepts (feed with overlay, game canvas, start/end, signature moments). Preview with the `game-mockups` config in `.claude/launch.json` (serves `docs/`; open `/game/mockups/`); `?real` = phones at 100%, `?zones` = app overlay outlined on each canvas, `?only=R1` = one frame. Review log: `docs/game/mockups/REVIEW.md` |
| High-fidelity mockups | `docs/hifi/index.html` (P2-DES-04, #35): one self-contained page with Go Live, chat, reactions and the action rail, Discover and the game page, report, block and chat filters, the raid and omen sheets, joined landscape and web, in the app's real tokens and components. Built screens are drawn as built, recommended changes marked under the frame. Preview with the `hifi` config in `.claude/launch.json`; `?real` = phones at 100%, `?asbuilt` = today's token colours instead of the proposed contrast fixes, `?only=G1` = one frame. Review log, coverage and open questions: `docs/hifi/REVIEW.md` |
| Demo streams without IVS | `scripts/demo-live/` ([decision 033](docs/decisions/033-demo-streams-without-ivs.md), temporary): OBS → MediaMTX on the presenter's Mac or Windows PC → Cloudflare quick tunnel → production feed, plus two looping replays from house accounts `ringward_replay` and `biosphere_replay`. `run.mjs` writes `streams` rows in production with the Supabase CLI; Ctrl-C or `--clean` ends every row whose `playback_url` is on `trycloudflare.com`. Steps in its README. Delete it once IVS works |
| OBS setup | `docs/obs-setup.md`: provider-neutral OBS settings for streamers (canvas per decision 011, 720p output, bitrate, 2 s keyframes, Custom server and key), plus the in-app guide copy, the exact screenshot spec (files go in `assets/obs-guide/`, not taken yet) and error copy for P3-APP-02 / P3-DES-01. Streamers tap Go Live before Start Streaming in OBS (PR #164's gap). Caps from [decision 028](docs/decisions/028-stream-caps-and-housekeeping.md) (Basic channel, 720p at 2,500 Kbps, 4 hours); values marked ⛔ live test wait on the first OBS → IVS test |
| Auth email | Hosted project sends confirmation emails (decision 026) with Supabase's built-in sender: it only delivers to the Supabase org's team members and about 2 an hour. A custom SMTP provider (credentials in the Supabase dashboard only) is needed before others can sign up. Locally, Mailpit at http://127.0.0.1:54324 catches every email |
| Viewer counts | Decision 027: the feed calls `heartbeat_stream()` every 20 s for the card on screen (`src/features/feed/viewer-heartbeat.ts`); pg_cron job `snapshot-viewer-counts` runs `private.snapshot_viewer_counts()` every 30 s into `streams.viewer_count` and `peak_viewer_count` |
| Stream housekeeping | Decision 028: pg_cron job `stream-housekeeping` runs `private.run_stream_housekeeping()` every minute: ends `pending` streams after 30 min and live streams with a provider session after the 4-hour cap (`private.max_stream_duration()`, migration `20261209000100`), then posts over-cap channel ARNs to `stop-streams` through `pg_net`. `end_my_stream` posts there too when a streamer ends a live stream, and the job repeats it for 10 minutes (`private.stream_stop_requests`, migration `20261221000300`). Needs Vault secrets `project_url` and `stream_housekeeping_secret` (not set yet; until then it ends rows and sends nothing). Tests in `supabase/tests/stream_housekeeping.test.sql` |
| Supabase client | `getSupabase()` in `src/lib/supabase.ts` |
| Live feed | `src/features/feed/`: `live-feed.tsx` (the Live tab), `use-feed.ts` (pages of `get_feed` plus Realtime on `streams`), `stream-card.tsx`, `cold-start.tsx` (C0–C2), pure list logic in `feed-list.ts`. AsyncStorage key `gametime.swipeHintSeen` (O3 hint) |
| Reactions | `src/features/reactions/` (P3-APP-06, #44): `use-reactions.ts` (the on-screen card's heart count, sending with a 300 ms throttle, others' hearts over Realtime), `hearts.tsx` (double-tap area over the video, the rail's heart with hold to repeat, the floating hearts). Reduced motion: only the count changes |
| Viewer actions (Raid, Omen) | `src/features/viewer-actions/`: what both games' rail buttons share. `game-actions.tsx` picks the button from the stream's `game_sessions` row, `use-host-request.ts` sends through the Edge Function and matches the host's answer by request id, `api.ts` joins the private channel, `action-sheet.tsx` has the sheet, status card and countdown |
| Raid button and sheet | `src/features/raids/` (P3-APP-15, #106): `use-raid.ts` (the round and the host's answers), `raid-sheet.tsx` (12-slot ring). Only on Ringward streams with raids on. Until the host says whether a round is on, a throw is allowed and its answer tells |
| Omen button and sheet | `src/features/omens/` (P3-APP-16, #127): `api.ts` (the omens, copied from the adapter's `OMENS`; the host's `state`), `use-omens.ts`, `omen-sheet.tsx`. Only on The Biosphere Realm's streams with omens on. The sheet waits for the host's first `state` (15 s at most) |
| Profiles | `src/features/profile/`: `api.ts` (`fetchProfile` by username or id: counts, games, last 10 streams, follow and block state), `use-profile.ts` (optimistic follow), `full-profile.tsx` (P1 in the Profile tab, P2 at `/u/[username]`), `mini-profile-sheet.tsx` (W4, from a feed card). `watchLive()` opens the Live tab with `?stream=<id>`; the feed jumps to it or fetches it (`fetchFeedRow`) |
| Stream summary | `get_stream_summary(stream_id)` (P3-DATA-05, migration `20261209000200`): for the end-of-stream screen (P3-APP-04), the streamer only (others get error `42501`): status, start and end, `duration_seconds` (null if it never went live), `peak_viewer_count`, `new_follower_count` (follows of the streamer made while it was live), `chat_message_count`, `reaction_count`. Security invoker, since every table it reads is public; tests in `supabase/tests/stream_summary.test.sql` |
| Go Live | `src/app/(tabs)/go-live.tsx`: `GoLiveGate` (16+, G0) around `StreamSetup` (`src/features/go-live/stream-setup.tsx`, G1, P3-APP-01). `api.ts`: `createStream()` inserts a `pending` stream (`title`, `game_id`, `orientation`) and, when `streams_one_active_per_user` refuses it (23505), returns the existing pending/live one; `fetchActiveStream()` resumes it on open. `?game=<id>` pre-fills the game. While the stream is `pending` the screen shows G2, `ConnectObs` (`connect-obs.tsx`, P3-APP-02): server and key from `create-live-stream` (`ingest.ts`; the key is hidden until revealed, never logged; reset asks first), and the OBS steps from `obs-guide.ts` sized for the stream's orientation. **`obs-guide.ts` holds the in-app copy of `docs/obs-setup.md`; change both together.** Copy buttons are web only (no clipboard module in the native apps yet; they show selectable text). After setup, `StreamDashboard` (`live-dashboard.tsx`, G2–G4, P3-APP-03) follows the stream row over Realtime (`own-stream-<id>-…`): "Waiting for OBS…" with G2 until the webhook sets `live`, then LIVE with the duration and `viewer_count`, then "Stream ended". **End stream** (and "Cancel this stream" while pending) asks first and calls `end_my_stream(target)` (security definer, ends that stream only if it is the caller's and pending or live, so an old dashboard can't end a newer stream; clients can't write `status`). The row is read again on every (re)subscribe and when the app returns to the foreground. It also asks IVS to stop the broadcast (decision 028); OBS keeps trying to reconnect, so the copy still says to stop OBS too. Chat on the dashboard waits for P3-APP-05 (#43); the summary is P3-APP-04 (#42). The Go Live tab's ring pulses while live (`use-own-live.ts`, static with reduced motion) |
| Stream player | `StreamPlayer` in `src/features/player/` (expo-video on iOS/Android, hls.js on web, decision 022); state machine in `player-state.ts`. Dev screen `/dev/player` plays every stream from `get_live_feed` plus a broken URL; `?nativehls` forces the browser's own HLS on web |
| End-of-stream summary | P3-APP-04. The screen (G5) is `src/features/go-live/stream-summary.tsx`, shown by `StreamDashboard` once the stream has ended: the numbers, copy for how it ended (End stream here, the 4-hour limit, ended elsewhere, never went live), "Go live again" (setup with the same game) and "Done" (own profile) |
| App test helpers | `src/test/` (P2-OPS-03): fake Supabase client `supabase.ts`, `expo-router` stand-in, `renderWithApp()`, fixtures (`fakeSupabase.realtime()` delivers a Postgres change to the open channels); `setup.ts` runs before every test file (resets them, mocks AsyncStorage). Screen tests mock `@/lib/supabase` and `expo-router` with them; see `src/features/feed/__tests__/feed-states.test.tsx` |
| Chat | `src/features/chat/` (P3-APP-05, #43): `use-chat.ts` (the on-screen card's history, then Realtime INSERT/DELETE on `chat_messages`; closed when the card leaves the screen; live messages are held until the block list has loaded, and history is read again on every `SUBSCRIBED`), `chat-overlay.tsx` (W1, collapsed: newest 4, each fades after 6 s; the rail's Chat button opens it), `chat-panel.tsx` (W2: sheet on phones, docked column from 1024 px wide), pure logic in `chat-list.ts` (300 characters as `char_length` counts them). One `useChat` in `live-feed.tsx` for the active card. A filter's `raise exception` (P0001, P3-DATA-02) is shown to the sender as it is |
| Feed and profile RPCs | `get_feed` (ranked: For You and Following; score weights are constants at the top of `supabase/migrations/20261203000200_ranked_feed.sql`), `get_live_feed` (unranked, dev screens), `get_profile_counts`, `is_username_available`, `get_usually_live` (cold start), `has_blocked_me(other)` (signed in only: has this person blocked me?); tests in `supabase/tests/feed.test.sql` and `rls.test.sql` |
| Discover tab | `src/features/discover/` (P3-APP-08, #46): `api.ts` (the two RPCs, `orderGames`: originals, favorites, then the server's order), `use-discover.ts` (each list has its own loading and error state; `usePolled` in `src/hooks/use-polled.ts` reads it again every 30 s while in view and never shows it across accounts), `discover-screen.tsx` (live row and tiles, 2 to 6 per row). A live card opens `/?stream=<id>`; a tile opens the game page |
| Game page | `src/features/games/` (P3-APP-09, #47): `game-page.tsx` at `/game/[slug]` (live streams, "Play it" for originals, "Add to my games", Go live with the game picked, "Usually live" when nobody is), `game-watch.tsx` at `/game/[slug]/watch?stream=<id>` (`LiveFeed` with a `game`: only its streams, no Following / For You toggle, an end card). The favorite toggle is `src/features/favorites/use-favorite-game.ts` |
| Report and block (app) | P3-APP-11 (#49): `src/features/safety/`. `SafetyProvider` (in `src/app/_layout.tsx` and the tests' `renderWithApp`) owns the ⋯ menu, the report flow and the block dialog, all in one `Modal` whose contents change (iOS can refuse to present a modal while another closes); screens call `useSafety().openActions/report/block`, and signed-out viewers go to `/auth/sign-up`. Reports insert into `reports` with `reason` = "<reason>: <details>" (details up to 450 characters). `blockUser`/`unblockUser` emit `onBlockChange`, which the feed (drops that streamer's cards and moves to the next one), chat (hides their messages) and profiles (refresh) listen to. Settings is `/settings` (gear on your own profile), the block list `/settings/blocked`. Chat messages take long-press, screen-reader actions or, on web, a ⋯ button (`ChatPanel`'s `onMessageActions`) |
| Discover RPCs | `get_discover_games()` (every game with its live stream count and total viewers, busiest first, then by name) and `get_live_streams(game, cursor, page_size)` (live streams by viewers, all games or one, same columns as `get_feed` without the score, cursor `viewer_count\|stream_id`), P3-DATA-03, migration `20261221000200`. Both hide streams by people the caller blocked or who blocked them, and leave them out of the counts. Search is cut to v2 (decision 032). Tests in `supabase/tests/discover.test.sql` |
| Chat filters | P3-DATA-02 (#54, migration `20261221000100`, [decision 034](docs/decisions/034-built-in-chat-filter.md)): `chat_filters` (one row per streamer, theirs alone under RLS: `use_builtin_list` default on, `block_links` default off; no row = defaults). Trigger `chat_messages_filter` (`private.enforce_chat_filters()`) rejects a filtered message with P0001 "Not sent: blocked by the streamer's chat filters", which the app shows as it is. The built-in list is `private.chat_filter_terms` (no client can read it; add terms in a new migration); matching in `private.normalize_chat_text` and `private.chat_term_pattern`, links in `private.chat_text_has_link`. Tests in `supabase/tests/chat_filters.test.sql` |
| Avatars | Storage bucket `avatars` (P2-DATA-03, migration `20261220000200`): public, at most 2 MB, JPEG, PNG or WebP. Files go under `<user id>/`; storage policies let a signed-in user write, replace, delete and list only their own folder. Public files are served by URL without a policy, so nobody can list other people's avatars. `profiles.avatar_url` holds the public URL. Tests in `supabase/tests/avatars.test.sql` (direct deletes on `storage.objects` need `storage.allow_delete_query`) |
| Edit profile | `src/app/profile/edit.tsx` → `src/features/profile/edit-profile.tsx` (P2-APP-07, wireframe P3); saving and avatar uploads in `edit-api.ts`, picking and cropping in `pick-avatar.ts` (`expo-image-picker`, `expo-image-manipulator`). `showProfileEdit`/`onProfileEdited` keep every profile on screen in step, like `onFollowSaved` for follows. Feed cards keep the avatar they loaded until the next refresh; `Avatar` shows the initial when a picture doesn't load (a replaced photo's file is deleted) |
| Device favorites and onboarding flag | `src/features/favorites/store.ts` (AsyncStorage keys `gametime.favoriteGames`, `gametime.onboarded`, `gametime.favoritesPendingFor`; decision 004). Picks go to an account only when it's signed up on this device: `sign-up.tsx` calls `migrateToProfile()`, or with email confirmation `AuthProvider` does at that account's first sign-in. Migrating clears the device's picks; logging in to an existing account never takes them. To see onboarding again on web, clear the site's local storage |
| Terms and Community Guidelines | `src/features/legal/documents.ts` is the only source; the app shows it at `/legal/terms` and `/legal/community-guidelines`, and `npm run legal:docs` writes `docs/legal/*.md` from it. A class-project draft, not reviewed by a lawyer |
| Edge Functions | `supabase/functions/<name>/`: `index.ts` (Deno entry, wires Supabase and providers) and `handler.ts` (logic with injected dependencies, tested by `npm run test:functions` under Node 24). Shared code in `_shared/`: `sigv4.ts` (AWS request signing, Web Crypto only) `ivs.ts` (the IVS calls we use) and `secrets.ts` (constant-time shared-secret check). `create-live-stream` (P3-VID-01): a streamer's ingest and key reset; secrets `IVS_AWS_ACCESS_KEY_ID`, `IVS_AWS_SECRET_ACCESS_KEY`, optional `IVS_AWS_REGION`, set as Supabase function secrets (not set yet, #71). `video-webhook` (P3-VID-02): IVS start/end events from an EventBridge API destination (header `x-gametime-webhook-secret`, secret `VIDEO_WEBHOOK_SECRET`, `verify_jwt = false` in `config.toml`) into the service-role-only `apply_stream_event` RPC, which holds the stream lifecycle rules; it also calls IVS `StopStream` when the RPC says `unclaimed_broadcast` (decision 028's amendment), so it needs the IVS secrets too (not set up in AWS yet). `stop-streams` (P3-DATA-01): called only by the `stream-housekeeping` job through `pg_net` (header `x-gametime-housekeeping-secret`, secret `STREAM_HOUSEKEEPING_SECRET`, `verify_jwt = false`), calls IVS `StopStream` for over-cap channels (not deployed yet). The app's lint, typecheck and Jest skip `supabase/functions/`; CI's "Edge Functions" job runs `deno lint` and `deno check` on them (config in `supabase/functions/deno.json`). Deploys and secrets: Reece, per README → "Edge Functions" (P3-OPS-01) |
| Function secrets and the IVS webhook | Runbook `docs/streaming-setup.md` and scripts in `scripts/streaming-setup/` (P3-OPS-02, #71; a person runs them, not run yet as of Dec 9, 2026). Hosted: Supabase function secrets on `ptswfeemhjkbmhgrjdqj` (`supabase secrets list --project-ref ptswfeemhjkbmhgrjdqj` shows names only). `IVS_AWS_*`: the access key of IAM user `gametime-edge-functions` (policy `gametime-edge-functions-ivs` = `scripts/streaming-setup/ivs-function-policy.json`), copy in the password manager of whoever made it. `VIDEO_WEBHOOK_SECRET`: also in the EventBridge connection `gametime-video-webhook` (us-west-2, `gametime-streaming`), which API destination `gametime-video-webhook` and rule `gametime-ivs-stream-state` use; copy in the password manager. `STREAM_HOUSEKEEPING_SECRET`: also in Vault as `stream_housekeeping_secret` (decision 028); copy in the password manager. Local: `supabase/functions/.env` (git-ignored) from `supabase/functions/.env.example`, loaded by `npx supabase functions serve`. The spike's rule `gametime-d1-spike-stream-state` only logs to `/aws/events/gametime-d1-spike`; delete it once the fixtures are recorded |
| Cost and usage check | `docs/cost-usage-check.md` (P4-OPS-04, #88): decision 001's budget, read-only scripts `scripts/cost-check/aws-usage.sh` (IVS hours from CloudWatch `AWS/IVS`, charges from Cost Explorer) and `supabase-usage.sh` (needs a Supabase personal access token: Reece), the projection to demo day, AWS Budgets templates (`budget.json`, `budget-notifications.json`, placeholders only) and the report template. Not run yet as of Dec 9, 2026 |
| Backlog | `docs/backlog.md`; issue filer `scripts/create-backlog-issues.sh` (dry run unless `--apply`) |
| Original games | `games/<slug>/`, standalone web builds kept out of the Expo app's lint, typecheck and Jest. The MVP game: `games/ringward/` (decision 009; final art drawn in code since Dec 10, 2026, see its README; Vite + TypeScript, own `package.json`, CI job "Game" publishes `ringward-dist`, its own Vercel project with Root Directory `games/ringward` (config in `games/ringward/vercel.json`), production at https://ringward-umber.vercel.app from `main`; cover art for the app at `/cover.png`, from `games/ringward/public/`, made with the dev-only scene page `shots.html?scene=cover`). Also `games/the-biosphere-realm/`, Sudip's god-simulation reworked for streaming with the session adapter and tests (decision 014), in the MVP too (decision 017): plain static page, `build-web.mjs` copies it and the engine into `dist/web/` (CI job "Engine" tests it and publishes `biosphere-dist`), its own Vercel project `the-biosphere-realm` with Root Directory `games/the-biosphere-realm` (config in `games/the-biosphere-realm/vercel.json`; setup steps below and in the README), production URL: not created yet (#130; only Reece, whose team owns the Vercel projects, or Sudip in a browser can create it). Once the URL exists, a follow-up migration sets the `the-biosphere-realm` row's `games.play_url` (migration `20261208000200` left it null, P3-DATA-06). **This copy is its source of truth** (Nov 22, 2026); `SudipKing/The-Biosphere-Realm` is the earlier original and still holds `tools/` (chronicler, ruler bridge) |
| Session engine (proposed, decision 014) | `games/engine/gametime-engine.js`: roles (optional host, players, viewers, AIs) and the house rules every game shares; rules and adapter contract in `games/engine/README.md`. Biosphere's adapter: `games/the-biosphere-realm/src/session.js` (local demo `src/session-local.js`, `?session&host&players=2&ai=2&viewers=40`). Biosphere's stream view for phones (P3-GAME-07): `src/stream.js`, `?stream` or V; readability shots `shots.html`; cover art `cover.png` (drawn by `tools/cover.html`, deployed at `/cover.png`). Biosphere's host (P3-GAME-08, decision 031): H opens a panel in its own window (out of the OBS capture); `src/host.js` (omens in, `state` out, the sign-in/stream/channel state machine), `src/host-supabase.js`, `src/host-panel.js`, public settings in `src/host-config.js` (written by `build-web.mjs` from `SUPABASE_URL` / `SUPABASE_PUBLISHABLE_KEY`), supabase-js vendored in `vendor/`; dev omens with `npm run omens:dev` (local Supabase only). Tests: `npm run test:games` |
| Game design | `docs/game/concepts.md` (shortlist), `docs/game/design.md` (one page), `docs/game/playtests.md` (playtest kit and findings), `docs/game/hosting-and-interaction.md` (raids, duo, Realtime channels `ringward:<stream_id>` and `ringward-duo:<stream_id>`, and The Biosphere Realm's `biosphere:<stream_id>`); pick tracked in decision 009, multiplayer in 010 |
| Viewer Edge Functions | `ringward-launch` (P3-DATA-07): viewer launches into a live Ringward stream, sent to the host on `ringward:<stream_id>`; `biosphere-omen` (P3-DATA-09): viewer omens on `biosphere:<stream_id>`. Both send as the service role through Realtime's HTTP broadcast (`_shared/realtime.ts`). Shared checks (session, live, host switch, blocks, username from `profiles`, cooldown) in `_shared/viewer-action.ts`, real dependencies in `_shared/viewer-deps.ts` (Deno only), test doubles in `_shared/test-deps.ts`; cooldowns in `private.viewer_cooldowns` via the service-role-only `claim_viewer_cooldown` RPC ([decision 030](docs/decisions/030-viewer-functions.md)). Both deployed Dec 28, 2026. Request and answers: docs/game/hosting-and-interaction.md |
| Jev (TypeSafe), dev tool only | `POST https://api.typesafe.ai/v1/systemone`, model `jev-latest`; docs https://docs.typesafe.ai/llms.txt; local skill copy in `.claude/skills/typesafe-ai/` (git-excluded). Use it when it helps, no per-call approval, under $5/month; rules in [decision 013](docs/decisions/013-jev-dev-tool.md) |
| Demo video | `demo/moonshot-demo.mp4` (86 s, narrated by macOS's Zoe (Premium) voice, burned-in captions), built by `node demo/build.mjs` from `demo/script.json`: edit the scenes there and re-run. Local stack only; the portfolio's GameTime (Artifact 5) card plays its own copy, `public/GameTimeDemo.mp4` in `rresnik2/rresnik2.github.io`, so copy the MP4 there after a rebuild ([decision 035](docs/decisions/035-demo-video.md)) |
| CI failure triage | `.github/workflows/ci-triage.yml` (runs when CI fails; comments on the PR) and `scripts/ci-triage/` (questions in `questions.mjs`, live check `probe.mjs`, tests `npm run test:scripts`) |
| Fallback looping stream | `scripts/fallback-loop/` (P4-VID-01, #79): `run.mjs` loops a recording to a house account's IVS ingest during `FALLBACK_HOURS` and stops at 2+ real live streams; logic in `schedule.mjs` (tests `npm run test:scripts`). Run by a person; every variable and the house-account setup are in its README. The house account's stream key and password stay with whoever runs it, never in the repo |

**Creating The Biosphere Realm's Vercel project (Reece, or Sudip in a browser; #130):** Vercel
dashboard → Add New → Project → import `rresnik2/gametime` again, like Ringward's. Project name
`the-biosphere-realm`; Root Directory `games/the-biosphere-realm`; "Include files outside the Root
Directory in the Build Step" **on** (the default; the build copies `../engine/`); Framework Preset
"Other" with no dashboard overrides (no install, `node build-web.mjs`, output `dist/web` come from its
`vercel.json`); Node.js 24.x; production branch `main`; automatic Git previews on and **Skip
deployment** for unaffected changes **off** (an engine-only change is outside the Root Directory);
environment variables `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` for **Preview and Production**,
the hosted project's public values (the same as the app's `EXPO_PUBLIC_` ones; `build-web.mjs`
refuses a secret key) for host sign-in (#132); without them the game builds with host sign-in off.
Vercel promotes the first deployment to production whatever its branch, so redeploy `main`
afterwards. Check `<url>/?session&host&players=2&ai=2&viewers=40` (world draws, session panel,
no console errors, `<url>/engine/gametime-engine.js` is 200), then record the URL in the Original
games row above and add a migration that sets the row's `play_url`.

Environment variables: `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.
Locally they come from `.env` (local Supabase); Vercel (production, preview) and EAS (preview,
production) hold the hosted project's values. Only public keys go in `EXPO_PUBLIC_` variables.
Edge Function secrets (`IVS_AWS_*`, `VIDEO_WEBHOOK_SECRET`) are never `EXPO_PUBLIC_` and never in
the root `.env`: see the "Function secrets" row above. `TYPESAFE_API_KEY` (Jev, decision 013) lives in the maintainer's shell profile (`~/.zshrc`) and as
a GitHub Actions repository secret: never in the repo, Vercel or EAS, and never with an
`EXPO_PUBLIC_` prefix.
Ringward reads the same public values as `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`
(locally `games/ringward/.env`, from its `.env.example`; on Vercel its own project's settings).

## Tooling pitfalls (each of these has cost time)

- **Never key a plain object by a username or other user input.** `obj['__proto__']` is
  `Object.prototype`, so a Ringward viewer named `__proto__` skipped the raid cooldown and filled
  the queue (#145 review, Dec 3, 2026). Use a `Map` (or `Object.create(null)`) for per-user state
- **`npm install` on Windows can drop Linux-only optional packages from a lockfile** (Ringward's
  `@emnapi/*` and rolldown/lightningcss Linux bindings, npm 11, Dec 2, 2026). CI's `npm ci` then
  fails with "Missing: … from lock file". Add packages on macOS or Linux, or merge only the new
  entries into the existing lockfile and check that nothing was removed (`git diff --stat` shows
  insertions only)
- **`supabase db query --remote` refuses to run in an agent's shell** ("HostedMutationConsentRequiredError"),
  even for a `select`: pass `--read-only` for reads, and `--yes` for writes only after a person has
  approved them. Its JSON (`--output-format json`) goes to stdout, the update notice to stderr (Dec 12, 2026).
- **`db query --remote --read-only` can't call functions that use `private.is_blocked_by`** (`get_discover_games()`,
  `get_live_streams()`): "permission denied for function is_blocked_by", because it runs as
  `supabase_read_only_user`, which has no grant. The app's roles do. To check such a function in production, call
  `/rest/v1/rpc/<name>` with the publishable key (Dec 24, 2026).
- **A new worktree isn't linked to the hosted Supabase project** ("Cannot find project ref"). Copy
  `supabase/.temp/` from the main checkout or run `npx supabase link --project-ref ptswfeemhjkbmhgrjdqj`.
- **Supabase CLI 3 targets the local stack by default.** Pass `--remote` for the hosted project
  (`db push --remote`, `db lint --remote`, `migration list --remote`). It also refuses
  confirmations in agent runs: re-run with `--yes` only after a person has approved.
  A read-only check (`db query --remote "select …"`) needs `--read-only` instead, and no approval.
- **`supabase config push` sends every setting in `config.toml`,** including local-dev values.
  Production overrides live under `[remotes.production]`. Always run `npx supabase config diff`
  first and check that only intended changes appear.
- **RLS policies that check another user's private rows** (for example "has the streamer
  blocked me?") must call a `security definer` helper such as `private.is_blocked_by()`. A plain
  subquery runs with the caller's permissions, can't see the other user's rows, and silently
  passes. The RLS tests caught this once.
- **Put `security definer` helpers in the `private` schema, never in `public`.** Every function
  in `public` is callable over HTTP (`/rest/v1/rpc/<name>`), and Postgres grants execute to
  everyone by default, so a definer helper there lets anyone ask what RLS hides.
  `public.is_blocked_by()` leaked every block list this way (#158). `public.can_stream()` leaked who
  is 16+ the same way (migration `20261230000100`). `private` isn't in `config.toml`'s `api.schemas`; grant `anon`/`authenticated` execute on the helper so policies
  and `security invoker` functions can still call it.
- **Column-level privileges on `streams`:** clients may only insert `user_id, title, game_id` and
  update `title, game_id`. Status, playback info and viewer counts are service-role only (the
  video webhook).
- **CLI logins from an agent's shell:** the user's own terminal login may not be visible to the
  agent. Expo works with `npx eas-cli@latest login --device --non-interactive` (then `--resume`
  with the number the user sees); Vercel's CLI runs its own device flow. Never ask for or paste
  tokens.
- **Vercel** promotes a new project's first deployment to production regardless of branch.
  Preview URLs sit behind Vercel login (deployment protection, Hobby plan: owner only).
- **iOS Simulator:** this machine also runs Apple Watch simulators; target an iPhone by UDID.
  The dev-client launcher may hide the local dev server behind its discovery filters; open
  `exp+gametime://expo-development-client/?url=http%3A%2F%2F127.0.0.1%3A8081` with
  `xcrun simctl openurl`, or run `npx expo start` and press `i`.
- **Accessibility props that do nothing on the web (react-native-web 0.21):** `accessibilityState`,
  `accessibilityHint`, `hitSlop` and `accessibilityElementsHidden` are dropped without a warning. Use
  `aria-checked`, `aria-selected`, `aria-expanded`, `aria-disabled` and `aria-hidden`, which work
  everywhere, and give small controls a real 44 px `minWidth`/`minHeight`. (`accessibilityState`'s
  `selected` stays on Follow buttons: a web button can't be "selected", and its label says it.) Space
  presses only buttons there: spread `pressOnSpace()` (`src/lib/press-on-space.ts`) on a radio, checkbox,
  switch or tab. A new route needs a line in `src/lib/page-title.ts`, and a `Modal` an `aria-label`.
- **Expo Router tab triggers:** custom tab buttons omit `ref` because expo-router's slot ref type
  doesn't match React Native 0.88's yet (see `src/components/navigation/app-tabs.tsx`).
- **Wireframes in the in-app browser:** opening `docs/wireframes/index.html` as a `file://` URL renders a static snapshot that won't scroll. Serve it instead (`python3 -m http.server 8090 --directory docs/wireframes`, or the `wireframes` launch config).
- **The root toolchain picks up everything under `games/` unless told not to:** `expo lint`
  lints every JS file, `tsc` includes every `**/*.ts`, and Jest runs every `*.test.ts`. The
  games have their own tooling, so `eslint.config.js` ignores `games/*`, `tsconfig.json`
  excludes `games`, and `jest.config.js` ignores `<rootDir>/games/`. Keep all three. The same goes
  for `supabase/functions/` (Deno imports such as `jsr:` break `tsc`; its tests run under `node --test`).
- **Jest also ran the tests in Claude Code worktrees** (`.claude/worktrees/*`, full copies of the
  repo), and a stale copy failed `npm test` locally on Nov 22, 2026. CI has no worktrees, so it
  passed there. `jest.config.js` ignores `<rootDir>/.claude/`; keep it.
- **Screenshots of The Biosphere Realm with headless Chrome:** `chrome --headless --screenshot
  --virtual-time-budget=…` hung on it (the sim and its animation frames keep virtual time busy). Drive
  Chrome over the DevTools protocol instead: launch with `--remote-debugging-port`, open
  `shots.html?…`, wait until the page's title is `ready`, then `Page.captureScreenshot`.
- **The Biosphere Realm loads `../engine/gametime-engine.js`,** so serve `games/`, not its own folder
  (`python3 -m http.server 8092 --directory games`, or the `biosphere` launch config). Served alone it
  still plays, without shared sessions. For a deploy, `node games/the-biosphere-realm/build-web.mjs` writes a
  self-contained `dist/web/` (engine at `engine/`); its Vercel project must keep "Include files outside the
  Root Directory" on, and an engine-only change must not be skipped as "unaffected". The "Claude rules" switch talks to
  a bridge at `http://127.0.0.1:8787`, which an https page can't reach (mixed content), so `src/ruler.js`
  only calls it on a page served from localhost or opened with `?bridge`; elsewhere the switch is hidden. Its tests load the real game headless in a Node `vm` with a
  do-nothing DOM (`test/load-headless.cjs`); loading takes about 10 s, so load once per test file.
- **The Biosphere Realm's host panel is a pop-up window** (so OBS doesn't capture it). The browser
  only allows it from a real key press, so it can't be opened from an agent's synthetic input or
  the Browser pane; to check the panel there, point `window.open` at a same-origin iframe from the
  console. The host settings are only in a build (`build-web.mjs` with `SUPABASE_URL` and
  `SUPABASE_PUBLISHABLE_KEY`); serving `games/` directly has host sign-in off.
- **`deno lint` and `deno check` catch what Node's tests don't** (Dec 9, 2026, P3-OPS-01): Node
  only strips the types, so a Deno-only type error (Web Crypto wants a `BufferSource`, not
  `Uint8Array<ArrayBufferLike>`) passed `npm run test:functions` and failed `deno check`. Test
  files start with `// deno-lint-ignore-file require-await` (their async stubs have nothing to
  await), and `deno.json` turns off `no-import-prefix` so each function keeps its inline `jsr:`
  imports and deploys on its own with no import map.
- **Ringward tests use `node --test`, not Jest:** `src/*.ts` imports use `.ts` extensions and
  only erasable TypeScript (no enums), so Node 24 runs them with no build step.
- **The Browser pane pauses animation when it's hidden,** so a canvas game looks frozen there.
  Ringward exposes its state as `window.ringward` in dev; step it from the console by importing
  `/src/game.ts` and calling `update()`. Vite's HMR adds `?t=` to module URLs, so that import
  can be a second copy of the module; that's fine, since the state object is shared.
- **A new route fails `npm run typecheck` locally** ("not assignable to type … RelativePathString")
  until the dev server has seen it: typed routes come from `.expo/types/router.d.ts`, which only
  `npx expo start` regenerates. Start it (or open the page) and re-run. CI has no generated file,
  so it types routes loosely and passes either way.
- **`router.navigate()` to a screen already in the stack pushes a second copy** (expo-router 4+),
  so the Live tab mounted twice and supabase-js threw "cannot add `postgres_changes` callbacks
  … after `subscribe()`": `channel(topic)` returns the existing channel for a topic. Use
  `router.dismissTo()` to go back to a screen, and give each mounted Realtime channel its own topic
  (`use-feed.ts` adds `useId()`) (Dec 4, 2026).
- **A swipe-to-close `PanResponder` on a sheet never fired on iOS** when the drag started on a
  child; claim it in the capture phase (`onMoveShouldSetPanResponderCapture`), as
  `mini-profile-sheet.tsx` does.
- **Driving the Android emulator with `adb shell input`:** typing (`input text`) when no field has
  focus sends keys to React Native's dev shortcuts, and "r" reloads the app (any word with an r).
  Take a screenshot to check the field has focus first. In a long session `input swipe` and
  `input tap` stopped registering; `input motionevent DOWN/MOVE/UP` still worked. `npx expo
  run:android` can build and then time out on "ADB package query": install the APK with
  `adb install -r android/app/build/outputs/apk/debug/app-debug.apk` (Dec 4, 2026).
- **`expo-doctor` rejects `eas-cli` as a project dependency;** scripts call `npx eas-cli@latest`.
- **TypeScript 6** doesn't pick up global types automatically; `tsconfig.json` lists `"jest"`
  in `types`.
- **Icons and splash:** web has no native splash screen, and native icon/splash changes only
  appear in a new build. Check them without a build: `npx expo prebuild --no-install` in a
  throwaway copy of the repo, and `xcrun actool assets/app.icon --compile <dir> --platform iphoneos
  --minimum-deployment-target 17.0 --app-icon app --output-partial-info-plist <dir>/p.plist`
  (writes flattened PNGs you can look at). The web export turns `favicon.png` into `favicon.ico`.
- **npm cache permissions:** if `npm install` fails with `EACCES` on `~/.npm/_cacache`, use
  `--cache <some writable dir>` or fix ownership of `~/.npm`.
- **The TypeSafe Claude Code plugin (`typesafe@typesafe-ai`) doesn't install:** its marketplace
  isn't found and the source is unverified (Nov 17, 2026). Use the vendor's skill file copied to
  `.claude/skills/typesafe-ai/` (git-excluded) and the docs at https://docs.typesafe.ai/llms.txt.
- **`TYPESAFE_API_KEY` is empty in an agent's shell:** it's set in `~/.zshrc`, which
  non-interactive shells don't load. Pass it for one command without printing it:
  `TYPESAFE_API_KEY="$(zsh -ic 'printf %s "$TYPESAFE_API_KEY"')" node scripts/ci-triage/probe.mjs`.
- **`node --test scripts/` fails with one "test failed":** Node treats the folder as a file. Use a
  glob, as `npm run test:scripts` does. Jest would also pick up `*.test.mjs` and fail to load it,
  so `jest.config.js` ignores `scripts/`.
- **Local iOS builds (`npx expo run:ios`) need CocoaPods,** and if it's missing Expo's CLI installs
  it with Homebrew on its own (it did on Nov 17, 2026: CocoaPods 1.17 and Ruby 4.0.9). In an
  agent's shell `pod install` then fails twice: `unicode_normalize` errors because no locale is
  set (export `LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8`), and "certificate verify failed" because
  Homebrew Ruby's CA bundle can't verify cdn.cocoapods.org (export
  `SSL_CERT_FILE=/etc/ssl/cert.pem`). Set all three for the build command only.
- **Local Android builds (`npx expo run:android`) work without EAS** (first build about 10 min;
  Android Studio's SDK is in `~/Library/Android/sdk`, emulator `Medium_Phone_API_37.0`). Set
  `ANDROID_HOME=~/Library/Android/sdk` and `JAVA_HOME` to Android Studio's `Contents/jbr/Contents/Home`.
  The emulator can't reach your Mac's `127.0.0.1`: run `adb reverse tcp:54321 tcp:54321` (local
  Supabase) and `adb reverse tcp:8081 tcp:8081` (Metro). Prebuild rewrites the `android` and `ios`
  scripts in `package.json` to `expo run:*`: revert that before committing. When typing with
  `adb shell input text`, Gboard's "Try out your stylus" sheet can capture the text; turn it off
  with `adb shell settings put secure stylus_handwriting_enabled 0` (Nov 29, 2026).
- **A PR stacked on another PR's branch merges into that branch, not `main`.** #117 was based
  on #116's branch, which wasn't deleted after #116 merged, so #117 landed there and had to be
  redone as #119 (Nov 28, 2026). GitHub now deletes merged branches, which retargets stacked PRs
  to `main`; still check a PR's base is `main` before merging.
- **`db push --remote` refuses a migration dated before the last one already on the hosted
  project.** A PR that sits open for days can fall behind: #140 and #141 (`20261202…`) had to be
  renumbered to `20261208000200`/`000300` on Dec 8, 2026. Before merging a migration, compare its
  timestamp with `npx supabase migration list --remote=<ref>` and rename it if it's older (only if
  it has never been pushed). Two PRs can also pick the same timestamp (#156 and #163 both used
  `20261207000100`): check `supabase/migrations/` on `main` first.
- **Vercel's free plan allows 100 deployments a day,** and every push can use two (`gametime` and
  `ringward`). `main` requires up-to-date branches, so updating all open PRs after each merge used it
  up on Dec 22, 2026, and every later push got a failed Vercel check. Update only the PR you're about to
  merge, or combine approved PRs into one batch PR.
- **A PR in a GitHub stack can't be merged with `gh pr merge`** ("part of a stack and must be
  merged using the asynchronous merge REST API"), and a draft can't merge at all. Mark it ready
  (`gh pr ready <n>`), then `gh api -X PUT repos/rresnik2/gametime/pulls/<n>/merge-async -f
  merge_method=squash -f merge_action=direct_merge -f sha=<head sha>` (add `-F bypass_rules=true`
  only when Reece says to skip review) and poll `…/merge-async/<uuid>` until `merged` (Dec 8, 2026).
  After a stacked PR is squash-merged, the next one's branch conflicts with `main` on every file the
  lower PR touched: merge the lower PR's final branch head into it first, then `main`, and take the
  upper branch's side only after checking `main`'s files equal that head.
- **The `web` launch config always serves the main checkout,** and running the main checkout's
  Expo CLI on a worktree (`npx expo start .claude/worktrees/x`) gives a 500 ("expo-font server
  context accessed outside of withServerContext()"). Run the worktree's own CLI
  (`.claude/worktrees/x/node_modules/.bin/expo start .claude/worktrees/x --web --port 8083`) from a
  temporary launch entry, and remove the entry afterwards (Dec 8, 2026).
- **Metro doesn't see file changes in a worktree under `/private/tmp`:** restart
  `npx expo start --clear` after edits, or work in a worktree under the repo.
- **The local Supabase stack needs Docker, and Docker Desktop on Windows needs WSL 2:** if
  `docker version` can't reach `dockerDesktopLinuxEngine` and `wsl --status` says virtualization
  isn't enabled, turn on virtualization in the firmware and run `wsl --install --no-distribution`
  (admin). Until then `db:reset`, `db:test` and `db:types` can't run locally; the CI "Database"
  job runs them on every PR.
- **The CI database job must start Realtime:** `realtime.messages` (where channel policies live)
  is created by the Realtime service, so `supabase start -x …` must not exclude `realtime`.
- **Web Audio's `DynamicsCompressorNode` adds its own make-up gain** (about +6.8 dB at -12 dB
  threshold, 20:1: `(1 / gain at 0 dB) ^ 0.6` in the spec), so a "limiter" alone makes quiet sounds
  louder. Ringward follows it with a gain of the inverse (`limiterMakeupGain()` in
  `games/ringward/src/sound-mix.ts`); measured in Chrome with an `OfflineAudioContext`, the chain is
  unity below -12 dBFS and stays under about -10 dBFS for inputs up to +12 dBFS (Dec 2, 2026).
- **AWS Identity Center showed no "AWS accounts" or "Permission sets" pages,** and the CLI said
  "Permission Sets are not enabled for this IAM Identity Center instance": multi-account permissions
  were off. They're turned on under Identity Center → Settings → Management (done Dec 4, 2026, from
  the management account in us-east-1). The `<account ID>-AdministratorAccess` groups predate that
  and aren't how GameTime access is given.
- **"Explicit deny in a service control policy" in us-west-2:** the Root SCP
  `AdvancedModeRegionRestrictionSecurityControlPolicy` (management account → Organizations →
  Policies) allows us-west-2 in `RegionFloor`, but its `UsWest2Partitional` statement still denies
  every us-west-2 action not in its `NotAction` list. `ivs:*`, `events:*` and `logs:*` were added
  on Dec 6, 2026. For another denied service, add `"<service>:*"` to that list (Edit policy); it
  applies to every member account.
- **Testing video in the tools:** the Claude browser pane refuses `devstreaming-cdn.apple.com`
  (`fetch` fails, no request logged), so the Apple bipbop seed stream shows "Stream unavailable"
  there; check it on a simulator or in a normal browser. On Android, `adb shell uiautomator dump`
  never returns while a video plays (the screen is never idle); use `adb exec-out screencap -p`.
  A cold-booted emulator may show "System UI isn't responding": tap Wait (Dec 3, 2026).
- **Component tests (Jest, Testing Library 14):** `render()`, `act()`, `fireEvent()` and `userEvent`
  calls return promises; await every one. An un-awaited `act()` doesn't fail its own test but breaks later
  ones in the file ("Unable to find" for text that's there). `jest.mock()` factories can't use
  imports: load helpers inside with `jest.requireActual('@/test/…')` (same module instance as the
  test's import), and never put a JSX stub in a factory; put it in `src/test/` instead.
  Jest's fake timers stop the Live tab from re-rendering after a state update (Dec 6, 2026): test
  timed behavior on the component alone (`stream-card.test.tsx`), and drive the Live tab with real
  timers and its buttons. To scroll the feed, `fireEvent.scroll` the `RCTScrollView` with a full
  `nativeEvent` (`contentOffset`, `contentSize`, `layoutMeasurement`).
- **Routes can't have tests next to them:** every file under `src/app/` is a route, so a
  `__tests__` folder there becomes screens. Test a screen from its feature's `__tests__` by importing
  `@/app/…`.
- **Android emulator timings are CPU-starved:** `Medium_Phone_API_37.0` has 1 vCPU
  (`hw.cpu.ncore=1`), so the JS thread, UI thread and every ExoPlayer share one core; under that
  load about half of `adb shell input swipe` gestures don't register, so swipe until you have 30
  `[feed] first frame` samples rather than counting swipes. `console.log` debugging through Metro
  slows it further; measure without it. Opening the dev-client URL while the app runs can crash it
  ("App react context shouldn't be created before"): `am force-stop` first. expo-video's docs say
  Android buffers 20 s ahead; the code default is 50 s (Dec 8, 2026, #25).
- **Low-latency HLS on iOS needs HTTP/2.** AVPlayer plays MediaMTX's `hlsVariant: lowLatency` over
  plain HTTP/1.1 (`http://127.0.0.1:8888`) but stays about 6 s behind, like ordinary HLS; through
  the Cloudflare tunnel (HTTP/2) it's about 2 s. Measure the demo's delay through the tunnel. A new
  quick tunnel's hostname can take a minute to resolve on this Mac (curl exit 6, Safari stuck
  loading); wait and retry. MediaMTX also answers a first playlist request with a cookie-check
  redirect, so use `curl -L -c jar -b jar` (Dec 14, 2026).
- **A full-screen canvas fill with `globalCompositeOperation = 'multiply'` drops frames** (55–57
  fps at 1080p on an AMD Vega 10 laptop iGPU; Ringward's sepia wash, Nov 29, 2026). Do the blend
  in CSS instead (`mix-blend-mode: multiply` on an overlay element, as in
  `games/ringward/index.html`). Caching full-screen gradients in offscreen canvases made it slower,
  not faster. Measure frame rate with the page visible: a hidden Claude browser pane throttles to
  30 fps, and Ringward's `?fps` meter shows it on screen.
- **When the Claude window itself isn't on screen, the browser pane runs `requestAnimationFrame`
  at about 3 fps** even when the pane is "shown" (Dec 10, 2026), so no frame-rate reading from it
  means anything. Ringward's `shots.html?scene=perf` runs 6 s of autopilot and writes the fps and
  draw times into the page title, so a headless Chrome with the real GPU (`--headless=new
  --enable-gpu --use-angle=d3d11 --remote-debugging-port=…`) can read it over the DevTools
  protocol. Compare against `main` in the same session, alternating runs: other work on the
  machine moves the absolute numbers a lot (60 down to 40 fps for the same code).
- **Headless Chrome won't make a window narrower than about 500 px,** so `--window-size=390,844
  --screenshot` gives a cropped, off-centre picture of a phone layout. Set the size with the
  DevTools protocol's `Emulation.setDeviceMetricsOverride` instead. Ringward's `shots.html` takes
  `&stream=1080x1920` to draw at a stream's size and scale it into the window, which is how a
  stream looks in the feed.
- **Homebrew's ffmpeg (9.1) has no `drawtext` or `subtitles` filter,** so captions can't be added
  by ffmpeg here. `demo/build.mjs` draws them into a PNG per scene with headless Chrome and
  overlays the video on it (Dec 16, 2026).
- **Playwright's `recordVideo` records at the viewport's CSS size:** a larger `size` (say 2x for
  `deviceScaleFactor: 2`) gives a quarter-size picture in a grey frame. Use the viewport's size.
- **The feed ignores small scroll steps on web:** its scroll snap is mandatory, so wheel steps under
  half a card snap back to the same card. Scroll one card's height at once (the list is the screen
  less the tab bar, 783 px in a 390x844 window). `npx supabase db query --output-format json`
  prints a command tag (`UPDATE 0`), not JSON, for writes.

---

## Expo guidance

This is an Expo/React Native mobile application. Prioritize mobile-first patterns, performance, and cross-platform compatibility.

### Expo has changed — do not trust your training data

Expo ships breaking changes every SDK release. APIs you remember are likely renamed, moved, or removed. Before writing any code that touches an Expo, EAS, or React Native API:

1. Read the major version of the `expo` package in `package.json`.
2. Fetch the matching versioned docs: `https://docs.expo.dev/versions/v<major>.0.0/`
3. For anything else, fetch https://docs.expo.dev/llms.txt — an index of all Expo docs with corrections to common LLM misconceptions. Follow its links to the specific page you need; never answer from memory.

### Commands

Use `bunx` instead of `npx` if the project uses bun (`bun.lock` present).

```bash
npx expo install <package>  # ALWAYS use instead of npm/yarn/pnpm/bun add — resolves SDK-compatible versions
npx expo start              # start the dev server
npx expo lint               # lint
npx tsc --noEmit            # typecheck
npx expo-doctor             # diagnose dependency and config issues
npx expo install --fix      # fix incompatible package versions
```

Run lint and typecheck before declaring any task done.

### Navigation & Routing

- Use **Expo Router** for all navigation. Routes live in `src/app/` — every file there is a screen, `_layout.tsx` files define navigators. Keep non-route code (components, hooks, utils) outside `src/app/`.
- Import `Link`, `router`, and `useLocalSearchParams` from `expo-router`.
- Docs: https://docs.expo.dev/router/introduction.md

### Building with EAS

Use EAS to build, sign, and submit the app in the cloud (`eas build`, `eas submit`) and to ship over-the-air updates (`eas update`) — no local Xcode or Android Studio required. Run EAS CLI as `bunx eas-cli <command>` in Bun projects, or `npx eas-cli@latest <command>` otherwise; substitute that for bare `eas` in docs examples.
Docs: https://docs.expo.dev/eas/index.md

### Rules

- If `ios/` and `android/` directories do not exist, they are generated (Continuous Native Generation). Never create or edit them by hand — configure native behavior in `app.json` and config plugins.
- Expo Go only includes its bundled native modules. After adding a library with native code, the app needs a development build: `npx expo run:ios|android` locally, or `eas build --profile development`.
- Prefer recommended Expo modules over third-party libraries, and check your available skills before adding dependencies. Docs: https://docs.expo.dev/versions/latest/index.md
