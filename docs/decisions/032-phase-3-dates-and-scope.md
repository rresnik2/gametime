# 032. Phase 3 runs through the holidays, cuts search and share, and adds SMTP and a contact channel

- **Status:** Decided
- **Date:** Dec 10, 2026
- **Decided by:** Reece (project lead)

## Context
Phase 3 ("Go live and chat", weeks 6–8) follows Phase 2, which ends Fri Dec 18, 2026. Weeks 6–8 by
the calendar are Dec 21, 2026 – Jan 8, 2027, with Christmas and New Year's Day in them. When the
plan was drafted (Dec 10, 2026), Reece held 50 points of open Phase 3 tickets (S = 1, M = 2, L = 4;
decision 015), including the 13 moved in by decision 016, and Sudip 31, much of it already in
review. The `gametime-streaming` AWS account was still pending verification (Dec 9, 2026), so there
was no IVS channel. Production sign-up only emails Supabase org members (decision 026), and the
terms point to a contact channel that doesn't exist.

## Decision
- **Dates:** Phase 3 runs Mon Dec 21, 2026 – Fri Jan 8, 2027, straight through the holidays.
- **Cut to v2:** P3-APP-10 search results (#48) and P3-APP-12 share a stream (#50), the backlog's
  cut-first list. P3-DATA-03 (#55) drops `search(query)` and P3-APP-08 (#46) its search bar. Every
  other Phase 3 ticket stays, including the high-fidelity mockups, web/tablet layout, edit profile
  and landscape join.
- **New tickets for Reece:** P3-OPS-05 custom SMTP for auth email (#186) and P3-APP-17 contact the
  GameTime team (#185), both before the usability test.
- **AWS cut-off:** if `gametime-streaming` isn't verified by Fri Dec 18, 2026, escalate with AWS
  Support and decide then between waiting and Mux (decision 001's fallback).

## Why
- Running straight through keeps Phase 4 and demo day where they were.
- Search and share are the two tickets the backlog already marked to cut first; Discover still
  works from game tiles and the "live now" row.
- Without SMTP no outside tester can finish signing up, which blocks the usability test (#69) and
  playtest #2 (#67). A contact channel is a safety basic once strangers can chat.
- Rejected: cutting the hi-fi mockups, web/tablet layout, edit profile or landscape join now, and
  switching to Mux before the cut-off (about $175 for the quarter and a rewrite of #163/#164).

## Consequences
- Reece holds 50 points over three holiday weeks; [PHASE_3_PLAN.md](../../PHASE_3_PLAN.md) lists the
  next cuts if week 7 ends without the live dashboard (#41) merged: #32, then #17, then #15 + #20,
  then #93 (that one needs a new decision).
- #48 and #50 stay open with no milestone; `docs/backlog.md` marks them in place.
- The phase goal no longer includes sharing a stream.
