import { act, fireEvent, screen } from '@testing-library/react-native';

import { WORLD_STALE_MS } from '@/features/omens/use-omens';
import { GameActions } from '@/features/viewer-actions/game-actions';
import { ANSWER_TIMEOUT_MS } from '@/features/viewer-actions/use-host-request';
import { mockRouter } from '@/test/expo-router';
import { renderWithApp } from '@/test/render';
import { fakeSession, fakeSupabase, type FakeResult } from '@/test/supabase';

jest.mock('@/lib/supabase', () => jest.requireActual('@/test/supabase').supabaseModule);
jest.mock('expo-router', () => jest.requireActual('@/test/expo-router').expoRouterModule);

const STREAM = 'stream-1';
const ALDRA = 'Kingdom of Aldra';
const SYLVE = 'Realm of Sylve';

const session = (over = {}) => ({
  data: { raids_enabled: true, omens_enabled: true, chaos_enabled: false, streams: { games: { slug: 'the-biosphere-realm' } }, ...over },
});
/** A refusal, as supabase-js reports a 4xx: an error holding the response. */
const refusal = (body: object) => ({ error: { message: 'non-2xx', context: { json: async () => body } } }) as FakeResult;
const world = (over = {}) => ({
  kingdoms: [{ name: ALDRA, people: 'Humans' }, { name: SYLVE, people: 'Elves' }],
  omens: ['rain', 'harvest', 'festival', 'herd'],
  omens_enabled: true,
  chaos_enabled: false,
  paused: false,
  ...over,
});

const ui = (props = {}) => <GameActions streamId={STREAM} streamerName="sylvan" reducedMotion={false} {...props} />;
const pass = (ms: number) => act(async () => jest.advanceTimersByTime(ms));
const host = (event: string, payload: Record<string, unknown>) => act(async () => fakeSupabase.broadcast(`biosphere:${STREAM}`, event, payload));
const answer = (payload: object) => host('omen_result', { request_id: 'req-1', viewer_id: 'me', ...payload });
const omenButton = () => screen.findByRole('button', { name: 'Send an omen' });
const button = (name: string) => screen.getByRole('button', { name });
const radio = (name: RegExp) => screen.getByRole('radio', { name });
const sent = () => fakeSupabase.calls.functions.filter((c) => c.name === 'biosphere-omen').map((c) => c.body);

async function openSheet(props = {}) {
  await renderWithApp(ui(props), { session: fakeSession('me') });
  await fireEvent.press(await omenButton());
}
async function sendRain() {
  await host('state', world());
  await fireEvent.press(radio(/^Kingdom of Aldra/));
  await fireEvent.press(radio(/^Rain/));
  await fireEvent.press(button(`Send rain to ${ALDRA}`));
}

beforeEach(() => {
  jest.useFakeTimers();
  fakeSupabase.onTable('game_sessions', session());
  fakeSupabase.onFunction('biosphere-omen', { data: { result: 'sent', request_id: 'req-1' } });
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

it('shows no Omen button with omens off, and only Raid on a Ringward stream', async () => {
  fakeSupabase.onTable('game_sessions', session({ omens_enabled: false }));
  const view = await renderWithApp(ui());
  await pass(100);
  expect(screen.queryByRole('button')).toBeNull();
  await view.unmount();
  fakeSupabase.onTable('game_sessions', session({ streams: { games: { slug: 'ringward' } } }));
  await renderWithApp(ui());
  expect(await screen.findByRole('button', { name: /^Raid/ })).toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: 'Send an omen' })).toBeNull();
});

it("lists the host's kingdoms and omens once it has sent them, with lightning locked while chaos is off", async () => {
  await openSheet();
  expect(screen.getByText(/Waiting for the kingdoms/)).toBeOnTheScreen();
  await host('state', world());
  expect(screen.getByText('2 kingdoms')).toBeOnTheScreen();
  expect(radio(/^Realm of Sylve, Elves/)).toBeEnabled();
  expect(radio(/^Lightning/)).toBeDisabled();
  expect(screen.getByText('Lightning needs chaos, which sylvan has off.')).toBeOnTheScreen();
  await host('state', world({ omens: ['rain', 'lightning'], chaos_enabled: true }));
  expect(radio(/^Lightning/)).toBeEnabled();
  expect(radio(/^Herd/)).toBeDisabled();
});

