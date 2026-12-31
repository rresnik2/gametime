import { act, fireEvent, render, screen, userEvent, waitFor } from '@testing-library/react-native';
import { FlatList, Platform } from 'react-native';

import { setLocalFavorites } from '@/features/favorites/store';
import { EndCard, NobodyLive } from '@/features/feed/cold-start';
import { LiveFeed } from '@/features/feed/live-feed';
import { blockUser } from '@/features/safety/api';
import { mockRouter } from '@/test/expo-router';
import { feedRow, usuallyLiveRow } from '@/test/fixtures';
import { renderWithApp } from '@/test/render';
import { fakeSession, fakeSupabase } from '@/test/supabase';

jest.mock('@/lib/supabase', () => jest.requireActual('@/test/supabase').supabaseModule);
jest.mock('expo-router', () => jest.requireActual('@/test/expo-router').expoRouterModule);
jest.mock('@/features/player/stream-player', () => {
  const { View } = jest.requireActual('react-native');
  const { createElement } = jest.requireActual('react');
  // `player:<url>:playing` for the card that plays, `…:paused` for its neighbours.
  return {
    StreamPlayer: ({ uri, active }: { uri: string; active: boolean }) =>
      createElement(View, { testID: `player:${uri}:${active ? 'playing' : 'paused'}` }),
  };
});

