/**
 * Dev-only measurement for P2-VID-02 (#25): the time from a card becoming the one on screen to
 * its video playing. The feed starts the clock when the active card changes (the swipe has
 * settled) and stops it when that card's player first reports 'playing'.
 */
export type FirstFrameTimer = {
  /** The card `id` is now on screen and allowed to play. */
  start(id: string): void;
  /** The card `id` reports playing; returns the time since `start` the first time, else undefined. */
  playing(id: string): number | undefined;
  samples(): number[];
  reset(): void;
};

export function createFirstFrameTimer(now: () => number): FirstFrameTimer {
  let pending: { id: string; at: number } | undefined;
  let samples: number[] = [];
  return {
    start(id) {
      pending = { id, at: now() };
    },
    playing(id) {
      if (!pending || pending.id !== id) return undefined;
      const ms = now() - pending.at;
      pending = undefined;
      samples.push(ms);
      return ms;
    },
    samples: () => [...samples],
    reset() {
      pending = undefined;
      samples = [];
    },
  };
}

export type TimingSummary = { count: number; median: number; p90: number; max: number };

/** Nearest-rank percentiles, rounded to whole milliseconds. */
export function summarize(samples: number[]): TimingSummary | undefined {
  if (samples.length === 0) return undefined;
  const sorted = [...samples].sort((a, b) => a - b);
  const rank = (p: number) => sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)];
  return {
    count: sorted.length,
    median: Math.round(rank(0.5)),
    p90: Math.round(rank(0.9)),
    max: Math.round(sorted[sorted.length - 1]),
  };
}
