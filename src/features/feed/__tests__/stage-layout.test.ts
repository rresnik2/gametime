import { stageFits, videoBox } from '@/features/feed/stage-layout';

describe('desktop layout (hi-fi X1)', () => {
  it('needs room for the video and the row', () => {
    expect(stageFits(700, 800)).toBe(true);
    expect(stageFits(444, 768)).toBe(false);
    expect(stageFits(1340, 390)).toBe(false);
  });

  it.each([
    ['landscape', { width: 700, height: 800 }, true, 16 / 9],
    ['landscape in a short window', { width: 1340, height: 600 }, true, 16 / 9],
    ['portrait', { width: 700, height: 800 }, false, 9 / 16],
    ['portrait in a tall, narrow column', { width: 560, height: 2000 }, false, 9 / 16],
  ])('keeps the shape, centered and inside the card: %s', (_, card, landscape, ratio) => {
    const box = videoBox(card, 0, landscape);
    expect(box.width / box.height).toBeCloseTo(ratio, 1);
    expect(Math.abs(box.left * 2 + box.width - card.width)).toBeLessThanOrEqual(1);
    expect(box.left).toBeGreaterThanOrEqual(0);
    // The details under it still fit.
    expect(box.top + box.height).toBeLessThanOrEqual(card.height - 140);
  });

  it('starts under the safe area', () => {
    const card = { width: 700, height: 800 };
    expect(videoBox(card, 24, true).top).toBe(videoBox(card, 0, true).top + 24);
  });
});
