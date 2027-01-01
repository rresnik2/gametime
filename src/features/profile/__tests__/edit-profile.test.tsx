import { act, screen, userEvent, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';

import { EditProfile } from '@/features/profile/edit-profile';
import { onProfileEdited } from '@/features/profile/edit-api';
import { pickAvatar } from '@/features/profile/pick-avatar';
import { isLeavingPrevented, leaveScreen, mockRouter } from '@/test/expo-router';
import { renderWithApp } from '@/test/render';
import { fakeSession, fakeSupabase, type FakeResult, type TableQuery } from '@/test/supabase';

jest.mock('@/lib/supabase', () => jest.requireActual('@/test/supabase').supabaseModule);
jest.mock('expo-router', () => jest.requireActual('@/test/expo-router').expoRouterModule);
jest.mock('@/features/profile/pick-avatar', () => ({ pickAvatar: jest.fn() }));

const ME = 'user-1';
const KART = { id: 'kart', name: 'Kart Racing', color: '#B388FF' };
const PUZZLE = { id: 'puzzle', name: 'Puzzle', color: '#FFD60A' };
const MOBA = { id: 'moba', name: 'MOBA', color: '#3D8BFF' };
const avatarUrl = (path: string) => `http://127.0.0.1:54321/storage/v1/object/public/avatars/${path}`;

/** Answers every read edit profile makes; `profiles` writes go to `onProfileWrite`. */
function answer({ onProfileWrite = () => ({ error: null }) }: { onProfileWrite?: (q: TableQuery) => FakeResult | Promise<FakeResult> } = {}) {
  fakeSupabase.onTable('profiles', (q) =>
    q.action === 'update'
      ? onProfileWrite(q)
      : { data: { id: ME, username: 'nova', avatar_url: null, bio: 'Kart racing every weeknight.' } },
  );
  fakeSupabase.onRpc('get_profile_counts', { data: [{ follower_count: 12, following_count: 3 }] });
  fakeSupabase.onTable('streams', { data: [], count: 0 });
  fakeSupabase.onTable('favorite_games', (q) =>
    q.action === 'select' ? { data: [{ games: KART }, { games: PUZZLE }] } : { error: null },
  );
  fakeSupabase.onTable('games', {
    data: [KART, MOBA, PUZZLE].map((g) => ({ ...g, slug: g.id, cover_art_url: null, is_original: false })),
  });
  fakeSupabase.onStorage({ error: null });
}

async function renderEdit() {
  await renderWithApp(<EditProfile userId={ME} />, { session: fakeSession(ME) });
  return screen.findByDisplayValue('nova');
}

const saveButton = () => screen.getByRole('button', { name: 'Save' });

describe('edit profile (P2-APP-07, wireframe P3)', () => {
  it('saves a new bio: the profile changes at once, then the screen goes back', async () => {
    answer();
    const edits = jest.fn();
    const stop = onProfileEdited(edits);
    const user = userEvent.setup();
    await renderEdit();

    expect(saveButton()).toBeDisabled();
    expect(screen.getByText('28 / 160')).toBeOnTheScreen();
    const bio = screen.getByLabelText('Bio');
    await user.clear(bio);
    await user.type(bio, 'Be nice in chat.');
    expect(screen.getByText('16 / 160')).toBeOnTheScreen();
    expect(saveButton()).toBeEnabled();

    await user.press(saveButton());
    expect(edits).toHaveBeenCalledWith(ME, {
      username: 'nova',
      bio: 'Be nice in chat.',
      avatarUrl: null,
      games: [KART, PUZZLE],
    });
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/profile'));
    expect(fakeSupabase.calls.from.find((q) => q.table === 'profiles' && q.action === 'update')?.values).toEqual({
      username: 'nova',
      bio: 'Be nice in chat.',
      avatar_url: null,
    });
    // Saved: leaving doesn't ask about discarding.
    expect(isLeavingPrevented()).toBe(false);
    stop();
  });

  it('goes back to what was saved and says so when the username is taken', async () => {
    answer({ onProfileWrite: () => ({ error: { message: 'duplicate key', code: '23505' } }) });
    const edits = jest.fn();
    const stop = onProfileEdited(edits);
    const user = userEvent.setup();
    await renderEdit();

    const name = screen.getByLabelText('Username');
    await user.clear(name);
    await user.type(name, 'PixelPilot');
    expect(screen.getByDisplayValue('pixelpilot')).toBeOnTheScreen();
    await user.press(saveButton());

    expect(await screen.findByText('That username is taken.')).toBeOnTheScreen();
    expect(edits.mock.calls.map(([, edit]) => edit.username)).toEqual(['pixelpilot', 'nova']);
    expect(mockRouter.replace).not.toHaveBeenCalled();
    expect(mockRouter.back).not.toHaveBeenCalled();
    // The edit is kept, to fix and save again.
    expect(screen.getByDisplayValue('pixelpilot')).toBeOnTheScreen();
    stop();
  });

  it('checks the username before saving, with the database’s rule', async () => {
    answer();
    const user = userEvent.setup();
    await renderEdit();
    const name = screen.getByLabelText('Username');
    await user.clear(name);
    await user.type(name, 'no');
    await user.press(saveButton());
    expect(screen.getByText('At least 3 characters.')).toBeOnTheScreen();
    expect(fakeSupabase.calls.from.some((q) => q.action === 'update')).toBe(false);
  });

  it('adds and removes games, but keeps at least one (decision 023)', async () => {
    answer();
    const user = userEvent.setup();
    await renderEdit();

    await user.press(screen.getByRole('button', { name: 'Remove Kart Racing' }));
    await user.press(screen.getByRole('button', { name: 'Remove Puzzle' }));
    await user.press(saveButton());
    expect(screen.getByText('Pick at least one game.')).toBeOnTheScreen();
    expect(fakeSupabase.calls.from.some((q) => q.table === 'favorite_games' && q.action !== 'select')).toBe(false);

    await user.press(screen.getByRole('button', { name: '＋ Add' }));
    await user.press(screen.getByRole('button', { name: 'Add MOBA' }));
    await user.press(saveButton());
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/profile'));
    const writes = fakeSupabase.calls.from.filter((q) => q.table === 'favorite_games' && q.action !== 'select');
    expect(writes.map((q) => q.action)).toEqual(['upsert', 'delete']);
    expect(writes[0].values).toEqual([{ user_id: ME, game_id: 'moba' }]);
  });

  it('uploads a new photo to the user’s folder and saves its URL', async () => {
    answer();
    jest.mocked(pickAvatar).mockResolvedValueOnce({ jpeg: new ArrayBuffer(4), previewUri: 'file:///avatar.jpg' });
    const user = userEvent.setup();
    await renderEdit();

    await user.press(screen.getByRole('button', { name: 'Change photo' }));
    await waitFor(() => expect(saveButton()).toBeEnabled());
    const upload = fakeSupabase.calls.storage[0];
    expect(upload).toMatchObject({ bucket: 'avatars', action: 'upload' });
    expect(upload.action === 'upload' && upload.path).toMatch(/^user-1\/\d+\.jpg$/);

    await user.press(saveButton());
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/profile'));
    const update = fakeSupabase.calls.from.find((q) => q.table === 'profiles' && q.action === 'update');
    expect(update?.values).toMatchObject({ avatar_url: avatarUrl((upload as { path: string }).path) });
  });

  it('asks before leaving with changes, and deletes a photo that was never saved', async () => {
    answer();
    jest.mocked(pickAvatar).mockResolvedValueOnce({ jpeg: new ArrayBuffer(4), previewUri: 'file:///avatar.jpg' });
    const alert = jest.spyOn(Alert, 'alert');
    const user = userEvent.setup();
    await renderEdit();

    // Nothing changed: leaving just goes back.
    leaveScreen();
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    expect(alert).not.toHaveBeenCalled();

    await user.press(screen.getByRole('button', { name: 'Change photo' }));
    await waitFor(() => expect(saveButton()).toBeEnabled());
    const path = (fakeSupabase.calls.storage[0] as { path: string }).path;

    // "Keep editing" stays.
    alert.mockImplementationOnce((_title, _message, buttons) => buttons?.[0].onPress?.());
    expect(leaveScreen()).not.toHaveBeenCalled();

    // "Discard" leaves and removes the upload.
    alert.mockImplementationOnce((_title, _message, buttons) => buttons?.[1].onPress?.());
    let repeat!: jest.Mock;
    await act(async () => {
      repeat = leaveScreen();
    });
    expect(alert).toHaveBeenLastCalledWith('Discard changes?', undefined, expect.any(Array));
    expect(repeat).toHaveBeenCalled();
    expect(fakeSupabase.calls.storage.at(-1)).toEqual({ bucket: 'avatars', action: 'remove', paths: [path] });
    alert.mockRestore();
  });

  it('keeps the live photo when the games fail after the profile was saved (review of #213)', async () => {
    answer();
    const oldPhoto = avatarUrl('user-1/1.jpg');
    fakeSupabase.onTable('profiles', (q) =>
      q.action === 'update' ? { error: null } : { data: { id: ME, username: 'nova', avatar_url: oldPhoto, bio: null } },
    );
    fakeSupabase.onTable('favorite_games', (q) =>
      q.action === 'select' ? { data: [{ games: KART }, { games: PUZZLE }] } : { error: { message: 'offline' } },
    );
    jest.mocked(pickAvatar).mockResolvedValueOnce({ jpeg: new ArrayBuffer(4), previewUri: 'file:///avatar.jpg' });
    const edits = jest.fn();
    const stop = onProfileEdited(edits);
    const alert = jest.spyOn(Alert, 'alert');
    const user = userEvent.setup();
    await renderEdit();

    await user.press(screen.getByRole('button', { name: 'Change photo' }));
    await waitFor(() => expect(saveButton()).toBeEnabled());
    const path = (fakeSupabase.calls.storage[0] as { path: string }).path;
    await user.press(screen.getByRole('button', { name: 'Remove Puzzle' }));
    await user.press(saveButton());
    expect(await screen.findByText("Couldn't save your games. Try again.")).toBeOnTheScreen();
    // Other screens keep the new photo (it's saved) and get the old games back.
    expect(edits.mock.calls.at(-1)[1]).toMatchObject({ avatarUrl: avatarUrl(path), games: [KART, PUZZLE] });

    alert.mockImplementationOnce((_title, _message, buttons) => buttons?.[1].onPress?.());
    await act(async () => {
      leaveScreen();
    });
    const removed = fakeSupabase.calls.storage.flatMap((c) => (c.action === 'remove' ? c.paths : []));
    expect(removed).toEqual(['user-1/1.jpg']);
    alert.mockRestore();
    stop();
  });

  it('keeps a photo whose save got no answer: it may be live', async () => {
    answer({ onProfileWrite: () => ({ error: { message: 'Failed to fetch', code: '' } }) });
    jest.mocked(pickAvatar).mockResolvedValueOnce({ jpeg: new ArrayBuffer(4), previewUri: 'file:///avatar.jpg' });
    const alert = jest.spyOn(Alert, 'alert');
    const user = userEvent.setup();
    await renderEdit();
    await user.press(screen.getByRole('button', { name: 'Change photo' }));
    await waitFor(() => expect(saveButton()).toBeEnabled());
    await user.press(saveButton());
    await screen.findByText(/Couldn't save your profile/);

    alert.mockImplementationOnce((_title, _message, buttons) => buttons?.[1].onPress?.());
    await act(async () => {
      leaveScreen();
    });
    expect(fakeSupabase.calls.storage.some((c) => c.action === 'remove')).toBe(false);
    alert.mockRestore();
  });

  it('can’t be left while saving', async () => {
    let finish!: (r: FakeResult) => void;
    answer({ onProfileWrite: () => new Promise<FakeResult>((resolve) => (finish = resolve)) });
    const alert = jest.spyOn(Alert, 'alert');
    const user = userEvent.setup();
    await renderEdit();
    await user.type(screen.getByLabelText('Bio'), '!');
    await user.press(saveButton());

    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    expect(leaveScreen()).not.toHaveBeenCalled();
    expect(alert).not.toHaveBeenCalled();
    await act(async () => finish({ error: null }));
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/profile'));
    alert.mockRestore();
  });

  it('says so when the profile can’t load', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    answer();
    fakeSupabase.onTable('profiles', { error: { message: 'offline' } });
    await renderWithApp(<EditProfile userId={ME} />, { session: fakeSession(ME) });
    expect(await screen.findByText("Couldn't load your profile")).toBeOnTheScreen();
    warn.mockRestore();
  });
});
