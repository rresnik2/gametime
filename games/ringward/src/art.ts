/**
 * Ringward's art (P3-GAME-01): every shape is drawn in code, no image files, nothing traced or
 * borrowed. The look is in docs/game/design.md → Art direction: an old seaside-carnival
 * postcard, a top-down wooden barrel of lagoon water, an orange goldfish with red lips, cartoon
 * cannonballs, inked outlines, cream lettering.
 *
 * The barrel (water, staves, rope, leaves, lily pads) doesn't change during a round, so it's
 * drawn once per size into an offscreen canvas and copied each frame; everything that moves is
 * drawn live. Keep full-screen fills out of here: see the frame-rate pitfall in AGENTS.md.
 */
import { MAX_CRACKS, RAID_SLOTS, slotAngle } from './game.ts';

/**
 * The game's own colours (each game has its own palette; project lead, Nov 17, 2026). The HUD
 * and cards use VINTAGE; the scene uses THEME. Both tables are mirrored in the design doc.
 */
export const VINTAGE = {
  background: '#17110D',
  surface: '#2A2018',
  border: '#4A3A2C',
  primary: '#8E6CC4',
  live: '#D2483C',
  mint: '#8CC7A8',
  text: '#F4E7C8',
  textSecondary: '#C9B591',
  ink: '#1A1410',
  stripe: '#211812',
  /** Carnival-tent stripe, a faded red so dark it stays behind everything. */
  tent: '#2E1915',
  /** The title banner's ribbon and its folded tails. */
  ribbon: '#B23A30',
  ribbonFold: '#7A231C',
  /** Marquee bulbs on the logo, lit and unlit. */
  bulb: '#F6D88A',
  bulbOff: '#6B5332',
};

export const THEME = {
  water: '#3F7F78',
  waterEdge: '#1F3E3E',
  waterDeep: '#142A2A',
  lilyPad: '#6E9452',
  lilyPadDark: '#557A3D',
  lilyBud: '#E0708E',
  leaf: '#789F55',
  leafVein: '#4C6B34',
  rope: '#D8B37A',
  ropeDark: '#A9834E',
  blush: 'rgba(255,92,138,0.5)',
  lashes: '#0B0B12',
  bandAid: '#F2C79B',
  bandAidPad: '#E7AE7E',
  bruise: 'rgba(96,62,140,0.55)',
  blackEye: '#3B2A4E',
  sweat: '#9FE3FF',
  /** P1 wears a pink hibiscus, P2 a white plumeria (matching the white P2 shield). */
  flowers: [
    { petal: '#E0708E', centre: '#E3B04B' },
    { petal: '#F4E7C8', centre: '#E3B04B' },
  ],
  /** Cartoon cannonballs: iron shading from a lit top-left to near black. */
  ironLight: '#6A5E54',
  iron: '#2A221C',
  ironDark: '#0E0A08',
  cannonballRim: '#C9C9D6',
  smoke: 'rgba(244,231,200,0.4)',
  fish: '#E98A3C',
  fishShade: '#C96A28',
  fishBelly: '#F6B878',
  fishBump: '#F2B27A',
  lips: '#D8323A',
  wood: '#8A5A2E',
  woodLight: '#9A6634',
  woodGrain: 'rgba(58,32,12,0.45)',
  woodJoint: '#5A3818',
  /** Brass nail heads on the 12 throw slots (the app's Raid sheet has the same 12). */
  nail: '#E3B04B',
  stick: '#A87642',
};

/** Player 1's shield is a faded GameTime purple; player 2's (duo) is cream, so they never blur together. */
export const SHIELD_COLORS = [
  { body: VINTAGE.primary, perfect: '#BBA2E6', edge: '#D7C6F2' },
  { body: '#E9DCBE', perfect: '#FFF8E6', edge: '#FFFFFF' },
];

/** Slab-serif poster lettering for the old-timey look; falls back to Georgia. */
export const DISPLAY_FONT = 'Rockwell, "Roboto Slab", Georgia, "Times New Roman", serif';

export function font(px: number, weight = 700): string {
  return `${weight} ${Math.round(px)}px ${DISPLAY_FONT}`;
}

/** Rim (staves) and rope hoop width, as a fraction of the barrel radius. */
export const RIM = 0.07;

// ---------------------------------------------------------------------------------------------
// Backdrop and barrel
// ---------------------------------------------------------------------------------------------

