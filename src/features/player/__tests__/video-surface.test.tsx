import { render } from '@testing-library/react-native';
import { Platform } from 'react-native';

import type { VideoSurfaceProps } from '@/features/player/types';
import { VideoSurface } from '@/features/player/video-surface';

type FakePlayer = {
  play: jest.Mock;
  pause: jest.Mock;
  muted: boolean;
  bufferOptions?: { preferredForwardBufferDuration?: number };
};

// expo-video needs its native module; the surface only decides what to tell the player.
let mockPlayer: FakePlayer;
jest.mock('expo-video', () => {
  const { useRef } = jest.requireActual('react');
  return {
    useVideoPlayer: (_source: unknown, setup?: (player: FakePlayer) => void) => {
      const ref = useRef(null);
      if (!ref.current) {
        mockPlayer = { play: jest.fn(), pause: jest.fn(), muted: false };
        ref.current = mockPlayer;
        setup?.(mockPlayer);
      }
      return ref.current;
    },
    VideoView: () => null,
  };
});
jest.mock('expo', () => ({ useEventListener: jest.fn() }));

const props = (active: boolean): VideoSurfaceProps => ({
  uri: 'https://example.test/live.m3u8',
  active,
  muted: true,
  playRequest: 0,
  contentFit: 'cover',
  onEvent: jest.fn(),
  onAutoplayBlocked: jest.fn(),
  onAspectRatio: jest.fn(),
});

describe('native video surface buffering (P2-VID-02, #25)', () => {
  afterEach(() => jest.restoreAllMocks());

  it('on Android, keeps a preloading player to a short buffer and gives it more once on screen', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    const view = await render(<VideoSurface {...props(false)} />);
    expect(mockPlayer.bufferOptions).toEqual({ preferredForwardBufferDuration: 4 });
    expect(mockPlayer.play).not.toHaveBeenCalled();

    await view.rerender(<VideoSurface {...props(true)} />);
    expect(mockPlayer.bufferOptions).toEqual({ preferredForwardBufferDuration: 20 });
    expect(mockPlayer.play).toHaveBeenCalled();

    await view.rerender(<VideoSurface {...props(false)} />);
    expect(mockPlayer.bufferOptions).toEqual({ preferredForwardBufferDuration: 4 });
    expect(mockPlayer.pause).toHaveBeenCalled();
  });

  it('leaves buffering to the player on iOS', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    const view = await render(<VideoSurface {...props(false)} />);
    await view.rerender(<VideoSurface {...props(true)} />);
    expect(mockPlayer.bufferOptions).toBeUndefined();
    expect(mockPlayer.play).toHaveBeenCalled();
  });
});
