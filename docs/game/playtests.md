# Ringward playtests

How we run playtests of [Ringward](design.md), and what each one found. Playtest #1 is P2-GAME-05
(#31); P3-GAME-03 tunes difficulty and pacing from its findings, and playtest #2 (P3-GAME-05) repeats
it through the real Go Live path.

- **Privacy:** players are "P1", "P2"… here, never names, photos or contact details. Ask before
  quoting anyone, and quote without names.
- **A finding** is something two or more players hit, or one player hit badly enough to stop
  playing. Everything else goes under "Single observations".

---

## Playtest #1 kit (P2-GAME-05, #31)

**Goal:** find out whether new players understand and enjoy a round of Ringward without help, and
whether someone who joins a stream partway through can tell what's happening
([decision 012](../decisions/012-game-session-length.md)'s rule).

**When:** before Dec 15, 2026, so there's time to act on it before Phase 2 ends on Dec 18.
**Who:** 3–5 classmates who haven't played Ringward, plus one more person (or one of the players,
before their own turn) who watches on a phone. **Runs it:** Reece; a second person taking notes
helps.
**Takes:** about 40 minutes for 4 players.

### What we want to learn
1. **Controls:** do players work out the shield (mouse or A/D) in their first round without being
   told more than one sentence? Mouse or keys: which do they pick, and does it matter?
2. **Difficulty curve:** when do rounds end? The design aims for most first rounds to end between
   1:00 and FRENZY (1:40), and for a "STILL SWIMMING" win to feel within reach by round 2.
3. **Scoring:** do players notice perfect blocks and the multiplier, and play for them?
4. **Readability:** do the warning ring, cannonballs, bonks and injuries read at a glance, on the
   laptop and on a phone?
5. **Joining partway (decision 012):** after 5 seconds of watching on a phone, can the viewer say
   what's going on?
6. **Duo and raids:** does local duo work on one keyboard, and do viewer throws (simulated) read as
   coming from viewers?
7. **Would they play again, or watch it on a stream?**

### What's not tested this time, and why
- **Real raids from phones:** viewer raids need Ringward host sign-in (#103) and raids on the
  host (#104), which aren't merged yet. Round 4 uses Ringward's simulated viewers (`?viewers=20`)
  instead.
- **The real Go Live path:** going live from the app needs the streaming provider (IVS, waiting on
  AWS). Since Dec 12, 2026, the phone viewer can still watch **in the GameTime app**: the demo
  setup in [`scripts/demo-live/`](../../scripts/demo-live/README.md)
  ([decision 033](../decisions/033-demo-streams-without-ivs.md)) streams OBS from the presenter's
  Mac into the production feed. That's the better test of readability and joining partway, because
  the viewer sees the feed card, its caption and the action rail over the game. If the Mac setup
  isn't available, a **video call screen share** (Google Meet, Discord, FaceTime or similar) is the
  fallback. Playtest #2 does it through the app's own Go Live.

### Before the day (checklist)
- [ ] Laptop with Chrome, a mouse and a keyboard; sound on, volume checked
- [ ] Ringward open at https://ringward-umber.vercel.app (production, from `main`), full screen
      (F11 or ⌃⌘F). Open it once beforehand and check it loads
- [ ] Tabs ready for the other modes: `?duo`, `?viewers=20`, and `?fps` to check the frame rate
- [ ] **In the app (preferred):** on the Mac, `scripts/demo-live/` set up as its README says, OBS
      capturing the Ringward window at a 1080×1920 canvas (portrait, decision 011) with
      `run.mjs --streamer <your username> --game ringward --no-replays` (portrait is the default), and a phone with
      https://gametime-gold.vercel.app open, held in portrait. Do a 1-minute dry run the day before
      and run `--clean` afterwards. **Fallback:** a video call the laptop can share its screen to,
      and a phone signed into it
- [ ] This page open or printed: one observer sheet per player (below), and the question list
- [ ] A timer (phone) for the 5-second check
- [ ] A spot where the phone viewer can't see the laptop until it's their turn

### What to say at the start (read it out)
> "Thanks for helping. We're testing the game, not you: if something's confusing, that's what we
> want to find. Please think out loud while you play, say what you're trying to do and what
> surprises you. I can't help you during a round, but ask me anything afterwards. It's a game for
> a live-streaming app, so imagine people are watching you play. Use the mouse or the keyboard,
> whichever you like."

Say nothing else about the controls or the rules. If a player is stuck for 30 seconds before
starting, say only: "Click or press Space to start."

### Run sheet

| # | Time | What happens | Notes on |
|---|---|---|---|
| 1 | 3 min | Intro (script above). Phone viewer leaves the room or looks away | |
| 2 | 2 min 30 s each | **Solo, round 1, cold.** Each player plays one round alone at the default URL | Controls found? Time and cause of the first bonk; result; score |
| 3 | 2 min 30 s each | **Solo, round 2.** Same player, straight away | Better than round 1? Playing for perfect blocks? |
| 4 | during a round 2 | **Joining partway.** Start Streaming in OBS (or the screen share) 30–60 s into someone's round 2; the card shows up in the feed about 10 s later. The phone viewer looks at the phone for 5 seconds, then answers the 5-second questions below | Their exact words |
| 5 | 2 min 30 s per pair | **Duo** (`?duo`): two players on one keyboard (P1 A/D, P2 ←/→) | Do they split the barrel? Arguments, laughs, blame? |
| 6 | 2 min 30 s | **Simulated raid** (`?viewers=20`): one player, with simulated viewers throwing | Do they notice the usernames on the balls and the "throwing" count? Does the result card's "Final bonk by" make sense? |
| 7 | 5–10 min | **Questions** (below), as a group or one at a time | |

With 5 players, skip a duo round rather than shortening the questions.

### The 5-second check (phone viewer, run sheet step 4)
Ask, after exactly 5 seconds of watching, and write down the answers word for word:
1. "What's going on in this game?"
2. "Is the player doing well or badly?"
3. "How much longer does this go on?"
4. "If you could do something to this game from your phone, what would you want to do?"

Pass: they mention a fish (or character) blocking things, say something about health or doing
well/badly, and find the timer. Repeat with a second viewer if there's time.

### Observer sheet (one per player)

```text
Player: P__     Mouse / keys / switched     Played games like this before? Y / N

Round 1 (solo, cold)
  Found how to start without help?  Y / N  (seconds: __)
  Found the shield control?         Y / N  (seconds into the round: __)
  First bonk at __:__   cause: ___________________________
  Result: STILL SWIMMING / DIZZY! at __:__     Score: _____
  Things they said:

Round 2 (solo)
  Result: STILL SWIMMING / DIZZY! at __:__     Score: _____
  Went for perfect blocks / the multiplier?  Y / N / not sure
  Things they said:

Duo / raid round (if they played one)
  Result: ______________     Notes:

Moments of confusion (time, what happened):

Moments of delight (time, what happened):
```

### Questions afterwards
Ask these the same way each time. For the 1–5 scales, say "1 is not at all, 5 is very".

1. In one sentence, how would you describe the game to a friend?
2. How hard was it? (1 too easy … 3 about right … 5 too hard)
3. How much fun was it? (1–5)
4. What was the most confusing moment?
5. What did the red ring on the rim mean? What about the band-aids and bruises on the fish?
6. Did you notice that blocking with the middle of the shield scores more?
7. Was 2 minutes too short, about right, or too long?
8. Would you play another round right now? Would you watch someone else play it on a stream?
9. (After the raid round) If you were watching this stream on your phone, would you want to throw
   cannonballs at the player? What would make you do it?
10. Anything else?

### After the session
1. Copy the "Playtest #1" template below into this file and fill it in the same day, from the
   observer sheets. Leave out names.
2. Sort the problems: **must-fix** (blocks playing or understanding the game), **should-fix**
   (hurts the experience), **idea** (nice to have).
3. Must-fix and should-fix items for the game go to Sudip as issues (P3-GAME-03, or a new ticket
   for anything bigger); app-side items (the phone viewer's answers) go to Reece.
4. When a change ships, add it to the "Changes" table with its PR.
5. Tick #31's two checkboxes on GitHub and close it.

---

## Playtest #1 (template: copy this section and fill it in)

- **Date:** Dec __, 2026 · **Where:** ________ · **Run by:** ________
- **Players:** __ (P1–P_), __ played games like this before · **Phone viewers:** __
- **Build:** https://ringward-umber.vercel.app at commit `_______`
- **Watched via:** GameTime app (demo-live, decision 033) / video call · **Not tested:** real raids
  (#103, #104 not merged), the app's own Go Live (IVS); see the kit

### Numbers

| Player | Input | R1 result | R1 lasted | R1 score | R2 result | R2 lasted | R2 score | Hard (1–5) | Fun (1–5) |
|---|---|---|---|---|---|---|---|---|---|
| P1 | | | | | | | | | |
| P2 | | | | | | | | | |
| P3 | | | | | | | | | |

Duo rounds: ______ · Raid round: ______ · Frame rate (`?fps`): ______

### The 5-second check

| Viewer | "What's going on?" | "Doing well or badly?" | "How much longer?" | "What would you do from your phone?" | Pass? |
|---|---|---|---|---|---|
| V1 | | | | | |

### Findings

| # | Finding (seen by) | Severity | Proposed change | Ticket |
|---|---|---|---|---|
| 1 | | must-fix / should-fix / idea | | |

### Single observations

### Quotes (no names)

### Answers to "What we want to learn"
1. Controls:
2. Difficulty curve:
3. Scoring:
4. Readability:
5. Joining partway:
6. Duo and raids:
7. Play again / watch:

### Changes

| Change | Because of finding | PR |
|---|---|---|
| | | |
