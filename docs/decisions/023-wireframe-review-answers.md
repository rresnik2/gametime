# 023. Answers to the wireframes' product questions

- **Status:** Decided
- **Date:** Dec 3, 2026
- **Decided by:** Reece (project lead), taking the suggested answer to each question

## Context
Phase 1 exit criterion 3 needs the wireframes approved. Drawing them (`docs/wireframes/index.html`,
Nov 16, 2026) raised 16 product questions. Question 1 was answered by decision 011 and question 16
by decision 004; this record answers the other 14.

## Decision

| # | Question | Answer |
|---|---|---|
| 2 | Onboarding: skip, and how many games? | 3 minimum, no skip. Edit profile needs at least 1 |
| 3 | Cold start | "Usually live" streamers, the Go Live call to action and an end card instead of looping. **No team schedule card** |
| 4 | Under-13 retries | The device remembers a failed age check, so the form can't be retried with a different year |
| 5 | Go Live on phones | As drawn: phones set up the stream, see the key and run the dashboard, with a banner pointing to OBS on a computer |
| 6 | Chat filters | **The built-in word list and "hide links" only**, enforced in the database; the sender sees "Not sent". A streamer's own blocked words and followers-only chat are v2 |
| 7 | Preview before going public? | No. The stream goes public when OBS connects (webhook → `live`) |
| 8 | Summary stats | Record **peak viewers** (a new column); **drop unique viewers** |
| 9 | Profile content | "Recent streams" (title, game, date, length) |
| 10 | Report reasons, auto-block | The reason list as drawn; **"Also block" unticked by default** |
| 11 | Who reviews reports | Reece and Sudip, in the Supabase dashboard, within 24 hours during the class |
| 12 | v2 placeholders | **Hidden.** Four tabs (Live, Discover, Go Live, Profile), no Squads tab and no disabled Captions item |
| 13 | Share links | Web URLs `/s/[streamId]` and `/u/[username]` in the MVP, opening without onboarding; native app links later (Phase 4) |
| 14 | Pop-out chat | Later (v2) |
| 15 | Tablet portrait | As drawn: chat under the video in portrait, right-docked in landscape |

Still open from question 1 (decision 011): can you swipe between streams in the joined landscape
view, and does turning the device sideways join?

## Why
- Each answer takes the smaller build where the drawn design allowed it (no schedule table, no
  custom-word table, no preview state, no unique-viewer tracking, no pop-out window), to fit a
  two-person team in a ten-week class.
- Hiding v2 placeholders keeps the demo showing only what works.
- "Also block" unticked avoids blocking someone by accident from a report; ticking it stays one tap.

## Consequences
- The wireframes show the answers: C0 has no schedule card, P6 has two switches, G5 has no "people
  dropped by", R2's "Also block" is unticked, W5 has no Captions item, every tab bar has four tabs
  and the Squads frame (S1) is gone ([review log](../wireframes/REVIEW.md), iteration 4).
- Chat filters shrink: P3-DATA-02 (#54) and P3-APP-13 (#51) cover the built-in list and links only.
  V2-16 (own words, followers-only) and V2-17 (pop-out chat) are added to the v2 list.
- App changes for Reece: remove the Squads tab from `src/components/navigation/app-tabs.tsx` and
  `src/app/(tabs)/squads.tsx`, remember a failed age check on the device (sign-up, P2-APP-01), and
  leave "Also block" unticked in the report sheet.
- Peak viewers is already ticketed: P2-DATA-06 records it in a new `streams` column for the end-of-stream summary (P3-APP-04).
- Criterion 3 still needs the three rotation frames from decision 011.
