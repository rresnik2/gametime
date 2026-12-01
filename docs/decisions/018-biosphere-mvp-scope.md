# 018. The Biosphere Realm's MVP scope: public build plus viewer omens

- **Status:** Decided (Sudip confirms in PR review)
- **Date:** Nov 30, 2026
- **Decided by:** Reece (project lead)

## Context
[Decision 017](017-biosphere-in-mvp.md) ships The Biosphere Realm in the MVP alongside Ringward but
left its scope open. Two options were on the table: **A**, a public build, a production `games`
row and one OBS test (3 points); **B**, A plus networked viewer omens, the way Ringward has viewer
raids.

## Decision
**B.** Six Phase 3 tickets, filed Nov 30, 2026:

| Ticket | Owner | Size |
|---|---|---|
| #130 P3-GAME-06 public build and deploy | Sudip | S |
| #131 P3-GAME-07 stream readability through OBS | Sudip | S |
| #128 P3-DATA-08 session channel and Realtime policies (`biosphere:<stream_id>`) | Sudip | M |
| #129 P3-DATA-09 `biosphere-omen` Edge Function | Sudip | M |
| #132 P3-GAME-08 host sign-in and viewer omens | Sudip | M |
| #127 P3-APP-16 Omen button and sheet | Reece | M |

The production `games` row is part of the existing #58 (P3-DATA-06), which now lists both games.

## Why
Viewer interaction is what makes an original game worth watching on GameTime (decision 010), and
Biosphere's session adapter already handles omens locally, so most of the work is the same
server-side pattern as Ringward's raids.

## Consequences
- Phase 3 grows by 10 points: 8 for Sudip, 2 for Reece. With decision 016's 17 points, Phase 3 needs
  re-planning before it starts on Dec 21, 2026.
- Ringward keeps priority (decision 017): if the games fall behind, cut #132, #129, #128 and #127
  first, which leaves option A.
- Biosphere goes through its own adapter (`src/session.js`); whether Ringward moves onto the shared
  engine is still open (decision 014).