/** Carnival-tent stripes behind the barrel, with a scalloped valance along the top. */
export function drawBackdrop(ctx: CanvasRenderingContext2D, width: number, height: number, cx: number, column: number): void {
  ctx.fillStyle = VINTAGE.background;
  ctx.fillRect(0, 0, width, height);
  const stripeW = Math.max(18, column / 9);
  ctx.fillStyle = VINTAGE.tent;
  for (let sx = (cx % (stripeW * 2)) - stripeW * 2; sx < width; sx += stripeW * 2) {
    ctx.fillRect(sx, 0, stripeW, height);
  }
  // Valance: one scallop per stripe, a shade lighter, with an ink edge.
  const drop = stripeW * 0.55;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  for (let sx = (cx % stripeW) - stripeW; sx < width + stripeW; sx += stripeW) {
    ctx.lineTo(sx, drop * 0.4);
    ctx.quadraticCurveTo(sx + stripeW / 2, drop * 1.6, sx + stripeW, drop * 0.4);
  }
  ctx.lineTo(width, 0);
  ctx.closePath();
  ctx.fillStyle = VINTAGE.ribbonFold;
  ctx.globalAlpha = 0.55;
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.strokeStyle = VINTAGE.ink;
  ctx.lineWidth = Math.max(1.5, stripeW * 0.05);
  ctx.stroke();
}

let barrelSprite: { key: string; canvas: HTMLCanvasElement; half: number } | null = null;

/**
 * The barrel at radius r, centred at (cx, cy): water, lily pads, staves, nails, rope and leaves,
 * from a cached offscreen canvas. Live layers (ripples, the FRENZY rope) go on top.
 */
export function drawBarrel(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number): void {
  const scale = ctx.getTransform().a || 1;
  const key = `${Math.round(r * 10)}:${scale}`;
  if (barrelSprite?.key !== key) {
    const half = r * (1 + RIM + 0.12);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = Math.ceil(half * 2 * scale);
    const c = canvas.getContext('2d')!;
    c.scale(scale, scale);
    paintBarrel(c, half, half, r);
    barrelSprite = { key, canvas, half };
  }
  const { canvas, half } = barrelSprite;
  ctx.drawImage(canvas, cx - half, cy - half, half * 2, half * 2);
}

function polarAt(cx: number, cy: number, r: number, angle: number, dist: number): [number, number] {
  return [cx + Math.cos(angle) * dist * r, cy + Math.sin(angle) * dist * r];
}

