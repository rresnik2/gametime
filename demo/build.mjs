// Builds demo/moonshot-demo.mp4: GameTime's narrated demo video with burned-in captions.
//
//   npm --prefix demo install      (once: playwright-core, which drives your installed Google Chrome)
//   node demo/build.mjs [--keep] [--reuse-web]
//
// Everything said and shown comes from demo/script.json: one scene per entry, each with its
// narration (spoken by macOS `say`), its caption (burned into the frame; the narration unless the
// scene sets `caption`) and what plays in it. A scene lasts as long as its narration plus
// `padSeconds`, so the captions and the voice always line up.
//
// The app scenes are real: the web build of this checkout runs against the LOCAL Supabase stack
// (never production), with the two replay clips from scripts/demo-live/clips/ added as live
// streams, and headless Chrome records a phone-sized window while it taps through the app.
//
// Needs: macOS (say), ffmpeg and ffprobe, Google Chrome, Docker with the local stack running
// (npx supabase start), and the replay clips (see scripts/demo-live/README.md, "record-clip.mjs").
// --keep leaves the work folder (narration, captures, frames) in $TMPDIR/gametime-demo;
// --reuse-web skips the web export when that folder already has one.
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync, createReadStream } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { dirname, extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const DEMO = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(DEMO, '..');
const WORK = process.env.DEMO_WORK_DIR ?? join(tmpdir(), 'gametime-demo');
const OUT = join(DEMO, 'moonshot-demo.mp4');
const CLIPS = join(ROOT, 'scripts/demo-live/clips');
const args = new Set(process.argv.slice(2));
const script = JSON.parse(readFileSync(join(DEMO, 'script.json'), 'utf8'));

const W = 1920;
const H = 1080;
const FPS = 30;
const PORT = 8097;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const HLS_PREFIX = `${ORIGIN}/hls/`;
// The phone window the app is recorded in (an iPhone-sized viewport). Playwright records at this
// CSS size, which lands almost 1:1 in the 1080p frame.
const PHONE = { width: 390, height: 844 };

const log = (...a) => console.log(`[${new Date().toLocaleTimeString()}]`, ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function run(cmd, argv, opts = {}) {
  const r = spawnSync(cmd, argv, { encoding: 'utf8', maxBuffer: 64 << 20, ...opts });
  if (r.status !== 0) throw new Error(`${cmd} ${argv.slice(0, 6).join(' ')}… failed:\n${r.stderr || r.stdout}`);
  return r.stdout;
}
const ffmpeg = (argv) => run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...argv]);
const duration = (file) =>
  Number(run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', file]).trim());

// ---------------------------------------------------------------------------------------------
// 1. Preflight
// ---------------------------------------------------------------------------------------------
function preflight() {
  for (const bin of ['ffmpeg', 'ffprobe', 'say']) {
    if (spawnSync('which', [bin]).status !== 0) throw new Error(`${bin} isn't installed`);
  }
  // `say` quietly falls back to the default voice when the named one isn't installed
  // Lines read "Ava (Premium)   en_US   # Hello…"; `say -v Samantha` also matches "Samantha (English (US))"
  const voices = run('say', ['-v', '?']).split('\n').map((line) => /^(.+?)\s+[a-z]{2,3}_[A-Za-z0-9]+\s+#/.exec(line)?.[1]);
  if (!voices.some((v) => v === script.voice || v?.startsWith(`${script.voice} (`))) {
    throw new Error(`the voice "${script.voice}" isn't installed: System Settings → Accessibility → Spoken Content → ` +
      'System voice → Manage Voices, then download it');
  }
  for (const clip of ['ringward.mp4', 'biosphere.mp4']) {
    if (!existsSync(join(CLIPS, clip))) {
      throw new Error(`missing ${join(CLIPS, clip)}: record it as in scripts/demo-live/README.md`);
    }
  }
  // The demo writes streams rows and the web build talks to whatever Supabase the env files name:
  // both must be the local stack. Expo loads .env.local over .env, so check both.
  const urls = ['.env', '.env.local']
    .filter((name) => existsSync(join(ROOT, name)))
    .map((name) => [name, /^EXPO_PUBLIC_SUPABASE_URL=(.*)$/m.exec(readFileSync(join(ROOT, name), 'utf8'))?.[1]?.trim()])
    .filter(([, url]) => url);
  if (!urls.length || urls.some(([, url]) => !/^http:\/\/(127\.0\.0\.1|localhost):54321\/?$/.test(url))) {
    throw new Error('EXPO_PUBLIC_SUPABASE_URL (.env, .env.local) must be the local stack, http://127.0.0.1:54321');
  }
}

// ---------------------------------------------------------------------------------------------
// 2. Narration: one AIFF per scene from `say`; its length sets the scene's length
// ---------------------------------------------------------------------------------------------
function narrate() {
  mkdirSync(join(WORK, 'voice'), { recursive: true });
  for (const s of script.scenes) {
    s.voice = join(WORK, 'voice', `${s.id}.aiff`);
    run('say', ['-v', script.voice, '-r', String(script.rate), '-o', s.voice, s.narration]);
    s.spoken = duration(s.voice);
    s.duration = Math.round((script.leadSeconds + s.spoken + script.padSeconds) * FPS) / FPS;
    s.caption ??= s.narration;
  }
  const total = script.scenes.reduce((t, s) => t + s.duration, 0);
  log(`narration: ${script.scenes.length} scenes, ${total.toFixed(1)} s`);
  if (total <= 60 || total >= 120) throw new Error(`the scenes add up to ${total.toFixed(1)} s; it must be 60–120 s`);
}

// ---------------------------------------------------------------------------------------------
// 3. The web build and a server for it, with the replay clips as HLS on the same origin
// ---------------------------------------------------------------------------------------------
function prepareMedia() {
  const web = join(WORK, 'web');
  if (!(args.has('--reuse-web') && existsSync(join(web, 'index.html')))) {
    log('exporting the web build (local Supabase from .env)…');
    rmSync(web, { recursive: true, force: true });
    run('npx', ['expo', 'export', '--platform', 'web', '--output-dir', web], { cwd: ROOT });
  }
  for (const name of ['ringward', 'biosphere']) {
    const dir = join(WORK, 'hls', name);
    mkdirSync(dir, { recursive: true });
    ffmpeg(['-i', join(CLIPS, `${name}.mp4`), '-c', 'copy', '-f', 'hls', '-hls_time', '4', '-hls_playlist_type', 'vod',
      '-hls_segment_filename', join(dir, 'seg%03d.ts'), join(dir, 'index.m3u8')]);
  }
}

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.ttf': 'font/ttf',
  '.woff2': 'font/woff2', '.m3u8': 'application/vnd.apple.mpegurl', '.ts': 'video/mp2t',
};

/** Serves the static export like Vercel's cleanUrls (/go-live → go-live.html) and /hls/ from the work folder. */
function serve() {
  const web = join(WORK, 'web');
  const server = createServer((req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, ORIGIN).pathname)).replace(/^(\.\.[/\\])+/, '');
    const candidates = path.startsWith('/hls/')
      ? [join(WORK, path)]
      : [join(web, path), join(web, `${path}.html`), join(web, path, 'index.html'),
          ...(path.startsWith('/u/') ? [join(web, 'u', '[username].html')] : []), join(web, 'index.html')];
    const file = candidates.find((f) => f.startsWith(WORK) && existsSync(f) && statSync(f).isFile());
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' });
    createReadStream(file).pipe(res);
  });
  return new Promise((r) => server.listen(PORT, '127.0.0.1', () => r(server)));
}

