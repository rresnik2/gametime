import { createFirstFrameTimer, summarize } from '../first-frame-timer';

describe('first-frame timer', () => {
  it('measures from start to the same card playing, once', () => {
    let t = 0;
    const timer = createFirstFrameTimer(() => t);
    timer.start('a');
    t = 120;
    expect(timer.playing('a')).toBe(120);
    t = 500;
    // The player reports 'playing' again (a re-render or after buffering): not a new sample.
    expect(timer.playing('a')).toBeUndefined();
    expect(timer.samples()).toEqual([120]);
  });

  it("ignores a card that isn't the one just swiped to", () => {
    let t = 0;
    const timer = createFirstFrameTimer(() => t);
    timer.start('a');
    timer.start('b');
    t = 80;
    expect(timer.playing('a')).toBeUndefined();
    expect(timer.playing('b')).toBe(80);
  });

  it('resets', () => {
    let t = 0;
    const timer = createFirstFrameTimer(() => t);
    timer.start('a');
    timer.reset();
    t = 10;
    expect(timer.playing('a')).toBeUndefined();
    expect(timer.samples()).toEqual([]);
  });
});

describe('summarize', () => {
  it('is undefined with no samples', () => {
    expect(summarize([])).toBeUndefined();
  });

  it('gives nearest-rank median, p90 and max', () => {
    expect(summarize([50, 10, 40, 30, 20, 60, 70, 80, 90, 100.4])).toEqual({
      count: 10,
      median: 50,
      p90: 90,
      max: 100,
    });
  });
});
