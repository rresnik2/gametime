import { fireEvent, render, screen, userEvent } from '@testing-library/react-native';

import { setLocalFavorites } from '@/features/favorites/store';
import { EndCard, NobodyLive } from '@/features/feed/cold-start';
import { LiveFeed } from '@/features/feed/live-feed';
import { mockRouter } from '@/test/expo-router';
import { feedRow, usuallyLiveRow } from '@/test/fixtures';
import { renderWithApp } from '@/test/render';
import { fakeSession, fakeSupabase } from '@/test/supabase';

jest.mock('@/lib/supabase', () => jest.requireActual('@/test/supabase').supabaseModule);
jest.mock('expo-router', () => jest.requireActual('@/test/expo-router').expoRouterModule);
jest.mock('@/features/player/stream-player', () => {
  const { View } = jest.requireActual('react-native');
  const { createElement } = jest.requireActual('react');
  return { StreamPlayer: () => createElement(View, { testID: 'player' }) };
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
    fireEvent(await screen.findByLabelText('Loading streams'), 'layout', {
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

  it('offers to try again when the feed fails to load', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    fakeSupabase.onRpc('get_feed', { error: { message: 'offline' } });
    const user = userEvent.setup();
    await renderFeed();

    expect(await screen.findByText("Couldn't load the feed")).toBeOnTheScreen();
    fakeSupabase.onRpc('get_feed', { data: [feedRow()] });
    fakeSupabase.onRpc('get_usually_live', { data: [] });
    await user.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Ringward speedruns')).toBeOnTheScreen();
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
});