// ---------------------------------------------------------------------------------------------
// 4. Local database: two house accounts streaming the replays (local stack only)
// ---------------------------------------------------------------------------------------------
const lit = (v) => {
  if (String(v).includes('$q$')) throw new Error(`can't quote ${v}`);
  return `$q$${v}$q$`;
};
function sql(statement) {
  // No --remote: Supabase CLI 3 targets the local stack by default.
  const text = run('npx', ['supabase', 'db', 'query', '--output-format', 'json', '--yes', statement], { cwd: ROOT }).trim();
  // Writes print a command tag ("UPDATE 0", "INSERT 0 1") instead of JSON
  if (!text.startsWith('{')) return [];
  const out = JSON.parse(text);
  if (out.error) throw new Error(out.error.message);
  return out.rows ?? [];
}

const REPLAYS = [
  { username: 'ringward_replay', game: 'ringward', hls: 'ringward', orientation: 'portrait', minutesAgo: 23,
    title: 'Ringward on autopilot: chasing a perfect round (replay)' },
  { username: 'biosphere_replay', game: 'the-biosphere-realm', hls: 'biosphere', orientation: 'landscape', minutesAgo: 41,
    title: 'The Biosphere Realm: six kingdoms at war (replay)' },
];

function endDemoStreams() {
  sql(`update public.streams set status = 'ended', ended_at = now()
       where status in ('pending', 'live') and playback_url like ${lit(`${HLS_PREFIX}%`)}`);
}

