/**
 * Ringward greybox: wires the rules (game.ts) to a full-window canvas, the mouse and keyboard.
 *
 * URL options:
 * - ?duo          two shields: P1 on mouse or A/D, P2 on the arrow keys
 * - ?viewers=20   simulated viewers launch shards, standing in for the GameTime app until the
 *                 Realtime connection exists (docs/game/hosting-and-interaction.md)
 * - ?autopilot    the shields play themselves, for demos and the OBS test
 * - ?guides       9:16 crop guides (also the G key)
 * - ?fps          frame-rate meter (also the F key), to check the 60 fps target at 1080p
 * - ?sound        start the sound at load where autoplay is allowed (an OBS browser source);
 *                 otherwise it starts on the first click or key press
 *
 * Space, Enter or click start a round from the title or result card; R restarts at once, even
 * mid-round. M mutes, - and = change the volume (sound.ts). The best score, mute and volume last
 * for this session only (decision 002: no saves of its own).
 * H shows the host panel: GameTime sign-in and the stream channel (host/, P2-GAME-06), and the
 * online duo partner (P2-GAME-08). The partner's page is the same URL with ?join= (entry.ts).
 */
import {
  RAID_SLOTS,
  autopilotInputs,
  createGame,
  isDuo,
  launch,
  startRound,
  update,
  type Game,
  type Input,
  type Launch,
} from './game.ts';
import { setupDuoHost } from './host/duo-panel.ts';
import { isTyping, setupHost } from './host/panel.ts';
import { RaidHost } from './host/raids.ts';
import { computeLayout, render, type Layout } from './render.ts';
import { canRestart, clearRoundResult, createSession, recordRound } from './session.ts';
import { createSound } from './sound.ts';

const MAX_STEP = 1 / 30;
/** Average seconds between a simulated viewer's launch attempts. */
const SIM_VIEWER_MEAN_SECONDS = 7;
const SIM_NAMES = [
  'pixelpilot', 'nova', 'kartqueen', 'blockhead', 'combo_king', 'scroller', 'squadseeker',
  'lagwizard', 'tiltproof', 'orbitcat', 'mintmuncher', 'shardslinger', 'frame_perfect',
  'nightowl', 'respawnrae', 'ggnoreply', 'quickscope', 'latte_lord', 'byte_me', 'clutchcarl',
];

const canvas = document.querySelector<HTMLCanvasElement>('#game')!;
const ctx = canvas.getContext('2d')!;
const params = new URLSearchParams(location.search);

const game: Game = createGame(Math.random, { duo: params.has('duo') });
const simViewers = Math.max(0, Math.min(500, Number(params.get('viewers')) || 0));
let layout: Layout = computeLayout(window.innerWidth, window.innerHeight);
let pointerAngle: number | null = null;
let showGuides = params.has('guides');
let autopilot = params.has('autopilot');
let showFps = params.has('fps');
/** Recent frame intervals and draw times in ms, for the meter. */
const frameMs: number[] = [];
const drawMs: number[] = [];
const METER_FRAMES = 120;
/** Best score this session; nothing is saved (decision 002), so a reload starts over. */
const session = createSession();
let lastTime = performance.now();
let endedAt = 0;
const keys = new Set<string>();
const sound = createSound({ autostart: params.has('sound') });

