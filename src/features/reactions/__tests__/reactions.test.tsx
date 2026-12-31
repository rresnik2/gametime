import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { StreamCard } from '@/features/feed/stream-card';
import { MAX_FLOATING } from '@/features/reactions/hearts';
import { COUNT_FLUSH_MS, REACTION_THROTTLE_MS, useReactions } from '@/features/reactions/use-reactions';
import { mockRouter } from '@/test/expo-router';
import { feedRow } from '@/test/fixtures';
import { renderWithApp } from '@/test/render';
import { fakeSession, fakeSupabase } from '@/test/supabase';

jest.mock('@/lib/supabase', () => jest.requireActual('@/test/supabase').supabaseModule);
jest.mock('expo-router', () => jest.requireActual('@/test/expo-router').expoRouterModule);
jest.mock('@/features/player/stream-player', () => {
  const { View } = jest.requireActual('react-native');
  return { StreamPlayer: () => jest.requireActual('react').createElement(View, { testID: 'player' }) };
});

const ROW = feedRow({ playback_url: 'https://x.test/1.m3u8' });
const ME = 'me';

type CardProps = { active?: boolean; reducedMotion?: boolean; row?: typeof ROW };

function Card({ active = true, reducedMotion = false, row = ROW }: CardProps) {
  const reactions = useReactions(row.stream_id, active);
  const none = () => undefined;
  return (
    <StreamCard
      item={row} height={800} active mounted playbackAllowed muted onMutedChange={none} bottomInset={0}
      reducedMotion={reducedMotion} onFollow={none} onOpenProfile={none} onEnded={none} onAdvance={none} reactions={reactions}
    />
  );
}

const sends = () => fakeSupabase.calls.from.filter((q) => q.table === 'reactions' && q.action === 'insert');
const floating = () => screen.queryAllByTestId('floating-heart', { includeHiddenElements: true });
const tapVideo = () => fireEvent.press(screen.getByTestId('double-tap'), { nativeEvent: { locationX: 120, locationY: 300 } });
const heart = (soFar: string) => screen.getByRole('button', { name: `Send a heart, ${soFar} so far` });
const pass = (ms: number) => act(async () => jest.advanceTimersByTime(ms));
const fromOther = (row = {}) =>
  act(async () => fakeSupabase.realtime('reactions', 'INSERT', { id: 1, stream_id: ROW.stream_id, user_id: 'other', ...row }));

async function renderReady(props = {}, signedIn = true) {
  const view = await renderWithApp(<Card {...props} />, { session: signedIn ? fakeSession(ME) : null });
  await waitFor(() => heart('5'));
  return view;
}

beforeEach(() => {
  jest.useFakeTimers();
  fakeSupabase.onTable('blocks', { data: [] });
  fakeSupabase.onTable('reactions', (q) => (q.action === 'insert' ? { error: null } : { count: 5 }));
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

it('sends a heart from the rail: counted, floated and saved as the viewer', async () => {
  await renderReady();
  await fireEvent.press(heart('5'));
  expect(heart('6')).toBeOnTheScreen();
  expect(floating()).toHaveLength(1);
  expect(sends().map((q) => q.values)).toEqual([{ stream_id: ROW.stream_id, user_id: ME }]);
  await pass(2_000);
  expect(floating()).toHaveLength(0);
});

it('sends one on a double-tap, from where it was, but not on a single tap', async () => {
  await renderReady();
  await tapVideo();
  await pass(1_000);
  await tapVideo();
  expect(sends()).toHaveLength(0);
  await pass(100);
  await tapVideo();
  expect(sends()).toHaveLength(1);
  expect(floating()[0]).toHaveStyle({ left: 98, top: 278 });
  // The Tab key skips it; the rail's heart is the way in without a pointer.
  expect(screen.getByTestId('double-tap').props.focusable).toBe(false);
});

it('throttles fast taps, and keeps sending while held until let go', async () => {
  await renderReady();
  for (let i = 0; i < 5; i++) await fireEvent.press(heart(i === 0 ? '5' : '6'));
  expect(sends()).toHaveLength(1);

  await pass(REACTION_THROTTLE_MS);
  await fireEvent(heart('6'), 'longPress');
  await pass(1_000);
  expect(sends()).toHaveLength(5);
  await fireEvent(screen.getByRole('button', { name: /Send a heart/ }), 'pressOut');
  await pass(2_000);
  expect(sends()).toHaveLength(5);
});

it("shows and counts other viewers' hearts, but not the viewer's own twice", async () => {
  await renderReady();
  await fromOther();
  await fromOther();
  await fromOther({ user_id: ME });
  await fromOther({ stream_id: 'another' });
  expect(floating()).toHaveLength(2);
  await pass(COUNT_FLUSH_MS);
  expect(heart('7')).toBeOnTheScreen();
});

it('caps the hearts on screen in a burst, and still counts them all', async () => {
  await renderReady();
  await act(async () => {
    for (let i = 0; i < 40; i++) fakeSupabase.realtime('reactions', 'INSERT', { id: i, stream_id: ROW.stream_id, user_id: 'other' });
  });
  expect(floating()).toHaveLength(MAX_FLOATING);
  await pass(COUNT_FLUSH_MS);
  expect(heart('45')).toBeOnTheScreen();
});

it('floats nothing with reduced motion; the count still ticks', async () => {
  await renderReady({ reducedMotion: true });
  await fireEvent.press(heart('5'));
  await fromOther();
  await pass(COUNT_FLUSH_MS);
  expect(floating()).toHaveLength(0);
  expect(heart('7')).toBeOnTheScreen();
});

it("takes the count back when a heart isn't saved", async () => {
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  fakeSupabase.onTable('reactions', (q) => (q.action === 'insert' ? { error: { message: 'offline' } } : { count: 5 }));
  await renderReady();
  await fireEvent.press(heart('5'));
  await waitFor(() => heart('5'));
});

it("leaves the next stream's count alone when a heart fails after swiping on", async () => {
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  let fail = () => undefined as void;
  const saving = new Promise<{ error: { message: string } }>((resolve) => {
    fail = () => resolve({ error: { message: 'offline' } });
  });
  const next = feedRow({ stream_id: 'next-stream', playback_url: 'https://x.test/2.m3u8' });
  fakeSupabase.onTable('reactions', (q) => {
    if (q.action === 'insert') return saving;
    return { count: q.filters.some((f) => f.value === next.stream_id) ? 9 : 5 };
  });
  const view = await renderReady();
  await fireEvent.press(heart('5'));
  await view.rerender(<Card row={next} />);
  await waitFor(() => heart('9'));
  await act(async () => fail());
  expect(console.warn).toHaveBeenCalledWith('Sending a heart failed', { message: 'offline' });
  expect(heart('9')).toBeOnTheScreen();
});

it('opens sign-up when signed out, once, even when held', async () => {
  await renderReady({}, false);
  await fireEvent(heart('5'), 'longPress');
  await pass(2_000);
  expect(mockRouter.push.mock.calls).toEqual([['/auth/sign-up']]);
  expect(sends()).toHaveLength(0);
  expect(floating()).toHaveLength(0);
});

it('listens only while the card is on screen, and reads the count again after a reconnect', async () => {
  const view = await renderReady();
  const open = () => fakeSupabase.openChannels.filter((t) => t.startsWith('reactions-'));
  expect(open()).toHaveLength(1);
  fakeSupabase.onTable('reactions', { count: 30 });
  await act(async () => fakeSupabase.channelStatus('SUBSCRIBED'));
  expect(heart('30')).toBeOnTheScreen();
  await view.rerender(<Card active={false} />);
  expect(open()).toHaveLength(0);
});
