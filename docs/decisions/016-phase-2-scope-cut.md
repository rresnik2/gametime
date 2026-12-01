# 016. Phase 2 scope cut: seven tickets move to Phase 3

- **Status:** Decided
- **Date:** Nov 29, 2026
- **Decided by:** Reece (project lead)

## Context
Phase 2 ("Watch the feed", Nov 30 – Dec 18, 2026) held 45 points of Reece's tickets and 24 of
Sudip's (S = 1, M = 2, L = 4; decision 015). Reece also carries Phase 1's leftovers (D4, the
wireframe review, the prototype, the Ringward hosting checks), and Sudip still has the D1 streaming
spike. Decision 015 said to look for cuts on the app side when Phase 2 started.

## Decision
Move seven tickets to the "Phase 3: Go live and chat" milestone (the IDs stay the same):

| Ticket | Owner | Points | Why it can wait |
|---|---|---|---|
| #93 P2-APP-10 landscape join | Reece | 4 | Ringward is portrait; until then landscape streams play fitted to width in the feed (decision 011's feed rule still holds) |
| #17 P2-APP-09 web and tablet layout | Reece | 2 | Already "cut first"; chat's docked column (P3-APP-05) lands in Phase 3 too |
| #15 P2-APP-07 edit profile | Reece | 2 | Viewing works without it; sign-up sets username |
| #20 P2-DATA-03 avatars bucket | Reece | 1 | Only #15 needs it |
| #32 P2-DES-01 hi-fi: auth, onboarding, feed, profiles | Reece | 2 | Build from the wireframes and `src/theme/tokens.ts` |
| #35 P2-DES-04 hi-fi: Go Live, chat, Discover, safety | Reece | 2 | Needed by Phase 3 screens, so do it at the start of week 6 |
| #105 P2-GAME-08 online duo | Sudip | 4 | Already "cut first"; local keyboard duo stays |

Phase 2 keeps 32 points for Reece (29 if D4 isn't decided by Dec 7 and onboarding slips) and 20
for Sudip plus the spike.

## Why
- The cut leaves the phase goal whole: sign up, pick games, land in a stream, swipe on iOS,
  Android and web, see profiles. The critical path (#24 → #12 → #25) is untouched.
- Every moved ticket either builds on something not yet built or adds polish to screens that work
  without it.
- Rejected: cutting the cold-start states (#16, the #1 product risk) or the app tests (#38).

## Consequences
- Phase 3 grows by 17 points. Re-plan it when Phase 2 ends; more of it may go to v2.
- #25's criterion "joining a landscape stream keeps the same player" moves with #93, and #24 still
  reports the video's aspect ratio so #93 can use it later.
- Screens that named #32 as a dependency (#11 onboarding, #14 profiles) build from the approved wireframes.
- Phase 3 tickets that depend on #35 (P3-APP-01, -05, -08, -11, -15) wait for it in week 6.
- The issues' milestones are changed and each has a comment; `docs/backlog.md` marks the moved
  tickets in place under Phase 2.
