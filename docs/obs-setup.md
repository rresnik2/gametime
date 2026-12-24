# OBS setup for GameTime streamers

- **Status:** draft. The provider is Amazon IVS ([decision 001](decisions/001-streaming-provider.md));
  the caps are set by [decision 028](decisions/028-stream-caps-and-housekeeping.md) (Dec 9, 2026:
  Basic channel, 720p at 2,500 Kbps, 4 hours per stream). Values marked **⛔ live test** are
  measured in the first OBS → IVS test (P3-VID-04), which waits on AWS account verification.
- **Updated:** Dec 9, 2026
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
| Frame rate | 30 fps | 30 fps | Keeps 720p inside the bitrate below. IVS accepts up to 60 fps, but 60 fps needs more bitrate than Basic's cap leaves |
| Rate control | CBR | CBR | IVS's streaming guide asks for constant bitrate |
| Video bitrate | 2,500 Kbps | 2,500 Kbps | Under IVS Basic's 3.5 Mbps input cap for 720p (decision 001) with room for audio and spikes. IVS Basic doesn't transcode, so every viewer downloads this one stream; a lower bitrate helps phones on mobile data. Decision 028 |
| Keyframe interval | 2 s | 2 s | Low-latency HLS cuts segments on keyframes; IVS asks for 2 s (1 s starts faster but can buffer more) |
| Audio | AAC, 48 kHz, 128 Kbps, stereo | same | IVS takes AAC-LC at 96–320 Kbps, 44.1 or 48 kHz |
| Service | Custom | Custom | The app gives the server URL and key |
| Maximum stream length | 4 hours | 4 hours | Decision 028, from decision 001's budget. A live stream is ended at the cap and IVS cuts off OBS (P3-DATA-01) |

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
| Bitrate | 2500 Kbps |
| Keyframe Interval | 2 s (not 0, which means "auto") |
| Profile | main (if the encoder shows it) |
| CPU Usage Preset (x264 only) | veryfast |

Use H.264, not HEVC or AV1: IVS ingest takes H.264 video and AAC audio only. Going over 3.5 Mbps
(or sending more than 1080p) makes IVS drop the connection, so don't raise the bitrate.
⛔ live test: whether OBS's default B-frames cause any playback trouble (IVS's guide doesn't say).

**Audio tab:** Track 1, Audio Bitrate 128. **Settings → Audio:** Sample Rate 48 kHz.

## 4. Stream: server URL and stream key

**Settings → Stream**

1. Service: **Custom...**
2. Server: paste the **server URL** from the app's Go Live screen.
   IVS gives each channel its own ingest endpoint, so each streamer's URL is different. It looks
   like `rtmps://a1b2c3d4e5f6.global-contribute.live-video.net:443/app/`. The app shows it; never
   type one by hand from this page.
3. Stream Key: paste the **stream key** from the same screen (tap to reveal, then copy). IVS keys
   start with `sk_us-west-2_`.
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
   **Modern (WGC)** (OBS 33 renamed it; before that it was "Windows 10 (1903 and up)"); on macOS use **macOS Screen Capture** → Window.
3. Right-click the source → **Transform → Fit to screen**.
4. Black capture on Windows: try the other Capture Method, or turn off the browser's hardware
   acceleration.

