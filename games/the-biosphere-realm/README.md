# The Biosphere Realm

> **In GameTime:** Sudip's game, added to test the in-app game path (decision
> [002](../../docs/decisions/002-in-app-games.md)) and reworked for streaming with the shared
> session engine (decision [014](../../docs/decisions/014-game-session-engine.md)). Copied from
> [SudipKing/The-Biosphere-Realm](https://github.com/SudipKing/The-Biosphere-Realm) at commit
> `dad7ebe`; **this copy is now the source of truth** (Nov 22, 2026). Only the playable game is
> copied here: `tools/` (the chronicler and ruler bridge) stays in the original repository, so the
> sections below that mention it apply there. It's a static page with no dependencies and isn't part of the
> Expo app's build or lint.

A living god-simulation sandbox for the browser. Shape continents, seed seven peoples (humans, elves, dwarves, orcs, gnomes, goblins and saurians), awaken new ones with the monolith, release animals, and watch kingdoms grow, pray, create art, sail, ally, feud and fall through day, night, seasons and weather.

Everything is generated in code: the pixel art, the world, the languages, the music and every sound. There are no asset files and no dependencies.

## Play

Open `index.html` in a browser, or serve the folder with any static server:

```sh
python3 -m http.server 8000
# then visit http://localhost:8000
```

To publish with GitHub Pages, enable Pages for the repository and point it at the root of the main branch.

### Single-file build

```sh
python3 build.py
```

This writes `dist/the-biosphere-realm.html`, a self-contained copy you can share or drop anywhere.

### Web build (GameTime deploy)

```sh
node build-web.mjs
```

This writes `dist/web/`: the page, `style.css`, `src/` and the shared engine at
`engine/gametime-engine.js`, so the folder works on any static host with shared sessions. It's what
the game's Vercel project deploys ([`vercel.json`](vercel.json); settings in the repo README,
"Deploying The Biosphere Realm to Vercel"). `test/build.test.cjs` builds it and loads it headless.

## Shared sessions (GameTime)

In GameTime the world can be shared, on the session engine in [`../engine`](../engine/README.md)
(decision [014](../../docs/decisions/014-game-session-engine.md), proposed):

| Role | Does what |
| --- | --- |
| **Host** (optional, the streamer) | Plays with the whole tray as usual; switches viewer omens, chaos omens and AI seats on or off; mutes, removes or blocks anyone; can issue an edict for any kingdom |
| **Players** | Each rules one kingdom with the ruler's moves (war, peace, alliances, a village, patronage), one decree a year, plus a festival every two years. A player whose kingdom falls claims another |
| **AIs** | Rule a kingdom like a player, under the same checks: the built-in cautious ruler (offline), or Claude through the ruler bridge (`&bridge`) |
| **Viewers** | Send an omen to a kingdom they pick from the list: rain, harvest, festival or a herd, and lightning when the host allows chaos. Their name appears in the Chronicle; they can't type anything onto the stream |

The status line ("Year 12 · 7 kingdoms · largest: … · war: …") tells someone who swipes in what
is happening. Try it: serve `games/` and open
`/the-biosphere-realm/?session&host&players=2&ai=2&viewers=40`. Tests: `npm run test:games` from
the repo root (the real simulation runs headless, `test/load-headless.cjs`). The adapter is
`src/session.js`; `src/session-local.js` simulates the network and draws the session panel.

## Hosting a GameTime stream (host panel)

Press **H** to open the host panel. It opens in **its own window**, so an OBS Window Capture of the
game window never shows it ([decision 031](../../docs/decisions/031-biosphere-host-panel.md)); allow
pop-ups for the game's site. In it the streamer signs in with their GameTime account. The game finds
their live (or pending) stream of The Biosphere Realm, creates or reuses its `game_sessions` row and
joins the private channel `biosphere:<stream_id>`. Then:

