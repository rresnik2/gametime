import { act, screen, waitFor } from '@testing-library/react-native';
import { AppState, Text, type AppStateStatus } from 'react-native';

import { useOwnLive } from '@/features/go-live/use-own-live';
import { renderWithApp } from '@/test/render';
import { fakeSession, fakeSupabase, type FakeResult } from '@/test/supabase';

jest.mock('@/lib/supabase', () => jest.requireActual('@/test/supabase').supabaseModule);

function Probe() {
  return <Text>{useOwnLive() ? 'live' : 'not live'}</Text>;
}

describe('Go Live tab ring (P3-APP-03)', () => {
  it('turns on when the user goes live and off when the stream ends', async () => {
    fakeSupabase.onTable('streams', { data: null });
    await renderWithApp(<Probe />, { session: fakeSession('user-1') });
    expect(await screen.findByText('not live')).toBeOnTheScreen();

    await act(async () => {
      fakeSupabase.realtime('streams', 'UPDATE', { id: 's-1', user_id: 'user-1', status: 'live' });
    });
    expect(screen.getByText('live')).toBeOnTheScreen();

    await act(async () => {
      fakeSupabase.realtime('streams', 'UPDATE', { id: 's-1', user_id: 'user-1', status: 'ended' });
    });
    expect(screen.getByText('not live')).toBeOnTheScreen();
  });

  it('starts on when the user is already live, and ignores other streamers', async () => {
    fakeSupabase.onTable('streams', { data: { id: 's-1' } });
    await renderWithApp(<Probe />, { session: fakeSession('user-1') });
    await waitFor(() => expect(screen.getByText('live')).toBeOnTheScreen());

    await act(async () => {
      fakeSupabase.realtime('streams', 'UPDATE', { id: 's-2', user_id: 'someone-else', status: 'ended' });
    });
    expect(screen.getByText('live')).toBeOnTheScreen();
  });

  it('turns off when the stream ended while the app was away', async () => {
    let onChange: ((state: AppStateStatus) => void) | undefined;
    // By hand, not jest.spyOn: see live-dashboard.test.tsx.
    const original = AppState.addEventListener;
    AppState.addEventListener = ((_type: string, listener: (state: AppStateStatus) => void) => {
      onChange = listener;
      return { remove: () => undefined };
    }) as typeof AppState.addEventListener;
    fakeSupabase.onTable('streams', { data: { id: 's-1' } });
    await renderWithApp(<Probe />, { session: fakeSession('user-1') });
    await screen.findByText('live');

    // It ended while Realtime was disconnected, so no change arrives.
    fakeSupabase.onTable('streams', { data: null });
    await act(async () => onChange?.('active'));
    expect(screen.getByText('not live')).toBeOnTheScreen();
    AppState.addEventListener = original;
  });

  it('reads again when the channel reconnects, and a failed read changes nothing', async () => {
    fakeSupabase.onTable('streams', { data: null });
    await renderWithApp(<Probe />, { session: fakeSession('user-1') });
    await screen.findByText('not live');
    fakeSupabase.onTable('streams', { data: { id: 's-1' } });
    await act(async () => fakeSupabase.channelStatus('SUBSCRIBED'));
    expect(screen.getByText('live')).toBeOnTheScreen();
    fakeSupabase.onTable('streams', { error: { message: 'offline' } });
    await act(async () => fakeSupabase.channelStatus('SUBSCRIBED'));
    expect(screen.getByText('live')).toBeOnTheScreen();
  });

  it('keeps a change that arrived while the first read was on its way', async () => {
    let answer!: (r: FakeResult) => void;
    fakeSupabase.onTable('streams', () => new Promise<FakeResult>((resolve) => (answer = resolve)));
    await renderWithApp(<Probe />, { session: fakeSession('user-1') });
    await waitFor(() => expect(answer).toBeDefined());
    await act(async () => {
      fakeSupabase.realtime('streams', 'UPDATE', { id: 's-1', user_id: 'user-1', status: 'live' });
    });
    await act(async () => answer({ data: null }));
    expect(screen.getByText('live')).toBeOnTheScreen();
  });

  it('stays off when signed out', async () => {
    await renderWithApp(<Probe />);
    expect(await screen.findByText('not live')).toBeOnTheScreen();
    expect(fakeSupabase.calls.from).toHaveLength(0);
  });
});