function startDemoStreams() {
  endDemoStreams();
  // Both replays score the same in get_feed (favorite game, no viewers), which then orders by id,
  // highest first: give Ringward the higher id so the feed opens on it and a swipe reaches Biosphere.
  const ids = [randomUUID(), randomUUID()].sort().reverse();
  for (const [i, r] of REPLAYS.entries()) {
    sql(`insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
           raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
           confirmation_token, recovery_token, email_change, email_change_token_new)
         select '00000000-0000-0000-0000-000000000000', gen_random_uuid(), 'authenticated', 'authenticated',
           ${lit(`${r.username.replace('_', '-')}@gametime.invalid`)}, '', now(),
           '{"provider": "email", "providers": ["email"]}',
           jsonb_build_object('username', ${lit(r.username)}, 'birth_date', '2000-01-01'), now(), now(), '', '', '', ''
         where not exists (select 1 from public.profiles where username = ${lit(r.username)})`);
    sql(`insert into public.streams (id, user_id, title, game_id, status, playback_url, orientation, started_at)
         select ${lit(ids[i])}::uuid, p.id, ${lit(r.title)}, g.id, 'live', ${lit(`${HLS_PREFIX}${r.hls}/index.m3u8`)}, ${lit(r.orientation)},
           now() - interval '${r.minutesAgo} minutes'
         from public.profiles p, public.games g where p.username = ${lit(r.username)} and g.slug = ${lit(r.game)}`);
  }
  log('local streams: ringward_replay and biosphere_replay are live');
}

// ---------------------------------------------------------------------------------------------
// 5. Capture: headless Chrome records the app in a phone window; each scene marks when it starts
// ---------------------------------------------------------------------------------------------
const scene = (id) => script.scenes.find((s) => s.id === id);

/** A seed account's sign-in, read from supabase/seed.sql (local test data only). */
function seedLogin(username) {
  const seed = readFileSync(join(ROOT, 'supabase/seed.sql'), 'utf8');
  const email = new RegExp(`'([^']+)',\\s*'${username}'`).exec(seed)?.[1];
  const password = /crypt\('([^']+)'/.exec(seed)?.[1];
  if (!email || !password) throw new Error(`no seed login for ${username}`);
  return { email, password };
}

