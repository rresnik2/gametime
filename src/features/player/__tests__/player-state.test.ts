import { aspectRatioOf, initialPlayerState, phaseMessage, playerReducer, type PlayerEvent } from '../player-state';

const run = (...events: PlayerEvent[]) => events.reduce(playerReducer, initialPlayerState);

describe('playerReducer', () => {
  it('starts loading and plays after the first frame', () => {
    expect(initialPlayerState.phase).toBe('loading');
    expect(run({ type: 'firstFrame' }).phase).toBe('playing');
  });

  it('keeps the loading cover when "playing" comes before the first frame', () => {
    expect(run({ type: 'playing' }).phase).toBe('loading');
    expect(run({ type: 'playing' }, { type: 'firstFrame' }).phase).toBe('playing');
  });

  it('calls waiting "loading" before the first frame and "buffering" after it', () => {
    expect(run({ type: 'waiting' }).phase).toBe('loading');
    expect(run({ type: 'firstFrame' }, { type: 'waiting' }).phase).toBe('buffering');
    expect(run({ type: 'firstFrame' }, { type: 'waiting' }, { type: 'playing' }).phase).toBe('playing');
  });

  it('pauses only after something has played', () => {
    expect(run({ type: 'paused' }).phase).toBe('loading');
    expect(run({ type: 'firstFrame' }, { type: 'paused' }).phase).toBe('paused');
  });

  it('stays on an error or the end until a new source loads', () => {
    const failed = run({ type: 'firstFrame' }, { type: 'error', detail: 'boom' });
    expect(failed).toMatchObject({ phase: 'error', errorDetail: 'boom' });
    expect(playerReducer(failed, { type: 'playing' }).phase).toBe('error');
    expect(playerReducer(failed, { type: 'ended' }).phase).toBe('error');
    expect(playerReducer(failed, { type: 'load' })).toEqual(initialPlayerState);

    const ended = run({ type: 'firstFrame' }, { type: 'ended' });
    expect(playerReducer(ended, { type: 'waiting' }).phase).toBe('ended');
    expect(playerReducer(ended, { type: 'error' }).phase).toBe('error');
  });
});

describe('phaseMessage', () => {
  it('uses the wording from the ticket for errors and says nothing while playing', () => {
    expect(phaseMessage('error')).toBe('Stream unavailable, swipe for the next one');
    expect(phaseMessage('ended')).toBe('Stream ended');
    expect(phaseMessage('playing')).toBeNull();
    expect(phaseMessage('buffering')).toBeNull();
  });
});

describe('aspectRatioOf', () => {
  it('returns width over height and ignores empty sizes', () => {
    expect(aspectRatioOf(1920, 1080)).toBeCloseTo(16 / 9);
    expect(aspectRatioOf(1080, 1920)).toBeCloseTo(9 / 16);
    expect(aspectRatioOf(0, 0)).toBeNull();
    expect(aspectRatioOf(undefined, 720)).toBeNull();
  });
});
