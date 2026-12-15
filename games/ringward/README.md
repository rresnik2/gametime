# Ringward: fish in a barrel

GameTime's original browser game, **chosen** in [decision 009](../../docs/decisions/009-game-concept.md)
(Nov 17, 2026). "Ringward" is the working title; the final name is the team's call. The full
rules, with final art drawn in code (Dec 10, 2026: title screen and logo, feedback effects, cover
art; no image files) and code-synthesised sound. Design:
[docs/game/design.md](../../docs/game/design.md); the shortlist it came from:
[docs/game/concepts.md](../../docs/game/concepts.md).

An orange goldfish in a wooden barrel swings a shield on a stick to bat away cartoon cannonballs
for two minutes; each BONK leaves slapstick bruises, a black eye or a band-aid, and three make it
dizzy. Old-timey and tropical, no blood or gore. Streamed
**portrait** (9:16; see the design doc). On a stream, viewers fire the cannonballs from the
GameTime app (*raids*), and a friend can join as a second goldfish with its own shield (*duo*); see [decision 010](../../docs/decisions/010-game-multiplayer-and-viewers.md)
and [hosting-and-interaction.md](../../docs/game/hosting-and-interaction.md). The game has the
rules for both; until the host PRs land, viewers are simulated.

## Run it

From the repository root, one command (installs the game's own dependencies, then opens it):

```bash
npm run game
```

Or from this folder: `npm install`, then `npm run dev`. Requires Node 24.

| Command (in this folder) | What it does |
|---|---|
| `npm run dev` | Vite dev server, opens the browser |
| `npm test` | Rule tests (`node --test`, no extra dependencies) |
| `npm run build` | Typecheck, then a static build in `dist/` |
| `npm run preview` | Serve the built `dist/` |

## Deploy

Deploy the Git repository as a separate Vercel project with `games/ringward` as its Root Directory.
The [game Vercel config](vercel.json) runs `npm ci` and `npm run build`, then publishes `dist/`.
See [the repository deployment guide](../../README.md#deploying-ringward-to-vercel) for project settings.

## Controls and options

| Input | Action |
|---|---|
| Mouse | Turn the shield towards the pointer |
| A / D, ← / → | Turn the shield (duo: P1 A / D, P2 ← / →) |
| Click, Space, Enter | Start, or play again from the result card |
| R | Restart at once, even mid-round |
| G | Show the 9:16 crop guides (what survives in GameTime's vertical feed) |
| P | Autopilot on/off |
| F | Frame-rate meter on/off |
| M | Sound on/off (a note shows at the bottom for a moment) |
| - / = (or [ / ]) | Volume down / up in 10% steps (default 80%) |

URL options (combine with `&`):

| Option | What it does |
|---|---|
| `?duo` | Two shields on one keyboard |
| `?viewers=20` | 20 simulated viewers raid (launch shards with their names) |
| `?autopilot` | Shields play themselves and rounds restart; handy as an OBS browser source |
| `?guides` | Start with the 9:16 crop guides on |
| `?fps` | Start with the frame-rate meter on (fps, slowest recent frame, update + draw time, canvas size). The target is 60 fps in Chrome at 1080p, the OBS capture setup |
| `?sound` | Start the sound at load instead of on the first click or key. Browsers block that unless autoplay is allowed; an OBS browser source allows it, so use `?autopilot&sound` there with **Control audio via OBS** ticked ([OBS setup](../../docs/obs-setup.md)) |

In dev, the console has `ringward` (the game state) and `ringwardLaunch({ slot, by })`.

## Sound

Browsers allow audio only after a click or key press, so the sound starts on the first one (or at
load with `?sound` where autoplay is allowed). Mute and volume last for the session only, in memory:
nothing is saved (decision 002).

| Moment | Sound |
|---|---|
| Red warning ring on the rim | A soft cannon "pomf" |
| Block / perfect block | A clang off the shield / a brighter clang with a bell |
| BONK | A falling boing and a thud, then a bubble pops |
| Round start | "Ta-da!" |
| STILL SWIMMING / DIZZY! | A rising fanfare / a wobbling slide whistle |
| FRENZY! starts | A record scratch and a steel-drum sting |
| During a round | A ragtime oom-pah bed through an "old radio" filter; in FRENZY! it speeds up (116 → 152 bpm) and adds a lead line and a hi-hat |

**Levels for OBS:** every sound goes through a master gain, a limiter (`DynamicsCompressorNode`,
-12 dB threshold, 20:1) and a gain that removes the compressor's built-in make-up gain. Every cue at
once plus the loudest music peaks under 0 dBFS even before the limiter (a unit test checks the
budget), and measured in Chrome the limiter holds the output under about -10 dBFS even for an input
12 dB too hot. A single hit at the default volume is around -20 dBFS. Levels, the music pattern and
which cue plays when are in `src/sound-mix.ts`.

**Sources:** none. Every sound is synthesised in code at run time with the Web Audio API
(oscillators, one generated white-noise buffer, filters and envelopes in `src/sound.ts`). There
are no audio files, samples or third-party recordings, so there is nothing to license or credit.

## Scenes, screenshots and the cover art

`npm run dev`, then open `/shots.html?scene=…` (title, play, raid, hurt, frenzy, won, lost,
viewers, cover, perf). `&duo` draws two fish, `&t=0.9` sets the seconds since the round ended,
and `&stream=1080x1920` draws at a stream's size scaled into the window, which is how the feed
shows it (open it at 390 × 844 for a phone). The PR screenshots in `docs/game/art/` come from it.

**Cover art:** open `/shots.html?scene=cover` at exactly 512 × 512 (DevTools device toolbar) and
save a screenshot as `public/cover.png`. It keeps the art clear of the tile's top-left label and
bottom-left name.

**Frame rate:** `?fps` on the game shows the meter; it needs the page on screen. Where that's not
possible, `/shots.html?scene=perf` runs 6 s of autopilot at the window's size and puts the fps and
draw times in the page title (AGENTS.md pitfalls has the headless Chrome recipe).

## Layout

| File | Holds |
|---|---|
| `src/game.ts` | The rules: shards (cannonballs), the core (the fish), shields (solo and duo), viewer launches, scoring, win/lose. Neutral names, no DOM or network, so it's unit tested; the code-to-screen glossary is in the design doc |
| `src/waves.ts` | The fixed wave table (tune difficulty here) |
| `src/render.ts` | Draws a frame: the scene, the feedback effects, HUD, title screen, result cards and the old-film finish (its sepia wash is a CSS blend layer in `index.html`, for frame rate); the 9:16-safe layout |
| `src/art.ts` | The art, all drawn in code: backdrop, barrel (cached in an offscreen canvas per size), cannonballs, shields, the goldfish and its injuries, lettering and the logo; theme colours in `THEME` and `VINTAGE` |
| `src/fx.ts` | Feedback effects without canvas code, so they're unit tested: which hits, multiplier rises and round ends just happened, and their timings |
| `shots.html`, `src/shots.ts` | Dev only (not in the build): fixed scenes for screenshots, the cover art and a headless frame-rate check; see below |
| `public/cover.png` | Cover art for the app's game tiles (`games.cover_art_url`), served at `/cover.png` |
| `src/main.ts` | Canvas setup, input, simulated viewers, the frame loop |
| `src/session.ts` | Round flow across a session: the best score (in memory only, no saves) and when a restart is allowed |
| `src/sound-mix.ts` | Sound without Web Audio, so it's unit tested: which cues a frame plays (from `game.events`, new shards and phase changes), mixing levels and headroom, volume steps, the music pattern |
| `src/sound.ts` | Web Audio: the synthesised voices for each cue, the music scheduler, mute and volume, the limiter chain |

Plain Canvas + TypeScript with Vite; no game engine. It's kept out of the Expo app's lint,
typecheck and Jest runs, and CI builds it in its own job ("Game").
