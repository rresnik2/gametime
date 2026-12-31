# GameTime

A vertical, swipe-to-discover feed of live gaming streams. One Expo (React Native) codebase for
iOS, Android and web.

- Product plan: `GameTime — Product Plan.pdf`
- Current phase: [PHASE_1_PLAN.md](PHASE_1_PLAN.md)
- Wireframes: [docs/wireframes/index.html](docs/wireframes/index.html) (open in a browser; no build step)
- Game mockups: [docs/game/mockups/index.html](docs/game/mockups/index.html) (the three top game concepts; open in a browser)

## Quickstart

Requires Node 24 and npm.

```bash
npm install
cp .env.example .env   # fill in once the Supabase project exists
npm start              # then press i (iOS), a (Android) or w (web)
```

Expo Go can't run the app: it uses native modules Expo Go doesn't include (`expo-video`, the
date picker). Use a development build instead:

- **Local (no EAS credits):** `npx expo run:ios` or `npx expo run:android` builds and installs it on a
  simulator, emulator or plugged-in phone, then `npm start` serves the code. AGENTS.md's tooling
  pitfalls cover CocoaPods and the Android emulator.
- **Install link for the team:** `npm run build:dev` (EAS; ask before starting one, the free plan's
  build credits are limited).

## Scripts