function paintBarrel(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number): void {
  const rim = r * RIM;

  // A soft shadow under the barrel, so it sits on the ground instead of floating.
  const shadow = ctx.createRadialGradient(cx, cy + r * 0.04, r, cx, cy + r * 0.04, r * (1 + RIM + 0.11));
  shadow.addColorStop(0, 'rgba(0,0,0,0.55)');
  shadow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = shadow;
  ctx.beginPath();
  ctx.arc(cx, cy + r * 0.04, r * (1 + RIM + 0.11), 0, Math.PI * 2);
  ctx.fill();

  // Lagoon water, lighter in the middle and darker under the rim's lip.
  const water = ctx.createRadialGradient(cx, cy, r * 0.1, cx, cy, r);
  water.addColorStop(0, THEME.water);
  water.addColorStop(0.82, THEME.waterEdge);
  water.addColorStop(1, THEME.waterDeep);
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = water;
  ctx.fill();

  // Light glinting on the surface: short cream strokes, top-left, where the sun is.
  ctx.strokeStyle = 'rgba(244,231,200,0.16)';
  ctx.lineCap = 'round';
  ctx.lineWidth = Math.max(1.5, r * 0.012);
  for (const [a, d, len] of [[-2.4, 0.62, 0.18], [-2.1, 0.7, 0.12], [-2.7, 0.5, 0.1], [0.7, 0.66, 0.1]]) {
    ctx.beginPath();
    ctx.arc(cx, cy, r * d, a, a + len);
    ctx.stroke();
  }

  // Lily pads (one with a bud), drawn into the barrel so they cost nothing per frame.
  for (const [a, d, k, bud] of [[0.5, 0.76, 0.075, 1], [2.6, 0.72, 0.058, 0], [4.1, 0.79, 0.064, 0], [1.6, 0.86, 0.04, 0]]) {
    const [px, py] = polarAt(cx, cy, r, a, d);
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.arc(px, py, r * k, a + 0.14, a + Math.PI * 2 - 0.14);
    ctx.closePath();
    ctx.fillStyle = THEME.lilyPad;
    ctx.fill();
    ctx.strokeStyle = THEME.lilyPadDark;
    ctx.lineWidth = Math.max(1, r * 0.006);
    ctx.stroke();
    ctx.strokeStyle = THEME.leafVein;
    ctx.lineWidth = Math.max(1, r * 0.004);
    for (const v of [1.2, 2.2, 3.14, 4.1, 5.1]) {
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px + Math.cos(a + v) * r * k * 0.85, py + Math.sin(a + v) * r * k * 0.85);
      ctx.stroke();
    }
    if (bud) {
      const bx = px - Math.cos(a) * r * k * 0.35;
      const by = py - Math.sin(a) * r * k * 0.35;
      ctx.fillStyle = THEME.lilyBud;
      for (let i = 0; i < 5; i++) {
        const pa = (i * Math.PI * 2) / 5 - Math.PI / 2;
        ctx.beginPath();
        ctx.ellipse(bx + Math.cos(pa) * r * k * 0.22, by + Math.sin(pa) * r * k * 0.22, r * k * 0.24, r * k * 0.13, pa, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.beginPath();
      ctx.arc(bx, by, r * k * 0.12, 0, Math.PI * 2);
      ctx.fillStyle = THEME.flowers[0].centre;
      ctx.fill();
    }
  }

  // Staves: 24 planks round the rim in two tones, each with a grain line, split by dark joints.
  const staves = RAID_SLOTS * 2;
  const start = slotAngle(0);
  for (let i = 0; i < staves; i++) {
    const a0 = start + (i * Math.PI * 2) / staves;
    const a1 = a0 + (Math.PI * 2) / staves;
    ctx.beginPath();
    ctx.arc(cx, cy, r + rim, a0, a1);
    ctx.arc(cx, cy, r, a1, a0, true);
    ctx.closePath();
    ctx.fillStyle = i % 2 === 0 ? THEME.wood : THEME.woodLight;
    ctx.fill();
    ctx.strokeStyle = THEME.woodGrain;
    ctx.lineWidth = Math.max(1, r * 0.004);
    ctx.beginPath();
    ctx.arc(cx, cy, r + rim * (0.35 + 0.25 * (i % 3) / 2), a0 + 0.03, a1 - 0.05);
    ctx.stroke();
  }
  for (let i = 0; i < staves; i++) {
    const a = start + (i * Math.PI * 2) / staves;
    const [x1, y1] = polarAt(cx, cy, r, a, 1);
    const [x2, y2] = polarAt(cx, cy, r, a, 1 + RIM);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.strokeStyle = THEME.woodJoint;
    ctx.lineWidth = Math.max(1, r * 0.008);
    ctx.stroke();
    // Brass nails mark the 12 throw slots.
    if (i % 2 === 0) {
      const [nx, ny] = polarAt(cx, cy, r, a, 1 + RIM * 0.5);
      ctx.beginPath();
      ctx.arc(nx, ny, Math.max(1.5, r * 0.011), 0, Math.PI * 2);
      ctx.fillStyle = THEME.nail;
      ctx.fill();
      ctx.strokeStyle = VINTAGE.ink;
      ctx.lineWidth = Math.max(1, r * 0.004);
      ctx.stroke();
    }
  }
  // Inked edges: the inner lip (with a shadow on the water) and the outside of the staves.
  ctx.beginPath();
  ctx.arc(cx, cy, r - r * 0.012, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(14,10,8,0.45)';
  ctx.lineWidth = r * 0.024;
  ctx.stroke();
  ctx.strokeStyle = VINTAGE.ink;
  ctx.lineWidth = Math.max(1.5, r * 0.007);
  for (const rr of [r, r + rim]) {
    ctx.beginPath();
    ctx.arc(cx, cy, rr, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Rope hoop: a twisted strand.
  drawRope(ctx, cx, cy, r, THEME.rope, THEME.ropeDark);

  // Tropical leaves hanging over the rim.
  for (const a of [-2.35, -0.75, 1.95]) drawLeaf(ctx, cx, cy, r, a, r * 0.16);
}

/** The rope hoop round the outside of the staves; FRENZY! redraws it red, live. */
export function drawRope(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, color: string, twist: string): void {
  const ropeWidth = Math.max(2, r * 0.022);
  ctx.beginPath();
  ctx.arc(cx, cy, r * (1 + RIM), 0, Math.PI * 2);
  ctx.strokeStyle = VINTAGE.ink;
  ctx.lineWidth = ropeWidth + Math.max(1.5, r * 0.008);
  ctx.stroke();
  ctx.strokeStyle = color;
  ctx.lineWidth = ropeWidth;
  ctx.stroke();
  ctx.setLineDash([ropeWidth * 0.7, ropeWidth * 1.1]);
  ctx.strokeStyle = twist;
  ctx.lineWidth = ropeWidth * 0.55;
  ctx.stroke();
  ctx.setLineDash([]);
}

/** A broad tropical leaf hooked over the rim at angle a, pointing into the barrel. */
function drawLeaf(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, a: number, size: number): void {
  const [x, y] = polarAt(cx, cy, r, a, 1.05);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(a + Math.PI);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(size * 0.55, -size * 0.6, size * 1.3, 0);
  ctx.quadraticCurveTo(size * 0.55, size * 0.6, 0, 0);
  ctx.fillStyle = THEME.leaf;
  ctx.fill();
  ctx.strokeStyle = VINTAGE.ink;
  ctx.lineWidth = Math.max(1, size * 0.04);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(size * 1.2, 0);
  for (let i = 1; i <= 3; i++) {
    const vx = size * 0.28 * i;
    ctx.moveTo(vx, 0);
    ctx.lineTo(vx + size * 0.18, -size * 0.24);
    ctx.moveTo(vx, 0);
    ctx.lineTo(vx + size * 0.18, size * 0.24);
  }
  ctx.strokeStyle = THEME.leafVein;
  ctx.lineWidth = Math.max(1, size * 0.045);
  ctx.stroke();
  ctx.restore();
}

// ---------------------------------------------------------------------------------------------
// Cannonballs and shields
// ---------------------------------------------------------------------------------------------

/**
 * A cartoon cannonball of radius k at (x, y): shaded iron, an ink outline, a shine, and a
 * faded-red ring while it's incoming (grey once it's bounced off). `trail` points back along
 * its path for the smoke puffs.
 */
export function drawCannonball(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  k: number,
  bounced: boolean,
  trail: [number, number][],
): void {
  const alpha = ctx.globalAlpha;
  ctx.fillStyle = THEME.smoke;
  trail.forEach(([px, py], i) => {
    const s = k * (0.5 + 0.2 * (i + 1));
    ctx.globalAlpha = alpha * (1 - i * 0.25);
    ctx.beginPath();
    ctx.arc(px, py, s, 0, Math.PI * 2);
    ctx.moveTo(px + s * 1.1, py - s * 0.3);
    ctx.arc(px + s * 0.5, py - s * 0.3, s * 0.6, 0, Math.PI * 2);
    ctx.fill();
  });
  ctx.globalAlpha = alpha;
  const g = ctx.createRadialGradient(x - k * 0.4, y - k * 0.4, k * 0.1, x, y, k);
  g.addColorStop(0, bounced ? VINTAGE.text : THEME.ironLight);
  g.addColorStop(0.55, bounced ? VINTAGE.textSecondary : THEME.iron);
  g.addColorStop(1, bounced ? '#8A7A62' : THEME.ironDark);
  ctx.beginPath();
  ctx.arc(x, y, k, 0, Math.PI * 2);
  ctx.fillStyle = g;
  ctx.fill();
  // The ring that says "incoming": red on the iron, with ink round it so it reads on any background.
  ctx.lineWidth = Math.max(2, k * 0.26);
  ctx.strokeStyle = bounced ? THEME.cannonballRim : VINTAGE.live;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, y, k + Math.max(1, k * 0.16), 0, Math.PI * 2);
  ctx.lineWidth = Math.max(1, k * 0.1);
  ctx.strokeStyle = VINTAGE.ink;
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(x - k * 0.35, y - k * 0.4, k * 0.26, k * 0.16, -0.7, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255,248,230,0.75)';
  ctx.fill();
}

/** The warning on the rim before a cannonball fires: a red target ring that tightens. */
export function drawWarning(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, t: number): void {
  const size = r * (0.1 - 0.05 * t);
  ctx.lineWidth = Math.max(2, r * 0.016);
  ctx.strokeStyle = VINTAGE.ink;
  ctx.beginPath();
  ctx.arc(x, y, size, 0, Math.PI * 2);
  ctx.lineWidth = Math.max(3, r * 0.026);
  ctx.globalAlpha = 0.5 + 0.5 * t;
  ctx.stroke();
  ctx.strokeStyle = VINTAGE.live;
  ctx.lineWidth = Math.max(2, r * 0.016);
  ctx.stroke();
  // Cross-hair ticks.
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(a) * size * 0.55, y + Math.sin(a) * size * 0.55);
    ctx.lineTo(x + Math.cos(a) * size * 1.3, y + Math.sin(a) * size * 1.3);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

/**
 * One shield on its stick: an inked arc in the player's colour, a lighter perfect zone in the
 * middle third, a shine along its outer edge and rivets at the ends.
 */
export function drawShield(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  angle: number,
  halfArc: number,
  perfectHalfArc: number,
  thickness: number,
  stick: { x: number; y: number },
  color: { body: string; perfect: string; edge: string },
): void {
  const [hx, hy] = [cx + Math.cos(angle) * (radius - thickness * 0.4), cy + Math.sin(angle) * (radius - thickness * 0.4)];
  const outline = Math.max(1.5, thickness * 0.18);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(stick.x, stick.y);
  ctx.lineTo(hx, hy);
  ctx.strokeStyle = VINTAGE.ink;
  ctx.lineWidth = thickness * 0.3 + outline * 2;
  ctx.stroke();
  ctx.strokeStyle = THEME.stick;
  ctx.lineWidth = thickness * 0.3;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, radius, angle - halfArc, angle + halfArc);
  ctx.strokeStyle = VINTAGE.ink;
  ctx.lineWidth = thickness + outline * 2;
  ctx.stroke();
  ctx.strokeStyle = color.body;
  ctx.lineWidth = thickness;
  ctx.stroke();
  ctx.lineCap = 'butt';
  ctx.beginPath();
  ctx.arc(cx, cy, radius, angle - perfectHalfArc, angle + perfectHalfArc);
  ctx.strokeStyle = color.perfect;
  ctx.stroke();
  // Shine along the outer edge.
  ctx.beginPath();
  ctx.arc(cx, cy, radius + thickness * 0.28, angle - halfArc * 0.85, angle + halfArc * 0.85);
  ctx.strokeStyle = color.edge;
  ctx.globalAlpha = 0.7;
  ctx.lineWidth = Math.max(1, thickness * 0.14);
  ctx.stroke();
  ctx.globalAlpha = 1;
  // Rivets.
  for (const end of [-1, 1]) {
    const a = angle + end * halfArc * 0.82;
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * radius, cy + Math.sin(a) * radius, thickness * 0.14, 0, Math.PI * 2);
    ctx.fillStyle = VINTAGE.ink;
    ctx.fill();
  }
}

// ---------------------------------------------------------------------------------------------
// The goldfish
// ---------------------------------------------------------------------------------------------

export interface FishSpot {
  x: number;
  y: number;
  size: number;
  facing: number;
}

/**
 * A round cartoon goldfish facing its shield: orange, bright red lips, lashes, blush and a
 * tropical flower (P1 hibiscus, P2 plumeria). Bonks add bruises, band-aids, bumps and a black
 * eye; when the round is lost it's dizzy.
 */
export function drawFish(
  ctx: CanvasRenderingContext2D,
  f: FishSpot,
  player: number,
  bonks: number,
  dizzy: boolean,
  /** 1 right after a bonk, fading to 0: the fish flashes and squashes. */
  flash: number,
  now: number,
): void {
  const { x, y, size } = f;
  const hurt = Math.min(bonks, MAX_CRACKS);
  const flower = THEME.flowers[player] ?? THEME.flowers[0];
  const wiggle = Math.sin(now * 6 + player) * 0.12;
  const ink = Math.max(1.5, size * 0.06);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(f.facing);
  // Facing left, mirror so the fin and flower stay on top instead of turning upside down.
  if (Math.cos(f.facing) < 0) ctx.scale(1, -1);
  // Squash on impact.
  if (flash > 0) ctx.scale(1 + 0.12 * flash, 1 - 0.18 * flash);

  // Shadow on the water under the fish.
  ctx.beginPath();
  ctx.ellipse(size * 0.08, size * 0.22, size * 1.05, size * 0.7, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(10,24,24,0.35)';
  ctx.fill();

  // Tail (behind the body), flicking gently, with fin lines.
  ctx.save();
  ctx.translate(-size * 0.7, 0);
  ctx.rotate(wiggle);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(-size * 0.5, -size * 0.9, -size * 0.8, -size * 0.62);
  ctx.quadraticCurveTo(-size * 0.5, -size * 0.2, -size * 0.62, 0);
  ctx.quadraticCurveTo(-size * 0.5, size * 0.2, -size * 0.8, size * 0.62);
  ctx.quadraticCurveTo(-size * 0.5, size * 0.9, 0, 0);
  ctx.fillStyle = THEME.fishShade;
  ctx.fill();
  ctx.strokeStyle = VINTAGE.ink;
  ctx.lineWidth = ink;
  ctx.stroke();
  ctx.strokeStyle = THEME.fish;
  ctx.lineWidth = Math.max(1, size * 0.04);
  for (const t of [-0.38, 0, 0.38]) {
    ctx.beginPath();
    ctx.moveTo(-size * 0.08, 0);
    ctx.lineTo(-size * 0.55, size * t);
    ctx.stroke();
  }
  ctx.restore();

  // Dorsal fin on top, inked.
  ctx.beginPath();
  ctx.moveTo(-size * 0.5, -size * 0.5);
  ctx.quadraticCurveTo(-size * 0.15, -size * 1.08, size * 0.28, -size * 0.6);
  ctx.closePath();
  ctx.fillStyle = THEME.fishShade;
  ctx.fill();
  ctx.strokeStyle = VINTAGE.ink;
  ctx.lineWidth = ink;
  ctx.stroke();

  // Body, with an ink outline like an old cartoon and a lighter belly.
  ctx.beginPath();
  ctx.ellipse(0, 0, size, size * 0.72, 0, 0, Math.PI * 2);
  ctx.fillStyle = THEME.fish;
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.beginPath();
  ctx.ellipse(size * 0.1, size * 0.42, size * 0.85, size * 0.38, 0, 0, Math.PI * 2);
  ctx.fillStyle = THEME.fishBelly;
  ctx.fill();
  ctx.restore();
  ctx.beginPath();
  ctx.ellipse(0, 0, size, size * 0.72, 0, 0, Math.PI * 2);
  ctx.strokeStyle = VINTAGE.ink;
  ctx.lineWidth = ink;
  ctx.stroke();

  // A few scale arcs.
  ctx.strokeStyle = THEME.fishShade;
  ctx.lineWidth = Math.max(1, size * 0.035);
  for (const [sx, sy] of [[-0.35, -0.1], [-0.15, 0.15], [-0.5, 0.2], [-0.25, -0.35]]) {
    ctx.beginPath();
    ctx.arc(size * sx, size * sy, size * 0.12, -Math.PI / 2, Math.PI / 2);
    ctx.stroke();
  }

  // Side fin, inked.
  ctx.beginPath();
  ctx.ellipse(-size * 0.05, size * 0.38, size * 0.3, size * 0.14, 0.5 + wiggle, 0, Math.PI * 2);
  ctx.fillStyle = THEME.fishShade;
  ctx.fill();
  ctx.strokeStyle = VINTAGE.ink;
  ctx.lineWidth = Math.max(1, size * 0.04);
  ctx.stroke();

  // Injuries that build up with each bonk: slapstick bruises and band-aids, never blood.
  if (hurt >= 1) {
    drawBruise(ctx, -size * 0.35, size * 0.18, size * 0.24);
    drawBandAid(ctx, -size * 0.3, -size * 0.1, size * 0.5, 0.6);
    drawBandAid(ctx, -size * 0.3, -size * 0.1, size * 0.5, -0.6);
  }
  if (hurt >= 2) {
    drawBruise(ctx, size * 0.15, size * 0.42, size * 0.18);
    drawBandAid(ctx, size * 0.1, -size * 0.58, size * 0.42, 0.15);
  }
  if (hurt >= 3) {
    drawBruise(ctx, -size * 0.7, -size * 0.2, size * 0.2);
    drawBandAid(ctx, size * 0.78, size * 0.32, size * 0.32, -0.9);
  }

  // Cheek blush.
  ctx.beginPath();
  ctx.ellipse(size * 0.55, size * 0.12, size * 0.13, size * 0.08, 0, 0, Math.PI * 2);
  ctx.fillStyle = THEME.blush;
  ctx.fill();

  // Bright red lips, puckered at the front, inked.
  ctx.fillStyle = THEME.lips;
  ctx.strokeStyle = VINTAGE.ink;
  ctx.lineWidth = Math.max(1, size * 0.035);
  for (const [dy, rot] of [[-0.1, 0.35], [0.1, -0.35]]) {
    ctx.beginPath();
    ctx.ellipse(size * 0.98, size * dy, size * 0.17, size * 0.11, rot, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Eye with lashes, or a dizzy spiral. From the second bonk it's a black eye.
  const ex = size * 0.45;
  const ey = -size * 0.22;
  if (hurt >= 2) {
    ctx.beginPath();
    ctx.ellipse(ex, ey + size * 0.02, size * 0.27, size * 0.24, 0, 0, Math.PI * 2);
    ctx.fillStyle = THEME.blackEye;
    ctx.fill();
  }
  if (dizzy) {
    ctx.beginPath();
    ctx.arc(ex, ey, size * 0.18, 0, Math.PI * 2);
    ctx.fillStyle = VINTAGE.text;
    ctx.fill();
    ctx.beginPath();
    for (let t = 0; t < 4 * Math.PI; t += 0.3) {
      const rr = (size * 0.16 * t) / (4 * Math.PI);
      const px = ex + Math.cos(t + now * 6) * rr;
      const py = ey + Math.sin(t + now * 6) * rr;
      if (t === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.strokeStyle = VINTAGE.ink;
    ctx.lineWidth = Math.max(1.5, size * 0.05);
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.arc(ex, ey, size * 0.18, 0, Math.PI * 2);
    ctx.fillStyle = VINTAGE.text;
    ctx.fill();
    ctx.strokeStyle = VINTAGE.ink;
    ctx.lineWidth = Math.max(1, size * 0.03);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(ex + size * 0.04, ey, size * 0.11, 0, Math.PI * 2);
    ctx.fillStyle = VINTAGE.ink;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(ex + size * 0.07, ey - size * 0.04, size * 0.04, 0, Math.PI * 2);
    ctx.fillStyle = VINTAGE.text;
    ctx.fill();
    if (hurt >= 2) {
      // A droopy lid over the top half of the eye.
      ctx.beginPath();
      ctx.arc(ex, ey, size * 0.19, Math.PI, 0);
      ctx.closePath();
      ctx.fillStyle = THEME.fishShade;
      ctx.fill();
      ctx.strokeStyle = VINTAGE.ink;
      ctx.stroke();
    }
    ctx.strokeStyle = THEME.lashes;
    ctx.lineWidth = Math.max(1, size * 0.04);
    const lashRise = hurt >= 2 ? 0.02 : 0;
    for (const t of [-0.6, -0.15, 0.3]) {
      ctx.beginPath();
      ctx.moveTo(ex + Math.sin(t) * size * 0.18, ey - Math.cos(t) * size * (0.18 + lashRise));
      ctx.lineTo(ex + Math.sin(t) * size * 0.3, ey - Math.cos(t) * size * (0.3 + lashRise));
      ctx.stroke();
    }
  }

  // A sweat drop once it's been hit.
  if (hurt >= 1) {
    const dx = size * 0.85;
    const dy = -size * 0.7;
    ctx.beginPath();
    ctx.moveTo(dx, dy - size * 0.16);
    ctx.quadraticCurveTo(dx + size * 0.11, dy, dx, dy + size * 0.06);
    ctx.quadraticCurveTo(dx - size * 0.11, dy, dx, dy - size * 0.16);
    ctx.fillStyle = THEME.sweat;
    ctx.fill();
  }

  // White flash right after a bonk.
  if (flash > 0) {
    ctx.beginPath();
    ctx.ellipse(0, 0, size, size * 0.72, 0, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(255,248,230,${0.6 * flash})`;
    ctx.fill();
  }

  // Bumps on the head, one per bonk.
  for (let i = 0; i < hurt; i++) {
    ctx.beginPath();
    ctx.arc(size * (0.05 - i * 0.28), -size * 0.66, size * 0.13, Math.PI, 0);
    ctx.fillStyle = THEME.fishBump;
    ctx.fill();
    ctx.strokeStyle = VINTAGE.ink;
    ctx.lineWidth = Math.max(1, size * 0.03);
    ctx.stroke();
  }

  // The flower, tucked behind the eye; it loses petals as the fish gets bonked.
  drawFlower(ctx, size * 0.05, -size * 0.6, size * 0.3, flower.petal, flower.centre, 5 - hurt);
  ctx.restore();

  // Stars circling the head: one at two bonks, three when dizzy.
  const stars = dizzy ? 3 : hurt >= 2 ? 1 : 0;
  for (let i = 0; i < stars; i++) {
    const a = now * 3 + (i * Math.PI * 2) / 3;
    drawStar(ctx, x + Math.cos(a) * size * 1.2, y - size * 0.9 + Math.sin(a) * size * 0.35, size * 0.18, VINTAGE.text);
  }
}

function drawBruise(ctx: CanvasRenderingContext2D, x: number, y: number, s: number): void {
  ctx.fillStyle = THEME.bruise;
  for (const [dx, dy, k] of [[0, 0, 1], [s * 0.35, -s * 0.2, 0.7], [-s * 0.3, s * 0.15, 0.6]]) {
    ctx.beginPath();
    ctx.ellipse(x + dx, y + dy, s * k, s * k * 0.75, 0.4, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** A band-aid strip of length len, rotated by rot, centred on (x, y). */
function drawBandAid(ctx: CanvasRenderingContext2D, x: number, y: number, len: number, rot: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.beginPath();
  ctx.roundRect(-len / 2, -len * 0.16, len, len * 0.32, len * 0.16);
  ctx.fillStyle = THEME.bandAid;
  ctx.fill();
  ctx.strokeStyle = VINTAGE.ink;
  ctx.lineWidth = Math.max(1, len * 0.04);
  ctx.stroke();
  ctx.beginPath();
  ctx.rect(-len * 0.14, -len * 0.12, len * 0.28, len * 0.24);
  ctx.fillStyle = THEME.bandAidPad;
  ctx.fill();
  ctx.restore();
}

export function drawFlower(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
  petal: string,
  centre: string,
  petals = 5,
): void {
  ctx.fillStyle = petal;
  ctx.strokeStyle = VINTAGE.ink;
  ctx.lineWidth = Math.max(1, s * 0.06);
  for (let i = 0; i < Math.max(2, petals); i++) {
    const a = (i * Math.PI * 2) / 5;
    ctx.beginPath();
    ctx.ellipse(x + Math.cos(a) * s * 0.5, y + Math.sin(a) * s * 0.5, s * 0.42, s * 0.28, a, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(x, y, s * 0.22, 0, Math.PI * 2);
  ctx.fillStyle = centre;
  ctx.fill();
}

export function drawStar(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, color: string): void {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 === 0 ? s : s * 0.45;
    if (i === 0) ctx.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    else ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.strokeStyle = VINTAGE.ink;
  ctx.lineWidth = Math.max(1, s * 0.14);
  ctx.stroke();
}

// ---------------------------------------------------------------------------------------------
// Lettering and the logo
// ---------------------------------------------------------------------------------------------

/** Text with an ink outline, so it reads over water, wood or the film grain at phone size. */
export function inkText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  px: number,
  color: string,
  maxWidth?: number,
): void {
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(2, px * 0.16);
  ctx.strokeStyle = VINTAGE.ink;
  ctx.strokeText(text, x, y, maxWidth);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y, maxWidth);
}

/** A comic "pow" burst: a jagged star, for BONK!. */
export function drawBurst(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, color: string, spin: number): void {
  ctx.beginPath();
  const points = 12;
  for (let i = 0; i < points * 2; i++) {
    const a = spin + (i * Math.PI) / points;
    const rr = i % 2 === 0 ? s : s * (0.62 + 0.08 * ((i * 7) % 3));
    if (i === 0) ctx.moveTo(x + Math.cos(a) * rr * 1.25, y + Math.sin(a) * rr);
    else ctx.lineTo(x + Math.cos(a) * rr * 1.25, y + Math.sin(a) * rr);
  }
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.strokeStyle = VINTAGE.ink;
  ctx.lineWidth = Math.max(2, s * 0.06);
  ctx.stroke();
}

/** Letters set along an arc centred on (cx, cy) at `radius`, reading left to right across the top. */
function arcText(ctx: CanvasRenderingContext2D, text: string, cx: number, cy: number, radius: number, px: number, color: string): void {
  ctx.font = font(px, 800);
  const spacing = px * 0.06;
  const widths = [...text].map((ch) => ctx.measureText(ch).width + spacing);
  const total = widths.reduce((a, b) => a + b, 0) - spacing;
  let a = -Math.PI / 2 - total / radius / 2;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  [...text].forEach((ch, i) => {
    const mid = a + widths[i] / 2 / radius;
    ctx.save();
    ctx.translate(cx + Math.cos(mid) * radius, cy + Math.sin(mid) * radius);
    ctx.rotate(mid + Math.PI / 2);
    inkText(ctx, ch, 0, 0, px, color);
    ctx.restore();
    a += widths[i] / radius;
  });
}

/**
 * The Ringward logo, centred on (x, y) and w wide: a carnival marquee arch of bulbs over an
 * arched red ribbon carrying the name in cream, and a small ink plate under it saying what the
 * game is. Returns its height. Drawn in code; it's the title screen's centrepiece.
 */
export function drawLogo(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, now: number, subtitle = 'FISH IN A BARREL'): number {
  const radius = w * 0.95;
  const band = w * 0.17;
  const span = Math.asin(Math.min(1, (w * 0.44) / radius));
  const cy = y + radius - band * 0.2; // centre of the arch's circle, far below
  const top = -Math.PI / 2;
  ctx.save();

  // Folded tails behind each end of the ribbon.
  for (const side of [-1, 1]) {
    const a = top + side * span;
    const ox = x + Math.cos(a) * (radius - band / 2);
    const oy = cy + Math.sin(a) * (radius - band / 2);
    ctx.save();
    ctx.translate(ox, oy);
    ctx.rotate(a + Math.PI / 2);
    ctx.beginPath();
    ctx.moveTo(side * band * 0.1, -band * 0.42);
    ctx.lineTo(side * band * 1.05, -band * 0.3);
    ctx.lineTo(side * band * 0.75, band * 0.12);
    ctx.lineTo(side * band * 1.05, band * 0.62);
    ctx.lineTo(side * band * 0.1, band * 0.62);
    ctx.closePath();
    ctx.fillStyle = VINTAGE.ribbonFold;
    ctx.fill();
    ctx.strokeStyle = VINTAGE.ink;
    ctx.lineWidth = Math.max(2, band * 0.06);
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.restore();
  }

  // The arched ribbon.
  ctx.beginPath();
  ctx.arc(x, cy, radius, top - span, top + span);
  ctx.arc(x, cy, radius - band, top + span, top - span, true);
  ctx.closePath();
  ctx.fillStyle = VINTAGE.ribbon;
  ctx.fill();
  ctx.strokeStyle = VINTAGE.ink;
  ctx.lineWidth = Math.max(2, band * 0.07);
  ctx.stroke();
  // Cream pinstripes along the ribbon's edges.
  ctx.strokeStyle = VINTAGE.text;
  ctx.lineWidth = Math.max(1, band * 0.025);
  for (const rr of [radius - band * 0.1, radius - band * 0.9]) {
    ctx.beginPath();
    ctx.arc(x, cy, rr, top - span * 0.97, top + span * 0.97);
    ctx.stroke();
  }

  arcText(ctx, 'RINGWARD', x, cy, radius - band * 0.52, band * 0.72, VINTAGE.text);

  // Marquee bulbs on an arch above the ribbon, chasing slowly.
  const bulbs = 13;
  const bulbR = radius + band * 0.32;
  for (let i = 0; i < bulbs; i++) {
    const a = top - span * 0.92 + (i * span * 1.84) / (bulbs - 1);
    const lit = (i + Math.floor(now * 3)) % 3 !== 0;
    ctx.beginPath();
    ctx.arc(x + Math.cos(a) * bulbR, cy + Math.sin(a) * bulbR, band * 0.11, 0, Math.PI * 2);
    ctx.fillStyle = lit ? VINTAGE.bulb : VINTAGE.bulbOff;
    ctx.fill();
    ctx.strokeStyle = VINTAGE.ink;
    ctx.lineWidth = Math.max(1, band * 0.035);
    ctx.stroke();
  }

  // Under the arch: a small ink plate with double cream rules, saying what the game is.
  const plateY = y + band * 1.35;
  const sub = band * 0.3;
  ctx.font = font(sub, 700);
  const plateW = ctx.measureText(subtitle).width + sub * 2.4;
  const plateH = sub * 1.9;
  ctx.beginPath();
  ctx.roundRect(x - plateW / 2, plateY - plateH / 2, plateW, plateH, plateH * 0.2);
  ctx.fillStyle = VINTAGE.ink;
  ctx.fill();
  ctx.strokeStyle = VINTAGE.text;
  ctx.lineWidth = Math.max(1, sub * 0.08);
  ctx.stroke();
  ctx.beginPath();
  ctx.roundRect(x - plateW / 2 + sub * 0.25, plateY - plateH / 2 + sub * 0.25, plateW - sub * 0.5, plateH - sub * 0.5, plateH * 0.12);
  ctx.stroke();
  ctx.fillStyle = VINTAGE.bulb;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(subtitle, x, plateY + sub * 0.05);
  ctx.restore();
  return plateY + plateH / 2 - (y - band * 0.6);
}
