# 036. Separate colors for text, fills and video, so everything meets AA contrast

- **Status:** Proposed (merging PR for #74 decides it)
- **Date:** Dec 30, 2026
- **Decided by:** Sudip, for Reece to confirm in review

## Context
White on `primary` is 4.35:1 and on `live` 3.48:1, so every main button and the LIVE pill missed WCAG
AA's 4.5:1. Violet `primary` text is 4.13:1 on `surface`. Over a white video, `scrim` leaves
`textSecondary` at 3.21:1 and `primaryText` at 2.73:1, and the feed's rail and stream title had less
scrim than that behind them. The hi-fi (#35) proposed three of these colors and asked whether to add
tokens or darken `primary` and `live`.

## Decision
Add tokens, and leave `primary` and `live` as they are:

| Token | Use |
|---|---|
| `primaryFill` #6A48F5, `liveFill` #E0204A | Behind white text or icons |
| `primaryText` #9B82FF (already there) | Violet text on dark backgrounds |
| `textSecondaryOnVideo`, `primaryOnVideo`, `liveOnVideo` | On `scrim` over video |

Text over video always sits on `scrim`. In the feed, the streamer, title and game share one dark
panel and the action rail has another.

## Why
- `primary` and `live` are still right for borders, rings, dots and spinners, which need 3:1. Darkened,
  `primary` would fall under 3:1 on `surfaceRaised`, and red error text would get harder to read.
- Rejected: a darker gradient behind the feed's text. The rail is about 350 px tall, so the gradient
  would dim almost half the video.
- Rejected: text shadows. WCAG's formula doesn't count them, and they fail on a busy frame.

## Consequences
- `src/theme/__tests__/contrast.test.ts` measures every pair, with a white video as the worst case. A
  new text color or background goes in that test.
- Don't use `primary` or `live` behind white text, or `primary` as a text color.
