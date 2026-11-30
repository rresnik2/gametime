# 017. The Biosphere Realm ships in the MVP alongside Ringward

- **Status:** Decided
- **Date:** Nov 30, 2026
- **Decided by:** Reece (project lead)

## Context
Decision [002](002-in-app-games.md) limits the MVP to exactly one original game, and a second game
was on the v2 list. Ringward is that game (decisions [009](009-game-concept.md) and
[010](010-game-multiplayer-and-viewers.md)). The Biosphere Realm, Sudip's god-simulation, was
reworked for streaming at the project lead's request, with the shared session engine of decision
[014](014-game-session-engine.md). Since Nov 22, 2026 this repo's copy is its source of truth.

## Decision
The MVP ships **two** original games: Ringward and The Biosphere Realm. This replaces decision 002's
"exactly one original game"; the rest of 002 stands.

## Why
The project lead wants both games in the MVP. Biosphere already runs in the browser and plays its
part of decision 014's session engine locally, so a first version needs no new streaming path:
streamers play it in a browser and capture it with OBS like any game.

## Consequences
- **Not yet defined:** what Biosphere must do for the MVP. The smallest version is a public build,
  a `games` row with `is_original = true` and one OBS test. Networked viewer actions (its "omens")
  would need their own tickets, like Ringward's #102–#107. Sudip and the project lead settle this
  before its tickets are filed.
- **Sudip's half grows** (decision [015](015-team-and-ownership.md) split the work 2 to 1 against
  Reece; this narrows that). Ringward keeps priority: if the games fall behind, Biosphere's scope
  is cut first, and the app's core loop comes before both (Phase 1 plan risk table).
- Decision 014 stays Proposed. The project lead's answer on Nov 30, 2026 was "maybe": whether the
  engine is MVP infrastructure and whether Ringward moves onto it are still open.
- The v2 item "Second original game" (V2-11) is removed; a third game would be v2.
