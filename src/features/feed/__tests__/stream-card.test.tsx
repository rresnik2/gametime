import { act, render, screen, userEvent } from '@testing-library/react-native';

import { ENDED_ADVANCE_SECONDS, StreamCard } from '@/features/feed/stream-card';
import type { FeedItem } from '@/features/feed/feed-list';
import { feedRow } from '@/test/fixtures';

jest.mock('expo-router', () => jest.requireActual('@/test/expo-router').expoRouterModule);

type PlayerProps = {
  uri: string;
  active: boolean;
  muted: boolean;
  contentFit?: string;
  showMuteControl?: boolean;
  onAspectRatio?: (ratio: number) => void;
  onPhaseChange?: (phase: string) => void;
};

// The real player needs expo-video's native view; the card only decides what it should do.
const mockPlayer = jest.fn<void, [PlayerProps]>();
jest.mock('@/features/player/stream-player', () => {
  const { View } = jest.requireActual('react-native');
  const { createElement } = jest.requireActual('react');
  return {
    StreamPlayer: (props: PlayerProps) => {
      mockPlayer(props);
      return createElement(View, { testID: 'player' });
    },
  };
});

const lastPlayer = () => mockPlayer.mock.calls[mockPlayer.mock.calls.length - 1][0];

function renderCard(item: FeedItem = feedRow(), overrides: Partial<Parameters<typeof StreamCard>[0]> = {}) {
  const props = {
    item,
    height: 800,
    active: true,
    mounted: true,
    playbackAllowed: true,
    muted: true,
    onMutedChange: jest.fn(),
    bottomInset: 0,
    reducedMotion: false,
    onFollow: jest.fn(),
    onOpenProfile: jest.fn(),
    onEnded: jest.fn(),
    onAdvance: jest.fn(),
    ...overrides,
  };
  return { props, result: render(<StreamCard {...props} />) };
}

