# 021. Ringward's sound joins Phase 2; online duo stays parked until Phase 3

- **Status:** Decided
- **Date:** Dec 3, 2026
- **Decided by:** Reece (project lead)

## Context
Sudip opened PRs for two tickets that sit outside Phase 2: sound (#64, P3-GAME-02, PR #144) and
the online duo partner (#105, P2-GAME-08, PR #146), which [decision 016](016-phase-2-scope-cut.md)
moved to Phase 3. Both passed CI; the review found no blocking problems in either.

## Decision
- **Sound (#64, PR #144) is in Phase 2.** The issue moves to the Phase 2 milestone and the PR is
  reviewed and merged like any Phase 2 work.
- **Online duo (#105, PR #146) stays in Phase 3,** as decision 016 set. The PR is a draft until
  Phase 3 starts (Dec 21, 2026); local keyboard duo stays.

## Why
- Sound is small (S), done, and makes the stream better to watch; it adds little review load.
- Online duo is large (L, about 2,700 lines), conflicts with viewer raids (#145), which the Phase 2
  goal needs, and hasn't been tested over real Realtime. Phase 2's open risk is the streaming spike,
  not the game.

## Consequences
- #146 needs a rebase onto whatever #143 and #145 become, and its review notes (posted Dec 3, 2026)
  addressed, before it merges in Phase 3.
- #146 adds decision 020 (duo invites). The number stays reserved for it.
- Sudip's Phase 2 load grows by 1 point (sound).