it('sends an omen, says so when the host takes it, and waits out the cooldown', async () => {
  await openSheet();
  await host('state', world());
  expect(button('Pick a kingdom')).toBeDisabled();
  await sendRain();
  expect(sent()).toEqual([{ stream_id: STREAM, kind: 'rain', kingdom: ALDRA }]);
  await answer({ viewer_id: 'other', result: 'refused' });
  expect(screen.queryByText('The gods are busy')).toBeNull();
  await answer({ result: 'queued' });
  expect(screen.getByText(`It reaches ${ALDRA} on the stream in a few seconds.`)).toBeOnTheScreen();
  expect(button('Next omen in 5 s')).toBeDisabled();
  expect(screen.getAllByTestId('countdown-dot', { includeHiddenElements: true })).toHaveLength(12);
  await pass(5_300);
  expect(button(`Send rain to ${ALDRA}`)).toBeEnabled();
});

it('says when the host refuses, or never answers', async () => {
  await openSheet();
  await sendRain();
  await answer({ result: 'refused', reason: 'full: the audience has used every action for now' });
  expect(screen.getByText('The gods are busy')).toBeOnTheScreen();
  await pass(5_300);
  await fireEvent.press(button(`Send rain to ${ALDRA}`));
  await pass(ANSWER_TIMEOUT_MS);
  expect(screen.getByText("The game didn't answer")).toBeOnTheScreen();
});

it('asks for another kingdom when the picked one falls', async () => {
  await openSheet();
  await host('state', world());
  await fireEvent.press(radio(/^Kingdom of Aldra/));
  await fireEvent.press(radio(/^Rain/));
  await host('state', world({ kingdoms: [{ name: SYLVE, people: 'Elves' }] }));
  expect(screen.getByText('That kingdom has fallen')).toBeOnTheScreen();
  expect(button('Pick a kingdom')).toBeDisabled();
  await fireEvent.press(radio(/^Realm of Sylve/));
  expect(button(`Send rain to ${SYLVE}`)).toBeEnabled();
});

it('waits while the world is paused, and when the host goes quiet', async () => {
  await openSheet();
  await host('state', world({ paused: true }));
  await fireEvent.press(radio(/^Kingdom of Aldra/));
  await fireEvent.press(radio(/^Rain/));
  expect(screen.getByText('The world is paused')).toBeOnTheScreen();
  expect(button(`Send rain to ${ALDRA}`)).toBeDisabled();
  await pass(WORLD_STALE_MS);
  expect(screen.getByText(/Waiting for the kingdoms/)).toBeOnTheScreen();
});

it('says when omens go off while the sheet is open, and drops the button', async () => {
  await openSheet();
  await host('state', world({ omens_enabled: false }));
  expect(screen.getByRole('header', { name: 'Omens are off' })).toBeOnTheScreen();
  await fireEvent.press(button('OK'));
  expect(screen.queryByRole('button', { name: 'Send an omen' })).toBeNull();
});

it.each([
  ['blocked', "You can't send omens on this stream"],
  ['omens-off', 'Omens are off'],
  ['no-profile', 'Pick a username to send omens'],
])('explains a refusal: %s', async (result, title) => {
  fakeSupabase.onFunction('biosphere-omen', refusal({ result }));
  await openSheet();
  await sendRain();
  expect(await screen.findByRole('header', { name: title })).toBeOnTheScreen();
});

it('locks lightning again when the function says chaos is off', async () => {
  fakeSupabase.onFunction('biosphere-omen', refusal({ result: 'chaos-off' }));
  await openSheet();
  await host('state', world({ omens: ['rain', 'lightning'], chaos_enabled: true }));
  await fireEvent.press(radio(/^Kingdom of Aldra/));
  await fireEvent.press(radio(/^Lightning/));
  await fireEvent.press(button(`Send lightning to ${ALDRA}`));
  await pass(0);
  expect(radio(/^Lightning/)).toBeDisabled();
  expect(button('Pick an omen')).toBeDisabled();
});

it('ignores a malformed state', async () => {
  await openSheet();
  await host('state', { kingdoms: 'all of them', omens: null });
  expect(screen.getByText(/Waiting for the kingdoms/)).toBeOnTheScreen();
  await host('state', world({ kingdoms: [null, { name: 7 }, { name: ALDRA }, { name: ALDRA }] }));
  expect(screen.getByText('1 kingdom')).toBeOnTheScreen();
});

it('asks a signed-out viewer to sign up, and does not open the private channel for them', async () => {
  await renderWithApp(ui());
  await fireEvent.press(await omenButton());
  expect(mockRouter.push).toHaveBeenCalledWith('/auth/sign-up');
  expect(fakeSupabase.openChannels).toEqual([]);
});

it('counts down without the ring of dots under reduced motion', async () => {
  await openSheet({ reducedMotion: true });
  await sendRain();
  expect(button('Next omen in 5 s')).toBeDisabled();
  expect(screen.queryAllByTestId('countdown-dot', { includeHiddenElements: true })).toHaveLength(0);
});