- Viewers' omens arrive from the `biosphere-omen` Edge Function as `{ request_id, viewer_id, kind, kingdom, by }` and go
  through the session adapter like any viewer action (kingdom and omen from its lists, lightning only
  with chaos, the engine's cooldown and audience budget). The Chronicle names the viewer exactly as
  `by` was sent; a `by` that isn't a valid GameTime username is dropped.
- The page broadcasts `state` (kingdoms, allowed omens, omens on/off, chaos on/off, paused) when it
  changes and every 15 s, for the app's Omen sheet, and an `omen_result` for each omen.
- The **Viewer omens** and **Chaos omens** switches save to `game_sessions.omens_enabled` and
  `chaos_enabled`. A reload keeps the sign-in (this tab only) and the saved switches.

Signed out, offline or with no settings, nothing of this runs and the game plays as before. The
code: `src/host.js` (omens, state, the connection state machine; no DOM, tested in
`test/host.test.cjs`), `src/host-supabase.js` (Supabase calls), `src/host-panel.js` (the window),
`src/host-config.js` (public settings), and supabase-js's browser build in `vendor/` (loaded only
when the panel is used).

**Settings.** The repo's `src/host-config.js` is empty, so host sign-in is off. `node build-web.mjs`
writes the public values from `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` into the build (it
refuses a secret or service-role key). To try it against local Supabase (`npm run db:start` in the
repo root; `npx supabase status` prints the URL and publishable key):

```sh
SUPABASE_URL=http://127.0.0.1:54321 SUPABASE_PUBLISHABLE_KEY=<publishable key> node build-web.mjs
python3 -m http.server 8093 --directory dist/web
```

Sign in as a local user with a pending or live stream of The Biosphere Realm, then send omens as the
Edge Function would, from the repo root (local Supabase only: it refuses any other URL):

```sh
SUPABASE_SERVICE_ROLE_KEY=<service role key> npm run omens:dev -- --stream <stream_id> --kingdom "<a kingdom from the panel>" [--kind harvest] [--count 10] [--spoof]
```

`--spoof` also sends a name with markup and an omen with no kingdom; the panel lists them as dropped.

## AI chronicles

Open any kingdom's Realm Codex, go to **History** and press **Ask Claude for a chronicle**. Copy the prompt into Claude, paste the reply back, and the game checks every name, year and citation against the kingdom's recorded events before keeping it. This works on the published page too, because the game itself never calls Claude. To chronicle a whole world at once, use `tools/chronicler`, which runs `claude -p` headless. See [tools/chronicler/README.md](tools/chronicler/README.md).

## Let Claude rule a kingdom

Run `node tools/ruler-bridge/bridge.js` on your computer, open any kingdom's Realm Codex, and press **👑 Let Claude rule**. Every 3 years Claude reads the kingdom's situation and picks one move (war, peace, alliance, a new village, patronage of the arts, or waiting), with a royal decree. The game checks that every move is legal before it happens. The bridge uses your Claude Code login through `claude -p`. The page only calls it when it is served from your computer (`localhost`), or with `?bridge` in the URL: a deployed https page can't reach `http://127.0.0.1:8787` (mixed content), so there the switch is hidden. See [tools/ruler-bridge/README.md](tools/ruler-bridge/README.md).

## Faith, culture and history

Every people has its own pantheon, and each kingdom follows its own sect of it. **Click any kingdom in the side panel (or open its great hall) to read its Realm Codex**: overview, faith, culture and art, and a full history.

### Pantheons

| People | Gods | Character | Blessings |
| --- | --- | --- | --- |
| **Dwarves** | Khazrum the Stonefather, Vurna Emberforge, Gorim Gemheart, the Deep Ancestors | Underground gods of mining, craft, gems and clan halls | Mining yield, cheaper construction, resistance, artistry |
| **Elves** | Sylvaen (Spring), Aelthar (Summer Flame), Mirelle (Harvest), Yssa (Winter Moon), Zephrael (Storm) | Nature spirits of the seasons and elements | Forest growth, healing, spell and arrow damage, births. Each spirit is strongest in its own season |
| **Humans** | Aurelan (Order), Veritas (Law), Caspian (Ambition), Mercanta (Fortune) | Gods of order, law, ambition and trade | Stability, diplomacy, alliances, expansion |
| **Orcs** | Ghorak the Skullfather, Zhulka Mother of Ash, Brogmar Bloodtide, Krukka the Chaos-Drum | Chaotic gods of war and destruction | Battle damage, healing on kill, razing enemy buildings, frenzy |

### How it works