const TAKES = {
  // Signed out: onboarding, the feed, a swipe
  async viewer(page, mark) {
    await page.goto(`${ORIGIN}/`);
    await page.getByText('What do you play?').waitFor();
    await page.getByRole('checkbox', { name: /Ringward/ }).waitFor();
    await sleep(600);
    const onboarding = scene('onboarding').duration * 1000;
    const t = mark('onboarding');
    await sleep(1200);
    for (const name of [/^Ringward/, /^The Biosphere Realm/, /^Puzzle/]) {
      await page.getByRole('checkbox', { name }).click();
      await sleep(900);
    }
    await sleep(Math.max(0, onboarding - (Date.now() - t) - 1000));
    await page.getByRole('button', { name: 'Start watching' }).click();
    await sleep(Math.max(0, onboarding - (Date.now() - t)));

    // The first card is playing once its <video> has frames moving
    await page.waitForFunction(() => [...document.querySelectorAll('video')].some((v) => !v.paused && v.currentTime > 0.3), null, { timeout: 20000 });
    await sleep(300);
    mark('feed');
    await sleep(scene('feed').duration * 1000 * 0.3);
    const gotIt = page.getByRole('button', { name: 'Got it' });
    if (await gotIt.isVisible()) await gotIt.click();
    await sleep(scene('feed').duration * 1000 * 0.7);

    mark('swipe');
    await sleep(1200);
    await page.mouse.move(PHONE.width / 2, PHONE.height / 2);
    // One wheel step of a card's height (the screen less the tab bar). Smaller steps each snap
    // back to the first card, because the list's scroll snap is mandatory.
    const card = await page.evaluate(() =>
      [...document.querySelectorAll('div')].find((e) => getComputedStyle(e).scrollSnapType.includes('y'))?.clientHeight);
    if (!card) throw new Error("couldn't find the feed's scroll container");
    await page.mouse.wheel(0, card);
    await sleep(scene('swipe').duration * 1000);
  },

  // Signed in as a seed streamer (local only): the Go Live setup
  async streamer(page, mark) {
    const { email, password } = seedLogin('scroller');
    await page.goto(`${ORIGIN}/auth/log-in`);
    await page.getByRole('textbox', { name: 'Email', exact: true }).fill(email);
    await page.getByRole('textbox', { name: 'Password', exact: true }).fill(password);
    await page.getByRole('button', { name: 'Log in' }).click();
    await page.waitForURL((u) => !u.pathname.startsWith('/auth'), { timeout: 15000 });
    await page.goto(`${ORIGIN}/go-live`);
    const titleField = page.getByRole('textbox', { name: 'Stream title' });
    await titleField.waitFor({ timeout: 15000 });
    await sleep(800);
    const t = mark('golive');
    await sleep(1000);
    await titleField.click();
    await titleField.pressSequentially('Ringward: chasing a perfect round', { delay: 45 });
    await sleep(600);
    await page.getByRole('radio', { name: 'Ringward' }).click();
    await sleep(900);
    await page.getByRole('radio', { name: /^Portrait/ }).click();
    await sleep(Math.max(0, scene('golive').duration * 1000 - (Date.now() - t)));
  },
};

async function capture(browser) {
  const marks = {};
  const takes = [...new Set(script.scenes.filter((s) => s.media?.type === 'capture').map((s) => s.media.take))];
  for (const take of takes) {
    const dir = join(WORK, 'capture', take);
    rmSync(dir, { recursive: true, force: true });
    const context = await browser.newContext({
      viewport: PHONE,
      deviceScaleFactor: 2,
      recordVideo: { dir, size: PHONE },
    });
    const t0 = Date.now();
    const page = await context.newPage();
    const mark = (id) => {
      const now = Date.now();
      marks[id] = { take, at: (now - t0) / 1000 };
      log(`  ${take}: "${id}" at ${marks[id].at.toFixed(1)} s`);
      return now;
    };
    log(`capturing the ${take} take…`);
    await TAKES[take](page, mark);
    const video = page.video();
    await context.close();
    for (const m of Object.values(marks)) if (m.take === take) m.file = await video.path();
  }
  return marks;
}

