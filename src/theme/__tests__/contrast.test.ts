import { colors } from '@/theme/tokens';

type Rgb = [number, number, number];

const hex = (color: string): Rgb => [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16)) as Rgb;

/** `top` at `alpha` over `under`. */
const over = (top: Rgb, alpha: number, under: Rgb): Rgb => top.map((v, i) => v * alpha + under[i] * (1 - alpha)) as Rgb;

const luminance = (rgb: Rgb): number => {
  const [r, g, b] = rgb.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/** WCAG 2.2's contrast ratio. AA asks 4.5 for text and 3 for icons. */
const contrast = (a: Rgb, b: Rgb): number => {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
};

const WHITE: Rgb = [255, 255, 255];
const [r, g, b, scrimAlpha] = colors.scrim.match(/[\d.]+/g)!.map(Number);
/** `scrim` over the worst video there is: a white one. */
const scrimOnWhite = over([r, g, b], scrimAlpha, WHITE);

it('measures as WCAG does', () => {
  expect(contrast(WHITE, [0, 0, 0])).toBeCloseTo(21);
  expect(contrast(WHITE, hex('#777777'))).toBeCloseTo(4.48, 2);
});

describe.each(['background', 'surface', 'surfaceRaised'] as const)('text on %s', (background) => {
  it.each(['text', 'textSecondary', 'primaryText', 'live', 'mint'] as const)('%s reads', (color) => {
    expect(contrast(hex(colors[color]), hex(colors[background]))).toBeGreaterThanOrEqual(4.5);
  });
});

it.each(['primaryFill', 'liveFill'] as const)('white text on %s reads', (fill) => {
  expect(contrast(WHITE, hex(colors[fill]))).toBeGreaterThanOrEqual(4.5);
});

describe('on the scrim over a white video', () => {
  it.each(['text', 'textSecondaryOnVideo', 'primaryOnVideo', 'mint'] as const)('%s reads', (color) => {
    expect(contrast(hex(colors[color]), scrimOnWhite)).toBeGreaterThanOrEqual(4.5);
  });

  it('shows the sent heart', () => {
    expect(contrast(hex(colors.liveOnVideo), scrimOnWhite)).toBeGreaterThanOrEqual(3);
  });

  it('keeps the game chip readable in any game color', () => {
    // game-chip.tsx tints with the color at 33 (20%); white is the worst one.
    expect(contrast(WHITE, over(WHITE, 0x33 / 255, scrimOnWhite))).toBeGreaterThanOrEqual(4.5);
  });
});
