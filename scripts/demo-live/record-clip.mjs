// Records a game's <canvas> in headless Chrome and saves an MP4 for the demo's replay loops
// (H.264 720x1280, 30 fps, 2 s keyframes, silent AAC: the OBS caps in docs/obs-setup.md).
//   node scripts/demo-live/record-clip.mjs <url> <name> [seconds=150] [width=720] [height=1280]
// writes scripts/demo-live/clips/<name>.mp4. Needs Google Chrome and ffmpeg.
import { spawn, spawnSync } from 'node:child_process';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Buffer } from 'node:buffer';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [url, name, secs = '150', w = '720', h = '1280'] = process.argv.slice(2);
if (!url || !name) { console.error('usage: record-clip.mjs <url> <name> [seconds] [width] [height]'); process.exit(1); }
const clips = join(fileURLToPath(new URL('.', import.meta.url)), 'clips');
const webm = join(tmpdir(), `${name}-${Date.now()}.webm`);
const out = join(clips, `${name}.mp4`);
const CHROME = process.env.CHROME ?? (process.platform === 'win32'
  ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
  : '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
const port = 9300 + Math.floor(Math.random() * 600);
const profile = mkdtempSync(join(tmpdir(), 'rec-'));
const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
  `--window-size=${w},${h}`, '--force-device-scale-factor=1', '--autoplay-policy=no-user-gesture-required',
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--mute-audio', 'about:blank',
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Headless Chrome occasionally never answers; give up rather than hang, and run it again.
setTimeout(() => { console.error('timed out; run it again'); chrome.kill(); process.exit(1); }, (+secs + 90) * 1000).unref();
let targets;
for (let i = 0; i < 50; i++) {
  try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); break; } catch { await sleep(200); }
}
const page = targets.find((t) => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0; const pending = new Map();
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
});
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });

await send('Emulation.setDeviceMetricsOverride', { width: +w, height: +h, deviceScaleFactor: 1, mobile: false });
await send('Page.enable');
await send('Page.navigate', { url });
await sleep(6000);

const start = `(() => {
  const c = [...document.querySelectorAll('canvas')].sort((a,b)=>b.width*b.height-a.width*a.height)[0];
  if (!c) return 'NO_CANVAS';
  const rec = new MediaRecorder(c.captureStream(30), { mimeType: 'video/webm;codecs=vp9', videoBitsPerSecond: 4e6 });
  window.__parts = []; rec.ondataavailable = (e) => window.__parts.push(e.data);
  rec.start(1000); window.__rec = rec;
  return c.width + 'x' + c.height;
})()`;
const started = (await send('Runtime.evaluate', { expression: start, returnByValue: true })).result?.result?.value;
if (!started || started === 'NO_CANVAS') { console.error('no canvas on the page'); chrome.kill(); process.exit(1); }
console.log(`recording ${started} for ${secs} s…`);
// Long awaited evaluations stall over DevTools; wait here and ask for the clip with short calls.
for (let t = 0; t < +secs; t += 10) {
  await sleep(Math.min(10, +secs - t) * 1000);
  const n = (await send('Runtime.evaluate', { expression: 'window.__parts.length', returnByValue: true })).result?.result?.value;
  process.stdout.write(`  ${Math.min(t + 10, +secs)} s, ${n} chunks\r`);
}
const stop = `(async () => {
  await new Promise((r) => { window.__rec.onstop = r; window.__rec.stop(); });
  window.__clip = new Uint8Array(await new Blob(window.__parts).arrayBuffer());
  return window.__clip.length;
})()`;
const total = (await send('Runtime.evaluate', { expression: stop, awaitPromise: true, returnByValue: true })).result?.result?.value;
const size = started;
console.log(`\nclip is ${Math.round(total / 1e6)} MB`);
// Pull the clip back in 1 MB pieces: one huge string over DevTools stalls.
const pieces = [];
for (let at = 0; at < +total; at += 1 << 20) {
  const r = await send('Runtime.evaluate', { returnByValue: true, expression: `(() => {
    const b = window.__clip.subarray(${at}, ${at + (1 << 20)}); let s = '';
    for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
    return btoa(s); })()` });
  pieces.push(Buffer.from(r.result.result.value, 'base64'));
}
writeFileSync(webm, Buffer.concat(pieces));
ws.close(); chrome.kill();
console.log(`recorded ${secs} s at ${size}; converting…`);
const ff = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', webm,
  '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-shortest',
  '-vf', `scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2,fps=30`,
  '-c:v', 'libx264', '-profile:v', 'main', '-preset', 'veryfast', '-b:v', '2500k', '-maxrate', '2500k',
  '-bufsize', '5000k', '-g', '60', '-keyint_min', '60', '-sc_threshold', '0', '-bf', '0', '-pix_fmt', 'yuv420p',
  '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', out], { stdio: 'inherit' });
rmSync(webm, { force: true });
if (ff.status !== 0) process.exit(1);
console.log('saved', out);
