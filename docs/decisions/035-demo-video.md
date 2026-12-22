# 035. The demo video is built by a script, from the local stack

- **Status:** Decided
- **Date:** Dec 16, 2026
- **Decided by:** Reece (project lead)

## Context
The class needs a 60–120 second demo video of GameTime with captions, due Dec 16, 2026, linked
from the Artifact 5 card on Reece's portfolio (rresnik2.github.io). The production feed is empty
unless `scripts/demo-live/` runs (decision 033), and IVS still has no channel.

## Decision
`demo/build.mjs` builds `demo/moonshot-demo.mp4` (about 86 s) from `demo/script.json`: narration by macOS `say`
with the Zoe (Premium) voice, captions drawn into each frame by headless Chrome, and app scenes recorded from this
checkout's web build running against the **local** Supabase stack, with the two replay clips from
`scripts/demo-live/clips/` added as local live streams. The portfolio serves its own copy of the
MP4 (`public/GameTimeDemo.mp4`) and links it from the GameTime card.

## Why
- Real app, real feed and real game footage, with no writes to production.
- Re-runnable: change a line in `script.json` and run the script again; scene lengths follow the
  narration, so the captions and voice stay in sync. Free tools only (ffmpeg, `say`, Chrome).
- Zoe (Premium), a free download from Apple, rather than a built-in voice: Samantha reads
  "live" as "liv" in most of the narration's lines.
- Captions are part of the frame because Homebrew's ffmpeg has no `drawtext` or `subtitles`
  filter.
- A copy on the portfolio plays in the browser as soon as the portfolio deploys, without waiting
  for this repo's review; `raw.githubusercontent.com` serves MP4s as downloads, not video.
- Rejected: screen-recording production during a `demo-live` run (writes demo rows to production
  and can't be re-run unattended); a hand-edited video (not reproducible).

## Consequences
- Two copies of the MP4: this repo's is the source; copy it to the portfolio after a rebuild.
- `npm --prefix demo install` adds `playwright-core` in `demo/` only, not in the app.
- The script leaves the two house accounts (`ringward_replay`, `biosphere_replay`) in the local
  database and ends their streams when it finishes.
- The video says IVS is pending; rebuild it once real broadcasts work.