describe('cold-start pieces (C0–C2, P2-APP-08)', () => {
  it('C0: says nobody is live, lists who usually is, and offers Go Live', async () => {
    const row = usuallyLiveRow();
    const onFollow = jest.fn();
    const user = userEvent.setup();
    await render(<NobodyLive rows={[row]} onFollow={onFollow} topInset={0} />);

    expect(screen.getByRole('header', { name: "Nobody's live right now" })).toBeOnTheScreen();
    expect(screen.getByText('Most streams start in the evening.')).toBeOnTheScreen();
    expect(screen.getByText('Live 2 h ago · Ringward')).toBeOnTheScreen();

    await user.press(screen.getByRole('button', { name: 'Follow nightowl' }));
    expect(onFollow).toHaveBeenCalledWith(row);
    await user.press(screen.getByRole('button', { name: 'Go live' }));
    expect(mockRouter.navigate).toHaveBeenCalledWith('/go-live');
  });

  it('C0 with nobody to suggest: no "Usually live" section', async () => {
    await render(<NobodyLive rows={[]} onFollow={jest.fn()} topInset={0} />);

    expect(screen.queryByRole('header', { name: 'Usually live' })).not.toBeOnTheScreen();
    expect(screen.queryByText('Most streams start in the evening.')).not.toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Go live' })).toBeOnTheScreen();
  });

  it('C2: lists the streams that are live and jumps back to them', async () => {
    const live = [feedRow(), feedRow({ stream_id: 'stream-2', streamer_username: 'kartqueen', game_name: 'Biosphere' })];
    const onJump = jest.fn();
    const user = userEvent.setup();
    await render(
      <EndCard height={800} live={live} rows={[]} onFollow={jest.fn()} onJump={onJump} topInset={0} />,
    );

    expect(screen.getByRole('header', { name: "You've seen everyone live" })).toBeOnTheScreen();
    expect(screen.getByText('2 streams live right now')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Watch kartqueen, Biosphere' }));
    expect(onJump).toHaveBeenLastCalledWith(1);
    await user.press(screen.getByRole('button', { name: '↑ Back to the first stream' }));
    expect(onJump).toHaveBeenLastCalledWith(0);
  });

  it('C2 with one stream says so in the singular', async () => {
    await render(<EndCard height={800} live={[feedRow()]} rows={[]} onFollow={jest.fn()} onJump={jest.fn()} topInset={0} />);
    expect(screen.getByText('1 stream live right now')).toBeOnTheScreen();
  });
});

describe('Live tab states (P2-APP-04, P2-APP-05, P2-APP-08)', () => {
  /** Renders the Live tab and gives it a phone-sized frame (the list waits for its height). */
  async function renderFeed(session = false) {
    await renderWithApp(<LiveFeed />, { session: session ? fakeSession() : null });
    await fireEvent(await screen.findByLabelText('Loading streams'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 844 } },
    });
  }

  it('shows C0 when nobody is live, with the device’s games for a signed-out viewer', async () => {
    await setLocalFavorites(['game-1', 'game-2', 'game-3']);
    fakeSupabase.onRpc('get_feed', { data: [] });
    fakeSupabase.onRpc('get_usually_live', { data: [usuallyLiveRow()] });
    await renderFeed();

    expect(await screen.findByRole('header', { name: "Nobody's live right now" })).toBeOnTheScreen();
    expect(await screen.findByText('nightowl')).toBeOnTheScreen();
    const feedCall = fakeSupabase.calls.rpc.find((c) => c.name === 'get_feed');
    expect(feedCall?.args).toMatchObject({ mode: 'for_you', favorite_game_ids: ['game-1', 'game-2', 'game-3'] });
  });

  it('ends a short feed with C2 instead of looping', async () => {
    fakeSupabase.onRpc('get_feed', {
      data: [feedRow(), feedRow({ stream_id: 'stream-2', streamer_username: 'kartqueen', title: 'Kart practice' })],
    });
    fakeSupabase.onRpc('get_usually_live', { data: [] });
    await renderFeed();

    expect(await screen.findByText('Ringward speedruns', {}, { timeout: 2000 })).toBeOnTheScreen();
    expect(screen.getByText('1 of 2 live')).toBeOnTheScreen();
    expect(screen.getByText('2 streams live right now')).toBeOnTheScreen();
  });

  it('counts the viewer on the stream on screen (P2-DATA-06)', async () => {
    fakeSupabase.onRpc('get_feed', {
      data: [feedRow(), feedRow({ stream_id: 'stream-2', streamer_username: 'kartqueen', title: 'Kart practice' })],
    });
    fakeSupabase.onRpc('get_usually_live', { data: [] });
    fakeSupabase.onRpc('heartbeat_stream', { data: null });
    await renderFeed();

    expect(await screen.findByText('Ringward speedruns', {}, { timeout: 2000 })).toBeOnTheScreen();
    await waitFor(() => expect(fakeSupabase.calls.rpc.some((c) => c.name === 'heartbeat_stream')).toBe(true));
    const beats = fakeSupabase.calls.rpc.filter((c) => c.name === 'heartbeat_stream');
    expect(beats.map((c) => c.args?.target_stream)).toEqual([feedRow().stream_id]);
    expect(beats[0].args?.anon_key).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('offers to try again when the feed fails to load', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    fakeSupabase.onRpc('get_feed', { error: { message: 'offline' } });
    const user = userEvent.setup();
    await renderFeed();

    expect(await screen.findByText("Couldn't load the feed")).toBeOnTheScreen();
    fakeSupabase.onRpc('get_feed', { data: [feedRow()] });
    fakeSupabase.onRpc('get_usually_live', { data: [] });
    await user.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Ringward speedruns')).toBeOnTheScreen();
    warn.mockRestore();
  });

  it('asks a signed-out viewer to sign up on Following', async () => {
    fakeSupabase.onRpc('get_feed', { data: [] });
    fakeSupabase.onRpc('get_usually_live', { data: [] });
    const user = userEvent.setup();
    await renderFeed();
    await screen.findByRole('header', { name: "Nobody's live right now" });

    await user.press(screen.getByRole('tab', { name: 'Following' }));
    expect(await screen.findByText('Follow streamers to see them here')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Sign up' }));
    expect(mockRouter.push).toHaveBeenCalledWith('/auth/sign-up');
  });

  it('says when nobody the viewer follows is live, and goes back to For You', async () => {
    fakeSupabase.onRpc('get_feed', ({ mode } = {}) => ({ data: mode === 'following' ? [] : [feedRow()] }));
    fakeSupabase.onRpc('get_usually_live', { data: [] });
    const user = userEvent.setup();
    await renderFeed(true);
    await screen.findByText('Ringward speedruns');

    await user.press(screen.getByRole('tab', { name: 'Following' }));
    expect(await screen.findByText('Nobody you follow is live')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Watch For You' }));
    expect(await screen.findByText('Ringward speedruns')).toBeOnTheScreen();
    expect(screen.getByRole('tab', { name: 'For You' })).toBeSelected();
  });

  it('moves to the next stream, in view, when the streamer on screen is blocked (P3-APP-11)', async () => {
    const scrollToOffset = jest.spyOn(FlatList.prototype, 'scrollToOffset');
    fakeSupabase.onRpc('get_feed', {
      data: [1, 2, 3, 4].map((n) =>
        feedRow({ stream_id: `stream-${n}`, streamer_id: `streamer-${n}`, title: `Title ${n}`, playback_url: `https://example.test/stream-${n}.m3u8` }),
      ),
    });
    fakeSupabase.onRpc('get_usually_live', { data: [] });
    fakeSupabase.onRpc('heartbeat_stream', { data: null });
    fakeSupabase.onTable('blocks', { data: [], error: null });
    fakeSupabase.onTable('chat_messages', { data: [] });
    await renderFeed(true);
    await screen.findByText('Title 1');
    // The stream this viewer is counted on (and whose chat is open).
    const watching = () => fakeSupabase.calls.rpc.filter((c) => c.name === 'heartbeat_stream').at(-1)?.args?.target_stream;
    await fireEvent.scroll(screen.root!.queryAll((n) => n.type === 'RCTScrollView')[0], {
      nativeEvent: {
        contentOffset: { x: 0, y: 844 * 2 },
        contentSize: { width: 390, height: 844 * 4 },
        layoutMeasurement: { width: 390, height: 844 },
      },
    });
    await waitFor(() => expect(watching()).toBe('stream-3'));

    // The card on screen goes: the next one takes its place, at the same offset.
    await act(async () => blockUser('user-1', 'streamer-3'));
    await waitFor(() => expect(scrollToOffset).toHaveBeenLastCalledWith({ offset: 844 * 2, animated: false }));
    await waitFor(() => expect(watching()).toBe('stream-4'));
    // A card above goes: the one on screen stays, one place up.
    await act(async () => blockUser('user-1', 'streamer-1'));
    await waitFor(() => expect(scrollToOffset).toHaveBeenLastCalledWith({ offset: 844, animated: false }));
    expect(watching()).toBe('stream-4');
    // The last card goes: the one before it.
    await act(async () => blockUser('user-1', 'streamer-4'));
    await waitFor(() => expect(scrollToOffset).toHaveBeenLastCalledWith({ offset: 0, animated: false }));
    await waitFor(() => expect(watching()).toBe('stream-2'));
    scrollToOffset.mockRestore();
  });

  describe('another page over the feed on web, which hides it (its height becomes 0)', () => {
    const list = () => screen.root!.queryAll((n) => n.type === 'RCTScrollView')[0];
    // The view that measures the feed is the one around the list, its header and its sheets.
    const measure = (height: number) =>
      fireEvent(screen.getByRole('tab', { name: 'For You' }), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 390, height } } });
    const scrollTo = (y: number, height = 844) =>
      fireEvent.scroll(list(), {
        nativeEvent: {
          contentOffset: { x: 0, y },
          contentSize: { width: 390, height: height * 4 },
          layoutMeasurement: { width: 390, height },
        },
      });
    const playing = (n: number) => screen.queryByTestId(`player:https://example.test/stream-${n}.m3u8:playing`);
    const watching = () => fakeSupabase.calls.rpc.filter((c) => c.name === 'heartbeat_stream').at(-1)?.args?.target_stream;

    async function openAt(n: number) {
      fakeSupabase.onRpc('get_feed', {
        data: [1, 2, 3, 4].map((n) =>
          feedRow({ stream_id: `stream-${n}`, streamer_id: `streamer-${n}`, title: `Title ${n}`, playback_url: `https://example.test/stream-${n}.m3u8` }),
        ),
      });
      fakeSupabase.onRpc('get_usually_live', { data: [] });
      fakeSupabase.onRpc('heartbeat_stream', { data: null });
      fakeSupabase.onTable('blocks', { data: [], error: null });
      fakeSupabase.onTable('chat_messages', { data: [] });
      await renderFeed(true);
      await screen.findByText('Title 1');
      await scrollTo(844 * (n - 1));
      await waitFor(() => expect(watching()).toBe(`stream-${n}`));
    }

    it('comes back to the stream that was on screen', async () => {
      const scrollToOffset = jest.spyOn(FlatList.prototype, 'scrollToOffset');
      await openAt(2);
      const before = list();

      // The late "scroll ended" event of the swipe, read from a list that's hidden by now. It can
      // come before or after the feed is measured.
      await scrollTo(0, 0);
      await measure(0);
      await scrollTo(0, 0);
      expect(screen.queryByLabelText('Loading streams')).not.toBeOnTheScreen();
      expect(playing(2)).toBeOnTheScreen();
      expect(scrollToOffset).not.toHaveBeenCalled();

      const dispatchEvent = jest.fn();
      const node = jest.spyOn(FlatList.prototype, 'getScrollableNode').mockReturnValue({ dispatchEvent });
      const os = jest.replaceProperty(Platform, 'OS', 'web');
      await measure(844);
      os.restore();
      node.mockRestore();
      expect(list()).toBe(before);
      expect(scrollToOffset).toHaveBeenLastCalledWith({ offset: 844, animated: false });
      // FlatList is told to read its position again, or it would draw the cards around the top.
      expect(dispatchEvent).toHaveBeenCalledWith(expect.objectContaining({ type: 'scroll' }));
      await scrollTo(844);
      expect(playing(2)).toBeOnTheScreen();
      expect(watching()).toBe('stream-2');
      // Swiping works again.
      await scrollTo(0);
      expect(playing(1)).toBeOnTheScreen();
      scrollToOffset.mockRestore();
    });

    it('lines up with the stream on screen when the list changed meanwhile', async () => {
      const scrollToOffset = jest.spyOn(FlatList.prototype, 'scrollToOffset');
      await openAt(3);

      await measure(0);
      await act(async () => blockUser('user-1', 'streamer-1'));
      // That block moves the list on the next frame, which does nothing while it's hidden.
      await waitFor(() => expect(scrollToOffset).toHaveBeenCalled());
      scrollToOffset.mockClear();
      await measure(844);
      expect(scrollToOffset).toHaveBeenLastCalledWith({ offset: 844, animated: false });
      expect(playing(3)).toBeOnTheScreen();
      scrollToOffset.mockRestore();
    });
  });

  // The 5 s countdown itself, and that it moves on only once, are in stream-card.test.tsx; here
  // the viewer presses "Next stream" on the last card, which does the same as the countdown.
  describe('a stream ending on the last card (P2-VID-03)', () => {
    const ended = (id: string) => act(async () => fakeSupabase.realtime('streams', 'UPDATE', { id, status: 'ended' }));
    const swipeTo = (index: number) =>
      fireEvent.scroll(screen.root!.queryAll((n) => n.type === 'RCTScrollView')[0], {
        nativeEvent: {
          contentOffset: { x: 0, y: 844 * index },
          contentSize: { width: 390, height: 844 * 3 },
          layoutMeasurement: { width: 390, height: 844 },
        },
      });
    const playing = (n: number) => screen.queryByTestId(`player:https://example.test/stream-${n}.m3u8:playing`);

    it('reloads the feed and starts it at its top card, which is the one that plays', async () => {
      const scrollToOffset = jest.spyOn(FlatList.prototype, 'scrollToOffset');
      fakeSupabase.onRpc('get_feed', {
        data: [feedRow(), feedRow({ stream_id: 'stream-2', title: 'Kart practice', playback_url: 'https://example.test/stream-2.m3u8' })],
      });
      fakeSupabase.onRpc('get_usually_live', { data: [] });
      const user = userEvent.setup();
      await renderFeed();
      await screen.findByText('Kart practice');

      await swipeTo(1);
      expect(playing(2)).toBeOnTheScreen();
      fakeSupabase.onRpc('get_feed', {
        data: [
          feedRow({ stream_id: 'stream-3', title: 'Biosphere omens', playback_url: 'https://example.test/stream-3.m3u8' }),
          feedRow({ stream_id: 'stream-4', title: 'Duo night', playback_url: 'https://example.test/stream-4.m3u8' }),
        ],
      });
      scrollToOffset.mockClear();
      await ended('stream-2');
      await user.press(screen.getByRole('button', { name: 'Next stream' }));

      expect(await screen.findByText('Biosphere omens')).toBeOnTheScreen();
      expect(playing(3)).toBeOnTheScreen();
      // The list is back at the top, where that card is, not still at the second card.
      expect(scrollToOffset).toHaveBeenLastCalledWith({ offset: 0, animated: false });
      scrollToOffset.mockRestore();
    });

    it('stays on "Stream ended" when the feed can\'t reload', async () => {
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
      fakeSupabase.onRpc('get_feed', { data: [feedRow()] });
      fakeSupabase.onRpc('get_usually_live', { data: [] });
      const user = userEvent.setup();
      await renderFeed();
      await screen.findByText('Ringward speedruns');

      fakeSupabase.onRpc('get_feed', { error: { message: 'offline' } });
      await ended('stream-1');
      await user.press(screen.getByRole('button', { name: 'Next stream' }));
      // Realtime keeps re-rendering the feed; nothing may retry on its own.
      for (let n = 0; n < 5; n++) {
        await act(async () => fakeSupabase.realtime('streams', 'UPDATE', { id: 'stream-1', status: 'ended', viewer_count: n }));
      }

      expect(fakeSupabase.calls.rpc.filter((c) => c.name === 'get_feed')).toHaveLength(2);
      expect(screen.getByText('Stream ended')).toBeOnTheScreen();
      warn.mockRestore();
    });
  });
});
