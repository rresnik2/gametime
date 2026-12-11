import { act, screen, waitFor } from '@testing-library/react-native';
import { Text } from 'react-native';

import { useOwnLive } from '@/features/go-live/use-own-live';
import { renderWithApp } from '@/test/render';
import { fakeSession, fakeSupabase } from '@/test/supabase';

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

  it('stays off when signed out', async () => {
    await renderWithApp(<Probe />);
    expect(await screen.findByText('not live')).toBeOnTheScreen();
    expect(fakeSupabase.calls.from).toHaveLength(0);
  });
});
