import { act, screen, userEvent, waitFor } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';

import type { ActiveStream } from '@/features/go-live/api';
import { formatDuration } from '@/features/go-live/format-duration';
import { StreamDashboard } from '@/features/go-live/live-dashboard';
import { mockRouter } from '@/test/expo-router';
import { renderWithApp } from '@/test/render';
import { fakeSession, fakeSupabase, type FakeResult } from '@/test/supabase';

jest.mock('@/lib/supabase', () => jest.requireActual('@/test/supabase').supabaseModule);
jest.mock('expo-router', () => jest.requireActual('@/test/expo-router').expoRouterModule);

const pending: ActiveStream = {
  id: 's-1',
  title: 'Ranked grind',
  status: 'pending',
  orientation: 'landscape',
  gameId: 'g-kart',
  gameName: 'Kart Racing',
  gameColor: '#3DA9FC',
  gameIsOriginal: false,
  startedAt: null,
  viewerCount: 0,
};

function setUp() {
  fakeSupabase.onFunction('create-live-stream', {
    data: { ingest_url: 'rtmps://x.global-contribute.live-video.net:443/app/', stream_key: 'sk_test', playback_url: null },
  });
  fakeSupabase.onRpc('end_my_stream', { data: 's-1' });
  fakeSupabase.onRpc('get_stream_summary', { data: [summary()] });
}

const summary = (overrides: Record<string, unknown> = {}) => ({
  status: 'ended', started_at: '2026-12-21T20:00:00Z', ended_at: '2026-12-21T21:12:40Z', duration_seconds: 4360,
  peak_viewer_count: 31, new_follower_count: 4, chat_message_count: 186, reaction_count: 1210, ...overrides,
});
const live = (): ActiveStream => ({ ...pending, status: 'live', startedAt: new Date().toISOString() });
const endedByRealtime = () =>
  act(async () => {
    fakeSupabase.realtime('streams', 'UPDATE', { id: 's-1', status: 'ended' });
  });
const summaryCalls = () => fakeSupabase.calls.rpc.filter((c) => c.name === 'get_stream_summary');

const renderDashboard = (initial: ActiveStream = pending, onDone = jest.fn(), onGoLiveAgain = jest.fn()) =>
  renderWithApp(<StreamDashboard initial={initial} resumed={false} onDone={onDone} onGoLiveAgain={onGoLiveAgain} />, {
    session: fakeSession(),
  });