| Command | What it does |
|---|---|
| `npm start` | Start the Expo dev server |
| `npm run web` | Start and open the web app |
| `npm run lint` | ESLint (`eslint-config-expo`) |
| `npm run typecheck` | TypeScript, no emit |
| `npm test` | Jest (`jest-expo`) |
| `npm run test:scripts` | Node tests for repo scripts (CI failure triage in `scripts/ci-triage/`, the fallback loop in `scripts/fallback-loop/`) |
| `node scripts/fallback-loop/run.mjs` | Demo-hours replay loop to a house account's IVS ingest (P4-VID-01); setup and variables in [its README](scripts/fallback-loop/README.md). `--dry-run` only prints decisions |
| `npm run test:functions` | Node tests for the Edge Functions in `supabase/functions/` (no Deno needed) |
| `npm run build:web` | Static web export to `dist/` |
| `npm --prefix e2e test` | Web smoke test in Chrome against local Supabase; see [Web smoke test](#web-smoke-test) |
| `npm run icons` | Regenerate the app icons, splash and favicon from `assets/brand/mark.svg` |
| `npm run legal:docs` | Rewrite `docs/legal/*.md` from `src/features/legal/documents.ts` (Jest fails if they differ) |
| `scripts/cost-check/aws-usage.sh`, `supabase-usage.sh` | Read-only IVS and Supabase usage for the cost check (P4-OPS-04); steps in [docs/cost-usage-check.md](docs/cost-usage-check.md) |
| `node scripts/demo-live/run.mjs --streamer <username>` | Demo live streams without IVS: OBS and two replays into the production feed from this computer, Mac or Windows (decision 033); setup in [scripts/demo-live/README.md](scripts/demo-live/README.md) |
| `node demo/build.mjs` | Build `demo/moonshot-demo.mp4`, the narrated, captioned demo video, from `demo/script.json` (decision 035). Needs the local stack, the replay clips in `scripts/demo-live/clips/`, Google Chrome, ffmpeg and macOS `say` with the Zoe (Premium) voice; run `npm --prefix demo install` once. About a minute |
| `scripts/create-backlog-issues.sh` | Validate `docs/backlog.md` and preview its GitHub issues; `--apply` files tickets that don't have an issue yet (public repo: ask the project lead first) |
| `npm run game` | Install and run the original game, Ringward: fish in a barrel (separate from the app) |

CI runs lint, typecheck, tests and the web build on every pull request
([.github/workflows/ci.yml](.github/workflows/ci.yml)), plus separate jobs that test and
build the game and lint and type-check the Edge Functions with Deno.

## Database (Supabase)

Local development runs the whole Supabase stack in Docker, so start Docker Desktop first.

```bash
npm run db:start   # first run downloads images; applies migrations + seed
npx supabase status  # copy API_URL and PUBLISHABLE_KEY into .env
```

| Command | What it does |
|---|---|
| `npm run db:reset` | Rebuild the local database from migrations and `supabase/seed.sql` |
| `npm run db:test` | Run the row-level security tests in `supabase/tests/` |
| `npm run db:lint` | Lint the schema |
| `npm run db:types` | Regenerate `src/lib/database.types.ts` (CI fails if it's stale) |
| `npm run db:stop` | Stop the local stack |

Schema changes go in a new migration: `npx supabase migration new <name>`, then `db:reset`,
`db:test` and `db:types`. Never edit a migration that has already been pushed to the hosted
project.

**Seed accounts (local only):** `pixelpilot`, `nova`, `kartqueen`, `blockhead`, `combo_king`,
`scroller`, `squadseeker` and `minor13` (aged 14, so can't stream). Each signs in with
`<username>@gametime.test` and the password in `supabase/seed.sql`.

In the app, use `getSupabase()` from `src/lib/supabase.ts`.

### Web smoke test

`e2e/smoke.e2e.ts` (Playwright) opens the web export in Chrome and goes through onboarding, the feed,
sign-up and a chat message that a second viewer sees. CI runs it on every pull request; when it
fails, the run's `smoke-test-results` artifact has a screenshot and a trace
(`npx playwright show-trace trace.zip`). To run it yourself, with Chrome installed:

```
npm run db:start && npm run db:reset   # the seeded streams end after 4 hours
npm run build:web                      # with the local URL and key in .env
npm --prefix e2e ci                    # once
npm --prefix e2e test
```

It serves `dist/` on port 8081, so stop `npm start` first.

### Hosted project

Production runs on Supabase project `ptswfeemhjkbmhgrjdqj` (us-west-1) in the GameTime organization.
Vercel and EAS (preview and production) already have its URL and publishable key.

- **Schema changes:** merge the migration, then `npx supabase db push --remote`. The seed file
  is never pushed.
- **Auth settings:** edit `supabase/config.toml`; production values live under
  `[remotes.production]`. Preview with `npx supabase config diff`, apply with
  `npx supabase config push`.
- **Edge Function secrets and the IVS webhook:** set by a person with the scripts in
  `scripts/streaming-setup/`; steps, checks and undo in [docs/streaming-setup.md](docs/streaming-setup.md).
  Locally, `cp supabase/functions/.env.example supabase/functions/.env` (git-ignored) before
  `npx supabase functions serve`.
- **Stream housekeeping (decision 028):** after the `20261209000100` migration is pushed, deploy
  `stop-streams` and set its secret, then store the same secret and the project URL in Vault.
  The steps are in [decision 028](docs/decisions/028-stream-caps-and-housekeeping.md#consequences).
  `video-webhook` and `stop-streams` both need the IVS secrets (`IVS_AWS_ACCESS_KEY_ID`,
  `IVS_AWS_SECRET_ACCESS_KEY`, #71) as well as their own; set them before deploying either.
- **Database password:** needed for `link` and `db push`. It's in the maintainer's macOS
  Keychain as "Supabase GameTime database password"; it's never stored in the repo.

### Edge Functions

The functions live in `supabase/functions/<name>/` (`index.ts` is the Deno entry, `handler.ts`
the tested logic). CI checks them on every pull request: `npm run test:functions` in the App job,
and `deno lint` plus `deno check` in the "Edge Functions" job. To run the Deno checks yourself
(needs [Deno 2](https://docs.deno.com/runtime/getting_started/installation/)):

```bash
cd supabase/functions && deno lint && deno check */index.ts */handler.ts
```

**Deploying to the hosted project** is done by Reece (a member of the Supabase organization;
Sudip isn't). Deploy only from an up-to-date `main`, after the function's PR and any migration it
needs have merged and the migration is pushed (`db push --remote`):

```bash
npx supabase login                     # once per machine
npx supabase secrets list --project-ref ptswfeemhjkbmhgrjdqj   # names only; check the function's secrets are there
npx supabase functions deploy <name> --project-ref ptswfeemhjkbmhgrjdqj
```

Always pass `--project-ref`, so the target is explicit rather than whatever project the folder
happens to be linked to. `functions deploy` reads
`verify_jwt` from `supabase/config.toml` (`video-webhook` has it off). Set a secret with
`npx supabase secrets set --project-ref ptswfeemhjkbmhgrjdqj --env-file <file>`, using a file
outside the repo that you delete afterwards, so the value never lands in shell history or git.
`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are provided by the platform.

| Function | Secrets to set before deploying | Notes |
|---|---|---|
| `create-live-stream` | `IVS_AWS_ACCESS_KEY_ID`, `IVS_AWS_SECRET_ACCESS_KEY` (IAM user for IVS, #71); optional `IVS_AWS_REGION` (default `us-west-2`) | Called by the app with the user's JWT |
| `video-webhook` | `VIDEO_WEBHOOK_SECRET` (the same value goes in the EventBridge connection's `x-gametime-webhook-secret` header) | `verify_jwt = false`; called by EventBridge |
| `ringward-launch`, `biosphere-omen` | None | Called by the app with the user's JWT; need migrations `20261208000300` and `20261209000300` |

After deploying, `npx supabase functions list --project-ref ptswfeemhjkbmhgrjdqj` shows the new
version, and the function's logs are in the dashboard (Edge Functions → the function → Logs).

## Native builds (EAS)

The Expo project is `@rresniks-team/gametime`. To run builds you need to be a member of the
`rresniks-team` Expo account and logged in (`npx eas-cli@latest login`).

| Command | Profile | What you get |
|---|---|---|
| `npm run build:dev` | `development` | Dev build for real devices, shared by install link |
| `npm run build:dev:sim` | `development-simulator` | Dev build for the iOS Simulator (no Apple developer account needed) |
| `npm run build:preview` | `preview` | Non-dev build for testers; Android is an installable `.apk` |
| `npm run build:prod` | `production` | Store build; the build number increments automatically |

Add `--platform ios` or `--platform android` to build one platform, for example
`npm run build:dev -- --platform android`. Builds only start when someone runs one of these
commands, to save the free plan's build credits. Real-device iOS builds need an Apple Developer
account.

Each profile reads environment variables from the EAS environment with the same name
(development, preview, production); set them on expo.dev or with `npx eas-cli@latest env:create`.

## Adding packages

Use `npx expo install <package>` rather than `npm install`, so you get versions that match the
Expo SDK.

## Layout

```
src/
├─ app/                    # Expo Router routes (every file is a screen)
│  ├─ _layout.tsx          # fonts, splash, dark navigation theme
│  └─ (tabs)/              # Live (index), Discover, Go Live, Profile
├─ components/
│  ├─ navigation/          # bottom tab bar / web sidebar
│  └─ ui/                  # AppText, Button, LivePill, GameChip, Avatar
├─ hooks/
├─ lib/                    # Supabase client and generated database types
└─ theme/tokens.ts         # colors, spacing, radius, type scale
assets/
├─ brand/                  # mark.svg (logo source of truth), logo.svg (mark + wordmark)
├─ app.icon/               # iOS Icon Composer icon (generated)
└─ images/                 # icon, Android adaptive layers, splash, favicon (generated)
scripts/generate-icons.mjs # npm run icons
games/
├─ ringward/               # the MVP game, fish in a barrel (Vite + TypeScript, own package.json)
├─ engine/                 # shared session engine: roles and house rules for every game (decision 014, proposed)
└─ the-biosphere-realm/    # ships in the MVP too (decision 017): static page, build-web.mjs bundles the engine
demo/                      # demo video: build.mjs, script.json (scenes, narration, captions), moonshot-demo.mp4
docs/
├─ decisions/              # one record per decision
└─ wireframes/index.html   # low-fi wireframes for every MVP screen (self-contained)
```

To view the wireframes, open `docs/wireframes/index.html` in a browser, or serve the folder:
`python3 -m http.server 8090 --directory docs/wireframes`, then visit http://localhost:8090.
Edit the HTML directly; it has no dependencies. Add `?real` to the URL to see phones at 100%.
After editing, follow the review steps in [docs/wireframes/REVIEW.md](docs/wireframes/REVIEW.md).

To play a game locally, see "Original game" below.

The tab bar becomes a left sidebar at 768px and wider (web and tablet). The MVP has four tabs;
Squads is v2 and has no tab until then (decision 023).

## Original game (`games/`)

Games are standalone web builds, kept out of the Expo app's build, lint, typecheck and Jest.

- **Ringward:** `npm run game` from the repo root (or `npm install` and `npm run dev` in
  `games/ringward/`). Details and controls: [games/ringward/README.md](games/ringward/README.md).
- **The Biosphere Realm:** serve the `games/` folder (it loads `../engine/`), for example
  `python3 -m http.server 8092 --directory games`, then open http://localhost:8092/the-biosphere-realm/.
  For a simulated shared session (host controls, 2 players, 2 AIs, 40 viewers), add
  `?session&host&players=2&ai=2&viewers=40`. Deployable build: see "Building The Biosphere Realm" below.
- **Session engine and Biosphere tests:** `npm run test:games` (Node 24, no install needed). Rules and
  how to plug in a game: [games/engine/README.md](games/engine/README.md).

### Reviewing the Ringward CI build

The Ringward job runs on pull requests and pushes to `main`. Download `ringward-dist` from
the workflow run's **Artifacts** section and extract it into a folder named `ringward-dist`.
Serve it with `python -m http.server 4173 --directory ringward-dist` and open
http://localhost:4173. The build uses relative asset paths so it can also be served from a
static host and loaded as an OBS browser source.

### Deploying Ringward to Vercel

The game gets its own Vercel project so a game bug can't break the app's deploys. The game is
picked (decision 009); create the project once in the Vercel dashboard (Add New → Project → import
`rresnik2/gametime` again) with:

| Setting | Value |
|---|---|
| Project name | `ringward` (or the final game's slug) |
| Root Directory | `games/ringward` |
| Framework and build | Vite, with install, build and output set in [the game's Vercel config](games/ringward/vercel.json) |
| Node.js version | 24.x |
| Production branch | `main` |
| Preview deployments | Enable automatic Git previews and keep the Ignored Build Step on Automatic. Disable **Skip deployment** for unaffected changes if it is enabled so every PR gets a game preview. |

In the Ringward project's **Environment Variables**, add both public Supabase values to
**Preview** and **Production**. Use the hosted GameTime project for both values.

| Variable | Value |
|---|---|
| `VITE_SUPABASE_URL` | Public Supabase project URL |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Public Supabase publishable key |

Vite exposes these values to browsers. Use the publishable key and keep secret keys and
service-role credentials out of this project. The game builds without these variables.
Host sign-in in #103 will use them.

Verify that a branch with a pull request gets its own Ringward preview URL and that the
production deployment comes from `main`. If deployment protection is enabled, sign in
to Vercel to check the preview. Open both deployments and start a round, then record the
verified production URL in `AGENTS.md` under "Where things live".

### Building The Biosphere Realm

The page loads the shared engine from `../engine/`, outside its own folder, so a deploy of the
folder alone would lose shared sessions. `node games/the-biosphere-realm/build-web.mjs` (plain
Node, no install) copies the game and `games/engine/gametime-engine.js` into
`games/the-biosphere-realm/dist/web/` and points the page at `engine/gametime-engine.js`. It fails
if any local script or stylesheet is missing. Check it with
`python -m http.server 8093 --directory games/the-biosphere-realm/dist/web` and open
http://localhost:8093/?session&host&players=2&ai=2&viewers=40. CI's "Engine" job runs
`npm run test:games` (which also builds and loads the output headless) on every PR and push to
`main`, then uploads the build as the `biosphere-dist` artifact.

### Deploying The Biosphere Realm to Vercel

Like Ringward, it gets its own Vercel project (decision 017). Create it once in the Vercel
dashboard (Add New → Project → import `rresnik2/gametime` again) with:

| Setting | Value |
|---|---|
| Project name | `the-biosphere-realm` |
| Root Directory | `games/the-biosphere-realm` |
| Include files outside the Root Directory in the Build Step | **Enabled** (the default; the build copies `../engine/`) |
| Framework and build | Framework Preset "Other"; install, build and output come from [the game's Vercel config](games/the-biosphere-realm/vercel.json): no install, `node build-web.mjs`, output `dist/web`. Leave the dashboard overrides off |
| Node.js version | 24.x |
| Production branch | `main` |
| Preview deployments | Automatic Git previews on. Disable **Skip deployment** for unaffected changes if it is enabled: an engine-only change is outside the Root Directory and must still redeploy |
| Environment variables | `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` for **Preview** and **Production**: the hosted GameTime project's public URL and publishable key, for host sign-in (#132). Never a secret or service-role key (the build refuses one). Without them the game builds with host sign-in off |

Then open the production URL and `…/?session&host&players=2&ai=2&viewers=40`: the world draws,
the session panel shows, and the browser console has no errors. Record the verified production
URL in `AGENTS.md` under "Where things live", and add a migration that sets the
`the-biosphere-realm` row's `games.play_url` to it (migration `20261208000200`, P3-DATA-06, left
it null).

The "Claude rules a kingdom" switch needs the ruler bridge on the player's own computer
(`http://127.0.0.1:8787`). A deployed https page can't call it, so the game only offers the switch
on a page served from localhost, or with `?bridge` in the URL.