function resize(): void {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(window.innerWidth * dpr);
  canvas.height = Math.round(window.innerHeight * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  layout = computeLayout(window.innerWidth, window.innerHeight);
}

function beginRound(): void {
  clearRoundResult(session);
  startRound(game);
}

/** Space, Enter or click; R passes `instant` to restart at once, even mid-round. */
function startOrRestart(instant = false): void {
  if (!canRestart(game.phase, performance.now() - endedAt, instant)) return;
  beginRound();
}

window.addEventListener('resize', resize);
canvas.addEventListener('pointermove', (e) => {
  pointerAngle = Math.atan2(e.clientY - layout.cy, e.clientX - layout.cx);
});
canvas.addEventListener('pointerdown', (e) => {
  sound.unlock();
  pointerAngle = Math.atan2(e.clientY - layout.cy, e.clientX - layout.cx);
  startOrRestart();
});
// Viewer raids (P2-GAME-07): launches from the stream channel go through the rules' launch().
// The callbacks only run after setup, so `host` exists by then.
const raids = new RaidHost(game, (event, payload) => host.send(event, payload), () => host.raidsEnabled());
const host = setupHost({
  onMessage: (event, payload) => {
    if (event !== 'launch') return;
    const reply = raids.onLaunch(payload);
    if (reply) host.showRaid(`Last raid: ${reply.result}${reply.place ? ` (#${reply.place} in line)` : ''}`);
  },
  onRaidsChanged: (enabled) => raids.raidsChanged(enabled),
  onConnected: () => raids.resync(host.raidsEnabled()),
});
// Online duo (P2-GAME-08): the host panel's partner section; shield 2 follows the online partner.
const duo = setupDuoHost(host, params.has('duo'), params);

window.addEventListener('keydown', (e) => {
  if (isTyping(e.target)) return; // Typing in the host panel's sign-in form.
  const k = e.key.toLowerCase();
  keys.add(k);
  sound.unlock();
  if (k === ' ' || k === 'enter') {
    e.preventDefault();
    startOrRestart();
  } else if (k === 'r' && !e.repeat) {
    startOrRestart(true);
  } else if (k === 'h' && !e.repeat) {
    host.toggle();
  } else if (k === 'g') {
    showGuides = !showGuides;
  } else if (k === 'p') {
    autopilot = !autopilot;
  } else if (k === 'f') {
    showFps = !showFps;
  } else if (k === 'm' && !e.repeat) {
    sound.toggleMute(performance.now());
  } else if (k === '-' || k === '_' || k === '[' || k === '=' || k === '+' || k === ']') {
    sound.changeVolume(k === '-' || k === '_' || k === '[' ? -1 : 1, performance.now());
  } else if (k === 'a' || k === 'd' || (!isDuo(game) && (k === 'arrowleft' || k === 'arrowright'))) {
    pointerAngle = null; // Keys take over P1 until the pointer moves again.
  }
});
window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
window.addEventListener('blur', () => keys.clear());

function axis(left: string[], right: string[]): number {
  return (right.some((k) => keys.has(k)) ? 1 : 0) - (left.some((k) => keys.has(k)) ? 1 : 0);
}

function playerInputs(): Input[] {
  if (!isDuo(game)) {
    return [{ targetAngle: pointerAngle, turn: axis(['a', 'arrowleft'], ['d', 'arrowright']) }];
  }
  return [
    { targetAngle: pointerAngle, turn: axis(['a'], ['d']) },
    { targetAngle: null, turn: axis(['arrowleft'], ['arrowright']) },
  ];
}

/** Stand-in for viewers in the GameTime app: each tries to launch now and then. */
function simulateViewers(dt: number): void {
  for (let i = 0; i < simViewers; i++) {
    if (Math.random() < dt / SIM_VIEWER_MEAN_SECONDS) {
      const by = SIM_NAMES[i % SIM_NAMES.length] + (i >= SIM_NAMES.length ? `_${i}` : '');
      launch(game, { slot: Math.floor(Math.random() * RAID_SLOTS), by });
    }
  }
}

function pushSample(samples: number[], ms: number): void {
  samples.push(ms);
  if (samples.length > METER_FRAMES) samples.shift();
}

/**
 * Top-left, outside the 9:16 column on a 16:9 screen: average fps, the slowest recent frame and
 * the time spent updating and drawing. Under 16.7 ms a frame holds 60 fps.
 */
function drawFpsMeter(): void {
  if (frameMs.length === 0) return;
  const avg = frameMs.reduce((a, b) => a + b, 0) / frameMs.length;
  const worst = Math.max(...frameMs);
  const draw = drawMs.reduce((a, b) => a + b, 0) / Math.max(1, drawMs.length);
  const lines = [
    `${(1000 / avg).toFixed(0)} fps`,
    `worst ${worst.toFixed(1)} ms`,
    `draw ${draw.toFixed(1)} ms`,
    `${canvas.width}×${canvas.height}`,
  ];
  ctx.save();
  ctx.font = '600 13px ui-monospace, Consolas, monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = 'rgba(0,0,0,0.6)';
  ctx.fillRect(8, 8, 128, lines.length * 17 + 8);
  ctx.fillStyle = avg > 17.5 ? '#FF7A6B' : '#B8F2C8';
  lines.forEach((line, i) => ctx.fillText(line, 14, 13 + i * 17));
  ctx.restore();
}

function frame(now: number): void {
  pushSample(frameMs, now - lastTime);
  const dt = Math.min(MAX_STEP, (now - lastTime) / 1000);
  lastTime = now;
  const workStart = performance.now();

  if (autopilot && game.phase !== 'playing' && now - endedAt > 2500) beginRound();
  if (game.phase === 'playing') simulateViewers(dt);

  const wasPlaying = game.phase === 'playing';
  duo.beforeUpdate(game);
  const inputs = autopilot ? autopilotInputs(game) : playerInputs();
  const p2 = duo.p2Input(now);
  if (p2 && inputs.length > 1) inputs[1] = p2;
  update(game, inputs, dt);
  raids.afterUpdate();
  if (wasPlaying && game.phase !== 'playing') {
    endedAt = now;
    recordRound(session, game, !autopilot);
  }
  duo.afterFrame(game, now, session.best, session.newBest);
  sound.update(game, now);

  render(ctx, layout, game, {
    showGuides,
    best: session.best,
    newBest: session.newBest,
    autopilot,
    soundNote: sound.note(now),
    now: now / 1000,
  });
  pushSample(drawMs, performance.now() - workStart);
  if (showFps) drawFpsMeter();
  requestAnimationFrame(frame);
}

resize();
if (import.meta.env.DEV) {
  // Debug hooks: inspect state, or launch as a viewer from the console.
  Object.assign(window, {
    ringward: game,
    ringwardLaunch: (request: Launch) => launch(game, request),
  });
}
requestAnimationFrame(frame);