describe('live dashboard (G3–G4, P3-APP-03)', () => {
  it('waits for OBS, then goes live when the webhook marks the stream live', async () => {
    setUp();
    await renderDashboard();
    expect(await screen.findByText('Waiting for OBS…')).toBeOnTheScreen();
    expect(fakeSupabase.openChannels.some((t) => t.startsWith('own-stream-s-1'))).toBe(true);

    const startedAt = new Date(Date.now() - 65_000).toISOString();
    await act(async () => {
      fakeSupabase.realtime('streams', 'UPDATE', { id: 's-1', status: 'live', started_at: startedAt, viewer_count: 23 });
    });

    expect(await screen.findByRole('header', { name: "You're live" })).toBeOnTheScreen();
    expect(screen.getByText('23')).toBeOnTheScreen();
    expect(screen.getByLabelText(/^Live for 1:0[5-9]$/)).toBeOnTheScreen();
  });

  it('says "You\'re live!" when the stream goes live while the dashboard is open', async () => {
    setUp();
    await renderDashboard();
    await screen.findByText('Waiting for OBS…');
    await act(async () => {
      fakeSupabase.realtime('streams', 'UPDATE', { id: 's-1', status: 'live', started_at: new Date().toISOString() });
    });
    expect(await screen.findByText("You're live!")).toBeOnTheScreen();
    // G3: End stream is in the header, beside the timer
    expect(screen.getByRole('button', { name: 'End stream' })).toBeOnTheScreen();
  });

  it('has no "You\'re live!" toast when the dashboard opens on a stream that is already live', async () => {
    setUp();
    await renderDashboard({ ...pending, status: 'live', startedAt: new Date().toISOString() });
    await screen.findByRole('header', { name: "You're live" });
    expect(screen.queryByText("You're live!")).toBeNull();
  });

  it('links to the chat filters while live (X4, P3-APP-13)', async () => {
    setUp();
    const user = userEvent.setup();
    await renderDashboard({ ...pending, status: 'live', startedAt: new Date().toISOString() });
    await user.press(await screen.findByRole('link', { name: 'Chat filters' }));
    expect(mockRouter.push).toHaveBeenCalledWith('/settings/chat-filters');
  });

  it('ignores updates for other streams', async () => {
    setUp();
    await renderDashboard();
    await screen.findByText('Waiting for OBS…');
    await act(async () => {
      fakeSupabase.realtime('streams', 'UPDATE', { id: 'someone-else', status: 'live', viewer_count: 9 });
    });
    expect(screen.getByText('Waiting for OBS…')).toBeOnTheScreen();
  });

  it('updates the viewer count while live', async () => {
    setUp();
    await renderDashboard({ ...pending, status: 'live', startedAt: new Date().toISOString(), viewerCount: 3 });
    expect(await screen.findByText('3')).toBeOnTheScreen();
    await act(async () => {
      fakeSupabase.realtime('streams', 'UPDATE', { id: 's-1', status: 'live', viewer_count: 1200 });
    });
    expect(await screen.findByText('1.2K')).toBeOnTheScreen();
  });

  it('asks before ending, keeps streaming on cancel, and ends through end_my_stream', async () => {
    setUp();
    const user = userEvent.setup();
    const onDone = jest.fn();
    const onGoLiveAgain = jest.fn();
    await renderDashboard({ ...live(), viewerCount: 23 }, onDone, onGoLiveAgain);

    await user.press(await screen.findByRole('button', { name: 'End stream' }));
    expect(screen.getByRole('header', { name: 'End your stream?' })).toBeOnTheScreen();
    expect(screen.getByText(/Your 23 viewers move on to the next stream. Stop OBS too/)).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Keep streaming' }));
    expect(fakeSupabase.calls.rpc).toHaveLength(0);

    await user.press(screen.getByRole('button', { name: 'End stream' }));
    const confirm = screen.getAllByRole('button', { name: 'End stream' });
    await user.press(confirm[confirm.length - 1]);

    expect(await screen.findByRole('header', { name: 'Nice stream!' })).toBeOnTheScreen();
    expect(fakeSupabase.calls.rpc).toEqual([
      { name: 'end_my_stream', args: { target: 's-1' } },
      { name: 'get_stream_summary', args: { stream_id: 's-1' } },
    ]);
    await user.press(screen.getByRole('button', { name: 'Go live again' }));
    expect(onGoLiveAgain).toHaveBeenCalledTimes(1);
    expect(onDone).not.toHaveBeenCalled();
    await user.press(screen.getByRole('button', { name: 'Done' }));
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('cancels a stream that is still waiting for OBS, with no stats to show', async () => {
    setUp();
    fakeSupabase.onRpc('get_stream_summary', { data: [summary({ started_at: null, duration_seconds: null, peak_viewer_count: 0 })] });
    const user = userEvent.setup();
    await renderDashboard();
    await user.press(await screen.findByRole('button', { name: 'Cancel this stream' }));
    await user.press(screen.getByRole('button', { name: 'Cancel stream' }));
    expect(await screen.findByRole('header', { name: 'Stream ended' })).toBeOnTheScreen();
    expect(screen.getByText(/It didn.t go live/)).toBeOnTheScreen();
    expect(screen.queryByText('streamed')).toBeNull();
  });

  it('shows the end when OBS stops or housekeeping ends the stream', async () => {
    setUp();
    await renderDashboard({ ...pending, status: 'live', startedAt: new Date().toISOString() });
    await screen.findByRole('header', { name: "You're live" });
    await act(async () => {
      fakeSupabase.realtime('streams', 'UPDATE', { id: 's-1', status: 'ended' });
    });
    expect(await screen.findByRole('header', { name: 'Stream ended' })).toBeOnTheScreen();
  });

  it('says so when ending fails, and stays live', async () => {
    setUp();
    fakeSupabase.onRpc('end_my_stream', { error: { message: 'network' } });
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const user = userEvent.setup();
    await renderDashboard({ ...pending, status: 'live', startedAt: new Date().toISOString() });

    await user.press(await screen.findByRole('button', { name: 'End stream' }));
    const confirm = screen.getAllByRole('button', { name: 'End stream' });
    await user.press(confirm[confirm.length - 1]);
    await waitFor(() => expect(screen.getByText(/Couldn.t end the stream/)).toBeOnTheScreen());
    expect(screen.getByRole('header', { name: "You're live" })).toBeOnTheScreen();
    warn.mockRestore();
  });

  // Realtime only delivers changes while connected: after a reconnect or a stretch in the
  // background the row is read again, so the dashboard can't stay on a status that's over.
  const row = (status: string, extra: Record<string, unknown> = {}) => ({
    id: 's-1', title: 'Ranked grind', status, orientation: 'landscape', game_id: 'g-kart', started_at: null, viewer_count: 0,
    games: { name: 'Kart Racing', color: '#3DA9FC', is_original: false }, ...extra,
  });

  it('reads the stream again when the channel (re)subscribes, catching a missed go-live', async () => {
    setUp();
    fakeSupabase.onTable('streams', { data: row('live', { started_at: new Date().toISOString(), viewer_count: 7 }) });
    await renderDashboard();
    await screen.findByText('Waiting for OBS…');
    await act(async () => {
      fakeSupabase.channelStatus('SUBSCRIBED');
    });
    expect(await screen.findByRole('header', { name: "You're live" })).toBeOnTheScreen();
    expect(screen.getByText('7')).toBeOnTheScreen();
  });

  it('reads the stream again when the app comes back to the foreground, catching a missed end', async () => {
    setUp();
    let onChange: ((state: AppStateStatus) => void) | undefined;
    // Swapped by hand rather than with jest.spyOn: in this preset AppState.addEventListener is
    // itself a mock, and mockRestore would leave it returning nothing for the tests after this one.
    const original = AppState.addEventListener;
    AppState.addEventListener = ((_type: string, listener: (state: AppStateStatus) => void) => {
      onChange = listener;
      return { remove: () => undefined };
    }) as typeof AppState.addEventListener;
    fakeSupabase.onTable('streams', { data: row('ended') });
    await renderDashboard({ ...pending, status: 'live', startedAt: new Date().toISOString() });
    await screen.findByRole('header', { name: "You're live" });
    await act(async () => {
      onChange?.('active');
    });
    expect(await screen.findByRole('header', { name: 'Stream ended' })).toBeOnTheScreen();
    AppState.addEventListener = original;
  });

  it('never goes back from ended on a stale read', async () => {
    setUp();
    fakeSupabase.onTable('streams', { data: row('live', { started_at: new Date().toISOString() }) });
    await renderDashboard({ ...pending, status: 'live', startedAt: new Date().toISOString() });
    await act(async () => {
      fakeSupabase.realtime('streams', 'UPDATE', { id: 's-1', status: 'ended' });
    });
    await screen.findByRole('header', { name: 'Stream ended' });
    await act(async () => {
      fakeSupabase.channelStatus('SUBSCRIBED');
    });
    expect(screen.getByRole('header', { name: 'Stream ended' })).toBeOnTheScreen();
  });

  it('never goes back to waiting when a read from before go-live answers last', async () => {
    setUp();
    let answer!: (r: FakeResult) => void;
    fakeSupabase.onTable('streams', () => new Promise<FakeResult>((resolve) => (answer = resolve)));
    await renderDashboard();
    await screen.findByText('Waiting for OBS…');
    await act(async () => {
      fakeSupabase.channelStatus('SUBSCRIBED');
    });
    await act(async () => {
      fakeSupabase.realtime('streams', 'UPDATE', { id: 's-1', status: 'live', started_at: new Date().toISOString(), viewer_count: 3 });
    });
    await act(async () => answer({ data: row('pending') }));
    expect(screen.getByRole('header', { name: "You're live" })).toBeOnTheScreen();
    expect(screen.queryByText('Waiting for OBS…')).toBeNull();
  });

  it('shows the stream\'s numbers, read with their labels (G5, P3-APP-04)', async () => {
    setUp();
    await renderDashboard(live());
    await endedByRealtime();
    for (const label of ['1:12:40 streamed', '31 peak viewers', '+4 new followers', '186 chat messages', '1.2K reactions']) {
      expect(await screen.findByLabelText(label)).toBeOnTheScreen();
    }
    // Ended without End stream here: it may have been on purpose, in OBS or on another device.
    expect(screen.getByText(/If you didn.t stop it yourself/)).toBeOnTheScreen();
  });

  it('uses the singular for one, and no plus sign for zero followers', async () => {
    setUp();
    fakeSupabase.onRpc('get_stream_summary', {
      data: [summary({ peak_viewer_count: 1, new_follower_count: 0, chat_message_count: 1, reaction_count: 0 })],
    });
    await renderDashboard(live());
    await endedByRealtime();
    for (const label of ['1 peak viewer', '0 new followers', '1 chat message', '0 reactions']) {
      expect(await screen.findByLabelText(label)).toBeOnTheScreen();
    }
  });

  it('says when the time limit ended the stream', async () => {
    setUp();
    fakeSupabase.onRpc('get_stream_summary', { data: [summary({ duration_seconds: 4 * 3600 })] });
    await renderDashboard(live());
    await endedByRealtime();
    expect(await screen.findByRole('header', { name: 'Stream ended: time limit' })).toBeOnTheScreen();
    expect(screen.getByLabelText('4:00:00 streamed')).toBeOnTheScreen();
  });

  it('shows dashes while the numbers load, with the buttons already working', async () => {
    setUp();
    fakeSupabase.onRpc('get_stream_summary', (() => new Promise(() => undefined)) as never);
    const user = userEvent.setup();
    const onDone = jest.fn();
    await renderDashboard(live(), onDone);
    await endedByRealtime();
    expect(await screen.findByLabelText('peak viewers: loading')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Done' }));
    expect(onDone).toHaveBeenCalled();
  });

  it('offers to try again when the numbers can\'t load', async () => {
    setUp();
    fakeSupabase.onRpc('get_stream_summary', { error: { message: 'network' } });
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const user = userEvent.setup();
    await renderDashboard(live());
    await endedByRealtime();
    expect(await screen.findByText(/Couldn.t load your stats/)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Go live again' })).toBeEnabled();

    fakeSupabase.onRpc('get_stream_summary', { data: [summary()] });
    await user.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByLabelText('31 peak viewers')).toBeOnTheScreen();
    expect(summaryCalls()).toHaveLength(2);
    warn.mockRestore();
  });

  it('formats the duration', () => {
    expect(formatDuration(5)).toBe('0:05');
    expect(formatDuration(65)).toBe('1:05');
    expect(formatDuration(3723)).toBe('1:02:03');
    expect(formatDuration(-3)).toBe('0:00');
  });
});
