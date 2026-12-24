import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, screen, userEvent, waitFor } from '@testing-library/react-native';

import { orderGames, type DiscoverGame, type LiveStream } from '@/features/discover/api';
import { DiscoverScreen, tileColumns } from '@/features/discover/discover-screen';
import { REFRESH_MS } from '@/features/discover/use-discover';
import { mockRouter } from '@/test/expo-router';
import { feedRow } from '@/test/fixtures';
import { renderWithApp } from '@/test/render';
import { fakeSession, fakeSupabase, type FakeResult } from '@/test/supabase';

jest.mock('@/lib/supabase', () => jest.requireActual('@/test/supabase').supabaseModule);
jest.mock('expo-router', () => jest.requireActual('@/test/expo-router').expoRouterModule);

function game(name: string, overrides: Partial<DiscoverGame> = {}): DiscoverGame {
  const slug = name.toLowerCase().replace(/ /g, '-');
  return {
    game_id: `g-${slug}`, slug, name, color: '#B388FF', cover_art_url: '', is_original: false, play_url: '',
    live_count: 0, viewer_count: 0, ...overrides,
  };
}

function stream(overrides: Partial<LiveStream> = {}): LiveStream {
  const { score: _score, ...row } = feedRow();
  return { ...row, ...overrides };
}

// The server's order: by live streams.
const KART = game('Kart Racing', { live_count: 4 });
const ARENA = game('Arena Shooter', { live_count: 2 });
const RINGWARD = game('Ringward', { live_count: 1, is_original: true });
const PUZZLE = game('Puzzle');
const GAMES = [KART, ARENA, RINGWARD, PUZZLE];

const NOVA = stream({ stream_id: 's-nova', streamer_username: 'nova', title: 'Ranked grind', game_name: 'Kart Racing', viewer_count: 1243 });

async function renderDiscover(options?: Parameters<typeof renderWithApp>[1]) {
  const view = await renderWithApp(<DiscoverScreen />, options);
  // The tiles are sized from the page's width, which the test renderer doesn't measure.
  const body = screen.getByRole('header', { name: 'Discover' }).parent;
  await fireEvent(body!, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 342, height: 700 } } });
  return view;
}

const tileNames = () =>
  screen
    .getAllByRole('button')
    .map((b) => String(b.props.accessibilityLabel))
    .filter((l) => / live$/.test(l))
    .map((l) => l.split(',')[0]);

const rpcCount = (name: string) => fakeSupabase.calls.rpc.filter((c) => c.name === name).length;

beforeEach(async () => {
  await AsyncStorage.clear();
  fakeSupabase.onRpc('get_discover_games', { data: GAMES });
  fakeSupabase.onRpc('get_live_streams', { data: [NOVA] });
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

it('orders tiles: originals, then favorites, then the server order', () => {
  expect(orderGames(GAMES, [PUZZLE.game_id]).map((g) => g.name)).toEqual(['Ringward', 'Puzzle', 'Kart Racing', 'Arena Shooter']);
  expect(orderGames(GAMES, []).map((g) => g.name)).toEqual(['Ringward', 'Kart Racing', 'Arena Shooter', 'Puzzle']);
});

it('fits 2 tiles a row on phones and at most 6 on a wide window', () => {
  expect([0, 312, 342, 720, 1160, 2400].map(tileColumns)).toEqual([2, 2, 2, 4, 6, 6]);
});

it('shows the live row and the game tiles with their live counts', async () => {
  await renderDiscover();
  expect(await screen.findByRole('button', { name: 'Watch nova, Kart Racing: Ranked grind. 1.2K watching' })).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Ringward, made for GameTime, 1 live' })).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Kart Racing, 4 live' })).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Puzzle, No one live' })).toBeOnTheScreen();
  expect(fakeSupabase.unanswered).toEqual([]);
});

it('opens the feed at a stream, and a game page from its tile', async () => {
  const user = userEvent.setup();
  await renderDiscover();
  await user.press(await screen.findByRole('button', { name: /^Watch nova/ }));
  expect(mockRouter.navigate).toHaveBeenCalledWith({ pathname: '/', params: { stream: 's-nova' } });
  await user.press(screen.getByRole('button', { name: 'Kart Racing, 4 live' }));
  expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/game/[slug]', params: { slug: 'kart-racing' } });
});

