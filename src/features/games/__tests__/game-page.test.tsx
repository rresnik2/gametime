import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, screen, userEvent, waitFor } from '@testing-library/react-native';
import { Linking } from 'react-native';

import type { DiscoverGame, LiveStream } from '@/features/discover/api';
import { getLocalFavorites } from '@/features/favorites/store';
import { GamePage } from '@/features/games/game-page';
import { mockRouter } from '@/test/expo-router';
import { feedRow, usuallyLiveRow } from '@/test/fixtures';
import { renderWithApp } from '@/test/render';
import { fakeSession, fakeSupabase, type FakeResult } from '@/test/supabase';

jest.mock('@/lib/supabase', () => jest.requireActual('@/test/supabase').supabaseModule);
jest.mock('expo-router', () => jest.requireActual('@/test/expo-router').expoRouterModule);

const RINGWARD: DiscoverGame = {
  game_id: 'g-ring', slug: 'ringward', name: 'Ringward', color: '#E98A3C', cover_art_url: '', is_original: true,
  play_url: 'https://ringward.example', live_count: 2, viewer_count: 1337,
};
const KART: DiscoverGame = { ...RINGWARD, game_id: 'g-kart', slug: 'kart-racing', name: 'Kart Racing', is_original: false, live_count: 0, viewer_count: 0 };

function stream(overrides: Partial<LiveStream>): LiveStream {
  const { score: _score, ...row } = feedRow();
  return { ...row, game_id: 'g-ring', game_name: 'Ringward', ...overrides };
}
const STREAMS = [
  stream({ stream_id: 's1', streamer_username: 'pixelpilot', title: 'Fish vs. chat', viewer_count: 1243 }),
  stream({ stream_id: 's2', streamer_username: 'scroller', title: 'First run', viewer_count: 94 }),
];

beforeEach(async () => {
  await AsyncStorage.clear();
  fakeSupabase.onRpc('get_discover_games', { data: [RINGWARD, KART] });
  fakeSupabase.onRpc('get_live_streams', (args) => ({ data: args?.game === 'g-ring' ? STREAMS : [] }));
  fakeSupabase.onRpc('get_usually_live', { data: [] });
});
afterEach(() => jest.restoreAllMocks());

const favoriteWrites = () => fakeSupabase.calls.from.filter((q) => q.table === 'favorite_games' && q.action !== 'select');

it("lists the game's live streams and opens the filtered feed at one", async () => {
  const user = userEvent.setup();
  await renderWithApp(<GamePage slug="ringward" />);
  expect(await screen.findByRole('header', { name: 'Ringward' })).toBeOnTheScreen();
  expect(screen.getByText('2 live · 1.3K watching')).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'Watch scroller: First run. 94 watching' }));
  expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/game/[slug]/watch', params: { slug: 'ringward', stream: 's2' } });
  expect(fakeSupabase.unanswered).toEqual([]);
});

it('links to the web build of our own games only', async () => {
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
  const user = userEvent.setup();
  const view = await renderWithApp(<GamePage slug="ringward" />);
  await user.press(await screen.findByRole('link', { name: 'Play it' }));
  expect(open).toHaveBeenCalledWith('https://ringward.example');

  await view.rerender(<GamePage slug="kart-racing" />);
  await screen.findByRole('header', { name: 'Kart Racing' });
  expect(screen.queryByRole('link', { name: 'Play it' })).toBeNull();
});

it('with nobody live: says so, offers Go live with the game, and lists who usually plays it', async () => {
  fakeSupabase.onRpc('get_usually_live', {
    data: [
      usuallyLiveRow({ streamer_id: 'a', streamer_username: 'nova', game_id: 'g-ring' }),
      usuallyLiveRow({ streamer_id: 'b', streamer_username: 'kartqueen', game_id: 'g-kart' }),
    ],
  });
  const user = userEvent.setup();
  await renderWithApp(<GamePage slug="kart-racing" />);
  expect(await screen.findByText("Nobody's playing Kart Racing right now")).toBeOnTheScreen();
  await user.press(await screen.findByRole('link', { name: 'kartqueen, Live 2 h ago' }));
  expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/u/[username]', params: { username: 'kartqueen' } });
  expect(screen.queryByText('nova')).toBeNull();

  await user.press(screen.getByRole('button', { name: 'Go live with Kart Racing' }));
  expect(mockRouter.dismissTo).toHaveBeenCalledWith({ pathname: '/go-live', params: { game: 'g-kart' } });
});

it("adds and removes a signed-out viewer's pick on the device, but keeps the last one", async () => {
  await AsyncStorage.setItem('gametime.favoriteGames', JSON.stringify(['g-kart']));
  const user = userEvent.setup();
  await renderWithApp(<GamePage slug="ringward" />);
  await user.press(await screen.findByRole('button', { name: 'Add to my games' }));
  await waitFor(async () => expect(await getLocalFavorites()).toEqual(['g-kart', 'g-ring']));
  await user.press(screen.getByRole('button', { name: 'In my games' }));
  await waitFor(async () => expect(await getLocalFavorites()).toEqual(['g-kart']));

  await AsyncStorage.setItem('gametime.favoriteGames', JSON.stringify(['g-ring']));
  await user.press(screen.getByRole('button', { name: 'Add to my games' }));
  await user.press(await screen.findByRole('button', { name: 'In my games' }));
  expect(await screen.findByText('Keep at least one game.')).toBeOnTheScreen();
  expect(await getLocalFavorites()).toEqual(['g-ring']);
  expect(favoriteWrites()).toEqual([]);
});

it("saves to the account when signed in, and goes back if it doesn't save", async () => {
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  let fail = false;
  fakeSupabase.onTable('favorite_games', (q) =>
    q.action === 'select' ? { data: [{ game_id: 'g-kart' }] } : fail ? { error: { message: 'offline' } } : { error: null },
  );
  const user = userEvent.setup();
  await renderWithApp(<GamePage slug="ringward" />, { session: fakeSession('me') });
  await user.press(await screen.findByRole('button', { name: 'Add to my games' }));
  expect(await screen.findByRole('button', { name: 'In my games' })).toBeOnTheScreen();
  expect(favoriteWrites()[0].values).toEqual({ user_id: 'me', game_id: 'g-ring' });

  fail = true;
  await user.press(screen.getByRole('button', { name: 'In my games' }));
  expect(await screen.findByText("Couldn't save. Try again.")).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'In my games' })).toBeOnTheScreen();
  expect(favoriteWrites()[1]).toMatchObject({
    action: 'delete',
    filters: [{ op: 'eq', column: 'user_id', value: 'me' }, { op: 'eq', column: 'game_id', value: 'g-ring' }],
  });
});

it('shows a skeleton, then an error with Try again', async () => {
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  let answer!: (r: FakeResult) => void;
  fakeSupabase.onRpc('get_discover_games', () => new Promise<FakeResult>((resolve) => (answer = resolve)));
  const user = userEvent.setup();
  await renderWithApp(<GamePage slug="ringward" />);
  expect((await screen.findAllByTestId('row-skeleton')).length).toBeGreaterThan(0);
  await act(async () => answer({ error: { message: 'offline' } }));
  expect(await screen.findByText("Couldn't load this game")).toBeOnTheScreen();

  fakeSupabase.onRpc('get_discover_games', { data: [RINGWARD] });
  await user.press(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByRole('header', { name: 'Ringward' })).toBeOnTheScreen();
});

it("says so when there's no such game", async () => {
  await renderWithApp(<GamePage slug="nope" />);
  expect(await screen.findByText("We can't find that game")).toBeOnTheScreen();
});
