import { act, fireEvent, screen, userEvent, waitFor } from '@testing-library/react-native';


import { FEED_PAGE_SIZE } from '@/features/feed/api';
import { LiveFeed } from '@/features/feed/live-feed';
import { mockRouter, setSearchParams } from '@/test/expo-router';
import { feedRow } from '@/test/fixtures';
import { renderWithApp } from '@/test/render';
import { fakeSupabase } from '@/test/supabase';

jest.mock('@/lib/supabase', () => jest.requireActual('@/test/supabase').supabaseModule);
jest.mock('expo-router', () => jest.requireActual('@/test/expo-router').expoRouterModule);
jest.mock('@/features/player/stream-player', () => {
  const { View } = jest.requireActual('react-native');
  const { createElement } = jest.requireActual('react');
  return {
    StreamPlayer: ({ uri, active }: { uri: string; active: boolean }) =>
      createElement(View, { testID: `player:${uri}:${active ? 'playing' : 'paused'}` }),
  };
});

const KART = { id: 'g-kart', name: 'Kart Racing', slug: 'kart-racing' };
const row = (n: number) =>
  feedRow({ stream_id: `s${n}`, streamer_id: `u${n}`, streamer_username: `user${n}`, game_id: KART.id, playback_url: `https://x.test/${n}.m3u8`, next_cursor: `c${n}` });

async function renderFeed() {
  const view = await renderWithApp(<LiveFeed game={KART} />);
  const root = view.root!;
  // The feed sizes its cards from the first view that reports a layout.
  const host = root.queryAll((n) => typeof n.props.onLayout === 'function')[0];
  await fireEvent(host, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 800 } } });
  return view;
}


beforeEach(() => {
  fakeSupabase.onTable('chat_messages', { data: [] });
  fakeSupabase.onRpc('heartbeat', { data: null });
});

it("shows only that game's streams, with the way back in place of the toggle", async () => {
  fakeSupabase.onRpc('get_live_streams', { data: [row(1), row(2)] });
  const user = userEvent.setup();
  await renderFeed();
  expect(await screen.findByTestId('player:https://x.test/1.m3u8:playing')).toBeOnTheScreen();
  expect(fakeSupabase.calls.rpc.find((c) => c.name === 'get_live_streams')?.args).toMatchObject({ game: 'g-kart' });
  expect(fakeSupabase.calls.rpc.some((c) => c.name === 'get_feed' || c.name === 'get_usually_live')).toBe(false);
  expect(screen.queryByRole('tab', { name: 'For You' })).toBeNull();
  expect(screen.getByText('· 1 of 2')).toBeOnTheScreen();

  mockRouter.canGoBack.mockImplementation(() => true);
  await user.press(screen.getAllByRole('button', { name: 'Back to Kart Racing' })[0]);
  expect(mockRouter.back).toHaveBeenCalled();
});

it('goes to the game page when it was opened from a link, with nothing to go back to', async () => {
  fakeSupabase.onRpc('get_live_streams', { data: [row(1)] });
  const user = userEvent.setup();
  await renderFeed();
  await user.press((await screen.findAllByRole('button', { name: 'Back to Kart Racing' }))[0]);
  expect(mockRouter.replace).toHaveBeenCalledWith({ pathname: '/game/[slug]', params: { slug: 'kart-racing' } });
});

it("doesn't claim a total while there are more pages", async () => {
  const first = Array.from({ length: FEED_PAGE_SIZE }, (_, i) => row(i + 1));
  fakeSupabase.onRpc('get_live_streams', (args) => (args?.cursor ? new Promise(() => undefined) : { data: first }));
  await renderFeed();
  expect(await screen.findByText('· 1')).toBeOnTheScreen();
  expect(screen.queryByText("That's everyone playing Kart Racing")).toBeNull();
});

it('ends with a card after the last stream', async () => {
  fakeSupabase.onRpc('get_live_streams', { data: [row(1)] });
  const user = userEvent.setup();
  await renderFeed();
  expect(await screen.findByRole('header', { name: "That's everyone playing Kart Racing" })).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'Watch For You' }));
  expect(mockRouter.dismissTo).toHaveBeenCalledWith('/');
});

it('says so when nobody is live any more', async () => {
  fakeSupabase.onRpc('get_live_streams', { data: [] });
  await renderFeed();
  expect(await screen.findByRole('header', { name: "Nobody's playing Kart Racing right now" })).toBeOnTheScreen();
});

it("ignores a link to another game's stream", async () => {
  setSearchParams({ stream: 'other' });
  fakeSupabase.onRpc('get_live_streams', { data: [row(1)] });
  fakeSupabase.onTable('streams', {
    data: {
      id: 'other', user_id: 'u9', title: 'Elsewhere', status: 'live', playback_id: null, playback_url: 'https://x.test/9.m3u8',
      viewer_count: 5, started_at: null, orientation: 'landscape', game_id: 'g-other', games: { name: 'Other', color: '#ffffff' }, profiles: { username: 'zed', avatar_url: null },
    },
  });
  await renderFeed();
  await waitFor(() => expect(fakeSupabase.calls.from.some((q) => q.table === 'streams')).toBe(true));
  await act(async () => undefined);
  expect(screen.queryByText('zed')).toBeNull();
  expect(screen.getByText('· 1 of 1')).toBeOnTheScreen();
});
