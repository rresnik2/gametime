# Demo streams without IVS

A stand-in for the streaming provider while the `gametime-streaming` AWS account waits on
verification ([decision 033](../../docs/decisions/033-demo-streams-without-ivs.md)). It runs on the
presenter's Mac or Windows PC and shows real live video in the production feed:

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
   feed; it trails OBS by about 2–4 s (low-latency HLS; it was about 10 s before Dec 14, 2026).
   Stop Streaming ends your stream 15 s later.
4. **Ctrl-C** ends every demo stream. If the script was killed instead, run
   `node scripts/demo-live/run.mjs --clean`.

Options: `--orientation landscape` for a 16:9 OBS canvas (default portrait), `--no-replays` for only
your stream, `--game the-biosphere-realm`. Leave out `--streamer` for replays only.

## Windows

The same script runs on Windows 10/11 in PowerShell. It doesn't need Docker or WSL.

**One-time setup**

1. Install Node 24, Git and [OBS Studio](https://obsproject.com). Clone the repo, then run
   `npm install` in it; the script uses the repo's own Supabase CLI.
2. Install ffmpeg and cloudflared, then open a **new** PowerShell window so they're on PATH:

   ```powershell
   winget install --id Gyan.FFmpeg -e
   winget install --id Cloudflare.cloudflared -e
   ```

3. MediaMTX has no winget package. From https://github.com/bluenviron/mediamtx/releases, download
   `mediamtx_v1.22.1_windows_amd64.zip` (1.22 or newer; older ones reject `mediamtx.yml`) and
   put only `mediamtx.exe` in `scripts\demo-live\bin\` (git-ignored). The script looks there
   before PATH.
4. Log in to the Supabase CLI and link the repo:

   ```powershell
   npx supabase login
   npx supabase link --project-ref ptswfeemhjkbmhgrjdqj
   ```

   You need to be a member of the GameTime org on Supabase.
5. Put the two replay clips, `ringward.mp4` and `biosphere.mp4`, in `scripts\demo-live\clips\`.
   - The easy way: copy them from whoever recorded them. Each is about 50 MB, so send them through a
     shared drive, not git.
   - Or record your own: the commands above work in PowerShell, with `py -m http.server` in place of
     `python3`. Set `$env:CHROME` if Chrome isn't in `C:\Program Files\Google\Chrome\Application\`.
   - Or skip them with `--no-replays`.
6. Make sure your account exists on https://gametime-gold.vercel.app.

**Demo day**

```powershell
node scripts/demo-live/run.mjs --streamer <your username> --title "The Biosphere Realm: live" --game the-biosphere-realm --orientation landscape
```

Then do steps 1–4 of "Demo day" above. The Windows-specific parts:

- **OBS canvas:** `--orientation landscape` goes with OBS's default 1920x1080 canvas, output
  1280x720. For portrait, set the canvas to 1080x1920 and the output to 720x1280, and leave out
  `--orientation`.
- **A black browser window in OBS:** in the Window Capture source, set Capture Method to
  **Windows 10 (1903 and up)**. Browsers show black with the older method.
- **Firewall:** if Windows Firewall asks about mediamtx or cloudflared, you can click Cancel. Both
  connect out or listen on 127.0.0.1 only.
- **Sleep:** keep the PC plugged in and set not to sleep. The feed stops if the PC sleeps.
- Ctrl-C in the PowerShell window ends everything, the same as on a Mac.

## Only one presenter at a time

Each run ends every earlier demo stream when it starts, because the old rows point at the old
tunnel. If two people run the script at once, the second run takes the first one's streams off
the feed. Decide who presents before you start.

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
