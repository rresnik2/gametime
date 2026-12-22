# 033. Demo live streams from the presenter's Mac until IVS is available

- **Status:** Decided (temporary; ends when IVS works)
- **Date:** Dec 12, 2026
- **Decided by:** Reece (project lead)

## Context
Reece needs a working demo of going live on Dec 13, 2026. IVS (decision 019) still has no channel:
the `gametime-streaming` AWS account is pending verification. The app plays any HLS URL in
`streams.playback_url` (decision 022), so only the provider's part is missing: OBS ingest to HLS,
and the webhook that marks a stream live. The demo doesn't need to work for everyone.

## Decision
- For demos, the presenter's computer (Mac, or Windows since Dec 13, 2026) stands in for the provider: OBS publishes RTMP to MediaMTX on the
  same machine, a Cloudflare quick tunnel serves its HLS, and `scripts/demo-live/run.mjs` writes the
  `streams` rows in **production** through the Supabase CLI.
- Two recorded replays (Ringward on autopilot, The Biosphere Realm with AI rulers) loop as live
  streams from two house accounts, `ringward_replay` and `biosphere_replay`, so the feed isn't empty.
- Shown on the production site, https://gametime-gold.vercel.app.

## Why
- Works today with no new vendor account; Mux (decision 001's fallback) stays the decision for
  Dec 18 if AWS is still pending (decision 032).
- Real OBS video in the real feed on phones, not a mockup.

## Consequences
- An exception to "never push seed data to production": demo rows are written there. They are
  marked by a `trycloudflare.com` playback URL and ended by Ctrl-C or `run.mjs --clean`; the two
  house accounts remain.
- Since Dec 14, 2026 MediaMTX serves low-latency HLS: viewers are about 2 s behind MediaMTX
  through the tunnel on web (hls.js) and iOS (AVPlayer), down from about 7 s with MPEG-TS HLS.
  Android (ExoPlayer) supports it too but wasn't measured.
- It only works while the presenter's computer runs the script, and the in-app Go Live screen still needs IVS.
- Delete `scripts/demo-live/` (and the house accounts) once IVS streams work.