// ---------------------------------------------------------------------------------------------
// 6. Frames: one 1920x1080 PNG per scene with its text and caption; the media goes in the hole
// ---------------------------------------------------------------------------------------------
const font = (weight) =>
  readFileSync(join(ROOT, `node_modules/@expo-google-fonts/space-grotesk/${weight}/SpaceGrotesk_${weight}.ttf`)).toString('base64');
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** Where a scene's media goes, from its layout and the media's aspect ratio. */
function mediaRect(s) {
  if (s.layout === 'portrait') {
    const h = 836;
    const aspect = s.media.type === 'capture' ? PHONE.width / PHONE.height : 9 / 16;
    const w = Math.round((h * aspect) / 2) * 2;
    return { x: Math.round((760 - w) / 2 / 2) * 2 + 40, y: 56, w, h };
  }
  if (s.layout === 'wide') {
    const [cw, ch] = (s.media.crop ?? '1280:720').split(':').map(Number);
    const h = 744;
    const w = Math.round((h * cw) / ch / 2) * 2;
    return { x: Math.round((W - w) / 2 / 2) * 2, y: 140, w, h };
  }
  return null;
}

function frameHtml(s, index) {
  const rect = mediaRect(s);
  const mark = readFileSync(join(ROOT, 'assets/brand/mark.svg'), 'utf8').replace(/<\?xml[^>]*>/, '');
  const bullets = (s.bullets ?? []).map((b) => `<li>${esc(b)}</li>`).join('');
  const diagram = s.diagram
    ? `<div class="diagram">${s.diagram.map(([name, sub], i) => `${i ? '<div class="arrow">→</div>' : ''}<div class="node"><b>${esc(name)}</b><span>${esc(sub)}</span></div>`).join('')}</div>`
    : '';
  const body = {
    slide: `<div class="slide">
      ${s.id === 'intro' ? `<div class="logo">${mark}</div>` : ''}
      <div class="kicker">${esc(s.kicker)}</div>
      <h1 class="${s.id === 'intro' ? 'hero' : ''}">${esc(s.title)}</h1>
      ${s.subtitle ? `<p class="subtitle">${esc(s.subtitle)}</p>` : ''}
      ${bullets ? `<ul>${bullets}</ul>` : ''}${diagram}
      ${s.footnote ? `<p class="footnote">${esc(s.footnote)}</p>` : ''}
    </div>`,
    portrait: `<div class="panel" style="left:${rect?.x + rect?.w + 110}px">
      <div class="kicker">${esc(s.kicker)}</div><h1>${esc(s.title)}</h1><ul>${bullets}</ul></div>`,
    wide: `<div class="topline"><span class="kicker">${esc(s.kicker)}</span><h1>${esc(s.title)}</h1></div>`,
  }[s.layout];
  const hole = rect
    ? `<div class="device ${s.media.type}" style="left:${rect.x - 10}px;top:${rect.y - 10}px;width:${rect.w + 20}px;height:${rect.h + 20}px"></div>`
    : '';
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    @font-face { font-family: Grotesk; font-weight: 700; src: url(data:font/ttf;base64,${font('700Bold')}); }
    @font-face { font-family: Grotesk; font-weight: 500; src: url(data:font/ttf;base64,${font('500Medium')}); }
    * { box-sizing: border-box; }
    body { margin: 0; width: ${W}px; height: ${H}px; overflow: hidden; position: relative; color: #fff;
      font-family: -apple-system, "Helvetica Neue", Helvetica, Arial, sans-serif;
      background: radial-gradient(1200px 700px at 78% 18%, #241a4d 0%, rgba(36,26,77,0) 70%),
                  radial-gradient(900px 600px at 8% 100%, #3a1424 0%, rgba(58,20,36,0) 70%), #0B0B12; }
    .kicker { font: 500 26px Grotesk; letter-spacing: .14em; text-transform: uppercase; color: #9d85ff; }
    h1 { font: 700 76px/1.04 Grotesk; margin: 14px 0 30px; letter-spacing: -.01em; }
    h1.hero { font-size: 150px; margin-bottom: 10px; }
    ul { margin: 0; padding: 0; list-style: none; }
    li { font-size: 34px; line-height: 1.35; color: #cfcfe0; margin: 0 0 22px; padding-left: 40px; position: relative; }
    li::before { content: ""; position: absolute; left: 4px; top: 15px; width: 14px; height: 14px; border-radius: 50%; background: #FF3B5C; }
    .panel { position: absolute; top: 150px; right: 110px; }
    .slide { position: absolute; left: 150px; right: 150px; top: 470px; transform: translateY(-50%); }
    .logo svg { width: 120px; height: 120px; display: block; margin-bottom: 26px; }
    .subtitle { font: 500 46px Grotesk; color: #cfcfe0; margin: 0 0 44px; }
    .topline { position: absolute; left: 0; right: 0; top: 34px; text-align: center; }
    .topline h1 { display: inline; font-size: 56px; margin-left: 22px; }
    .device { position: absolute; border-radius: 30px; background: #000; border: 2px solid #34344a;
      box-shadow: 0 30px 90px rgba(0,0,0,.65), 0 0 0 10px rgba(255,255,255,.03); }
    .device.clip { border-radius: 18px; }
    .diagram { display: flex; align-items: stretch; gap: 0; margin-top: 30px; }
    .node { flex: 1; background: #16161F; border: 2px solid #2e2e42; border-radius: 18px; padding: 24px 20px; text-align: center; }
    .node b { display: block; font: 700 34px Grotesk; margin-bottom: 10px; }
    .node span { font-size: 24px; color: #a1a1b5; line-height: 1.3; }
    .arrow { align-self: center; font-size: 46px; color: #FF3B5C; padding: 0 12px; }
    .footnote { margin-top: 40px; font-size: 26px; color: #a1a1b5; }
    .caption { position: absolute; left: 50%; bottom: 34px; transform: translateX(-50%); width: max-content; max-width: 1700px;
      background: rgba(0,0,0,.82); border-radius: 14px; padding: 14px 30px; text-align: center;
      font-size: 38px; line-height: 1.3; font-weight: 600; text-wrap: balance; }
    .step { position: absolute; right: 40px; top: 30px; font: 500 22px Grotesk; color: #6f6f88; }
  </style></head><body>
    ${hole}${body}
    <div class="step">GameTime · ${index + 1}/${script.scenes.length}</div>
    <div class="caption" id="caption">${esc(s.caption)}</div>
  </body></html>`;
}

async function renderFrames(browser) {
  mkdirSync(join(WORK, 'frames'), { recursive: true });
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  for (const [i, s] of script.scenes.entries()) {
    await page.setContent(frameHtml(s, i));
    await page.evaluate(() => document.fonts.ready);
    // The caption must clear the media and the slide text: shrink it until it does
    const rect = mediaRect(s);
    const fit = await page.evaluate((limit) => {
      const cap = document.getElementById('caption');
      const content = document.querySelector('.slide, .panel');
      let size = 38;
      const clear = () => {
        const top = cap.getBoundingClientRect().top;
        return top >= limit && (!content || top >= content.getBoundingClientRect().bottom + 8);
      };
      while (!clear() && size > 26) cap.style.fontSize = `${(size -= 2)}px`;
      return { size, clear: clear(), lines: Math.round(cap.getBoundingClientRect().height / (size * 1.3)) };
    }, rect ? rect.y + rect.h + 22 : 0);
    if (!fit.clear) throw new Error(`scene "${s.id}": the caption overlaps the content; shorten it`);
    s.frame = join(WORK, 'frames', `${String(i).padStart(2, '0')}-${s.id}.png`);
    await page.screenshot({ path: s.frame });
  }
  await page.close();
}

// ---------------------------------------------------------------------------------------------
// 7. Segments: frame + media + narration per scene, then one MP4
// ---------------------------------------------------------------------------------------------
function renderSegments(marks) {
  mkdirSync(join(WORK, 'segments'), { recursive: true });
  const list = [];
  for (const [i, s] of script.scenes.entries()) {
    const out = join(WORK, 'segments', `${String(i).padStart(2, '0')}-${s.id}.mp4`);
    const d = s.duration.toFixed(3);
    const lead = Math.round(script.leadSeconds * 1000);
    const inputs = ['-loop', '1', '-framerate', String(FPS), '-t', d, '-i', s.frame];
    let filter = `[0:v]format=rgb24[bg];`;
    let video = '[bg]';
    if (s.media) {
      const rect = mediaRect(s);
      let source;
      let start;
      if (s.media.type === 'capture') {
        const m = marks[s.media.mark];
        source = m.file;
        start = m.at + 0.15;
      } else {
        source = join(CLIPS, s.media.file);
        start = s.media.start;
      }
      inputs.push('-i', source);
      const crop = s.media.crop ? `crop=${s.media.crop},` : '';
      filter += `[1:v]trim=start=${start.toFixed(3)}:duration=${d},setpts=PTS-STARTPTS,fps=${FPS},${crop}` +
        `scale=${rect.w}:${rect.h}:force_original_aspect_ratio=decrease:flags=lanczos,` +
        `pad=${rect.w}:${rect.h}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1[m];` +
        `[bg][m]overlay=${rect.x}:${rect.y}:eof_action=repeat[ov];`;
      video = '[ov]';
    }
    inputs.push('-i', s.voice);
    const audioIndex = s.media ? 2 : 1;
    filter += `${video}format=yuv420p[v];[${audioIndex}:a]aresample=48000,adelay=${lead}|${lead},apad[a]`;
    ffmpeg([...inputs, '-filter_complex', filter, '-map', '[v]', '-map', '[a]', '-t', d, '-r', String(FPS),
      '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p', '-g', String(FPS * 2),
      '-c:a', 'aac', '-b:a', '128k', '-ar', '48000', '-ac', '1', out]);
    list.push(`file '${out.replace(/'/g, "'\\''")}'`);
    log(`  segment ${i + 1}/${script.scenes.length}: ${s.id} (${d} s)`);
  }
  const listFile = join(WORK, 'segments', 'list.txt');
  writeFileSync(listFile, `${list.join('\n')}\n`);
  ffmpeg(['-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', '-movflags', '+faststart', OUT]);
}

// ---------------------------------------------------------------------------------------------
// 8. Checks: 60–120 s, under 100 MB, H.264 yuv420p video and AAC audio
// ---------------------------------------------------------------------------------------------
function verify() {
  const seconds = duration(OUT);
  const bytes = statSync(OUT).size;
  const streams = run('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name,pix_fmt,width,height', '-of', 'compact=p=0:nk=1', OUT]).trim();
  log(`wrote ${OUT}\n  ${seconds.toFixed(2)} s, ${(bytes / 1e6).toFixed(1)} MB\n  ${streams.replace(/\n/g, '\n  ')}`);
  const problems = [];
  if (!(seconds > 60 && seconds < 120)) problems.push(`duration ${seconds} s is outside 60–120 s`);
  if (bytes >= 100e6) problems.push(`${bytes} bytes is over GitHub's 100 MB limit`);
  if (!/h264\|.*yuv420p/.test(streams)) problems.push('video is not H.264 yuv420p');
  if (!/aac/.test(streams)) problems.push('no AAC audio');
  if (problems.length) throw new Error(problems.join('; '));
}

// ---------------------------------------------------------------------------------------------
preflight();
mkdirSync(WORK, { recursive: true });
narrate();
prepareMedia();
const server = await serve();
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'] });
try {
  startDemoStreams();
  const marks = await capture(browser);
  await renderFrames(browser);
  log('rendering segments…');
  renderSegments(marks);
  verify();
} finally {
  await browser.close();
  server.close();
  try {
    endDemoStreams();
  } catch (e) {
    console.error(`couldn't end the local demo streams: ${e.message}`);
  }
  if (!args.has('--keep')) rmSync(WORK, { recursive: true, force: true });
}