- **Sects and doctrines.** A kingdom's faith is a patron god plus a doctrine: *Orthodox*, *Zealous* (stronger blessings, less stability, quicker holy wars), *Contemplative* (calm, artistic) or *Syncretic* (shares a second god's gift).
- **Devotion and temples.** Blessings scale with a kingdom's devotion, and are only 65% effective until it builds a temple.
- **Rites.** Each god has a festival (the Delving Rite, Awakening Dance, Day of Judgement, Blood Moot...) with its own effect: dwarves gain stone, elves heal and wake new trees, humans feast and calm unrest, orcs enter a war-frenzy.
- **Stability and unrest.** Crowding and war erode stability; unstable realms can split in rebellion and found a rival faith.
- **Diplomacy.** Diplomatic faiths form alliances and call allies into wars. Different sects fight holy wars. Missionaries convert devout neighbors. Prophets cause schisms.
- **Omens.** Meteors are glorious signs to orcs and dwarves, and terrible omens to elves and humans.
- **Culture.** Each kingdom has two cultural values with small bonuses (Craftsmanship, Blood-Oath, Harmony, Commerce...).
- **Art.** Kingdoms create works of art inspired by their gods, wars, heroes and homeland. Physical works (statues, living sculptures, rune-pillars, skull totems) stand on the map.
- **History.** Each kingdom has an origin legend and a chronicle of its own events.

## The power tray

The dashboard on the left has seven tabs (keys `1` to `7`), the last being the Divine hand. **Inspect** and **Move** stay pinned at the top. On a phone it moves to the bottom.

| Tab | What is in it |
| --- | --- |
| 🏔️ **World shaping** | Raise and lower land, mountains, hills, snow peaks, plain soil, forest soil, trees, sand, shallow sea, sea and deep ocean |
| 🐾 **Creatures** | The four peoples, farm and wild animals, crabs and turtles, crows and eagles, and monsters: skeletons, zombies, dragons, wraiths, giant spiders and ogres |
| 🕊️ **Diplomacy & Noosphere** | Declare war, make peace, forge or break alliances, inspire art, enlighten a kingdom to the next age, bless, curse, spark a revolt, send missionaries, gift supplies, send settlers |
| 🌿 **Nature & Disasters** | Biome seeds, ore deposits, rain, lightning, fire, earthquake, volcano, flood, plague |
| 💥 **Chaos** | Meteor, grenade, bomb, molotov, orbital laser, nuke, Tsar Bomba, antimatter, tornado, black hole, cluster bomb, meteor shower, thunderstorm, acid rain |
| ✨ **Wonders & Oddities** | The monolith, freeze, divine shield, haste, age blast, cloning, charm, wishing star (a surprise), elixir of life, giant potion, shrink mushroom, halo, hex, madness, hero's mantle, fountain of youth, love potion, mutation, portal, Midas touch, garden blessing, treasure chest, feast, hourglass |
| 👑 **Divine hand** | Command any group to march where you point, smite, resurrect the fallen, crown a general, let a person found a kingdom, unite two kingdoms, summon an army, baby boom, golden age, a prophet with a new faith, awaken an animal, and ten years in a rush |

Inspect anyone or anything and the same acts of god appear as buttons under it. Every name you see (people, pets, villages, kingdoms, faiths, gods, cultures, languages, works of art) is a field you can type over, right where it is shown. The Registry (Diplomacy tab) lists every kingdom, faith, culture and language with full details, and can be searched, filtered by people or war, and sorted by population, soldiers, size, era or age.

### The monolith and new peoples

Place a **monolith** anywhere from the Wonders tab. Every 10 seconds it fires a beam, and any animal or monster within a few tiles becomes a new sapient people: wolves become Wolfkin, sheep become Woolfolk, dragons become Drakari, and so on. Each awakened people gets its own look, invented language, names, kingdom, villages and faith, and its own tile in the Creatures tab so you can place more of them. Tap a monolith again to remove it.

Wonders and chaos touch every being: animals and monsters can be frozen, shielded, hastened, cloned, cursed, made giant or driven mad, and every blast, tornado and acid rain hurts them too.

### War and numbers

Every war shows a red arrow on the map from the attacker toward the kingdom it is attacking. Each kingdom's banner reads its total population and its soldiers (for example 23/4⚔).

### Biomes

Eleven seedable biomes plus forest soil. Each has its own grass and trees, and several have a buff or a curse.

