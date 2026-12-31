import * as Haptics from 'expo-haptics';

import { setFollowing } from '../api';
import { toggleFollow } from '../follow';

jest.mock('../api', () => ({ setFollowing: jest.fn() }));
jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(() => Promise.resolve()),
  ImpactFeedbackStyle: { Light: 'light' },
}));

const save = setFollowing as jest.MockedFunction<typeof setFollowing>;

/** A write that finishes when the test says so. */
function heldWrite() {
  let finish!: (error?: Error) => void;
  save.mockImplementationOnce(
    () => new Promise<void>((resolve, reject) => (finish = (error) => (error ? reject(error) : resolve()))),
  );
  return (error?: Error) => finish(error);
}

beforeEach(() => jest.clearAllMocks());

describe('toggleFollow (P3-APP-07)', () => {
  it('shows the change and taps the phone at once, then saves it', async () => {
    const apply = jest.fn();
    save.mockResolvedValueOnce();
    expect(await toggleFollow('me', 'alice', true, apply)).toBe(true);
    expect(apply.mock.calls).toEqual([[true]]);
    expect(Haptics.impactAsync).toHaveBeenCalledWith('light');
    expect(save).toHaveBeenCalledWith('me', 'alice', true);
  });

  it('goes back if the write fails', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const apply = jest.fn();
    save.mockRejectedValueOnce(new Error('offline'));
    await toggleFollow('me', 'alice', true, apply);
    expect(apply.mock.calls).toEqual([[true], [false]]);
    warn.mockRestore();
  });

  it('ignores a second tap on the same streamer until the first write is saved', async () => {
    const finish = heldWrite();
    const apply = jest.fn();
    const first = toggleFollow('me', 'alice', true, apply);
    // The double tap: an unfollow while the follow is still being written.
    expect(await toggleFollow('me', 'alice', false, apply)).toBe(false);
    // Another streamer isn't held up.
    save.mockResolvedValueOnce();
    expect(await toggleFollow('me', 'bob', true, jest.fn())).toBe(true);
    finish();
    expect(await first).toBe(true);
    expect(apply.mock.calls).toEqual([[true]]);
    expect(save).toHaveBeenCalledTimes(2);

    // Once saved, the next tap goes through.
    save.mockResolvedValueOnce();
    expect(await toggleFollow('me', 'alice', false, apply)).toBe(true);
  });

  it('frees the streamer after a failed write too', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    save.mockRejectedValueOnce(new Error('offline'));
    await toggleFollow('me', 'alice', true, jest.fn());
    save.mockResolvedValueOnce();
    expect(await toggleFollow('me', 'alice', true, jest.fn())).toBe(true);
    warn.mockRestore();
  });
});
