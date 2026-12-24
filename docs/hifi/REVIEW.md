# High-fidelity mockups: review notes (P2-DES-04, #35)

`index.html` is one self-contained page (no external fonts, images or scripts). Preview it with the
`hifi` config in `.claude/launch.json` (or `python3 -m http.server 8094 --directory docs/hifi`).

| Parameter | Shows |
|---|---|
| `?real` | Phones at 100% (real points), for checking text size and 44 pt targets |
| `?asbuilt` | Today's token colours instead of the three proposed contrast fixes |
| `?only=G1` | One frame on its own (any frame id), for screenshots |

Each time `index.html` changes, review it before committing:

1. Screenshot every frame you touched at 100%: `index.html?real&only=<id>` (headless Chrome:
   `--window-size=420,1030 --screenshot=<id>.png "<url>"`; landscape frames 880×560; desktop
   frames `?only=X1` at 1440 px wide). Also the whole page at 1440 px without `?real`.
2. Check against the brief: every checklist item and state is there, copy matches the built
   screens, nothing overlaps or clips, text is at least 4.5:1, targets are at least 44 pt.
3. Fix what you find and review again. Stop when a pass finds nothing worth fixing.
4. Add an entry to the log at the bottom.

---

## Coverage against #35

| Checklist item | Frames |
|---|---|
| Go Live setup, stream key + OBS guide, live dashboard, end-of-stream summary | G0, G1, G1b (setup); G2, G2b, G2c, G2d (key and OBS guide); G3, G3b, G4, X4 (dashboard and end confirm); G5, G5b (summary, and the "OBS disconnected" and "time limit" endings) |
| Chat overlay (collapsed, expanded, docked on web), reactions, action rail | W1 (collapsed, rail), W2 (expanded), W2b (typing, 300 characters), W2c (filter rejection), W2d (signed out), W2e (load error, empty and closed states in notes), W3 (reactions, reduced motion in notes), W4 (⋯ menu), L1 (joined landscape, chat lower-left), X1 and X4 (docked on web) |
| Discover, game page, search results | D1, D1b (Discover with loading and error), D3, D3b (game page, nobody live), D4 (feed filtered to a game), D2 (search results, marked v2) |
| Report sheet, block confirmation, block list, chat filter settings | R0 to R3 (report from a message; stream and profile reports use the same sheets), B1 (block confirm), P4 (settings), P5 (block list with Undo), P6 (chat filters; linked from G3 and X4) |
| Raid button and sheet (slot ring, cooldown, place in line, full and off states) | RD1 (Raid on the rail), RD2 (12-slot ring), RD3 (place in line, 4 s cooldown ring), RD4 (raid full), RD5 (between rounds), RD6 (raids off, blocked, signed out in notes); the Omen sheet for The Biosphere Realm: OM1 to OM4 and L2 |

Every item is covered. The design system (tokens, type, components) and an accessibility section
with measured contrast ratios are at the top and bottom of the page.

## Decisions made while drawing (proposals until Reece agrees)

- **Search results are drawn, marked v2.** Decision 032 cut #48, so Discover has no search bar;
  D2 is kept, dimmed and tagged v2, so the layout exists when it returns.
- **Three colours differ from `tokens.ts`, for contrast.** White on `primary` is 4.35:1 and white on
  `live` 3.48:1 (button labels, the LIVE pill, End stream), and `primary` as text on `surface` is
  4.13:1 (Show, Copy, links). The frames use `primaryFill` #6A48F5 (5.4:1), `primaryText` #9B82FF
  (6.0:1) and `liveFill` #E0204A (4.7:1). `?asbuilt` shows today's colours. Nothing in `src/` changes
  in this PR.
