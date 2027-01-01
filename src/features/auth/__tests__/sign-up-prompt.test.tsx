import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';

import AuthLayout from '@/app/auth/_layout';
import { leaveAuth } from '@/features/auth/finish';
import { askToSignUp } from '@/features/auth/sign-up-prompt';
import { LiveFeed } from '@/features/feed/live-feed';
import { FullProfile } from '@/features/profile/full-profile';
import { mockRouter } from '@/test/expo-router';
import { feedRow, usuallyLiveRow } from '@/test/fixtures';
import { renderWithApp } from '@/test/render';
import { fakeSession, fakeSupabase, type FakeResult } from '@/test/supabase';

jest.mock('@/lib/supabase', () => jest.requireActual('@/test/supabase').supabaseModule);
jest.mock('expo-router', () => {
  const { expoRouterModule } = jest.requireActual('@/test/expo-router');
  return { ...expoRouterModule, Stack: Object.assign(() => null, { Screen: () => null }) };
});
jest.mock('@/features/player/stream-player', () => {
  const { View } = jest.requireActual('react-native');
  const { createElement } = jest.requireActual('react');
  return {
    StreamPlayer: ({ uri, active }: { uri: string; active: boolean }) =>
      createElement(View, { testID: `player:${uri}:${active ? 'playing' : 'paused'}` }),
  };
});

const ME = 'me';
const FIRST = feedRow({ stream_id: 's1', streamer_id: 'nova-id', streamer_username: 'nova', playback_url: 'https://x.test/1.m3u8' });
const SECOND = feedRow({ stream_id: 's2', streamer_id: 'kq-id', streamer_username: 'kartqueen', playback_url: 'https://x.test/2.m3u8' });
const HEIGHT = 844;

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const press = async (name: string | RegExp) => fireEvent.press(button(name));
const playing = (n: number) => screen.findByTestId(`player:https://x.test/${n}.m3u8:playing`, {}, { timeout: 3000 });
const saved = (table: string) => fakeSupabase.calls.from.filter((q) => q.table === table && q.action === 'insert').map((q) => q.values);
const layout = async () =>
  fireEvent(await screen.findByLabelText('Loading streams'), 'layout', {
    nativeEvent: { layout: { x: 0, y: 0, width: 390, height: HEIGHT } },
  });

/** The feed, signed out, on its second stream. */
async function watchSecond() {
  await renderWithApp(<LiveFeed />);
  await layout();
  await playing(1);
  await fireEvent.scroll(screen.getByTestId('feed-list'), {
    nativeEvent: { contentOffset: { y: HEIGHT, x: 0 }, contentSize: { height: HEIGHT * 3, width: 390 }, layoutMeasurement: { height: HEIGHT, width: 390 } },
  });
  await playing(2);
}

/** What the auth screens do once Supabase has signed the viewer in. */
async function signIn(userId = ME) {
  await act(async () => fakeSupabase.signIn(fakeSession(userId)));
  await act(async () => leaveAuth());
}

beforeEach(() => {
  fakeSupabase.onRpc('get_feed', { data: [FIRST, SECOND] });
  fakeSupabase.onRpc('get_usually_live', { data: [] });
  fakeSupabase.onRpc('heartbeat_stream', { data: null });
  fakeSupabase.onTable('chat_messages', { data: [] });
  fakeSupabase.onTable('blocks', { data: [] });
  fakeSupabase.onTable('game_sessions', { data: null });
  fakeSupabase.onTable('follows', { error: null, count: 0 });
  fakeSupabase.onTable('reactions', (q) => (q.action === 'insert' ? { error: null } : { count: 5 }));
});

