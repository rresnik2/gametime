import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { GameActions } from '@/features/viewer-actions/game-actions';
import { SESSION_POLL_MS } from '@/features/viewer-actions/use-game-session';
import { ANSWER_TIMEOUT_MS } from '@/features/viewer-actions/use-host-request';
import { mockRouter } from '@/test/expo-router';
import { renderWithApp } from '@/test/render';
import { fakeSession, fakeSupabase, type FakeResult } from '@/test/supabase';

jest.mock('@/lib/supabase', () => jest.requireActual('@/test/supabase').supabaseModule);
jest.mock('expo-router', () => jest.requireActual('@/test/expo-router').expoRouterModule);

const STREAM = 'stream-1';
const TOPIC = `ringward:${STREAM}`;
const ME = 'me';

const session = (enabled = true, slug = 'ringward') => ({ data: { raids_enabled: enabled, streams: { games: { slug } } } });
/** A refusal, as supabase-js reports a 4xx: an error holding the response. */
const refusal = (body: object) => ({ error: { message: 'non-2xx', context: { json: async () => body } } }) as FakeResult;

const ui = (props = {}) => <GameActions streamId={STREAM} streamerName="pixelpilot" reducedMotion={false} {...props} />;
const pass = (ms: number) => act(async () => jest.advanceTimersByTime(ms));
const host = (event: string, payload: Record<string, unknown>) => act(async () => fakeSupabase.broadcast(TOPIC, event, payload));
const startRound = (ends_in = 90) => host('round', { state: 'started', round: 2, ends_in });
const answer = (payload: object) => host('launch_result', { request_id: 'req-1', viewer_id: ME, ...payload });
const raidButton = () => screen.findByRole('button', { name: /^Raid/ });
const slot = (hour: number) => screen.getByRole('button', { name: `Throw from ${hour} o'clock` });
const throws = () => fakeSupabase.calls.functions.filter((c) => c.name === 'ringward-launch');

async function openSheet(props = {}) {
  const view = await renderWithApp(ui(props), { session: fakeSession(ME) });
  await fireEvent.press(await raidButton());
  return view;
}

beforeEach(() => {
  jest.useFakeTimers();
  fakeSupabase.onTable('game_sessions', session());
  fakeSupabase.onFunction('ringward-launch', { data: { result: 'sent', request_id: 'req-1' } });
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

it("shows no button on other games' streams, The Biosphere Realm's included, or with raids off", async () => {
  for (const result of [{ data: null }, session(true, 'the-biosphere-realm'), session(false)]) {
    fakeSupabase.onTable('game_sessions', result);
    const view = await renderWithApp(ui(), { session: fakeSession(ME) });
    await pass(100);
    expect(screen.queryByRole('button', { name: /^Raid/ })).toBeNull();
    await view.unmount();
  }
});

it('finds a game that connects after the viewer arrived', async () => {
  fakeSupabase.onTable('game_sessions', { data: null });
  await renderWithApp(ui());
  fakeSupabase.onTable('game_sessions', session());
  await pass(SESSION_POLL_MS);
  expect(await raidButton()).toBeOnTheScreen();
});

it('throws from a slot, then shows the place in line and the cooldown', async () => {
  await openSheet();
  await startRound(72);
  expect(screen.getByText('Round 2 · 1:12 left')).toBeOnTheScreen();
  await fireEvent.press(slot(3));
  expect(throws().map((c) => c.body)).toEqual([{ stream_id: STREAM, slot: 3 }]);
  expect(screen.getByText('Sent…')).toBeOnTheScreen();
  await answer({ viewer_id: 'other', result: 'full' });
  await answer({ result: 'queued', place: 3 });
  expect(screen.getByText('Your cannonball is 3rd in line')).toBeOnTheScreen();
  expect(screen.getByLabelText('Next throw in 4 s')).toBeOnTheScreen();

  await fireEvent.press(slot(12));
  expect(throws()).toHaveLength(1);
  await pass(4_300);
  expect(screen.queryByLabelText(/Next throw/)).toBeNull();
  await fireEvent.press(slot(12));
  expect(throws().map((c) => c.body)).toEqual([{ stream_id: STREAM, slot: 3 }, { stream_id: STREAM, slot: 0 }]);
});

it("uses the host's answer when it beats the function's", async () => {
  let reply!: (r: FakeResult) => void;
  fakeSupabase.onFunction('ringward-launch', () => new Promise<FakeResult>((resolve) => (reply = resolve)));
  await openSheet();
  await fireEvent.press(slot(6));
  await answer({ result: 'queued', place: 1 });
  expect(screen.getByText('Sent…')).toBeOnTheScreen();
  await act(async () => reply({ data: { result: 'sent', request_id: 'req-1' } }));
  expect(screen.getByText('Your cannonball is next')).toBeOnTheScreen();
});

it('says when the raid is full', async () => {
  await openSheet();
  await fireEvent.press(slot(1));
  await answer({ result: 'full' });
  expect(screen.getByText('Raid full')).toBeOnTheScreen();
});

it('takes throws only while a round runs, and wakes up for the next one', async () => {
  await openSheet();
  await startRound();
  await host('round', { state: 'ended', round: 2, outcome: 'won' });
  expect(screen.getByText('Waiting for the next round')).toBeOnTheScreen();
  expect(slot(3)).toBeDisabled();
  await fireEvent.press(slot(3));
  expect(throws()).toHaveLength(0);
  await startRound();
  expect(slot(3)).toBeEnabled();
});

it("follows the round the host repeats: the time left stays steady, and a late viewer hears there's none", async () => {
  await openSheet();
  await host('round', { state: 'waiting' });
  expect(screen.getByText('Waiting for the next round')).toBeOnTheScreen();
  expect(slot(3)).toBeDisabled();
  await startRound(60);
  await startRound(61);
  expect(screen.getByText('Round 2 · 1:00 left')).toBeOnTheScreen();
  await startRound(90);
  expect(screen.getByText('Round 2 · 1:30 left')).toBeOnTheScreen();
});

it("learns that no round is on from the host's answer, for a viewer who just arrived", async () => {
  await openSheet();
  await fireEvent.press(slot(3));
  await answer({ result: 'not-playing' });
  expect(screen.getByText('Waiting for the next round')).toBeOnTheScreen();
});

it('says when raids go off while the sheet is open, and drops the button', async () => {
  await openSheet();
  await host('raids', { enabled: false });
  expect(screen.getByRole('header', { name: 'Raids are off' })).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'OK' }));
  expect(screen.queryByRole('button', { name: /^Raid/ })).toBeNull();
});

