import { act, screen, userEvent, waitFor } from '@testing-library/react-native';

import ProfileScreen from '@/app/(tabs)/profile';
import { onFollowSaved, setFollowing } from '@/features/feed/api';
import { showProfileEdit } from '@/features/profile/edit-api';
import { FullProfile } from '@/features/profile/full-profile';
import { MiniProfileSheet } from '@/features/profile/mini-profile-sheet';
import { mockRouter } from '@/test/expo-router';
import { renderWithApp } from '@/test/render';
import { fakeSession, fakeSupabase, type FakeResult, type TableQuery } from '@/test/supabase';

jest.mock('@/lib/supabase', () => jest.requireActual('@/test/supabase').supabaseModule);
jest.mock('expo-router', () => jest.requireActual('@/test/expo-router').expoRouterModule);

const VIEWER = 'viewer-1';
const ALICE = { id: 'alice-id', username: 'alice', avatar_url: null, bio: null };
const BOB = { id: 'bob-id', username: 'bob', avatar_url: null, bio: null };
const ME = { id: VIEWER, username: 'me_myself', avatar_url: null, bio: null };

const filter = (q: TableQuery, column: string) => q.filters.find((f) => f.column === column)?.value;

/**
 * Answers every read `fetchProfile` makes. `profileRow` can hold the answer back (a slow network).
 */
function answerProfiles({
  people = [ALICE, BOB, ME],
  profileRow,
  hasBlockedMe = false,
}: {
  people?: (typeof ALICE)[];
  profileRow?: (row: (typeof ALICE) | null) => FakeResult | Promise<FakeResult>;
  hasBlockedMe?: boolean;
} = {}) {
  fakeSupabase.onTable('profiles', (q) => {
    const id = filter(q, 'id');
    const username = filter(q, 'username');
    const row = people.find((p) => p.id === id || p.username === username) ?? null;
    return profileRow ? profileRow(row) : { data: row };
  });
  fakeSupabase.onRpc('get_profile_counts', { data: [{ follower_count: 12, following_count: 3 }] });
  fakeSupabase.onTable('streams', { data: [], count: 0 });
  fakeSupabase.onTable('favorite_games', { data: [] });
  fakeSupabase.onTable('follows', (q) => (q.action === 'select' ? { count: 0 } : { error: null }));
  fakeSupabase.onTable('blocks', { count: 0 });
  fakeSupabase.onRpc('has_blocked_me', { data: hasBlockedMe });
}

