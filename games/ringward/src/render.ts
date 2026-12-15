/**
 * Draws a Game onto a canvas: the scene from art.ts, the feedback effects from fx.ts, the HUD,
 * the title screen and the result cards.
 *
 * Theme (decision 009): fish in a barrel, seen from above, tropical. The arena is a wooden barrel
 * of lagoon water; the "core" is the goldfish (two in duo) in the middle, each holding a shield;
 * "shards" are cartoon cannonballs fired in over the rim; a "crack" is a BONK. The rules in game.ts keep their neutral names; the
 * glossary is in docs/game/design.md.
 */
import {
  CORE_R,
  MAX_CRACKS,
  PERFECT_HALF_ARC,
  SHARD_R,
  SHIELD_HALF_ARC,
  SHIELD_R,
  WARNING_SECONDS,
  isDuo,
  isOverdrive,
  multiplier,
  nearestShieldIndex,
  timeLeft,
  topRaiders,
  type Game,
} from './game.ts';
import {
  RIM,
  SHIELD_COLORS,
  THEME,
  VINTAGE,
  drawBackdrop,
  drawBarrel,
  drawBurst,
  drawCannonball,
  drawFish,
  drawLogo,
  drawRope,
  drawShield,
  drawStar,
  drawWarning,
  font,
  inkText,
  type FishSpot,
} from './art.ts';
import { FX_SECONDS, countdownPulse, createFx, easeOutBack, popScale, progress, sinceRoundEnd, trackFx } from './fx.ts';

export interface Layout {
  width: number;
  height: number;
  cx: number;
  cy: number;
  /** Barrel radius in CSS pixels (the rules' arena radius). */
  r: number;
  /** Width of the centred 9:16 column that survives a vertical crop. */
  column: number;
}

export function computeLayout(width: number, height: number): Layout {
  const column = Math.min(width, (height * 9) / 16);
  // The rim and hoop add 7% outside r; together they stay within 92% of the column's width.
  const r = Math.min(column * 0.43, height * 0.315);
  return { width, height, cx: width / 2, cy: height / 2, r, column };
}

function polar(l: Layout, angle: number, dist: number): [number, number] {
  return [l.cx + Math.cos(angle) * dist * l.r, l.cy + Math.sin(angle) * dist * l.r];
}

