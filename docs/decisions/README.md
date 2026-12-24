# Decision records

One file per decision, numbered in order. 001–006 match D1–D6 in `PHASE_1_PLAN.md` §3.

| # | Decision | Status |
|---|---|---|
| [001](001-streaming-provider.md) | Streaming provider: Amazon IVS | Decided (Dec 7, 2026; ingest and events spike still open) |
| [002](002-in-app-games.md) | Ship one original browser game in the MVP | Decided (round limit superseded by 012, viewer interaction by 010, one game by 017) |
| [003](003-viewer-count.md) | Viewer counts from Realtime Presence | Superseded by 027 |
| [004](004-anonymous-viewing.md) | Watching without an account: favorites on the device until sign-up | Decided |
| [005](005-age-gate.md) | Age gate: 13+ to use, 16+ to stream | Decided |
| [006](006-stream-key-security.md) | Stream keys in an owner-only table | Decided |
| [007](007-accounts-and-hosting.md) | Accounts, regions and app IDs | Decided |
| [008](008-brand-mark-and-app-icons.md) | Brand mark and app icons | Decided |
| [009](009-game-concept.md) | The original game: Ringward, re-themed as fish in a barrel (name TBD) | Decided |
| [010](010-game-multiplayer-and-viewers.md) | The MVP game has viewer interaction and a 2-player mode | Decided |
| [011](011-stream-orientation.md) | Vertical feed; landscape streams rotate when you join them | Decided |
| [012](012-game-session-length.md) | The original game may be quick or long-form (replaces 002's round limit) | Decided |
| [013](013-jev-dev-tool.md) | Jev (TypeSafe) as a dev-time judgment tool, not in the app | Decided |
| [014](014-game-session-engine.md) | A shared session engine for every game (host, players, viewers, AIs) | **Proposed** |
| [015](015-team-and-ownership.md) | Team of two: Reece builds the app, Sudip builds the game and the streaming backend | Decided |
| [016](016-phase-2-scope-cut.md) | Phase 2 scope cut: seven tickets move to Phase 3 | Decided |
| [017](017-biosphere-in-mvp.md) | The Biosphere Realm ships in the MVP alongside Ringward | Decided |
| [018](018-biosphere-mvp-scope.md) | The Biosphere Realm's MVP scope: public build plus viewer omens | Decided |
| [019](019-aws-account-for-streaming.md) | AWS account for the streaming spike: `gametime-streaming`, us-west-2 | Decided |
| 020 | Ringward duo invites (in PR #146, parked until Phase 3 by 021) | Proposed |
| [021](021-sound-in-phase-2-duo-parked.md) | Ringward's sound joins Phase 2; online duo stays parked until Phase 3 | Decided |
| [022](022-web-playback-hls-js-first.md) | Web playback: hls.js first, the browser's own HLS as the fallback | Decided |
| [023](023-wireframe-review-answers.md) | Answers to the wireframes' 14 open product questions | Decided |
| [024](024-no-email-confirmation.md) | No email confirmation at sign-up | Superseded by 026 |
| [025](025-launch-games-list.md) | The launch games list is the two originals plus nine genres | Decided |
| [026](026-email-confirmation-on.md) | Email confirmation is back on | Decided |
| [027](027-viewer-counts-from-heartbeats.md) | Viewer counts from heartbeats, not Realtime Presence | Decided |
| [028](028-stream-caps-and-housekeeping.md) | Stream caps (Basic, 720p at 2,500 Kbps, 4 hours) and cutting off over-cap broadcasts | Decided (Dec 9, 2026, amended the same day: the webhook stops unclaimed broadcasts, and Dec 21: End stream stops the broadcast; not yet tried against IVS) |
| [029](029-edge-function-aws-credentials.md) | AWS credentials for the Edge Functions: one least-privilege IAM user | **Proposed** (in the #71 PR) |
| [030](030-viewer-functions.md) | Viewer actions go through Edge Functions with a cooldown in Postgres | **Proposed** |
| [031](031-biosphere-host-panel.md) | The Biosphere Realm hosts from a panel in its own window, with supabase-js vendored | Proposed |
| [032](032-phase-3-dates-and-scope.md) | Phase 3: straight through the holidays, search and share cut, SMTP and contact channel added | Decided |
| [033](033-demo-streams-without-ivs.md) | Demo live streams from the presenter's Mac until IVS is available | Decided (temporary; ends when IVS works) |
| [034](034-built-in-chat-filter.md) | How the built-in chat filter matches: whole words, swaps undone, private list | Decided |
| [035](035-demo-video.md) | The demo video is built by a script, from the local stack | Decided |

## Adding a record

Copy this template to `NNN-short-name.md` with the next free number, fill it in, and add a row
above. To change a decision, write a new record and set the old one's status to
"Superseded by NNN".

```markdown
# NNN. Title

- **Status:** Open | Decided | Superseded by NNN
- **Date:** Mon D, YYYY
- **Decided by:** who

## Context
What problem or question forced a decision.

## Decision
What we chose, in one or two sentences.

## Why
The reasons, and the options we rejected.

## Consequences
What this changes or constrains, and what to revisit later.
```