**Browser Source** (only for tests: OBS renders the page itself, so you can't play it normally):

1. Sources → **+** → **Browser** → URL of the game, Width/Height the canvas size (1080 and 1920 for
   portrait).
2. For Ringward add `?autopilot` so it plays itself and restarts rounds, for example
   `https://ringward-umber.vercel.app/?autopilot`. Locally, `npm run game` prints the address.
3. For Ringward's sound add `&sound` (`<game URL>/?autopilot&sound`) and tick **Control audio via
   OBS**, so the game gets its own fader in the Audio Mixer instead of playing through the desktop
   speakers. OBS's browser source allows audio without a click, so `?sound` starts it at load.

**The Biosphere Realm (landscape):** open it with `?stream` (or press V): a large status banner and
map labels sized to read on a phone, and the overview panel folded away.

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

**Always tap Go Live in the app before you click Start Streaming in OBS.** Go Live creates your
stream (`pending`), and the provider's "stream started" event can only turn an existing pending
stream live (the video webhook, PR #164). If OBS starts first, GameTime cuts that broadcast off
(decision 028's amendment) and OBS retries on its own; tap Go Live and the next retry goes live.
If OBS has stopped retrying, click **Start Streaming** again while the app's stream key screen is open.

1. In the app: Go Live → title, game, orientation → the stream key screen. It shows
   "Waiting for OBS…". Do this **before** starting OBS.
2. In OBS: **Start Streaming** (bottom right of the Controls box).
   If OBS is already streaming with no Go Live in the app, GameTime cuts it off within a few
   seconds (decision 028), so it doesn't stream to nobody. OBS reconnects on its own; once you've
   tapped Go Live, the next reconnect goes live. If OBS stops retrying, click Start Streaming again.
3. The app switches to the live dashboard when the provider reports video (the webhook marks the
   stream `live`, P3-VID-02). IVS says about 6–7 seconds with a 2 s keyframe interval. ⛔ live
   test: our time to first frame (P3-VID-04 records it).
4. Check the dashboard preview: right orientation, game readable, sound on.

The bottom bar of OBS shows the bitrate and dropped frames. A red or yellow square, or dropped
frames above about 1%, means the upload can't keep up: lower the bitrate or use a wired connection.

A stream that never connects is ended after 30 minutes (P3-DATA-01); start again from Go Live.

## 7. End the stream

1. In the app: **End stream** and confirm, **and** in OBS: **Stop Streaming**. Stopping in OBS
   alone also ends it: the provider reports the stream idle and the webhook marks it `ended`.
2. If you end in the app but leave OBS running, IVS cuts OBS off (decision 028), but OBS keeps
   trying to reconnect. Always stop OBS too.
3. At the maximum length (4 hours) the stream is ended for you and IVS cuts off OBS (P3-DATA-01).
   Stop OBS, then start a new stream from Go Live if you want to keep going.
4. ⛔ live test: how long a dropped connection can reconnect before the stream ends (the
   wireframes draw 60 s).

## Troubleshooting

| What you see | Likely cause | Do this |
|---|---|---|
| OBS: "Failed to connect to server" or "could not access the stream key" | Wrong or old key, or wrong server URL | Copy both again from the app. If you reset the key, paste the new one |
| App stays on "Waiting for OBS…" | OBS not started, or sending to another service | Check Settings → Stream says Custom with GameTime's server; click Start Streaming |
| OBS keeps disconnecting and reconnecting right after Start Streaming | You started OBS before Go Live in the app, so GameTime cut it off | Tap Go Live in the app; OBS's next reconnect goes live |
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

**Order line (above the steps, always shown, also to returning streamers):** Go Live here first,
then OBS. Keep this screen open and click Start Streaming in OBS only after you've tapped Go Live.

1. **Get OBS.** Download OBS Studio from obsproject.com and install it. Skip the setup wizard.
2. **Set the size.** In OBS, open Settings → Video. Set Base (Canvas) to {canvas} and Output
   (Scaled) to {output}. Set FPS to 30.
   - Landscape: {canvas} = 1920x1080, {output} = 1280x720.
   - Portrait: {canvas} = 1080x1920, {output} = 720x1280.
3. **Set the quality.** Settings → Output → Output Mode: Advanced. Set Rate Control to CBR, Bitrate
   to {bitrate} Kbps and Keyframe Interval to 2. ({bitrate} = 2500)
4. **Paste your server and key.** Settings → Stream. Choose Service: Custom. Paste the Server and
   Stream Key from this screen. Click OK.
5. **Add your game.** In Sources, click + and choose Window Capture. Pick the window your game is in.
   - Original game only: Playing {game}? Use a tall browser window. Press G to see what fits on a
     phone.
6. **Go live.** With this screen open, click Start Streaming in OBS. This screen turns into your
   dashboard in a few seconds. Already streaming from OBS before you got here? Click Stop Streaming,
   wait 10 seconds, then Start Streaming again.
7. **When you're done,** tap End stream here and click Stop Streaming in OBS.

**Key warning (next to the key):** This key lets anyone stream as you. Don't share it or show it on
stream. If it leaks, reset it.

**Reset confirmation:** Reset your stream key? Your old key stops working. You'll need to paste the
new one into OBS. Buttons: **Reset key** / **Cancel**.

**Caps line (under the steps):** Streams are sent at up to 720p and can last up to {max duration}
({max duration} = 4 hours).

### Screenshots needed

Sudip takes them by hand in OBS on Windows (OBS Studio 33.0.3 is installed on the capture laptop,
checked Dec 9, 2026). This list is exact, so a retake matches the rest of the set.

**Taken Dec 14, 2026** (#68): all ten are in `assets/obs-guide/`. Differences from the list below:
the capture laptop's screen is 1920×1080, where 150% scaling leaves no room for a 1280×800 window,
so the set was taken at **125%** (Settings shots about 1227×952 px, main window 1920×1020 px, both
then scaled to 1200 px wide). The cropped shots (5c, 6 and 7) stay at their captured size rather
than being enlarged. Shot 1 was taken with headless Chrome at 1280×800 and 1.25× scaling. In OBS
33.0.3 the Sources **+** opens an **Add Source** dialog rather than a menu, and Window Capture's
methods are Automatic, **Modern (WGC)** and Legacy. 5b and 5c capture Ringward in a tall Chrome
app window (`chrome --app=<url>?autopilot&guides`, 486×840), so its title is `[chrome.exe]:
Ringward` and no tabs or address bar show.

**Every shot:**

- OBS **33.0.x on Windows 11**, theme **Yami** (OBS's default dark theme: Settings → Appearance →
  Theme), language English (USA). Windows display scaling **150%** (Settings → System → Display),
  so the shots stay sharp at 2× in the app.
- A fresh profile and scene collection, both named `GameTime` (Profile → New, Scene Collection →
  New), so no personal sources, names or other services show.
- **Settings shots:** the Settings window at **1100×800** logical pixels, captured with
  Win+Shift+S → Window, so the title bar and the left tab list are in the shot (1650×1200 px at
  150%).
- **Main-window shots:** the OBS main window at **1280×800** logical pixels (1920×1200 px at 150%),
  cropped as each row says.
- **Highlight** the named fields with a 3 px rounded rectangle in `#7C5CFF` (the app's `primary`,
  `src/theme/tokens.ts`), 6 px outside the field. No arrows and no text in the image: the app's copy
  does the explaining.
- **Never a real stream key.** Type `gt-demo-0000000000000000` in the Stream Key field before the
  shot (OBS shows it as dots) and the placeholder server
  `rtmps://0000000000.global-contribute.live-video.net:443/app/`.
- **Export:** PNG, scaled to **1200 px wide**, under 300 KB each (oxipng or TinyPNG). Save as
  `assets/obs-guide/<file>` (P3-APP-02 reads them from there; the first shot creates the folder).
  The app uses the last column as alt text.

| # | File | Window / tab | Fields shown and highlighted | Alt text |
|---|---|---|---|---|
| 1 | `step-1-download.png` | Browser at https://obsproject.com, window 1280×800, top of the page | Highlight the **Windows / macOS / Linux** download buttons | The OBS Studio download page with the Windows, macOS and Linux buttons |
| 2a | `step-2-video-landscape.png` | Settings → **Video** | Highlight **Base (Canvas) Resolution** `1920x1080`, **Output (Scaled) Resolution** `1280x720` and **Common FPS Values** `30`. Downscale Filter `Lanczos` visible, not highlighted | OBS video settings: canvas 1920x1080, output 1280x720, 30 FPS |
| 2b | `step-2-video-portrait.png` | Settings → **Video** | The same fields with `1080x1920`, `720x1280` and `30` | OBS video settings: canvas 1080x1920, output 720x1280, 30 FPS |
| 3 | `step-3-output.png` | Settings → **Output**, Output Mode **Advanced**, **Streaming** tab | Highlight **Output Mode** `Advanced`, **Rate Control** `CBR`, **Bitrate** `2500 Kbps` and **Keyframe Interval** `2 s`. Video Encoder shows the laptop's hardware H.264 encoder if it has one, otherwise `x264` | OBS output settings in Advanced mode: CBR, 2500 Kbps, a keyframe every 2 seconds |
| 4 | `step-4-stream.png` | Settings → **Stream** | Highlight **Service** `Custom...`, **Server** (placeholder) and **Stream Key** (dots). "Use authentication" visible and unticked | OBS stream settings: Service Custom, with the Server and Stream Key fields |
| 5a | `step-5-window-capture.png` | Main window with the **Add Source** dialog open (the **Sources** box's **+**; a menu before OBS 33) | Highlight **Window Capture** in the list. Crop to the Scenes and Sources boxes plus the dialog | The Add Source list with Window Capture |
| 5b | `step-5-window-properties.png` | **Properties for 'Window Capture'** dialog | Highlight **Window** (`[chrome.exe]: Ringward`, the Chrome app window) and **Capture Method** (`Modern (WGC)`; `Windows 10 (1903 and up)` before OBS 33). Crop to the dialog | Window Capture properties with the Chrome window running Ringward picked |
| 5c | `step-5-ringward-guides.png` | Main window, portrait canvas 1080x1920, Ringward captured with the crop guides on (G or `?guides`) | No highlight. Crop to the preview | OBS preview of Ringward in a portrait canvas with the crop guides showing |
| 6 | `step-6-start.png` | Main window, bottom right | Highlight **Start Streaming** in the **Controls** box. Crop to the Controls box and the status bar | The Start Streaming button in OBS's Controls box |
| 7 | `step-7-stop.png` | Main window while streaming (to the D1 test channel, never a teammate's key) | Highlight **Stop Streaming**; the status bar's green square and kb/s visible. Crop as in 6 | The Stop Streaming button, with OBS showing a live connection |

Retake 3 (and its alt text) if P3-VID-03 changes the bitrate, and 2a/2b if the canvas or output
sizes change. One set, Windows, for now; macOS shots only if Reece wants them (open question 3).

---

## Error copy (P3-DES-01)

Where and when each message shows is Reece's call (P3-APP-02, P3-APP-03; open questions below).
The triggers below are things the app can see: it never hears from OBS, only the stream's status
(`pending`, `live`, `ended`) and its `started_at` and `ended_at`. Bodies are one or two sentences;
the first button is the main action. Placeholders in `{braces}` are filled by the app.

### Wrong stream key or server

IVS refuses a wrong key or server before any event reaches us, so the app only sees a stream that
stays `pending`. Show this as a hint on "Waiting for OBS…" after 60 s, or when the streamer taps
"OBS says it can't connect".

- **Title:** OBS can't connect
- **Body:** OBS couldn't sign in with this server and stream key. Copy both from this screen and
  paste them into OBS's Settings → Stream again.
- **Buttons:** **Copy key** · secondary: **Copy server**
- **Small print:** Reset your key recently? Paste the new one: the old key no longer works.

### OBS not connected (no video yet)

The stream is `pending` and no video has arrived.

- **Title:** Waiting for OBS
- **Body:** Click Start Streaming in OBS. Keep this screen open: your dashboard opens as soon as
  your video arrives.
- **Buttons:** **Show OBS steps** · secondary: **Copy key**
- **Added after 60 s:** Started OBS before you tapped Go Live? Click Stop Streaming in OBS, wait 10
  seconds, then Start Streaming again.

Variant: the stream went `ended` without End stream on this dashboard and before the cap. The app
can't tell a dropped connection from Stop Streaming in OBS or End stream on another device, so the
copy covers all three:

- **Title:** Stream ended
- **Body:** If you didn't stop it yourself, OBS may have lost its connection. Check it, then go live
  again.
- **Buttons:** **Go live again** · secondary: **Done**

### Stream too long (hit the duration cap)

The stream went `ended` with `ended_at - started_at` at or over the cap (4 hours, decision 028).

- **Title:** Stream ended: time limit
- **Body:** Streams can last up to {max duration}, so we ended this one. Click Stop Streaming in
  OBS, then go live again to keep going.
- **Buttons:** **Go live again** · secondary: **Done**
- **Optional dashboard banner 10 minutes before the cap:** 10 minutes left. Streams end at
  {max duration}; start a new one from Go Live to keep going.

---

## Open questions (for Reece)

1. **Wrong key detection.** A wrong key is rejected by the provider before any webhook, so the app
   may never know; only OBS shows the error. Show the "OBS can't connect" copy after a timeout on
   "Waiting for OBS…" (how long? The copy above proposes 60 s), or fold it into the "Waiting for OBS" copy as a hint?
2. **Duration-cap warning.** Warn before the cap (for example 10 minutes left) on the dashboard, or
   only show "Stream ended"? The copy above has an optional banner. The cap is 4 hours (decision 028).
3. **Screenshots per platform.** OBS looks slightly different on Windows and macOS (menu location,
   capture source names). One set (Windows, the demo laptop?) or both?
4. **End stream in the app while OBS still sends.** Answered Dec 21, 2026: End stream also cuts off
   the broadcast at IVS, and the webhook stops OBS each time it reconnects (decision 028). The key
   isn't rotated, so "Stop OBS too" stays in the copy.
5. **Ringward hint in step 5.** Show it only when the original game is the selected game (as the
   desktop wireframe does)?
6. **Wireframe numbers.** The desktop wireframe (X3) says "720p, 30 fps, 2,500 kbps"; this doc
   matches, and decision 028 confirms them (Dec 9, 2026): the wireframe's placeholder note can go.
