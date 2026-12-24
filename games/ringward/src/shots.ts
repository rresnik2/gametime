/**
 * Dev-only scene page (`shots.html`, not part of the build): draws one fixed game state so
 * screenshots are repeatable, for PRs, the readability pass and the docs.
 *
 *   /shots.html?scene=play            title | play | raid | hurt | frenzy | won | lost | viewers | cover
 *   &duo                              two fish
 *   &t=1.5                            seconds since the round ended (won, lost, viewers)
 *   &stream=1080x1920                 draw at a stream's size and scale it to the window's
 *                                     width, as the app's feed shows a stream (readability pass)
 *   ?scene=perf                       frame stats for 6 s of autopilot, in the page title
 *
 * Capture one with a headless browser at the size you want, e.g. Chrome:
 *   chrome --headless=new --window-size=1920,1080 --virtual-time-budget=1500 \
 *     --screenshot=out.png "http://localhost:5173/shots.html?scene=play"
 */
import {
  CORE_R,
  PERFECT_HALF_ARC,
  SHARD_R,
  SHIELD_HALF_ARC,
  SHIELD_R,
  createGame,
  startRound,
  type Game,
  type Shard,
} from './game.ts';
import { SHIELD_COLORS, VINTAGE, drawBackdrop, drawBarrel, drawCannonball, drawFish, drawShield } from './art.ts';
import { computeLayout, render } from './render.ts';

const params = new URLSearchParams(location.search);
const scene = params.get('scene') ?? 'play';
const duo = params.has('duo');
const sinceEnd = Number(params.get('t') ?? 1.5);

const canvas = document.querySelector<HTMLCanvasElement>('#game')!;
const ctx = canvas.getContext('2d')!;

function shard(angle: number, dist: number, state: Shard['state'], by: string | null = null, warning = 0): Shard {
  return { angle, dist, speed: 0.6, state, warning, by };
}

function build(): Game {
  const game = createGame(() => 0.5, { duo });
  if (scene === 'title') return game;
  startRound(game);
  game.shields = duo ? [-2.2, 0.9] : [-0.9];
  const viewers = scene === 'frenzy' || scene === 'raid' || scene === 'viewers';
  game.elapsed = scene === 'frenzy' ? 108 : 64;
  game.score = scene === 'frenzy' ? 2865 : 1240;
  game.combo = scene === 'frenzy' ? 26 : 13;
  game.blocks = 61;
  game.perfects = 17;
  const bonks = scene === 'play' ? 1 : 2;
  game.cracks = bonks;
  game.hurt = duo ? [bonks, Math.max(0, bonks - 1)] : [bonks];
  game.shards = [
    shard(-0.95, 0.52, 'flying', viewers ? 'kartqueen' : null),
    shard(2.4, 0.8, 'flying', viewers ? 'pixelpilot' : null),
    shard(1.1, 0.97, 'warning', viewers ? 'nova' : null, 0.2),
    shard(-0.7, 0.62, 'deflected'),
  ];
  game.events = [
    { kind: 'perfect', angle: -0.75, points: 75, age: 0.25, by: null },
    ...(scene === 'hurt' || scene === 'frenzy'
      ? [{ kind: 'crack' as const, angle: 2.9, points: 0, age: 0.08, by: viewers ? 'blockhead' : null }]
      : []),
  ];
  if (viewers) {
    game.raiders = new Map([
      ['kartqueen', { launched: 5, cracks: 1 }],
      ['pixelpilot', { launched: 4, cracks: 0 }],
      ['nova', { launched: 3, cracks: 0 }],
    ]);
    for (let i = 0; i < 9; i++) game.raiders.set(`viewer${i}`, { launched: 1, cracks: 0 });
  }
  return game;
}

/** `&stream=WxH`: the capture size, drawn 1:1 and scaled to fit the window's width by CSS. */
const stream = params.get('stream')?.match(/^(\d+)x(\d+)$/);