it.each([
  ['blocked', "You can't raid this stream"],
  ['raids-off', 'Raids are off'],
  ['no-profile', 'Pick a username to raid'],
])('explains a refusal: %s', async (result, title) => {
  fakeSupabase.onFunction('ringward-launch', refusal({ result }));
  await openSheet();
  await fireEvent.press(slot(3));
  expect(await screen.findByRole('header', { name: title })).toBeOnTheScreen();
});

it("waits out the server's cooldown", async () => {
  fakeSupabase.onFunction('ringward-launch', refusal({ result: 'cooldown', retry_in: 1.6 }));
  await openSheet();
  await fireEvent.press(slot(3));
  expect(await screen.findByLabelText('Next throw in 2 s')).toBeOnTheScreen();
  await pass(2_000);
  expect(slot(3)).toBeEnabled();
});

it('can be tried again after an error, or when the game never answers', async () => {
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  fakeSupabase.onFunction('ringward-launch', { error: { message: 'offline' } });
  await openSheet();
  await fireEvent.press(slot(3));
  expect(await screen.findByText("That didn't go through")).toBeOnTheScreen();
  fakeSupabase.onFunction('ringward-launch', { data: { result: 'sent', request_id: 'req-1' } });
  await fireEvent.press(slot(3));
  await pass(ANSWER_TIMEOUT_MS);
  expect(screen.getByText("The game didn't answer")).toBeOnTheScreen();
  expect(slot(3)).toBeEnabled();
});

it('asks a signed-out viewer to sign up, and does not open the private channel for them', async () => {
  await renderWithApp(ui());
  await fireEvent.press(await raidButton());
  expect(mockRouter.push).toHaveBeenCalledWith('/auth/sign-up');
  expect(screen.queryByText('Tap a slot to throw.')).toBeNull();
  expect(fakeSupabase.openChannels).toEqual([]);
});

it('counts down without the ring of dots under reduced motion', async () => {
  await openSheet({ reducedMotion: true });
  await fireEvent.press(slot(3));
  expect(screen.getByLabelText('Next throw in 4 s')).toBeOnTheScreen();
  expect(screen.queryAllByTestId('countdown-dot')).toHaveLength(0);
});

it('leaves the channel with the card, and waits for that before joining again', async () => {
  let gone!: () => void;
  const remove = jest.spyOn(fakeSupabase.client, 'removeChannel').mockImplementation(async (ch) => {
    await new Promise<void>((resolve) => (gone = resolve));
    if (ch.fake) ch.fake.open = false;
    return 'ok';
  });
  const joins = () => fakeSupabase.calls.channels.filter((t) => t === TOPIC).length;
  const view = await renderWithApp(ui(), { session: fakeSession(ME) });
  await waitFor(() => expect(joins()).toBe(1));
  await view.unmount();
  await renderWithApp(ui(), { session: fakeSession(ME) });
  await raidButton();
  await pass(100);
  expect(joins()).toBe(1);
  await act(async () => gone());
  await waitFor(() => expect(joins()).toBe(2));
  remove.mockRestore();
});