describe('feed card (W1, P2-APP-04)', () => {
  beforeEach(() => mockPlayer.mockClear());

  it('shows the streamer, the title and the game', async () => {
    await renderCard().result;

    expect(screen.getByText('pixelpilot')).toBeOnTheScreen();
    expect(screen.getByText('Ringward speedruns')).toBeOnTheScreen();
    expect(screen.getByText('Ringward')).toBeOnTheScreen();
  });

  it('opens the mini-profile from the avatar or name', async () => {
    const item = feedRow();
    const { props, result } = renderCard(item);
    await result;
    await userEvent.setup().press(screen.getByRole('button', { name: "pixelpilot's profile" }));
    expect(props.onOpenProfile).toHaveBeenCalledWith(item);
  });

  it('labels Follow by state and passes the stream up', async () => {
    const item = feedRow();
    const { props, result } = renderCard(item);
    await result;
    await userEvent.setup().press(screen.getByRole('button', { name: 'Follow pixelpilot' }));
    expect(props.onFollow).toHaveBeenCalledWith(item);

    await renderCard(feedRow({ is_followed: true })).result;
    expect(screen.getByRole('button', { name: 'Following pixelpilot' })).toBeSelected();
  });

  it('turns the sound on from the rail', async () => {
    const { props, result } = renderCard();
    await result;
    await userEvent.setup().press(screen.getByRole('button', { name: 'Turn sound on' }));
    expect(props.onMutedChange).toHaveBeenCalledWith(false);
  });

  describe('the player (P2-VID-02)', () => {
    it('plays the stream while the card is on screen', async () => {
      await renderCard().result;
      expect(lastPlayer()).toMatchObject({ uri: 'https://example.test/stream-1.m3u8', active: true, muted: true });
    });

    it('is mounted but paused next to the visible card', async () => {
      await renderCard(feedRow(), { active: false }).result;
      expect(lastPlayer().active).toBe(false);
    });

    it('pauses while playback is not allowed (another tab, app in the background)', async () => {
      await renderCard(feedRow(), { playbackAllowed: false }).result;
      expect(lastPlayer().active).toBe(false);
    });

    it('has no player when the card is far from the screen', async () => {
      await renderCard(feedRow(), { mounted: false }).result;
      expect(screen.queryByTestId('player')).not.toBeOnTheScreen();
    });

    it('reports the end of the stream when the player reaches it', async () => {
      const { props, result } = renderCard();
      await result;
      await act(async () => lastPlayer().onPhaseChange?.('ended'));
      expect(props.onEnded).toHaveBeenCalledWith('stream-1');
    });
  });

  describe('stream ended (P2-VID-03)', () => {
    afterEach(() => jest.useRealTimers());

    it('replaces the video with "Stream ended" and counts down to the next stream', async () => {
      jest.useFakeTimers();
      const { props, result } = renderCard(feedRow({ ended: true }));
      await result;

      expect(screen.getByText('Stream ended')).toBeOnTheScreen();
      expect(screen.queryByTestId('player')).not.toBeOnTheScreen();
      expect(screen.getByText(`pixelpilot is offline now. Next stream in ${ENDED_ADVANCE_SECONDS} s.`)).toBeOnTheScreen();

      for (let s = 0; s < ENDED_ADVANCE_SECONDS; s++) {
        await act(async () => {
          jest.advanceTimersByTime(1000);
        });
      }
      expect(props.onAdvance).toHaveBeenCalledTimes(1);
    });

    // The feed re-renders on every Realtime update and hands down a new onAdvance each time.
    it('keeps counting, and moves on only once, while the feed re-renders', async () => {
      jest.useFakeTimers();
      const { props, result } = renderCard(feedRow({ ended: true }));
      await result;
      const advances = [props.onAdvance as jest.Mock];
      const rerenderWithNewCallback = async () => {
        const onAdvance = jest.fn();
        advances.push(onAdvance);
        await screen.rerender(<StreamCard {...props} onAdvance={onAdvance} />);
      };

      // A re-render every half second must not restart the 1 s tick.
      for (let t = 0; t < (ENDED_ADVANCE_SECONDS + 1) * 2; t++) {
        await rerenderWithNewCallback();
        await act(async () => {
          jest.advanceTimersByTime(500);
        });
      }
      const calls = () => advances.reduce((n, fn) => n + fn.mock.calls.length, 0);
      expect(calls()).toBe(1);

      // Nor may later re-renders (the next stream failing to load, say) call it again.
      for (let t = 0; t < 5; t++) {
        await rerenderWithNewCallback();
        await act(async () => {
          jest.advanceTimersByTime(1000);
        });
      }
      expect(calls()).toBe(1);
    });

    it('waits for the viewer when reduced motion is on', async () => {
      jest.useFakeTimers();
      const { props, result } = renderCard(feedRow({ ended: true }), { reducedMotion: true });
      await result;

      expect(screen.getByText('pixelpilot is offline now.')).toBeOnTheScreen();
      await act(async () => {
        jest.advanceTimersByTime(10_000);
      });
      expect(props.onAdvance).not.toHaveBeenCalled();
    });

    it('moves on, or follows, from the buttons', async () => {
      const item = feedRow({ ended: true });
      const { props, result } = renderCard(item, { active: false });
      await result;
      const user = userEvent.setup();

      await user.press(screen.getByRole('button', { name: 'Next stream' }));
      expect(props.onAdvance).toHaveBeenCalled();
      // Only the overlay's Follow: the rail's is covered, so screen readers skip it too.
      await user.press(screen.getByRole('button', { name: 'Follow pixelpilot' }));
      expect(props.onFollow).toHaveBeenCalledWith(item);
      expect(screen.queryByRole('button', { name: 'Turn sound on' })).not.toBeOnTheScreen();
    });
  });
});