function draw(): void {
  const dpr = window.devicePixelRatio || 1;
  let [w, h] = [window.innerWidth, window.innerHeight];
  if (stream) {
    [w, h] = [Number(stream[1]), Number(stream[2])];
    canvas.width = w;
    canvas.height = h;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    // Fit inside the window, like a video player (contain): full width in a portrait feed card,
    // full height on a landscape phone.
    canvas.style.width = `min(100vw, ${(100 * w) / h}vh)`;
    canvas.style.margin = '0 auto';
    canvas.style.height = 'auto';
    canvas.style.aspectRatio = `${w} / ${h}`;
  } else {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  const layout = computeLayout(w, h);
  const game = build();
  const options = { showGuides: false, best: 2410, newBest: false, autopilot: false, soundNote: null, now: 10 };
  // A frame a moment earlier first, so effects that start on a change (the multiplier pop, a
  // bubble bursting) have settled; fresh copies of the events then start their hit effects now.
  render(ctx, layout, game, { ...options, now: 9 });
  game.events = game.events.map((e) => ({ ...e }));
  render(ctx, layout, game, options);
  if (scene === 'won' || scene === 'lost' || scene === 'viewers') {
    // Ends the round the way update() does, so the renderer sees the phase change.
    game.phase = scene === 'won' ? 'won' : 'lost';
    game.shards = game.shards.filter((s) => s.state === 'deflected');
    if (scene === 'won') {
      game.elapsed = 120;
      game.score += 250;
    } else {
      game.cracks = 3;
      game.hurt = duo ? [2, 1] : [3];
      if (scene === 'viewers') game.coreBreaker = 'kartqueen';
    }
    game.events = [];
    // The renderer sees the round end on this frame, then draws the card sinceEnd later.
    render(ctx, layout, game, { ...options, newBest: scene === 'won', now: 10 });
    render(ctx, layout, game, { ...options, newBest: scene === 'won', now: 10 + sinceEnd });
  }
}


/**
 * The cover art for the app's game tiles (games.cover_art_url, served as public/cover.png):
 * the barrel, the goldfish and cannonballs, no lettering, since the app writes the game's name
 * over the tile. Square; the art stays clear of the tile's top and bottom-left corners, where the
 * app puts "Made for GameTime" and the name.
 */
function drawCover(): void {
  const size = Math.min(window.innerWidth, window.innerHeight);
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(window.innerWidth * dpr);
  canvas.height = Math.round(window.innerHeight * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const cx = window.innerWidth / 2;
  const cy = window.innerHeight / 2 + size * 0.03;
  const r = size * 0.4;
  drawBackdrop(ctx, window.innerWidth, window.innerHeight, cx, size * 0.75);
  drawBarrel(ctx, cx, cy, r);
  const at = (a: number, d: number): [number, number] => [cx + Math.cos(a) * d * r, cy + Math.sin(a) * d * r];
  // Two cannonballs coming in, one bouncing off the shield with sparks.
  const k = SHARD_R * r * 1.15;
  for (const [a, d] of [[2.5, 0.78], [0.35, 0.86]] as const) {
    const [x, y] = at(a, d);
    drawCannonball(ctx, x, y, k, false, [1, 2, 3].map((p) => at(a, d + 0.07 * p)));
  }
  const shieldA = -1.05;
  const [bx, by] = at(shieldA - 0.12, 0.66);
  drawCannonball(ctx, bx, by, k, true, [1, 2, 3].map((p) => at(shieldA - 0.12, 0.66 - 0.07 * p)));
  ctx.strokeStyle = VINTAGE.bulb;
  ctx.lineCap = 'round';
  ctx.lineWidth = r * 0.014;
  const [sx, sy] = at(shieldA - 0.05, SHIELD_R + 0.1);
  for (let i = 0; i < 7; i++) {
    const a = shieldA + (i - 3) * 0.32;
    ctx.beginPath();
    ctx.moveTo(sx + Math.cos(a) * r * 0.05, sy + Math.sin(a) * r * 0.05);
    ctx.lineTo(sx + Math.cos(a) * r * 0.11, sy + Math.sin(a) * r * 0.11);
    ctx.stroke();
  }
  const fish = { x: cx, y: cy, size: CORE_R * r * 1.45, facing: shieldA };
  const fin = fish.size * 0.45;
  drawShield(ctx, cx, cy, SHIELD_R * r, shieldA, SHIELD_HALF_ARC, PERFECT_HALF_ARC, r * 0.075, {
    x: fish.x + Math.cos(shieldA) * fish.size * 0.55 - Math.sin(shieldA) * fin,
    y: fish.y + Math.sin(shieldA) * fish.size * 0.55 + Math.cos(shieldA) * fin,
  }, SHIELD_COLORS[0]);
  drawFish(ctx, fish, 0, 1, false, 0, 0.3);
  // Vignette, darker at the bottom where the app writes the name.
  const v = ctx.createRadialGradient(cx, cy, size * 0.3, cx, cy, size * 0.75);
  v.addColorStop(0, 'rgba(23,17,13,0)');
  v.addColorStop(1, 'rgba(23,17,13,0.75)');
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, window.innerWidth, window.innerHeight);
}

if (scene === 'cover') drawCover();
else if (scene !== 'perf') draw();
window.addEventListener('resize', () => (scene === 'cover' ? drawCover() : scene === 'perf' ? undefined : draw()));

/**
 * `?scene=perf`: runs autopilot rounds with simulated raids for 6 s at the window's size and
 * writes the frame stats into the page title (for a headless or hidden browser, where the
 * on-screen ?fps meter can't be watched). Same per-frame work as main.ts, minus sound.
 */
async function perf(): Promise<void> {
  const G = await import('./game.ts');
  const R = await import('./render.ts');
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(window.innerWidth * dpr);
  canvas.height = Math.round(window.innerHeight * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const layout = R.computeLayout(window.innerWidth, window.innerHeight);
  const game = G.createGame(Math.random, { duo });
  G.startRound(game);
  game.elapsed = 90; // into the busiest waves
  const frames: number[] = [];
  const draws: number[] = [];
  let last = performance.now();
  const start = last;
  await new Promise<void>((done) => {
    const frame = (now: number) => {
      frames.push(now - last);
      last = now;
      const t0 = performance.now();
      if (Math.random() < 0.08) G.launch(game, { slot: Math.floor(Math.random() * 12), by: `viewer${frames.length % 20}` });
      G.update(game, G.autopilotInputs(game), 1 / 60);
      if (game.phase !== 'playing') {
        G.startRound(game);
        game.elapsed = 90;
      }
      R.render(ctx, layout, game, { showGuides: false, best: 0, newBest: false, autopilot: true, soundNote: null, now: now / 1000 });
      draws.push(performance.now() - t0);
      if (now - start < 6000) requestAnimationFrame(frame);
      else done();
    };
    requestAnimationFrame(frame);
  });
  frames.splice(0, 30); // warm-up
  draws.splice(0, 30);
  const avg = frames.reduce((a, b) => a + b, 0) / frames.length;
  const sorted = [...draws].sort((a, b) => a - b);
  document.title = `fps ${(1000 / avg).toFixed(1)} · worst ${Math.max(...frames).toFixed(1)} ms · frames over 20 ms ${frames.filter((f) => f > 20).length}/${frames.length} · draw p50 ${sorted[Math.floor(sorted.length / 2)].toFixed(2)} p95 ${sorted[Math.floor(sorted.length * 0.95)].toFixed(2)} ms`;
}

if (scene === 'perf') void perf();