| Biome | Effect |
| --- | --- |
| Savanna | Acacias, golden grass, better foraging, grazers thrive |
| Birch grove | Extra timber, slow healing |
| Rocklands | Rich ore veins and faster mining, little grows |
| Jungle | Lots of food, spreads quickly, spawns giant spiders |
| Crystal fields | Gems in the ground, fast healing |
| Candy land | Huge food yield, sugar-rushed speed |
| Wasteland | Nothing farms, anyone standing there withers (also left by nukes) |
| Lemon grove | Food and gentle healing |
| Flower meadow | Animals and people breed more |
| Clover fields | Lucky: fighters hit 20% harder |
| Paradox | Colours shift, creatures are teleported, healed or wounded at random |
| Corruption | Spawns skeletons and zombies, drains the living, creeps outward. Temples purify it |

### Ores and the eras of technology

Kingdoms research (more people, teachers and a great hall make it faster) and dig stone, copper, iron, coal, silver, gold and gems. Together they carry a kingdom through eight eras: **Stone, Bronze, Iron, Medieval, Gunpowder, Industrial, Modern, Future**. Each people learns at its own pace: gnomes very quickly, humans and dwarves quickly, saurians and goblins steadily, elves and orcs slowly. Every era changes how a kingdom looks and fights: huts become brick towns, factories and glass spires; spears become swords, muskets, rifles and lasers; canoes become galleons, steamships and hovercraft; farmers trade hoes for tractors and hydroponic beds. From the Gunpowder Age soldiers shoot from range.

### People and jobs

- **Job classes.** Every adult takes the work their kingdom needs: **farmers** (+50% food), **miners** (+40% ore, tougher), **woodcutters**, **builders**, **hunters**, **soldiers** (+20% damage, +15% health, they patrol, train and fight, and there are far more of them in wartime), a **general** (the most seasoned soldier: the army gathers around them and follows in ranks, and in war the general marches it on the nearest enemy settlement; generals ride a chariot, horse, jeep or hover bike as the eras pass), **teachers** (better crafting, art and mining for the whole kingdom) and **priests** (raise devotion and calm). Each job has its own hat and tool on the sprite, and the inspector and codex show who does what.
- **Immigrants.** Tap inside another people's kingdom with a people tool to send settlers to live among them (an elf in an orc horde). They keep their race, work in the kingdom and can have mixed children.
- **Villages.** Growing kingdoms send settlers overland or by ship to found new villages. A village is its own settlement with its own name, homes and people, but it stays part of the kingdom: same colour, same stores, same domain. Only the capital has the great hall and temple. Empty villages are abandoned, and the capital sends families to villages that are struggling.

### More powers and creatures

- **Bombs fall from the sky.** Every bomb whistles down from above, its shadow growing on the ground, before it explodes. New: carpet bombing.
- **New chaos:** sinkhole, lava fissure, locust swarm, firestorm, rain of frogs, decay wave, gravity flip.
- **New wonders:** the lifting magnet (drag to pick up any creature or person; a bigger brush means a wider reach; let go to drop them), rainbow, golden harvest, healing spring, forest bloom, beacon, aurora, crystal bloom, ancient tree.
- **New animals:** yak, camel and duck livestock; gazelle, reindeer and capybara; otter, hippo, lion, tiger, lynx and mongoose; seagulls and parrots; and the troll, the basilisk (its stare freezes) and the thunderbird (it rides storms and calls lightning).
- **Revolts.** When a kingdom with villages revolts, one village breaks away whole and becomes a kingdom of its own, named after it.

### Seasons and domains

- The **Seasons** button in the header holds the world in one season, or lets them turn. The 🔓 lock beside the clock holds the time of day (tap the clock to pick another), and the lock beside the weather holds the weather. The four seasons pass within each year (months 1-3 spring, 4-6 summer, 7-9 autumn, 10-12 winter). Each change of season dissolves across the whole map, recoloring land, trees and sea, and shifting the weather.
- The **Domains** button shows a colour layer for each kingdom with crisp borders, bold when zoomed out and fading as you zoom in. Every tile has exactly one owner, a kingdom cannot found itself or build on another kingdom's land (unless the two are at war), and the side panel shows each kingdom's share of the world.

## Streaming it: the stream view

GameTime viewers watch on a phone. A 1920 × 1080 OBS capture shows at about a fifth of its size in
the feed's ~390 px card and at about 0.4× full screen on a landscape phone, so the desktop layout's
map labels (11–15 px) and panels (13 px) can't be read there. Open the game with **`?stream`** (or
press **V**) when streaming:

- a banner over the top of the map carries the status line someone who swipes in reads first
  (decision 012): *Year 30 · 8 kingdoms · 1 war*, then the largest kingdom and the war, then for 9 s
  the latest big event (a viewer's omen with their name, a war, a fallen kingdom, a peace). The first
  line is about 58 px at 1920 wide, about 12 px in the feed card;
- kingdom labels (22–30 px) and floating texts (20 px and up) are about twice as large;
- the overview panel folds away (the **Overview** button opens it), so the map gets the width, and the
  "Tap anywhere to turn on sound" tip is hidden;
- the `?session` test panel is hidden too: it covered the banner and the top right of the map, and
  the banner already says what it says. Press **V** to get it back.

The banner sits at the top because the app draws the streamer's name and title over the bottom of
the video and its buttons down the right edge. It covers the top of the map, so labels up there can
hide behind it; zoom or pan. `shots.html` (dev only, not deployed) draws the game at the capture size
inside a phone: `?view=card`, `?view=land` or `?view=raw`, plus `&extra=stream`, `&years=30`, `&zones`.

**Cover art:** `cover.png` (512 × 512, no lettering: the app's tile draws the name over it) is drawn in
code by `tools/cover.html` and deployed at `<production URL>/cover.png` for the games list (#58).

## Panels

- **Chronicle.** The book button next to Inspect and Move (or the `C` key) opens the Chronicle of the whole world.
- **Registry.** The first four tiles of the Diplomacy & Noosphere tab open lists of all kingdoms (with their villages), religions (with their patron gods), cultures and languages. Every name is a text box: type a new one and press Enter.
- **Kingdom info.** Zoomed all the way out, tap a kingdom with Inspect to open its codex.

## Controls

| Action | Input |
| --- | --- |
| Pan | Drag with the Move tool, right-drag, or WASD / arrow keys |
| Zoom | Scroll wheel, pinch, or `+` / `-` (`0` shows the whole world) |
| Pause | Space |
| Inspect | Tap any person, animal, boat or building |
| Tray tabs | `1` to `6` |
| Chronicle | `C` |
| Stream view (big status banner and labels) | `V`, or `?stream` |
| Host panel (GameTime streams) | `H` |
| Close panels | Escape |

## Project layout

| File | What it does |
| --- | --- |
| `src/data.js` | Races, languages, holy symbols, traits, animal species, weather types |
| `src/core.js` | Constants, noise, terrain helpers, spatial grid |
| `src/sim.js` | The simulation: people, genetics, animals, kingdoms, boats, fire, weather, day and night |
| `src/culture.js` | Pantheons, doctrines, rites, values, art, legends, diplomacy and unrest |
| `src/world.js` | Brushes, biome seeds, ores, bombs and disasters, wonders, diplomacy powers, kingdom domains |
| `src/terrain.js` | Terrain renderer, drawn into chunks so edits stay cheap |
| `src/sprites.js` | Procedural pixel-art sprites for every creature, building, monument and boat |
| `src/audio.js` | Synthesized music, creature voices, race languages, rites and ambience (Web Audio) |
| `src/render.js` | Camera, interpolated drawing, lighting, weather effects, spatial sound |
| `src/codex.js` | The Realm Codex: faith, culture, art and history of each kingdom |
| `src/ui.js` | Tools, inspector, side panel, input and the main loop |
| `src/session.js` | GameTime only: the session-engine adapter (roles, omens, decrees, status line) |
| `src/session-local.js` | GameTime only: `?session`, a simulated shared session with its panel |
| `src/stream.js` | GameTime only: the stream view (`?stream` or V) |
| `cover.png`, `tools/cover.html` | The games list's cover art and the page that draws it |
| `shots.html` | Dev only: the game at the capture size inside a phone, for readability checks |
| `src/host.js`, `src/host-supabase.js`, `src/host-panel.js`, `src/host-config.js` | GameTime only: host sign-in, the stream channel and viewer omens (H) |
| `vendor/` | supabase-js's browser build for the host panel (MIT) |
| `scripts/send-omens.mjs` | Dev only: sends omens as the service role to local Supabase (`npm run omens:dev`) |

The simulation runs at a fixed rate (20 steps per second at 1x) and the renderer interpolates between steps, so movement stays smooth at any frame rate.
