# 022. Web playback: hls.js first, the browser's own HLS as the fallback

- **Status:** Decided
- **Date:** Dec 3, 2026
- **Decided by:** Reece (app owner), in PR for #24 (P2-VID-01)

## Context
Decision [001](001-streaming-provider.md)'s spike planned the web player as: the browser's own HLS
where `canPlayType('application/vnd.apple.mpegurl')` is non-empty (Chrome 156 and Safari), hls.js
otherwise. Building the StreamPlayer (#24) on that plan, Chrome 156 failed every load after the
first failed one: once one stream errored, streams that had just played failed too, with
`PipelineStatus::DEMUXER_ERROR_COULD_NOT_PARSE`, until the page reloaded. In a swipe feed one dead
stream would break every stream after it.

## Decision
On web, the StreamPlayer plays HLS with hls.js wherever the browser has Media Source Extensions
(Chrome, Edge, Firefox, desktop Safari, iOS Safari 17.1+). The browser's own HLS is used only
where hls.js can't run (older iOS Safari). iOS and Android keep `expo-video`.

## Why
- With hls.js, the same sequence (play, fail, play the next stream) recovered every time in
  Chrome 156 on Dec 3, 2026.
- It is hls.js's own recommended setup, and one code path for every desktop browser is easier to
  test than two.
- Rejected: keep the browser's HLS in Chrome and recreate the `<video>` after an error. The player
  already remounts the element for each new URL, and the failure still happened.

## Consequences
- hls.js (about 160 kB gzipped, already a dependency since the spike) loads on every web visit to
  the feed.
- `?nativehls` in the page URL forces the browser's own HLS, to test the fallback path.
- Latency settings (`lowLatencyMode`) are hls.js's, not the browser's; revisit when the provider
  (D1) is chosen and real live streams replace the seeds.
- Not yet tried in a real Firefox or Safari.
