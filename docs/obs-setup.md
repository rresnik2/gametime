# OBS setup for GameTime streamers

- **Status:** draft. The provider is Amazon IVS ([decision 001](decisions/001-streaming-provider.md),
  Dec 7, 2026; channel type Basic, as costed). Values marked **⛔ D1** wait on the IVS spike and
  P3-VID-03, which sets the provider-side caps and updates this file to match.
- **Updated:** Dec 7, 2026
- **Used by:** the in-app guide in P3-APP-02 (Reece), built from the
  [in-app guide copy](#in-app-guide-copy-p3-app-02) below; P3-DES-01 (#68).

MVP streaming is from a computer with [OBS Studio](https://obsproject.com). OBS sends video over
RTMP(S) to the provider; viewers watch HLS in the app. This page has the settings a streamer
needs, then the short copy the app shows.

## Settings at a glance

| Setting | Landscape stream | Portrait stream | Where the value comes from |
|---|---|---|---|
| Canvas (Base) resolution | 1920×1080 | 1080×1920 | [Decision 011](decisions/011-stream-orientation.md): matches the orientation picked in Go Live |
| Output (Scaled) resolution | 1280×720 | 720×1280 | The 720p cap (P3-VID-03, risk #2) |
| Frame rate | 30 fps | 30 fps | Keeps 720p inside the bitrate below. ⛔ D1: confirm the provider accepts 60 fps if we ever raise it |
| Rate control | CBR | CBR | Both providers' OBS guides ask for constant bitrate |
| Video bitrate | 2,500 Kbps | 2,500 Kbps | Under IVS Basic's 3.5 Mbps input cap for 720p (decision 001) with room for audio and spikes. IVS Basic doesn't transcode, so every viewer downloads this one stream; a lower bitrate helps phones on mobile data. ⛔ D1: final value |
| Keyframe interval | 2 s | 2 s | Low-latency HLS cuts segments on keyframes; both providers ask for 2 s. ⛔ D1: confirm on the chosen provider's OBS page |
| Audio | AAC, 48 kHz, 128 Kbps | same | Common default for both providers |
| Service | Custom | Custom | The app gives the server URL and key |
| Maximum stream length | ⛔ D1 | ⛔ D1 | "Agreed with the budget estimate" (P3-VID-03); P3-DATA-01 ends a live stream at the cap |

The original game, Ringward, streams **portrait** ([design](game/design.md#orientation-portrait-decision-011)).

## 1. Install OBS

1. Download OBS Studio from https://obsproject.com (Windows, macOS or Linux) and install it.
2. On first launch the Auto-Configuration Wizard opens. Cancel it: the settings below replace it.
3. Use **Settings** (Windows, Linux: File → Settings; macOS: OBS → Settings).

## 2. Video: canvas and output size

**Settings → Video**

| Field | Landscape | Portrait |
|---|---|---|
| Base (Canvas) Resolution | 1920x1080 | 1080x1920 (type it in) |
| Output (Scaled) Resolution | 1280x720 | 720x1280 (type it in) |
| Downscale Filter | Lanczos (or Bicubic on a slow machine) | same |
| Common FPS Values | 30 | 30 |

Pick the same orientation here as in the app's Go Live setup. If they disagree, the player goes by
the real video shape (decision 011), but the feed card is laid out wrong until the video starts.

A portrait canvas of 720×1280 also works and saves the scaling step
([design doc](game/design.md#orientation-portrait-decision-011)); then set Output to 720×1280 too.

## 3. Output: encoder and bitrate

**Settings → Output → Output Mode: Advanced → Streaming tab**

| Field | Value |
|---|---|
| Video Encoder | A hardware encoder if listed (NVIDIA NVENC H.264, AMD HW H.264, QuickSync H.264, Apple VT H.264); otherwise x264 |
| Rate Control | CBR |
| Bitrate | 2500 Kbps (⛔ D1) |
| Keyframe Interval | 2 s (not 0, which means "auto") |
| Profile | main (if the encoder shows it) |
| CPU Usage Preset (x264 only) | veryfast |

Use H.264, not HEVC or AV1: the low-latency HLS ingest of both candidate providers takes H.264.
⛔ D1: confirm on the chosen provider's page, and whether it wants B-frames off.

**Audio tab:** Track 1, Audio Bitrate 128. **Settings → Audio:** Sample Rate 48 kHz.

## 4. Stream: server URL and stream key

**Settings → Stream**

1. Service: **Custom...**
2. Server: paste the **server URL** from the app's Go Live screen.
   IVS gives each channel its own ingest endpoint, so each streamer's URL is different
   (`rtmps://<ingest endpoint>:443/app/`). The app shows it; never type one by hand from this page.
3. Stream Key: paste the **stream key** from the same screen (tap to reveal, then copy).
4. Leave "Use authentication" off. Click **Apply**, then **OK**.

The key is set once. It stays the same for every stream until you reset it (decision 006 keeps a
persistent key per streamer in `stream_keys`).

### Keep the key secret

- The key lets anyone stream **as you**. Don't paste it in chat, Discord or a screenshot, and don't
  show OBS's Stream settings on stream.
- If someone may have seen it, tap **Reset stream key** in the app (P3-APP-02), then paste the new
  key into OBS. The old key stops working.
- GameTime never asks for your key by message or email.

## 5. Capture the game

Add sources to the **Scene** in the Sources box (**+**).

### A game in a browser (Ringward, other web games)

**Window Capture** (recommended, and what the host of a real match uses: the game runs in a browser
you play in, signed in, so raids and duo work):

1. Open the game in Chrome or Edge in its own window.
2. Sources → **+** → **Window Capture** → pick the browser window. On Windows set Capture Method to
   "Windows 10 (1903 and up)"; on macOS use **macOS Screen Capture** → Window.
3. Right-click the source → **Transform → Fit to screen**.
4. Black capture on Windows: try the other Capture Method, or turn off the browser's hardware
   acceleration.

**Browser Source** (only for tests: OBS renders the page itself, so you can't play it normally):

1. Sources → **+** → **Browser** → URL of the game, Width/Height the canvas size (1080 and 1920 for
   portrait).
2. For Ringward add `?autopilot` so it plays itself and restarts rounds, for example
   `<game URL>/?autopilot`. Ringward's hosted URL is pending (AGENTS.md); locally, `npm run game`
   prints the address.
3. For Ringward's sound add `&sound` (`<game URL>/?autopilot&sound`) and tick **Control audio via
   OBS**, so the game gets its own fader in the Audio Mixer instead of playing through the desktop
   speakers. OBS's browser source allows audio without a click, so `?sound` starts it at load.

**The Biosphere Realm (landscape):** capture the game's browser window. Its host panel (H: sign-in,
viewer omen switches) opens in a separate window, so the Window Capture leaves it out; allow pop-ups
for the game's site.

**Ringward in portrait:**

- Play in a tall browser window that fills the portrait canvas, **or** play full screen and crop
  the capture to the game's 9:16 column.
- Press **G** (or add `?guides`) to show the crop guides: the column between them is what fits in
  GameTime's vertical feed. Crop with right-click → **Filters → Crop/Pad**, or Alt-drag the source
  edges. Press G again to hide them before going live.
- `?fps` (or F) shows a frame-rate meter; the target is 60 fps in the game on the capture machine.
- **Sound:** a Window Capture records no audio. Add **Application Audio Capture** (Windows) for the
  browser, or rely on Desktop Audio. The game starts its sound on your first click or key; M mutes,
  - and = change the volume. Its levels are kept low (a single hit is around -20 dBFS and a limiter
  holds everything under about -10 dBFS), so leave the game's fader near 0 dB and check the mixer
  never reaches red.

### Other games

PC games: **Game Capture** (Windows) or Window Capture. Console: a capture card as **Video Capture
Device**. Mobile capture is v2.

### Audio

Desktop Audio is captured by default. Add a **Mic/Auxiliary Audio** source if you talk on stream.
Watch the mixer: keep peaks out of the red.

## 6. Go live

1. In the app: Go Live → title, game, orientation → the stream key screen. It shows
   "Waiting for OBS…".
2. In OBS: **Start Streaming** (bottom right of the Controls box).
3. The app switches to the live dashboard when the provider reports video (the webhook marks the
   stream `live`, P3-VID-02). That takes a few seconds. ⛔ D1: typical time to first frame (P3-VID-04
   records it).
4. Check the dashboard preview: right orientation, game readable, sound on.

The bottom bar of OBS shows the bitrate and dropped frames. A red or yellow square, or dropped
frames above about 1%, means the upload can't keep up: lower the bitrate or use a wired connection.

A stream that never connects is ended after 30 minutes (P3-DATA-01); start again from Go Live.

## 7. End the stream

1. In the app: **End stream** and confirm, **and** in OBS: **Stop Streaming**. Stopping in OBS
   alone also ends it: the provider reports the stream idle and the webhook marks it `ended`.
2. If you end in the app but leave OBS running, OBS keeps sending video. Always stop OBS too.
3. At the maximum length (⛔ D1) the stream is ended for you (P3-DATA-01); stop OBS and start a new
   stream from Go Live if you want to keep going.
4. ⛔ D1: how long a dropped connection can reconnect before the stream ends (the wireframes draw
   60 s).

## Troubleshooting

| What you see | Likely cause | Do this |
|---|---|---|
| OBS: "Failed to connect to server" or "could not access the stream key" | Wrong or old key, or wrong server URL | Copy both again from the app. If you reset the key, paste the new one |
| App stays on "Waiting for OBS…" | OBS not started, or sending to another service | Check Settings → Stream says Custom with GameTime's server; click Start Streaming |
| Viewers see black | Capture source empty or hidden | Check the OBS preview; see the Window Capture notes |
| Stream is sideways or has bars | Canvas doesn't match the orientation picked in Go Live | Fix Settings → Video, or end and restart with the other orientation |
| Choppy video, dropped frames | Upload too slow, or encoder overloaded | Lower the bitrate, use a hardware encoder, close other uploads |

---

## In-app guide copy (P3-APP-02)

Short steps for the stream key screen ("Connect OBS", wireframe G2 and the desktop web layout).
Placeholders in `{braces}` are filled by the app. Steps 3–4 are done once; returning streamers
start at step 5.

**Title:** Connect OBS

**Intro:** You stream from a computer with OBS. Set it up once, then every stream is one click.

1. **Get OBS.** Download OBS Studio from obsproject.com and install it. Skip the setup wizard.
2. **Set the size.** In OBS, open Settings → Video. Set Base (Canvas) to {canvas} and Output
   (Scaled) to {output}. Set FPS to 30.
   - Landscape: {canvas} = 1920x1080, {output} = 1280x720.
   - Portrait: {canvas} = 1080x1920, {output} = 720x1280.
3. **Set the quality.** Settings → Output → Output Mode: Advanced. Set Rate Control to CBR, Bitrate
   to {bitrate} Kbps and Keyframe Interval to 2. ({bitrate} = 2500, ⛔ D1)
4. **Paste your server and key.** Settings → Stream. Choose Service: Custom. Paste the Server and
   Stream Key from this screen. Click OK.
5. **Add your game.** In Sources, click + and choose Window Capture. Pick the window your game is in.
   - Original game only: Playing {game}? Use a tall browser window. Press G to see what fits on a
     phone.
6. **Go live.** Click Start Streaming in OBS. This screen turns into your dashboard in a few seconds.
7. **When you're done,** tap End stream here and click Stop Streaming in OBS.

**Key warning (next to the key):** This key lets anyone stream as you. Don't share it or show it on
stream. If it leaks, reset it.

**Reset confirmation:** Reset your stream key? Your old key stops working. You'll need to paste the
new one into OBS. Buttons: **Reset key** / **Cancel**.

**Caps line (under the steps):** Streams are sent at up to 720p and can last up to {max duration}
(⛔ D1).

### Screenshots needed

Take them in a current OBS Studio, dark theme, at 2× scale; crop to the window or dialog; blur or
replace the stream key with `••••••••`. One per step:

| Step | Screenshot |
|---|---|
| 1 | obsproject.com download page with the OS buttons; optionally the wizard's first dialog with Cancel highlighted |
| 2 | Settings → Video with Base and Output filled in. Two versions: landscape (1920x1080 → 1280x720) and portrait (1080x1920 → 720x1280); the app shows the one for the picked orientation |
| 3 | Settings → Output, Advanced mode, Streaming tab: Rate Control CBR, Bitrate 2500, Keyframe Interval 2 highlighted (retake if D1 changes the bitrate) |
| 4 | Settings → Stream: Service "Custom...", Server field, Stream Key field (masked) highlighted |
| 5 | The Sources "+" menu with Window Capture highlighted, then the Window Capture properties with a browser window picked. For the original game: OBS preview of Ringward in a portrait canvas with the G crop guides showing |
| 6 | OBS main window, Controls box with Start Streaming highlighted; optionally the status bar showing a green square and bitrate |
| 7 | Controls box with Stop Streaming highlighted |

---

## Error copy (P3-DES-01)

Where each shows is Reece's call (open questions below). Bodies are one or two sentences; the first
button is the main action.

### Wrong stream key

- **Title:** OBS can't connect
- **Body:** OBS couldn't sign in with your stream key. Copy the key from this screen and paste it
  into OBS again.
- **Buttons:** **Copy key** · secondary: **Reset key**

### OBS not connected / no signal yet

- **Title:** Waiting for OBS
- **Body:** We haven't received any video yet. In OBS, click Start Streaming and check the server
  and key match this screen.
- **Buttons:** **Show OBS steps** · secondary: **Copy key**

Variant after the connection drops while live:

- **Title:** OBS disconnected
- **Body:** We lost your video. Start Streaming in OBS again within {reconnect window} or the stream
  ends. (⛔ D1)
- **Button:** **Show OBS steps**

### Stream too long (hit the duration cap)

- **Title:** Stream ended
- **Body:** Streams can last up to {max duration}, so we ended this one. Stop Streaming in OBS, then
  start a new stream to keep going. (⛔ D1)
- **Buttons:** **Start new stream** · secondary: **Done**

---

## Open questions (for Reece)

1. **Wrong key detection.** A wrong key is rejected by the provider before any webhook, so the app
   may never know; only OBS shows the error. Show the "OBS can't connect" copy after a timeout on
   "Waiting for OBS…" (how long?), or fold it into the "Waiting for OBS" copy as a hint?
2. **Duration-cap warning.** Warn before the cap (for example 10 minutes left) on the dashboard, or
   only show "Stream ended"? Needs the cap value (⛔ D1).
3. **Screenshots per platform.** OBS looks slightly different on Windows and macOS (menu location,
   capture source names). One set (Windows, the demo laptop?) or both?
4. **End stream in the app while OBS still sends.** Does the app's End stream also disable or
   rotate the ingest so a still-running OBS can't restart the stream, or is "Stop OBS too" enough?
   (The wireframes' G5 already says "Stop OBS too".)
5. **Ringward hint in step 5.** Show it only when the original game is the selected game (as the
   desktop wireframe does)?
6. **Wireframe numbers.** The desktop wireframe (X3) says "720p, 30 fps, 2,500 kbps"; this doc
   matches. Update the wireframe's placeholder note once D1 confirms them.