describe('the sheet (W2d)', () => {
  it('names what was tapped, and goes on to sign up or log in', async () => {
    await renderWithApp(<></>);
    await act(async () => askToSignUp({ title: 'Sign up to follow nova', streamId: 's1' }));
    expect(screen.getByRole('header', { name: 'Sign up to follow nova' })).toBeOnTheScreen();
    await press('Sign up');
    expect(mockRouter.push).toHaveBeenLastCalledWith('/auth/sign-up');
    expect(screen.queryByText('Sign up to follow nova')).toBeNull();

    await act(async () => askToSignUp({ title: 'Sign up to chat' }));
    await press('Log in');
    expect(mockRouter.push).toHaveBeenLastCalledWith('/auth/log-in');
  });

  it('finishes the action once, only after signing in', async () => {
    const run = jest.fn();
    await renderWithApp(<></>);
    await act(async () => askToSignUp({ title: 'Sign up to follow nova', run }));
    await press('Sign up');
    expect(run).not.toHaveBeenCalled();
    await signIn();
    expect(run.mock.calls).toEqual([[ME]]);
    await signIn();
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('counts only the first tap, since the sheet takes taps while it slides away', async () => {
    const run = jest.fn();
    await renderWithApp(<></>);
    await act(async () => askToSignUp({ title: 'Sign up to follow nova', run }));
    const logIn = button('Log in');
    const notNow = button('Not now');
    // Both in one go, before the sheet has closed.
    await act(async () => {
      logIn.props.onClick();
      logIn.props.onClick();
      notNow.props.onClick();
    });
    expect(mockRouter.push.mock.calls).toEqual([['/auth/log-in']]);
    await signIn();
    expect(run).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['Not now', () => press('Not now')],
    ['a tap on the dim area', async () => fireEvent.press(screen.getByLabelText('Close', { includeHiddenElements: true }))],
    [
      'leaving the auth screens without an account',
      async () => {
        await press('Sign up');
        const auth = await renderWithApp(<AuthLayout />);
        await auth.unmount();
      },
    ],
  ])('forgets the action after %s', async (_, leave) => {
    const run = jest.fn();
    await renderWithApp(<></>);
    await act(async () => askToSignUp({ title: 'Sign up to follow nova', run }));
    await leave();
    await renderWithApp(<></>);
    await signIn();
    expect(run).not.toHaveBeenCalled();
  });
});

describe('back on the stream (P3-APP-14)', () => {
  it('sends the heart on the stream it was for, not the one the feed reloads to', async () => {
    await watchSecond();
    await press(/^Send a heart/);
    expect(screen.getByRole('header', { name: 'Sign up to send hearts' })).toBeOnTheScreen();
    await press('Sign up');
    await signIn();
    await playing(2);
    await waitFor(() => expect(saved('reactions')).toEqual([{ stream_id: 's2', user_id: ME }]));
  });

  it('opens chat with the message box ready', async () => {
    await watchSecond();
    await press('Chat');
    await press('Sign up to chat');
    await press('Log in');
    await signIn();
    await playing(2);
    expect((await screen.findByLabelText('Message')).props.autoFocus).toBe(true);
  });

  it('follows, and shows it although the feed was asked for before the follow was saved', async () => {
    await watchSecond();
    await press('Follow kartqueen');
    await press('Sign up');
    // The reload's answer says "not followed" and arrives after the follow is saved.
    let answer: (r: FakeResult) => void = () => undefined;
    fakeSupabase.onRpc('get_feed', () => new Promise<FakeResult>((resolve) => (answer = resolve)));
    await signIn();
    await waitFor(() => expect(saved('follows')).toEqual([{ follower_id: ME, followee_id: 'kq-id' }]));
    await act(async () => answer({ data: [FIRST, SECOND] }));
    await playing(2);
    expect(button('Following kartqueen')).toBeOnTheScreen();
  });

  it('opens the report menu it was asked for', async () => {
    await watchSecond();
    await fireEvent.press(screen.getByHintText('Report or block kartqueen'));
    expect(screen.getByRole('header', { name: 'Sign up to report or block kartqueen' })).toBeOnTheScreen();
    await press('Sign up');
    await signIn();
    expect(await screen.findByText('Report stream')).toBeOnTheScreen();
    await playing(2);
  });

  it('opens the menu for a chat message, on the stream it was sent in', async () => {
    fakeSupabase.onTable('chat_messages', {
      data: [{ id: 42, stream_id: 's2', user_id: 'troll-id', text: 'free skins', created_at: '2026-12-30T00:00:00Z', profiles: { username: 'troll_42' } }],
    });
    await watchSecond();
    await press('Chat');
    await fireEvent(await screen.findByLabelText(/free skins/), 'longPress');
    expect(screen.getByRole('header', { name: 'Sign up to report or block troll_42' })).toBeOnTheScreen();
    await press('Sign up');
    await signIn();
    expect(await screen.findByText('Report message')).toBeOnTheScreen();
    await playing(2);
  });

  it('opens the raid sheet', async () => {
    fakeSupabase.onTable('game_sessions', {
      data: { raids_enabled: true, omens_enabled: false, chaos_enabled: false, streams: { games: { slug: 'ringward' } } },
    });
    await watchSecond();
    await fireEvent.press(await screen.findByRole('button', { name: /^Raid/ }));
    expect(screen.getByRole('header', { name: 'Sign up to raid' })).toBeOnTheScreen();
    await press('Sign up');
    await signIn();
    expect(await screen.findByText('Tap a slot to throw.')).toBeOnTheScreen();
  });

  it('stays at the top and does nothing when the stream ended meanwhile', async () => {
    await watchSecond();
    await press(/^Send a heart/);
    await press('Sign up');
    fakeSupabase.onRpc('get_feed', { data: [FIRST] });
    fakeSupabase.onTable('streams', { data: null });
    await signIn();
    await playing(1);
    await waitFor(() => expect(fakeSupabase.calls.from.some((q) => q.table === 'streams')).toBe(true));
    expect(saved('reactions')).toEqual([]);
  });
});

it('does not follow yourself when you log in as the streamer', async () => {
  fakeSupabase.onRpc('get_feed', { data: [] });
  fakeSupabase.onRpc('get_usually_live', { data: [usuallyLiveRow()] });
  await renderWithApp(<LiveFeed />);
  await layout();
  await fireEvent.press(await screen.findByRole('button', { name: 'Follow nightowl' }));
  await press('Log in');
  await signIn('streamer-9');
  expect(saved('follows')).toEqual([]);
});

it('follows from a profile page', async () => {
  fakeSupabase.onTable('profiles', { data: { id: 'nova-id', username: 'nova', bio: null, avatar_url: null } });
  fakeSupabase.onRpc('get_profile_counts', { data: [{ follower_count: 3, following_count: 0 }] });
  fakeSupabase.onTable('streams', { data: [], count: 0 });
  fakeSupabase.onTable('favorite_games', { data: [] });
  fakeSupabase.onRpc('has_blocked_me', { data: false });
  await renderWithApp(<FullProfile who={{ username: 'nova' }} />);
  await fireEvent.press(await screen.findByRole('button', { name: 'Follow' }));
  expect(screen.getByRole('header', { name: 'Sign up to follow nova' })).toBeOnTheScreen();
  await press('Sign up');
  await signIn();
  expect(await screen.findByRole('button', { name: 'Following' })).toBeOnTheScreen();
  expect(saved('follows')).toEqual([{ follower_id: ME, followee_id: 'nova-id' }]);
});
