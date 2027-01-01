# Demo video

[`moonshot-demo.mp4`](moonshot-demo.mp4): GameTime in 86 seconds, narrated, with burned-in
captions (1920x1080, H.264 and AAC). Built by [`build.mjs`](build.mjs) from
[`script.json`](script.json), which holds every scene's narration, caption and on-screen text
([decision 035](../docs/decisions/035-demo-video.md)).

| Scene | Shows |
|---|---|
| 1 | What GameTime is |
| 2–4 | The app (web build, local stack): picking games, the live feed, a swipe to the next stream |
| 5 | Go Live setup, signed in as a seed streamer |
| 6–7 | The two original games, Ringward and The Biosphere Realm, from the replay clips |
| 8–10 | How it works, how it's built, what's next |

## Rebuild it

```bash
npm --prefix demo install
```

```bash
node demo/build.mjs
```

About a minute. It needs macOS with the **Zoe (Premium)** voice downloaded (System Settings →
Accessibility → Spoken Content → System voice → Manage Voices; `say` reads the narration, and
the script stops if the voice is missing), ffmpeg, Google Chrome, the local
Supabase stack (`npx supabase start`, with `.env` pointing at it) and the replay clips in
`scripts/demo-live/clips/` (record them as in [scripts/demo-live/README.md](../scripts/demo-live/README.md)).
It checks the result is 60–120 s, under 100 MB, H.264 yuv420p with AAC, and fails otherwise.
`--keep` leaves the narration, captures and frames in `$TMPDIR/gametime-demo`.

Each scene lasts as long as its narration, so edit `script.json` and re-run; nothing is timed by
hand. Then copy the MP4 to the portfolio (`public/GameTimeDemo.mp4` in `rresnik2/rresnik2.github.io`).