describe('chat on the card (P3-APP-05)', () => {
  const chat = {
    messages: [],
    arrivedAt: new Map<number, number>(),
    status: 'ready' as const,
    signedIn: true,
    send: jest.fn(async () => ({ ok: true as const })),
    retry: jest.fn(),
  };

  it('the on-screen card has a Chat button on the rail that opens chat', async () => {
    const onChatOpenChange = jest.fn();
    const { result } = renderCard(feedRow(), { chat, onChatOpenChange });
    await result;
    await userEvent.setup().press(screen.getByRole('button', { name: 'Chat' }));
    expect(onChatOpenChange).toHaveBeenCalledWith(true);
  });

  it('open: the panel shows over the card and closes again', async () => {
    const onChatOpenChange = jest.fn();
    const { result } = renderCard(feedRow(), { chat, chatOpen: true, onChatOpenChange });
    await result;
    expect(screen.getByRole('header', { name: 'Chat' })).toBeOnTheScreen();
    await userEvent.setup().press(screen.getByRole('button', { name: 'Close chat' }));
    expect(onChatOpenChange).toHaveBeenCalledWith(false);
  });

  it.each([
    ['docked beside the feed', { chat, chatDocked: true }],
    ['not the card on screen (no chat)', {}],
  ])('%s: no chat on the card', async (_, overrides) => {
    await renderCard(feedRow(), overrides).result;
    expect(screen.queryByRole('button', { name: 'Chat' })).not.toBeOnTheScreen();
  });
});

describe('wide screens (P2-APP-09)', () => {
  const card = () => screen.getByTestId(`feed-card-${feedRow().stream_id}`);
  const portrait = feedRow({ orientation: 'portrait' });
  const landscape = feedRow({ orientation: 'landscape' });

  it('shows a whole portrait stream in a 9:16 card', async () => {
    await renderCard(portrait, { framed: true }).result;
    expect(card()).toHaveStyle({ width: 450, height: 800, alignSelf: 'center' });
    expect(lastPlayer().contentFit).toBe('contain');
  });

  it('keeps the card as wide as a phone in a short window, so its controls fit', async () => {
    await renderCard(portrait, { framed: true, height: 390 }).result;
    expect(card()).toHaveStyle({ width: 360 });
  });

  it('gives a landscape stream the whole width', async () => {
    await renderCard(landscape, { framed: true }).result;
    expect(card()).toHaveStyle({ width: '100%' });
    expect(lastPlayer().contentFit).toBe('contain');
  });

  it("follows the video's real shape over what the streamer picked", async () => {
    await renderCard(landscape, { framed: true }).result;
    await act(async () => lastPlayer().onAspectRatio?.(9 / 16));
    expect(card()).toHaveStyle({ width: 450 });
  });

  it('still fills a phone with a portrait stream', async () => {
    await renderCard(portrait).result;
    expect(card()).toHaveStyle({ width: '100%' });
    expect(lastPlayer().contentFit).toBe('cover');
  });
});

describe('desktop layout (hi-fi X1)', () => {
  beforeEach(() => mockPlayer.mockClear());
  const stage = { width: 700, topInset: 0 };

  it('has the sound control and the live count on the video, not in the row', async () => {
    await renderCard(feedRow({ viewer_count: 12 }), { framed: true, stage }).result;
    expect(lastPlayer().showMuteControl).toBe(true);
    expect(screen.queryByRole('button', { name: 'Turn sound on' })).not.toBeOnTheScreen();
    expect(screen.getByText('12')).toBeOnTheScreen();
  });

  it('keeps every other action working', async () => {
    const item = feedRow();
    const onMore = jest.fn();
    const { props, result } = renderCard(item, { framed: true, stage, onMore });
    await result;
    const user = userEvent.setup();
    await user.press(screen.getByRole('button', { name: 'Follow pixelpilot' }));
    await user.press(screen.getByRole('button', { name: "pixelpilot's profile" }));
    await user.press(screen.getByRole('button', { name: 'More' }));
    expect(props.onFollow).toHaveBeenCalledWith(item);
    expect(props.onOpenProfile).toHaveBeenCalledWith(item);
    expect(onMore).toHaveBeenCalledWith(item);
  });

  it('gives the card the whole column, for a portrait stream too', async () => {
    const item = feedRow({ orientation: 'portrait' });
    await renderCard(item, { framed: true, stage }).result;
    expect(screen.getByTestId(`feed-card-${item.stream_id}`)).not.toHaveStyle({ width: 450 });
  });
});