- **Built screens are drawn as built** (G0 to G2 from #191 and #192, G3/G4 from PR #193), with the
  changes I recommend shown in yellow under the frame rather than drawn in.
- **Action rail:** Follow · Heart · Chat · Sound · More, with Raid or Omen added at the top in a
  filled circle on original-game streams. Share is gone (decision 032).
- **Expanded chat** moves a landscape video to the top of the card so it stays visible above the
  panel; in joined landscape, chat and every sheet open from the right edge.
- **One sign-up sheet** for every signed-out action (chat, follow, heart, report, block, raid, omen),
  only the title changes (P3-APP-14).
- **Raid slots are labelled like a clock** (12, 1 … 11; slot 0 is 12 o'clock), 44 pt circles
  around the barrel, matching `RAID_SLOTS` and `slotAngle()` in `games/ringward/src/game.ts`.
- **One status card** under the raid ring and the omen grid: place in line or "sent", with a
  countdown ring (4 s raids, 5 s omens) that becomes a plain number with reduced motion.
- **Collapsed chat names** use #D0D0DC instead of `textSecondary`, so they stay above 4.5:1 on a
  72% scrim over a white video frame.

## Differences from built screens I recommend

1. **G1b:** picking an original game pre-selects its orientation (Ringward portrait, The Biosphere
   Realm landscape) with a caption line. Built: always Landscape.
2. **G3 (#193):** replace "Chat is coming soon" with the real chat and send box (#43), add peak and
   hearts next to "watching", and a "Filters" link to P6 (P3-APP-13 asks for it on the dashboard).
3. **G2d:** after 60 s still `pending`, show `docs/obs-setup.md`'s "OBS can't connect" card under
   the status card.
4. **X4:** a muted preview of the stream on the web dashboard, as the wireframe had; #193 has none.
5. **G5:** "Go live again" (#193) vs "Go Live again" (`docs/obs-setup.md`): pick one spelling.

## Open questions for Reece

1. **Contrast fixes:** add `primaryFill`, `primaryText` and `liveFill` as new tokens, or darken
   `primary` and `live` themselves? The LIVE pill and every primary button change either way.
   Whichever you pick needs a decision record and a `tokens.ts` change.
2. **Rail:** is Follow · Heart · Chat · Sound · More the right order, and does Sound stay on the
   rail on phones?
3. **Dashboard stats:** are peak and hearts worth live queries in #41, or wait for the summary?
4. **Raid between rounds:** `docs/game/hosting-and-interaction.md` says the sheet only appears
   while a round is on. RD5 keeps the button and shows "Waiting for the next round" instead, so
   the button doesn't come and go every two minutes. Which do you want?
5. **OBS hints:** show "OBS can't connect" after 60 s, and the 10-minutes-left banner (G3b)?
   These are `docs/obs-setup.md`'s open questions 1 and 2.
6. **Discover order:** pin both original games first, then favorites, then live count?
7. **Collapsed chat:** 4 messages, each fading after about 6 s: right amount over the video?
8. **Omen sheet with many kingdoms:** chips wrap fine up to about 6; past that, a scrolling list?
   It depends on the host's `state` message from PR #181 (decision 031, still proposed).

## Review log

### Iteration 1: Dec 13, 2026

- **Reviewed:** every frame at 100% (`?real&only=<id>`, 420×1030), L1 and L2 at 880 px, X1 and X4
  at 1440 px, and the page top at 1440 px; checked against `src/` (tokens, `button.tsx`,
  `live-pill.tsx`, `game-chip.tsx`, `stream-card.tsx`, `app-tabs.tsx`, the Go Live screens),
  PR #193's dashboard, `docs/obs-setup.md`, the wireframes and the backlog tickets.
- **Found and fixed:** secondary buttons rendered in uppercase grey (a class clash with the
  section-label style); sheets sat under the tab bar; status cards were invisible inside sheets
  (same colour as the sheet); the drawn kart stream's HUD text collided with the LIVE pill and the
  Full screen button; landscape frames cropped the 16:9 video (now letterboxed); scrolled frames
  (G1b, G2c) started with empty space; G2's key card was cut short; D3's buttons wrapped; a raider
  name in the drawn Ringward stream sat under the rail; collapsed-chat names fell to 3.2:1 on a
  bright frame.
- **Left as is:** G5b shows both ending variants in one frame; R2 shows its error line in the same
  frame as the empty form, to save a frame.