function formatTime(seconds: number): string {
  const s = Math.ceil(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Truncates viewer names so labels stay short on a phone screen. */
function shortName(name: string): string {
  return name.length > 12 ? `${name.slice(0, 11)}…` : name;
}

export interface RenderOptions {
  showGuides: boolean;
  /** Best score this session (session.ts). */
  best: number;
  /** The round that just ended beat the session's best. */
  newBest: boolean;
  autopilot: boolean;
  /** Shown briefly at the bottom after M, - or = (sound.ts). */
  soundNote: { text: string; alpha: number } | null;
  now: number;
}

/** One page draws one game, so the effects' state lives here rather than in main.ts. */
const fx = createFx();

export function render(ctx: CanvasRenderingContext2D, l: Layout, game: Game, o: RenderOptions): void {
  const { cx, cy, r } = l;
  const overdrive = isOverdrive(game);
  const recentBonk = game.events.find((e) => e.kind === 'crack' && e.age < 0.25);
  const labelPx = Math.max(12, l.column * 0.034);
  placedLabels.length = 0;
  trackFx(fx, game, o.now);
  const ended = sinceRoundEnd(fx, game, o.now);

  ctx.save();
  drawBackdrop(ctx, l.width, l.height, cx, l.column);

  if (overdrive) {
    const pulse = 0.1 + 0.07 * Math.sin(o.now * 8);
    const g = ctx.createRadialGradient(cx, cy, r * 0.5, cx, cy, Math.max(l.width, l.height) * 0.7);
    g.addColorStop(0, 'rgba(210,72,60,0)');
    g.addColorStop(1, `rgba(210,72,60,${pulse})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, l.width, l.height);
  }

  // Screen shake: a short jolt on each bonk, a bigger one when the last bubble goes.
  const lostJolt = game.phase === 'lost' && ended >= 0 && ended < 0.4 ? 1 - ended / 0.4 : 0;
  const shake = recentBonk ? r * 0.03 * (1 - recentBonk.age / 0.25) : r * 0.05 * lostJolt;
  if (shake > 0) ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);

  drawBarrel(ctx, cx, cy, r);
  drawWaterLife(ctx, l, o.now);
  if (overdrive) drawRope(ctx, cx, cy, r, VINTAGE.live, '#8E2F27');

  // Incoming cannonballs: a red target on the rim first (the warning), then the ball.
  for (const s of game.shards) {
    if (s.state === 'warning') {
      const t = Math.max(0, 1 - s.warning / WARNING_SECONDS);
      const [x, y] = polar(l, s.angle, 0.97);
      drawWarning(ctx, x, y, r, t);
      if (s.by) drawName(ctx, l, s.angle, 0.82, s.by, labelPx);
      continue;
    }
    const bounced = s.state === 'deflected';
    // Bounced balls fade out at the rim instead of flying over the score.
    if (bounced && s.dist > 0.95) continue;
    const [x, y] = polar(l, s.angle, s.dist);
    const k = SHARD_R * r;
    ctx.globalAlpha = bounced ? Math.max(0, Math.min(1, (0.95 - s.dist) / 0.25)) : 1;
    const trail: [number, number][] = [1, 2, 3].map((p) => polar(l, s.angle, bounced ? s.dist - 0.06 * p : s.dist + 0.06 * p));
    drawCannonball(ctx, x, y, k, bounced, trail);
    ctx.globalAlpha = 1;
    if (s.by && !bounced) drawName(ctx, l, s.angle, s.dist, s.by, labelPx, k * 2.6);
  }

  // Shields, each on a stick held by its fish.
  const fish = fishPositions(l, game);
  game.shields.forEach((a, i) => {
    const f = fish[i] ?? fish[0];
    const fin = f.size * 0.45;
    // The stick starts at the fish's front fin (below the lips) and ends at the shield.
    const stick = {
      x: f.x + Math.cos(a) * f.size * 0.55 - Math.sin(a) * fin,
      y: f.y + Math.sin(a) * f.size * 0.55 + Math.cos(a) * fin,
    };
    drawShield(ctx, cx, cy, SHIELD_R * r, a, SHIELD_HALF_ARC, PERFECT_HALF_ARC, r * 0.07, stick, SHIELD_COLORS[i] ?? SHIELD_COLORS[0]);
    if (isDuo(game)) {
      const [px, py] = polar(l, a, SHIELD_R + 0.14);
      ctx.font = font(r * 0.08);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      inkText(ctx, `P${i + 1}`, px, py, r * 0.08, (SHIELD_COLORS[i] ?? SHIELD_COLORS[0]).body);
    }
  });

  // Sparks off the shield and splashes round the fish, under the fish and the text.
  drawBursts(ctx, l, o.now);

  // The fish themselves, drawn last in the water so they sit on top of their sticks.
  // Only the fish that took the hit flashes; each fish shows its own injuries.
  const flash = recentBonk ? 1 - recentBonk.age / 0.25 : 0;
  const flashed = recentBonk ? nearestShieldIndex(game, recentBonk.angle) : -1;
  fish.forEach((f, i) =>
    drawFish(ctx, f, i, game.hurt[i] ?? game.cracks, game.phase === 'lost', i === flashed ? flash : 0, o.now),
  );

  drawPopups(ctx, l, game);
  ctx.restore();

  drawHud(ctx, l, game, o, ended);
  drawOldFilm(ctx, l, o.now);
  if (o.soundNote) drawSoundNote(ctx, l, o.soundNote);
  if (o.showGuides) drawGuides(ctx, l);
}

/** Ripples spreading from the fish and a few bubbles rising: the only live parts of the water. */
function drawWaterLife(ctx: CanvasRenderingContext2D, l: Layout, now: number): void {
  const { cx, cy, r } = l;
  ctx.lineWidth = Math.max(1, r * 0.008);
  for (let i = 0; i < 2; i++) {
    const phase = (now * 0.25 + i * 0.5) % 1;
    ctx.beginPath();
    ctx.arc(cx, cy, r * (0.25 + 0.55 * phase), 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(244,231,200,${0.14 * (1 - phase)})`;
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(244,231,200,0.35)';
  for (let i = 0; i < 4; i++) {
    const life = (now * 0.3 + i * 0.27) % 1;
    const [x, y] = polar(l, i * 1.7 + 0.4, 0.58 + 0.08 * Math.sin(i * 3));
    ctx.globalAlpha = 1 - life;
    ctx.beginPath();
    ctx.arc(x + Math.sin(now * 2 + i) * r * 0.01, y - life * r * 0.06, r * (0.008 + 0.01 * life), 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

/** Hits: sparks off the shield for blocks (more, and a ring, for a perfect), a splash for a bonk. */
function drawBursts(ctx: CanvasRenderingContext2D, l: Layout, now: number): void {
  const { r } = l;
  ctx.lineCap = 'round';
  for (const b of fx.bursts) {
    if (b.kind === 'crack') {
      const t = progress(now, b.at, FX_SECONDS.bonk);
      if (t < 0) continue;
      const [x, y] = polar(l, b.angle, CORE_R + 0.02);
      ctx.globalAlpha = 1 - t;
      ctx.strokeStyle = VINTAGE.text;
      ctx.lineWidth = Math.max(2, r * 0.012);
      for (const k of [1, 0.6]) {
        ctx.beginPath();
        ctx.arc(x, y, r * (0.05 + 0.22 * t * k), 0, Math.PI * 2);
        ctx.stroke();
      }
      // Droplets thrown outwards.
      ctx.fillStyle = THEME.sweat;
      for (let i = 0; i < 7; i++) {
        const a = b.angle + Math.PI + (i - 3) * 0.35;
        const d = r * (0.06 + 0.2 * t);
        ctx.beginPath();
        ctx.arc(x + Math.cos(a) * d, y + Math.sin(a) * d - r * 0.08 * t * (1 - t) * 4, r * 0.014 * (1 - t * 0.5), 0, Math.PI * 2);
        ctx.fill();
      }
      continue;
    }
    const t = progress(now, b.at, FX_SECONDS.spark);
    if (t < 0) continue;
    const perfect = b.kind === 'perfect';
    const [x, y] = polar(l, b.angle, SHIELD_R + SHARD_R);
    ctx.globalAlpha = 1 - t;
    ctx.strokeStyle = perfect ? VINTAGE.bulb : VINTAGE.text;
    ctx.lineWidth = Math.max(2, r * (perfect ? 0.014 : 0.01));
    const sparks = perfect ? 9 : 6;
    for (let i = 0; i < sparks; i++) {
      // Sparks fly back out towards the rim, in a fan.
      const a = b.angle + (i - (sparks - 1) / 2) * (perfect ? 0.32 : 0.36);
      const d0 = r * (0.03 + 0.12 * t);
      const d1 = d0 + r * 0.05 * (1 - t);
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(a) * d0, y + Math.sin(a) * d0);
      ctx.lineTo(x + Math.cos(a) * d1, y + Math.sin(a) * d1);
      ctx.stroke();
    }
    if (perfect) {
      ctx.beginPath();
      ctx.arc(x, y, r * (0.03 + 0.12 * t), 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
}

/** Score pops for blocks ("+25", and PERFECT! for a perfect) and BONK! on a comic burst. */
function drawPopups(ctx: CanvasRenderingContext2D, l: Layout, game: Game): void {
  const { r } = l;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const e of game.events) {
    const t = e.age / 1.2;
    const scale = popScale(t);
    ctx.globalAlpha = t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3;
    if (e.kind === 'crack') {
      const [x, y] = polar(l, e.angle, CORE_R + 0.2 + t * 0.06);
      const px = r * 0.13 * scale;
      drawBurst(ctx, x, y, px * 1.2, VINTAGE.live, e.age * 0.6);
      ctx.font = font(px, 800);
      inkText(ctx, 'BONK!', x, y + px * 0.04, px, VINTAGE.text);
    } else {
      // Pops rise from the shield towards the rim, to the side of the ball's path.
      const [x0, y0] = polar(l, e.angle, SHIELD_R + 0.2 + t * 0.14);
      // Opposite side to the thrower's name pill (drawName), so a pop never hides a name.
      const side = -r * 0.1;
      const x = x0 - Math.sin(e.angle) * side;
      const y = y0 + Math.cos(e.angle) * side;
      const perfect = e.kind === 'perfect';
      const px = r * (perfect ? 0.13 : 0.1) * scale;
      ctx.font = font(px, 800);
      inkText(ctx, `+${e.points}`, x, y, px, perfect ? VINTAGE.mint : VINTAGE.text);
      if (perfect) {
        const small = r * 0.055 * scale;
        ctx.font = font(small, 800);
        inkText(ctx, 'PERFECT!', x, y - px * 0.85, small, VINTAGE.bulb);
      }
    }
  }
  ctx.globalAlpha = 1;
}

/** The volume or "sound off" note after M, - or =: a dark pill at the bottom of the column. */
function drawSoundNote(ctx: CanvasRenderingContext2D, l: Layout, note: { text: string; alpha: number }): void {
  const unit = l.column / 100;
  const px = Math.max(13, unit * 3.8);
  const y = l.height - Math.max(28, unit * 8);
  ctx.save();
  ctx.globalAlpha = note.alpha;
  ctx.font = font(px, 600);
  const w = ctx.measureText(note.text).width + px * 1.6;
  ctx.fillStyle = 'rgba(23,17,13,0.85)';
  ctx.beginPath();
  ctx.roundRect(l.cx - w / 2, y - px * 0.9, w, px * 1.8, px * 0.9);
  ctx.fill();
  ctx.fillStyle = VINTAGE.text;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(note.text, l.cx, y);
  ctx.restore();
}

/**
 * Old-film finish over everything: a vignette, grain, the odd scratch and a gentle flicker. Kept
 * light so the score, names and balls stay readable on a phone. The warm sepia wash is the
 * `#film` layer in index.html (CSS mix-blend-mode: multiply): a full-screen 'multiply' fill on
 * the canvas cost dropped frames at 1080p on a laptop iGPU (P2-GAME-02, Nov 29, 2026).
 */
function drawOldFilm(ctx: CanvasRenderingContext2D, l: Layout, now: number): void {
  ctx.save();

  const vignette = ctx.createRadialGradient(l.cx, l.cy, Math.min(l.width, l.height) * 0.35, l.cx, l.cy, Math.max(l.width, l.height) * 0.75);
  vignette.addColorStop(0, 'rgba(23,17,13,0)');
  vignette.addColorStop(1, 'rgba(23,17,13,0.7)');
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, l.width, l.height);

  // Grain: a few hundred specks, different every frame, in two batched fills (light and dark)
  // instead of one fill per speck.
  const specks = Math.round((l.width * l.height) / 5000);
  for (const color of ['rgba(244,231,200,0.07)', 'rgba(23,17,13,0.12)']) {
    ctx.beginPath();
    for (let i = 0; i < specks; i++) ctx.rect(Math.random() * l.width, Math.random() * l.height, 1.5, 1.5);
    ctx.fillStyle = color;
    ctx.fill();
  }
  // A scratch now and then.
  if (Math.sin(now * 13.7) > 0.6) {
    const sx = ((Math.sin(now * 3.1) + 1) / 2) * l.width;
    ctx.fillStyle = 'rgba(244,231,200,0.12)';
    ctx.fillRect(sx, 0, 1, l.height);
  }
  // Flicker.
  ctx.fillStyle = `rgba(23,17,13,${0.03 + 0.03 * Math.sin(now * 23)})`;
  ctx.fillRect(0, 0, l.width, l.height);
  ctx.restore();
}

/** One big fish in the middle (solo), or two smaller ones nudged towards their shields (duo). */
function fishPositions(l: Layout, game: Game): FishSpot[] {
  if (!isDuo(game)) {
    // Drawn a bit larger than the rules' core radius so injuries read on a phone.
    return [{ x: l.cx, y: l.cy, size: CORE_R * l.r * 1.2, facing: game.shields[0] }];
  }
  return game.shields.map((a) => {
    const [x, y] = polar(l, a, CORE_R * 0.8);
    return { x, y, size: CORE_R * l.r * 0.62, facing: a };
  });
}

/** Name pills drawn this frame, so later ones can step aside instead of overlapping. */
const placedLabels: { x: number; y: number; w: number; h: number }[] = [];

/** A viewer's name in a dark pill, so it stays legible over anything. */
function drawName(
  ctx: CanvasRenderingContext2D,
  l: Layout,
  angle: number,
  dist: number,
  name: string,
  px: number,
  /** Pixels to the side of the ball's path, so the label doesn't hide the ball. */
  side = 0,
): void {
  // Labels stay inside the rim, so they never cover the score or the bubbles.
  const [sx, sy] = polar(l, angle, Math.min(dist, 0.86));
  const x = sx - Math.sin(angle) * side;
  let y = sy + Math.cos(angle) * side;
  const text = shortName(name);
  ctx.font = font(px, 600);
  const w = ctx.measureText(text).width + px * 0.9;
  const h = px * 1.45;
  // Step towards the centre of the barrel until this pill clears the ones already drawn.
  const step = (y > l.cy ? -1 : 1) * (h + 2);
  const hits = (yy: number) =>
    placedLabels.some((p) => Math.abs(p.x - x) < (p.w + w) / 2 && Math.abs(p.y - yy) < (p.h + h) / 2);
  for (let i = 0; i < 4 && hits(y); i++) y += step;
  placedLabels.push({ x, y, w, h });
  ctx.fillStyle = 'rgba(23,17,13,0.88)';
  ctx.beginPath();
  ctx.roundRect(x - w / 2, y - h / 2, w, h, h / 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(244,231,200,0.35)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = VINTAGE.text;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y + 1);
}

/** Petal confetti for a win: where petal i is at time t (deterministic, so no state). */
function petal(i: number, t: number, l: Layout): { x: number; y: number; a: number } {
  const seed = Math.sin(i * 91.7) * 43758.5453;
  const rand = seed - Math.floor(seed);
  const left = l.cx - l.column / 2;
  const x = left + rand * l.column + Math.sin(t * 3 + i) * l.column * 0.03;
  const y = -l.height * 0.05 + (t * (0.45 + rand * 0.35) + rand * 0.15) * l.height;
  return { x, y, a: t * (2 + rand * 3) + i };
}

function drawHud(ctx: CanvasRenderingContext2D, l: Layout, game: Game, o: RenderOptions, ended: number): void {
  const { cx, cy, r, column } = l;
  const top = cy - r - r * RIM;
  const bottom = cy + r + r * RIM;
  const unit = column / 100;
  const raiders = topRaiders(game, 1);
  const raiderCount = Object.keys(game.raiders).length;
  const rowY = top - Math.max(12, unit * 4);
  const playing = game.phase === 'playing';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';

  if (game.phase === 'ready') {
    drawTitle(ctx, l, game, o);
    return;
  }

  // Top row: time left, score, multiplier. Inked, so they read over the tent stripes.
  const scorePx = Math.min(unit * 14, (top - 8) * 0.6);
  ctx.font = font(scorePx, 800);
  inkText(ctx, String(game.score), cx, rowY, scorePx, VINTAGE.text);
  if (playing) {
    const pulse = countdownPulse(game);
    const late = timeLeft(game) <= 10 || isOverdrive(game);
    const px = unit * 6.5 * (1 + 0.25 * pulse);
    ctx.font = font(px, 800);
    inkText(ctx, formatTime(timeLeft(game)), cx - column * 0.36, rowY, px, late ? VINTAGE.live : VINTAGE.textSecondary);
  }
  const mult = multiplier(game.combo);
  if (playing && mult > 1) {
    const t = progress(o.now, fx.multAt, FX_SECONDS.multiplier);
    const px = unit * 6.5 * (t >= 0 ? popScale(t) : 1);
    ctx.font = font(px, 800);
    inkText(ctx, `x${mult}`, cx + column * 0.36, rowY, px, VINTAGE.mint);
  }

  // Bubbles below the barrel: one pops per bonk, with a burst when it goes.
  const bubble = unit * 3.6;
  const gap = bubble * 3;
  const bubbleY = bottom + Math.max(18, unit * 5.2);
  for (let i = 0; i < MAX_CRACKS; i++) {
    const x = cx + (i - (MAX_CRACKS - 1) / 2) * gap;
    const popped = i >= MAX_CRACKS - game.cracks;
    const burst = i === fx.bubble ? progress(o.now, fx.bubbleAt, FX_SECONDS.bubble) : -1;
    ctx.beginPath();
    ctx.arc(x, bubbleY, bubble, 0, Math.PI * 2);
    if (popped) {
      ctx.setLineDash([3, 4]);
      ctx.strokeStyle = 'rgba(201,181,145,0.45)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.setLineDash([]);
      if (burst >= 0) {
        ctx.globalAlpha = 1 - burst;
        ctx.strokeStyle = VINTAGE.mint;
        ctx.lineWidth = Math.max(2, unit * 0.6);
        for (let k = 0; k < 8; k++) {
          const a = (k * Math.PI) / 4;
          const d0 = bubble * (0.9 + burst);
          ctx.beginPath();
          ctx.moveTo(x + Math.cos(a) * d0, bubbleY + Math.sin(a) * d0);
          ctx.lineTo(x + Math.cos(a) * (d0 + bubble * 0.5), bubbleY + Math.sin(a) * (d0 + bubble * 0.5));
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }
    } else {
      ctx.fillStyle = 'rgba(140,199,168,0.3)';
      ctx.fill();
      ctx.strokeStyle = VINTAGE.ink;
      ctx.lineWidth = Math.max(3, unit * 0.9);
      ctx.stroke();
      ctx.strokeStyle = VINTAGE.mint;
      ctx.lineWidth = Math.max(2, unit * 0.5);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x - bubble * 0.35, bubbleY - bubble * 0.35, bubble * 0.25, 0, Math.PI * 2);
      ctx.fillStyle = VINTAGE.text;
      ctx.fill();
    }
  }

  if (playing) {
    // One status line under the bubbles, kept above the app's caption at the bottom of the feed
    // card (docs/game/mockups, ?zones): FRENZY! and the raid count share it.
    const lineY = bubbleY + bubble + unit * 4.6;
    const parts: { text: string; color: string; px: number }[] = [];
    if (isOverdrive(game)) parts.push({ text: 'FRENZY!', color: VINTAGE.live, px: unit * 5.2 * (1 + 0.06 * Math.sin(o.now * 8)) });
    if (raiderCount > 0) {
      const lead = raiders[0];
      const leader = lead && lead.cracks > 0 ? ` · top: ${shortName(lead.by)} (${lead.cracks})` : '';
      parts.push({ text: `${parts.length ? '  ' : ''}${raiderCount} throwing${leader}`, color: VINTAGE.text, px: unit * 4.2 });
    }
    const widths = parts.map((p) => {
      ctx.font = font(p.px, 700);
      return ctx.measureText(p.text).width;
    });
    const total = widths.reduce((a, b) => a + b, 0);
    const fit = Math.min(1, (column * 0.94) / Math.max(1, total));
    let x = cx - (total * fit) / 2;
    ctx.textAlign = 'left';
    parts.forEach((p, i) => {
      ctx.font = font(p.px * fit, 700);
      inkText(ctx, p.text, x, lineY, p.px * fit, p.color);
      x += widths[i] * fit;
    });
    ctx.textAlign = 'center';
    return;
  }

  drawResult(ctx, l, game, o, ended, raiderCount);
  if (o.autopilot) {
    ctx.fillStyle = VINTAGE.textSecondary;
    ctx.font = font(unit * 3.4, 500);
    ctx.fillText('AUTOPILOT', cx, bubbleY + bubble + unit * 5.5);
  }
}

/**
 * The title screen: the logo over the barrel, the fish idling in the middle, and a cream ticket
 * with how to play. Drawn over the live scene, so the water and fish keep moving behind it.
 */
function drawTitle(ctx: CanvasRenderingContext2D, l: Layout, game: Game, o: RenderOptions): void {
  const { cx, cy, r, column } = l;
  const unit = column / 100;
  ctx.fillStyle = 'rgba(23,17,13,0.3)';
  ctx.fillRect(0, 0, l.width, l.height);

  // Tails included, the logo stays inside the 9:16 column.
  drawLogo(ctx, cx, cy - r * 1.18, column * 0.74, o.now);

  // A carnival ticket: cream card, ink text, notched corners, double rule.
  const w = column * 0.84;
  const h = r * 0.74;
  const x0 = cx - w / 2;
  const y0 = cy + r * 0.42;
  const notch = unit * 3;
  const ticket = () => {
    ctx.beginPath();
    ctx.moveTo(x0 + notch, y0);
    ctx.lineTo(x0 + w - notch, y0);
    ctx.arc(x0 + w, y0, notch, Math.PI, Math.PI / 2, true);
    ctx.lineTo(x0 + w, y0 + h - notch);
    ctx.arc(x0 + w, y0 + h, notch, -Math.PI / 2, Math.PI, true);
    ctx.lineTo(x0 + notch, y0 + h);
    ctx.arc(x0, y0 + h, notch, 0, -Math.PI / 2, true);
    ctx.lineTo(x0, y0 + notch);
    ctx.arc(x0, y0, notch, Math.PI / 2, 0, true);
    ctx.closePath();
  };
  ticket();
  ctx.fillStyle = VINTAGE.text;
  ctx.fill();
  ctx.strokeStyle = VINTAGE.ink;
  ctx.lineWidth = Math.max(2, unit * 0.6);
  ctx.stroke();
  ctx.strokeStyle = VINTAGE.ribbon;
  ctx.lineWidth = Math.max(1, unit * 0.3);
  ctx.setLineDash([unit * 1.2, unit * 0.8]);
  ctx.strokeRect(x0 + notch * 1.2, y0 + notch * 0.6, w - notch * 2.4, h - notch * 1.2);
  ctx.setLineDash([]);

  const lines = [
    { text: isDuo(game) ? 'Keep both fish safe for 2:00' : 'Keep your fish safe for 2:00', px: unit * 5, weight: 800, color: VINTAGE.ribbon },
    { text: isDuo(game) ? 'P1: mouse or A/D · P2: ← / →' : 'Mouse, A/D or ← / → swing the shield', px: unit * 4.1, weight: 600, color: VINTAGE.ink },
    { text: 'Block cannonballs · centre hits score more', px: unit * 4.1, weight: 600, color: VINTAGE.ink },
    { text: 'R restarts · M mutes · - and = set the volume', px: unit * 3.5, weight: 500, color: '#5A4632' },
  ];
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  lines.forEach((line, i) => {
    ctx.fillStyle = line.color;
    ctx.font = font(line.px, line.weight);
    ctx.fillText(line.text, cx, y0 + h * (0.2 + i * 0.2), w * 0.88);
  });

  // The call to action, pulsing gently under the ticket.
  const pulse = 1 + 0.05 * Math.sin(o.now * 4);
  const px = unit * 5.4 * pulse;
  ctx.font = font(px, 800);
  inkText(ctx, 'CLICK OR PRESS SPACE', cx, y0 + h + unit * 9, px, VINTAGE.bulb, column * 0.92);
  if (o.autopilot) {
    ctx.fillStyle = VINTAGE.textSecondary;
    ctx.font = font(unit * 3.4, 500);
    ctx.fillText('AUTOPILOT', cx, y0 + h + unit * 15);
  }
}

/**
 * Result card in the lower part of the barrel, so the fish (dizzy and bandaged, or still
 * swimming) stays in view above it. It drops in with a bounce; a win rains petals, a loss
 * jolts the screen (in render) and spins stars.
 */
function drawResult(ctx: CanvasRenderingContext2D, l: Layout, game: Game, o: RenderOptions, ended: number, raiderCount: number): void {
  const { cx, cy, r, column } = l;
  const unit = column / 100;
  const won = game.phase === 'won';
  const viewersWon = !won && game.coreBreaker !== null;

  if (won && ended >= 0) {
    const colors = [THEME.flowers[0].petal, VINTAGE.text, THEME.flowers[0].centre, VINTAGE.mint];
    for (let i = 0; i < 48; i++) {
      const p = petal(i, ended, l);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.a);
      ctx.globalAlpha = Math.min(1, (1 - ended / FX_SECONDS.roundEnd) * 3);
      ctx.fillStyle = colors[i % colors.length];
      ctx.beginPath();
      ctx.ellipse(0, 0, unit * 1.4, unit * 0.8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  const drop = ended >= 0 ? easeOutBack(Math.min(1, ended / 0.45)) : 1;
  const cardY = cy + r * 0.3;
  const cardH = r * 0.78;
  ctx.save();
  ctx.translate(0, (1 - drop) * -r * 0.5);
  ctx.globalAlpha = Math.min(1, Math.max(0, drop));
  ctx.fillStyle = 'rgba(23,17,13,0.9)';
  ctx.fillRect(0, cardY, l.width, cardH);
  ctx.strokeStyle = VINTAGE.textSecondary;
  ctx.lineWidth = 1;
  for (const dy of [unit * 0.8, unit * 1.6]) {
    for (const yy of [cardY + dy, cardY + cardH - dy]) {
      ctx.beginPath();
      ctx.moveTo(cx - column * 0.44, yy);
      ctx.lineTo(cx + column * 0.44, yy);
      ctx.stroke();
    }
  }
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  const headPx = unit * 10;
  ctx.font = font(headPx, 800);
  inkText(ctx, won ? 'STILL SWIMMING' : viewersWon ? 'VIEWERS WIN' : 'DIZZY!', cx, cardY + cardH * 0.2, headPx, won ? VINTAGE.mint : VINTAGE.live, column * 0.92);
  ctx.fillStyle = VINTAGE.text;
  ctx.font = font(unit * 5.4, 600);
  const detail = viewersWon
    ? `Final bonk by ${shortName(game.coreBreaker ?? '')}`
    : won && raiderCount > 0
      ? `Score ${game.score} · beat ${raiderCount} thrower${raiderCount === 1 ? '' : 's'}`
      : `Score ${game.score} · lasted ${formatTime(game.elapsed)}`;
  ctx.fillText(detail, cx, cardY + cardH * 0.43, column * 0.92);
  ctx.font = font(unit * 4.3, 500);
  // Every card ends with this session's best. A raid loss also names the throwers and, since
  // "Final bonk by" leaves it out, the score; other cards already show the score above.
  const best = o.newBest ? 'NEW BEST!' : `best ${o.best}`;
  const stats = raiderCount > 0 && !won
    ? `${raiderCount} throwers · score ${game.score} · ${best}`
    : `${game.perfects} perfect · ${game.blocks} blocks · ${best}`;
  ctx.fillStyle = o.newBest ? VINTAGE.mint : VINTAGE.textSecondary;
  ctx.fillText(stats, cx, cardY + cardH * 0.62, column * 0.92);
  ctx.fillStyle = VINTAGE.textSecondary;
  ctx.fillText('Click, Space or R to play again', cx, cardY + cardH * 0.8, column * 0.92);
  ctx.restore();

  // A loss: stars burst out from the fish as the card lands.
  if (!won && ended >= 0 && ended < 1.2) {
    const t = ended / 1.2;
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3 + t * 2;
      const d = r * (0.25 + 0.4 * t);
      ctx.globalAlpha = 1 - t;
      drawStar(ctx, cx + Math.cos(a) * d, cy - r * 0.05 + Math.sin(a) * d * 0.7, r * 0.05, VINTAGE.bulb);
    }
    ctx.globalAlpha = 1;
  }
}

/** Press G: shows the 9:16 column that survives a vertical crop of a 16:9 capture. */
function drawGuides(ctx: CanvasRenderingContext2D, l: Layout): void {
  const left = l.cx - l.column / 2;
  ctx.save();
  ctx.setLineDash([8, 8]);
  ctx.strokeStyle = VINTAGE.mint;
  ctx.lineWidth = 2;
  ctx.strokeRect(left + 1, 1, l.column - 2, l.height - 2);
  ctx.setLineDash([]);
  ctx.fillStyle = VINTAGE.mint;
  ctx.font = font(14, 500);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText('9:16 crop', left + 8, 8);
  ctx.restore();
}
