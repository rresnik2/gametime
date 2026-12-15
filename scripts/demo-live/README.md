# Demo streams without IVS

A stand-in for the streaming provider while the `gametime-streaming` AWS account waits on
verification ([decision 033](../../docs/decisions/033-demo-streams-without-ivs.md)). It runs on the
presenter's Mac and shows real live video in the production feed:

```
OBS ──RTMP──▶ MediaMTX (127.0.0.1) ──HLS──▶ Cloudflare quick tunnel ──▶ gametime-gold.vercel.app
replay clips ──ffmpeg loop──▶ same MediaMTX
```

`run.mjs` writes the `streams` rows in the hosted database through the Supabase CLI's own login
(`npx supabase db query --remote`), so it handles no keys. It only works while the Mac is awake and
online, and the in-app Go Live screen still needs IVS: going live is OBS's Start Streaming.

## One-time setup

```bash
brew install mediamtx cloudflared ffmpeg
```

The repo must be linked to the hosted project (`npx supabase link --project-ref ptswfeemhjkbmhgrjdqj`)
and the CLI logged in. Record the two replay clips (about 3 min each; Google Chrome required):

```bash
node scripts/demo-live/record-clip.mjs "https://ringward-umber.vercel.app/?autopilot&viewers=140" ringward 150
```

```bash
python3 -m http.server 8092 --bind 127.0.0.1 --directory games
```

```bash
node scripts/demo-live/record-clip.mjs "http://127.0.0.1:8092/the-biosphere-realm/?session&host&players=2&ai=2&viewers=40" biosphere 150 1280 720
```

Clips go to `scripts/demo-live/clips/` (git-ignored). Your own GameTime account must exist on the
production site (sign up there once).

## Demo day

```bash
node scripts/demo-live/run.mjs --streamer <your username> --title "Ringward: first live run" --game ringward
```

1. Wait for "live: ringward_replay" and "live: biosphere_replay" (the tunnel takes up to 2 minutes
   to answer): the two replays are in the feed.
2. OBS → Settings → Stream: Service **Custom…**, Server `rtmp://127.0.0.1:1935`, Stream Key = your
   username. Output settings as in [docs/obs-setup.md](../../docs/obs-setup.md) (720p, 2 s keyframes).
3. **Start Streaming.** About 5–10 s later "you're live" prints and your card is at the top of the
   feed; it trails OBS by about 10 s. Stop Streaming ends your stream 15 s later.
4. **Ctrl-C** ends every demo stream. If the script was killed instead, run
   `node scripts/demo-live/run.mjs --clean`.

Options: `--orientation landscape` for a 16:9 OBS canvas (default portrait), `--no-replays` for only
your stream, `--game the-biosphere-realm`. Leave out `--streamer` for replays only.

## What it changes in production

- Two house accounts, `ringward_replay` and `biosphere_replay` (`@gametime.invalid` emails, no
  password, so nobody can sign in as them). They stay after the demo, with ended streams.
- One `streams` row per stream, live while the script runs. Every row's `playback_url` is on
  `trycloudflare.com`; `--clean` ends exactly those. Housekeeping never caps them (no `playback_id`).

## Pitfalls

- Streaming The Biosphere Realm from OBS: add `stream` to the game's URL, for example
  `http://127.0.0.1:8092/the-biosphere-realm/?stream&session&host&players=2&ai=2&viewers=40`
  (serve `games/` as in the setup). Without it the stream shows the desktop layout, which can't be
  read on a phone.
- The replay clips record only the game's `<canvas>`, so HTML on top of it (Biosphere's status
  banner, its panels) is never in a replay.
- Each run gets a new tunnel URL, so rows from an earlier run can't play: `run.mjs` ends them first.
- MediaMTX 1.22 answers `/<path>/index.m3u8` with a 302 that adds `?session=`; players follow it.
- `record-clip.mjs` sometimes hangs in headless Chrome; it gives up after the clip length + 90 s.
  Run it again.
