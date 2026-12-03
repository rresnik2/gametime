# Ringward: fish in a barrel (greybox)

GameTime's original browser game, **chosen** in [decision 009](../../docs/decisions/009-game-concept.md)
(Nov 17, 2026). "Ringward" is the working title; the final name is the team's call. It's at
greybox stage: the full rules, with code-drawn placeholder art and no sound. Design:
[docs/game/design.md](../../docs/game/design.md); the shortlist it came from:
[docs/game/concepts.md](../../docs/game/concepts.md).

An orange goldfish in a wooden barrel swings a shield on a stick to bat away cartoon cannonballs
for two minutes; each BONK leaves slapstick bruises, a black eye or a band-aid, and three make it
dizzy. Old-timey and tropical, no blood or gore. Streamed
**portrait** (9:16; see the design doc). On a stream, viewers fire the cannonballs from the
GameTime app (*raids*), and a friend can join as a second goldfish with its own shield (*duo*); see [decision 010](../../docs/decisions/010-game-multiplayer-and-viewers.md)
and [hosting-and-interaction.md](../../docs/game/hosting-and-interaction.md). The greybox has the
rules for both; online duo is built (see "Online duo partner"), raids from the app aren't yet, so
viewers are simulated.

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
| H | Host panel on/off: GameTime sign-in and the stream channel (see "Hosting a stream") |

URL options (combine with `&`):

| Option | What it does |
|---|---|
| `?duo` | Two shields on one keyboard |
| `?viewers=20` | 20 simulated viewers raid (launch shards with their names) |
| `?autopilot` | Shields play themselves and rounds restart; handy as an OBS browser source |
| `?guides` | Start with the 9:16 crop guides on |
| `?join=<stream_id>&code=…` | The online duo partner's page (the host's invite link; see "Online duo partner") |
| `?duolab=<room>&lag=75&jitter=0` | Dev: online duo over a same-browser loopback with that many ms of lag each way, instead of Supabase (open `/duo-lab.html` for host and partner side by side) |
| `?fps` | Start with the frame-rate meter on (fps, slowest recent frame, update + draw time, canvas size). The target is 60 fps in Chrome at 1080p, the OBS capture setup |

In dev, the console has `ringward` (the game state) and `ringwardLaunch({ slot, by })`.

## Hosting a stream

Raids and online duo need the streamer signed in on the game page (P2-GAME-06). Solo and local duo
never need it, and work the same signed out or offline.

1. Press **H** for the host panel and sign in with your GameTime email and password.
2. The page finds your Ringward stream: a live one, or else one you've created in the app that OBS
   isn't sending yet. It makes sure the stream has a `game_sessions` row, then joins the private
   Realtime channel `ringward:<stream_id>`. With no stream yet it checks again every 15 s.
3. The panel shows the state. If the connection drops it retries (1 s, 2 s, 4 s … up to 30 s) and
   the round keeps going; going offline waits for the connection to come back.

### Online duo partner

A friend plays P2 from their own browser (P2-GAME-08). The host runs the rules; the partner sends
input and sees the host's game.

1. Signed in and connected, the host panel's **Duo partner** section has **Invite a partner**. It
   makes a one-time link (the game page with `?join=<stream_id>&code=…`); copy it to your friend.
   **New invite link** replaces it (the old one stops working); **Remove partner** clears the
   partner and cancels an unused link.
2. The friend opens the link, signs in with their own GameTime account and takes the P2 seat
   (`claim_ringward_partner`, [decision 020](../../docs/decisions/020-ringward-duo-invites.md));
   they're saved as `game_sessions.partner_id`, which lets them join `ringward-duo:<stream_id>`.
3. From the next round the host's game is a duo game, and shield 2 follows the partner (mouse,
   A/D or arrows on their side). If the partner goes quiet for over a second, P2 stands still and
   the round goes on. Local duo on one keyboard (`?duo`) still works with no partner.

On the wire: the partner sends `{turn, targetAngle}` 30 times a second, the host a snapshot 20
times a second (shields, the 10 soonest cannonballs, score, bonks, timer: about 200–350 bytes, under
1 KB by test). The partner draws the cannonballs 100 ms behind, interpolated, and predicts its own
shield from the input the host hasn't applied yet, so it turns at once even at 150 ms round trip.

**Testing without two accounts:** `npm run dev`, then open `/duo-lab.html?lag=75` (add
`&autopilot` to let both shields play). Host and partner run side by side in two frames over a
`BroadcastChannel` loopback with the given lag each way. It doesn't test Supabase.

The panel sits at the right edge, outside the 9:16 column, so a portrait OBS crop leaves it out;
if the window is too narrow it says so, and **H** hides it. The sign-in lasts for this tab only
(`sessionStorage`), so a reload keeps it but closing the tab signs out.

Settings: `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` (public values only). For
`npm run dev`, copy [.env.example](.env.example) to `.env` in this folder; on Vercel they're the
project's Environment Variables. Without them the panel says sign-in isn't set up. The Supabase
client loads only when they're set, so solo play doesn't download it.

## Layout

| File | Holds |
|---|---|
| `src/game.ts` | The rules: shards (cannonballs), the core (the fish), shields (solo and duo), viewer launches, scoring, win/lose. Neutral names, no DOM or network, so it's unit tested; the code-to-screen glossary is in the design doc |
| `src/waves.ts` | The fixed wave table (tune difficulty here) |
| `src/render.ts` | Canvas drawing: barrel, goldfish, cannonballs, HUD and the old-film finish (its sepia wash is a CSS blend layer in `index.html`, for frame rate); the 9:16-safe layout; theme colours in `THEME` and `VINTAGE` |
| `src/main.ts` | Canvas setup, input, simulated viewers, the frame loop |
| `src/host/host.ts` | Host connection state machine (sign-in, find the stream, `game_sessions`, channel, reconnect), behind a `HostBackend` interface so it's unit tested |
| `src/host/supabase.ts` | The real `HostBackend` on `@supabase/supabase-js`, loaded only when the settings exist |
| `src/host/panel.ts` | The host panel (H) |
| `src/entry.ts` | The page's entry: the game (`main.ts`), or the partner's page for an invite link |
| `src/host/duo-protocol.ts` | Online duo messages (encode, decode, size), shard interpolation and the partner's shield prediction; pure, unit tested |
| `src/host/duo-host.ts` | The host's partner seat: P2's input, the silence timeout, 20 Hz snapshots; unit tested |
| `src/host/duo-link.ts` | Keeps `ringward-duo:<stream_id>` joined (retries), for host and partner |
| `src/host/partner.ts` | The partner's state machine: sign in, claim the seat, join; unit tested with a fake backend |
| `src/host/duo-panel.ts` | The host panel's "Duo partner" section and the frame hooks main.ts calls |
| `src/host/partner-page.ts` | The partner's page: its panel, input and drawing |
| `src/host/duo-supabase.ts` | Online duo on Supabase: the duo channel and the invite functions |
| `src/host/duo-loopback.ts` | Dev transport: same-browser loopback with lag (`?duolab`, `duo-lab.html`) |
| `src/session.ts` | Round flow across a session: the best score (in memory only, no saves) and when a restart is allowed |

Plain Canvas + TypeScript with Vite; no game engine. It's kept out of the Expo app's lint,
typecheck and Jest runs, and CI builds it in its own job ("Game").