describe('Profile tab (P1, P2-APP-06)', () => {
  it('keeps Log out when your profile fails to load', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    fakeSupabase.onTable('profiles', { error: { message: 'offline' } });
    const user = userEvent.setup();
    await renderWithApp(<ProfileScreen />, { session: fakeSession(VIEWER) });

    expect(await screen.findByText("Couldn't load this profile")).toBeOnTheScreen();
    expect(screen.getByText('Signed in as viewer@gametime.test')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Log out' }));
    expect(fakeSupabase.client.auth.signOut).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('shows Log out under your loaded profile too', async () => {
    answerProfiles();
    await renderWithApp(<ProfileScreen />, { session: fakeSession(VIEWER) });

    expect(await screen.findByText('12 followers')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Log out' })).toBeOnTheScreen();
  });

  it('opens edit profile, and shows an edit at once (P2-APP-07)', async () => {
    answerProfiles();
    const user = userEvent.setup();
    await renderWithApp(<ProfileScreen />, { session: fakeSession(VIEWER) });

    await user.press(await screen.findByRole('button', { name: 'Edit profile' }));
    expect(mockRouter.push).toHaveBeenCalledWith('/profile/edit');

    await act(async () =>
      showProfileEdit(VIEWER, { username: 'new_me', bio: 'Fresh bio', avatarUrl: null, games: [] }),
    );
    expect(screen.getByText('new_me')).toBeOnTheScreen();
    expect(screen.getByText('Fresh bio')).toBeOnTheScreen();
    // Someone else's edit changes nothing here.
    await act(async () => showProfileEdit(ALICE.id, { username: 'alice2', bio: null, avatarUrl: null, games: [] }));
    expect(screen.getByText('new_me')).toBeOnTheScreen();
  });
});

describe('a profile\'s streams', () => {
  it('leaves out a Go Live that never went live, from the count and the list', async () => {
    answerProfiles();
    const game = { id: 'g-1', name: 'Kart Racing', color: '#3DA9FC' };
    const rows = [
      { id: 's-1', title: 'Real stream', status: 'ended', started_at: '2026-12-20T20:00:00Z', ended_at: '2026-12-20T21:00:00Z', games: game },
      { id: 's-2', title: 'Cancelled', status: 'ended', started_at: null, ended_at: '2026-12-21T20:00:00Z', games: game },
    ];
    // The database's side of `started_at is not null`.
    fakeSupabase.onTable('streams', (q) => {
      const data = q.filters.some((f) => f.op === 'not' && f.column === 'started_at') ? rows.filter((r) => r.started_at) : rows;
      return { data, count: data.length };
    });
    await renderWithApp(<FullProfile who={{ username: 'alice' }} showBack />, { session: fakeSession(VIEWER) });
    expect(await screen.findByText('Real stream')).toBeOnTheScreen();
    expect(screen.getByText('1 stream')).toBeOnTheScreen();
    expect(screen.queryByText('Cancelled')).toBeNull();
  });
});

describe('mini-profile sheet (W4)', () => {
  it("shows the streamer it was opened for, even when an earlier streamer's profile arrives last", async () => {
    let releaseAlice: () => void = () => undefined;
    answerProfiles({
      profileRow: (row) =>
        row?.id === ALICE.id
          ? new Promise<FakeResult>((resolve) => {
              releaseAlice = () => resolve({ data: row });
            })
          : { data: row },
    });
    const props = { onClose: jest.fn(), onFollowChange: jest.fn() };
    await renderWithApp(<MiniProfileSheet streamerId={ALICE.id} {...props} />, { session: fakeSession(VIEWER) });
    await screen.findByLabelText('Loading profile');

    // Closed and reopened for Bob while Alice's profile is still on its way.
    await screen.rerender(<MiniProfileSheet streamerId={BOB.id} {...props} />);
    expect(await screen.findByText('bob')).toBeOnTheScreen();
    await act(async () => releaseAlice());

    await waitFor(() => expect(fakeSupabase.calls.rpc.filter((c) => c.name === 'has_blocked_me')).toHaveLength(2));
    expect(screen.getByText('bob')).toBeOnTheScreen();
    expect(screen.queryByText('alice')).not.toBeOnTheScreen();
  });
});

describe('another user’s profile (P2)', () => {
  it('says the profile isn’t available, without the name, when its owner blocked you', async () => {
    answerProfiles({ hasBlockedMe: true });
    await renderWithApp(<FullProfile who={{ username: 'alice' }} showBack />, { session: fakeSession(VIEWER) });

    expect(await screen.findByText("This profile isn't available")).toBeOnTheScreen();
    expect(screen.queryByText('@alice')).not.toBeOnTheScreen();
    expect(screen.getByText('Profile')).toBeOnTheScreen();
    // Asked only about the viewer; the viewer's own blocks come from their rows.
    expect(fakeSupabase.calls.rpc).toContainEqual({ name: 'has_blocked_me', args: { other: ALICE.id } });
    expect(fakeSupabase.calls.from.find((q) => q.table === 'blocks')?.filters).toEqual([
      { op: 'eq', column: 'blocker_id', value: VIEWER },
      { op: 'eq', column: 'blocked_id', value: ALICE.id },
    ]);
  });

  it('tells the feed when you follow from the profile page', async () => {
    answerProfiles();
    const saved = jest.fn();
    const stop = onFollowSaved(saved);
    const user = userEvent.setup();
    await renderWithApp(<FullProfile who={{ username: 'alice' }} showBack />, { session: fakeSession(VIEWER) });

    await user.press(await screen.findByRole('button', { name: 'Follow' }));
    await waitFor(() => expect(saved).toHaveBeenCalledWith(ALICE.id, true));
    expect(screen.getByText('13 followers')).toBeOnTheScreen();
    stop();
  });

  it('shows a follow saved somewhere else, such as a feed card (P3-APP-07)', async () => {
    answerProfiles();
    await renderWithApp(<FullProfile who={{ username: 'alice' }} showBack />, { session: fakeSession(VIEWER) });
    expect(await screen.findByRole('button', { name: 'Follow' })).toBeOnTheScreen();
    expect(screen.getByText('12 followers')).toBeOnTheScreen();

    // A feed card follows Alice: this page's button and count follow along, once.
    await act(() => setFollowing(VIEWER, ALICE.id, true));
    await act(() => setFollowing(VIEWER, ALICE.id, true));
    expect(screen.getByRole('button', { name: 'Following' })).toBeOnTheScreen();
    expect(screen.getByText('13 followers')).toBeOnTheScreen();

    // Someone else's follow leaves Alice's page alone.
    await act(() => setFollowing(VIEWER, BOB.id, true));
    expect(screen.getByText('13 followers')).toBeOnTheScreen();

    await act(() => setFollowing(VIEWER, ALICE.id, false));
    expect(screen.getByRole('button', { name: 'Follow' })).toBeOnTheScreen();
    expect(screen.getByText('12 followers')).toBeOnTheScreen();
  });
});