it("puts a signed-out viewer's picks first, and an account's own favorites once signed in", async () => {
  await AsyncStorage.setItem('gametime.favoriteGames', JSON.stringify([PUZZLE.game_id]));
  fakeSupabase.onTable('favorite_games', { data: [{ game_id: ARENA.game_id }] });
  await renderDiscover();
  await waitFor(() => expect(tileNames()).toEqual(['Ringward', 'Puzzle', 'Kart Racing', 'Arena Shooter']));
  await act(async () => fakeSupabase.signIn(fakeSession('me')));
  await waitFor(() => expect(tileNames()).toEqual(['Ringward', 'Arena Shooter', 'Kart Racing', 'Puzzle']));
});

it("doesn't show the last account's lists while the next one's load", async () => {
  await renderDiscover();
  await screen.findByRole('button', { name: /^Watch nova/ });
  fakeSupabase.onTable('favorite_games', { data: [] });
  fakeSupabase.onRpc('get_live_streams', () => new Promise<FakeResult>(() => undefined));
  await act(async () => fakeSupabase.signIn(fakeSession('me')));
  expect(screen.queryByRole('button', { name: /^Watch nova/ })).toBeNull();
  expect(screen.getAllByTestId('live-skeleton').length).toBeGreaterThan(0);
});

it('hides the live row when nobody is live', async () => {
  fakeSupabase.onRpc('get_live_streams', { data: [] });
  await renderDiscover();
  await screen.findByRole('button', { name: 'Kart Racing, 4 live' });
  expect(screen.queryByRole('header', { name: 'Live now' })).toBeNull();
});

it('shows skeletons while loading', async () => {
  fakeSupabase.onRpc('get_discover_games', () => new Promise<FakeResult>(() => undefined));
  fakeSupabase.onRpc('get_live_streams', () => new Promise<FakeResult>(() => undefined));
  await renderDiscover();
  expect(screen.getAllByTestId('live-skeleton').length).toBeGreaterThan(0);
  expect(screen.getAllByTestId('tile-skeleton').length).toBeGreaterThan(0);
});

it('shows an error for the part that failed, keeps the other, and tries again', async () => {
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  fakeSupabase.onRpc('get_discover_games', { error: { message: 'offline' } });
  const user = userEvent.setup();
  await renderDiscover();
  expect(await screen.findByText("Couldn't load the games")).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: /^Watch nova/ })).toBeOnTheScreen();

  fakeSupabase.onRpc('get_discover_games', { data: GAMES });
  await user.press(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByRole('button', { name: 'Kart Racing, 4 live' })).toBeOnTheScreen();
  expect(screen.queryByText("Couldn't load the games")).toBeNull();
});

it('still shows the tiles when the favorites fail to load', async () => {
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  fakeSupabase.onTable('favorite_games', { error: { message: 'offline' } });
  await renderDiscover({ session: fakeSession('me') });
  await waitFor(() => expect(tileNames()).toEqual(['Ringward', 'Kart Racing', 'Arena Shooter', 'Puzzle']));
});

it('reads the counts again every 30 s, and keeps the lists when a refresh fails', async () => {
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  jest.useFakeTimers();
  await renderDiscover();
  await screen.findByRole('button', { name: 'Kart Racing, 4 live' });

  fakeSupabase.onRpc('get_discover_games', { data: [{ ...KART, live_count: 5 }] });
  await act(async () => jest.advanceTimersByTimeAsync(REFRESH_MS));
  expect(screen.getByRole('button', { name: 'Kart Racing, 5 live' })).toBeOnTheScreen();

  fakeSupabase.onRpc('get_discover_games', { error: { message: 'offline' } });
  await act(async () => jest.advanceTimersByTimeAsync(REFRESH_MS));
  expect(rpcCount('get_discover_games')).toBe(3);
  expect(screen.getByRole('button', { name: 'Kart Racing, 5 live' })).toBeOnTheScreen();
  expect(screen.queryByText("Couldn't load the games")).toBeNull();
});

it("doesn't start another load while one is still going", async () => {
  jest.useFakeTimers();
  fakeSupabase.onRpc('get_discover_games', () => new Promise<FakeResult>(() => undefined));
  await renderDiscover();
  await act(async () => jest.advanceTimersByTimeAsync(REFRESH_MS * 3));
  expect(rpcCount('get_discover_games')).toBe(1);
});
