# 025. The launch games list is the two originals plus nine genres

- **Status:** Decided
- **Date:** Dec 8, 2026
- **Decided by:** Reece (app owner); the list is Sudip's P3-DATA-06 (#58, PR #140)

## Context
The hosted project had no games, so onboarding ("What do you play?", pick 3 or more) showed an
empty list and new visitors couldn't reach the feed. PR #140 put the launch list in a migration,
with the seed's placeholder genres for everything but the original games, and waited for Reece
and Sudip to agree the list. The Biosphere Realm and Kart Racing also shared a colour.

## Decision
Production launches with 11 games:
- The two originals, `is_original = true` (decision 017): Ringward and The Biosphere Realm.
- Nine genres: Arena Shooter, Battle Royale, Kart Racing, Block Builder, MOBA, Fighting, Puzzle,
  Mobile Strategy, Just Chatting.

Kart Racing's colour changes from `#2EF2C3` (The Biosphere Realm's, and the app's mint) to
`#B388FF`.

## Why
- A genre covers any game a streamer plays through OBS, so the list doesn't go stale or need a
  row per title.
- No real game titles means no trademarks in the app or the database.
- It unblocks onboarding on production now; renaming or adding games later is one migration.

## Consequences
- Viewers pick genres, not titles, at onboarding and in For You's favorite-game boost.
- Changing the list takes a new migration plus the seed's games insert (AGENTS.md).
- Cover art stays null until it exists (P3-GAME-01); The Biosphere Realm's `play_url` waits for
  its deploy (#130).
