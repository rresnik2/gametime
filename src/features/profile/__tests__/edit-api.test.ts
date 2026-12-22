import { fakeSupabase } from '@/test/supabase';

import {
  avatarPath,
  bioError,
  deleteAvatar,
  gamesError,
  onProfileEdited,
  ProfileSaveError,
  saveProfile,
  showProfileEdit,
  uploadAvatar,
  type ProfileEdit,
} from '../edit-api';
import { base64ToArrayBuffer, centreSquare } from '../pick-avatar';

jest.mock('@/lib/supabase', () => jest.requireActual('@/test/supabase').supabaseModule);
jest.mock('expo-image-picker', () => ({}));
jest.mock('expo-image-manipulator', () => ({ SaveFormat: { JPEG: 'jpeg' } }));

const ME = 'user-1';
const KART = { id: 'kart', name: 'Kart Racing', color: '#B388FF' };
const PUZZLE = { id: 'puzzle', name: 'Puzzle', color: '#FFD60A' };
const MOBA = { id: 'moba', name: 'MOBA', color: '#3D8BFF' };
const BEFORE: ProfileEdit = { username: 'nova', bio: 'Hi', avatarUrl: null, games: [KART, PUZZLE] };
const url = (path: string) => `http://127.0.0.1:54321/storage/v1/object/public/avatars/${path}`;

beforeEach(() => fakeSupabase.reset());

describe('field rules (P2-APP-07)', () => {
  it('match the database: bio at most 160, at least one game (decision 023)', () => {
    expect(bioError('x'.repeat(160))).toBeNull();
    expect(bioError('x'.repeat(161))).toBe('At most 160 characters.');
    expect(gamesError(['kart'])).toBeNull();
    expect(gamesError([])).toBe('Pick at least one game.');
  });
});

describe('saveProfile', () => {
  it('updates the profile row only when a profile field changed', async () => {
    fakeSupabase.onTable('profiles', { error: null });
    await saveProfile(ME, BEFORE, { ...BEFORE, bio: 'New bio' });
    expect(fakeSupabase.calls.from).toEqual([
      expect.objectContaining({
        table: 'profiles',
        action: 'update',
        values: { username: 'nova', bio: 'New bio', avatar_url: null },
        filters: [{ op: 'eq', column: 'id', value: ME }],
      }),
    ]);
  });

  it('adds and removes only the games that changed, adding first', async () => {
    fakeSupabase.onTable('favorite_games', { error: null });
    await saveProfile(ME, BEFORE, { ...BEFORE, games: [KART, MOBA] });
    const [add, remove] = fakeSupabase.calls.from;
    expect(add).toMatchObject({ table: 'favorite_games', action: 'upsert', values: [{ user_id: ME, game_id: 'moba' }] });
    expect(remove).toMatchObject({
      table: 'favorite_games',
      action: 'delete',
      filters: [
        { op: 'eq', column: 'user_id', value: ME },
        { op: 'in', column: 'game_id', value: ['puzzle'] },
      ],
    });
    expect(fakeSupabase.calls.from.some((q) => q.table === 'profiles')).toBe(false);
  });

  it('reports what is saved after each request, so a later failure loses nothing', async () => {
    fakeSupabase.onTable('profiles', { error: null });
    fakeSupabase.onTable('favorite_games', (q) => ({ error: q.action === 'delete' ? { message: 'offline' } : null }));
    const saved: ProfileEdit[] = [];
    const after = { ...BEFORE, bio: 'x', games: [KART, MOBA] };
    await expect(saveProfile(ME, BEFORE, after, (now) => saved.push(now))).rejects.toMatchObject({ field: 'games' });
    expect(saved).toEqual([
      { ...after, games: [KART, PUZZLE] },
      { ...after, games: [KART, PUZZLE, MOBA] },
    ]);
  });

  it('says when the username is taken', async () => {
    fakeSupabase.onTable('profiles', { error: { message: 'duplicate key', code: '23505' } });
    const failure = saveProfile(ME, BEFORE, { ...BEFORE, username: 'pixelpilot' });
    await expect(failure).rejects.toEqual(new ProfileSaveError('That username is taken.', 'username'));
    await expect(failure).rejects.toMatchObject({ field: 'username' });
  });

  it('words other failures for the person', async () => {
    fakeSupabase.onTable('profiles', { error: { message: 'Failed to fetch' } });
    await expect(saveProfile(ME, BEFORE, { ...BEFORE, bio: 'x' })).rejects.toThrow(
      "Couldn't save your profile. Check your connection and try again.",
    );
    fakeSupabase.onTable('favorite_games', { error: { message: 'offline' } });
    await expect(saveProfile(ME, BEFORE, { ...BEFORE, games: [KART] })).rejects.toMatchObject({ field: 'games' });
  });
});

describe('avatars', () => {
  it('uploads a JPEG under the user’s own folder with a new name, and returns its public URL', async () => {
    fakeSupabase.onStorage({ error: null });
    expect(await uploadAvatar(ME, new ArrayBuffer(8), 1700000000000)).toBe(url('user-1/1700000000000.jpg'));
    expect(fakeSupabase.calls.storage).toEqual([
      {
        bucket: 'avatars',
        action: 'upload',
        path: 'user-1/1700000000000.jpg',
        options: { contentType: 'image/jpeg', upsert: false },
      },
    ]);
  });

  it('says when the photo is too big for the bucket', async () => {
    fakeSupabase.onStorage({ error: { message: 'The object exceeded the maximum allowed size' } });
    await expect(uploadAvatar(ME, new ArrayBuffer(8))).rejects.toThrow('That photo is too big. Try another.');
  });

  it('finds the storage path only for the user’s own avatars', () => {
    expect(avatarPath(url('user-1/1.jpg'), ME)).toBe('user-1/1.jpg');
    expect(avatarPath(`${url('user-1/1.jpg')}?t=2`, ME)).toBe('user-1/1.jpg');
    expect(avatarPath(url('user-2/1.jpg'), ME)).toBeNull();
    expect(avatarPath(url('user-1/../user-2/1.jpg'), ME)).toBeNull();
    expect(avatarPath('https://example.com/me.png', ME)).toBeNull();
    expect(avatarPath(null, ME)).toBeNull();
  });

  it('deletes an old avatar of the user’s own, and nothing else', async () => {
    fakeSupabase.onStorage({ error: null });
    await deleteAvatar(url('user-1/1.jpg'), ME);
    await deleteAvatar('https://example.com/me.png', ME);
    expect(fakeSupabase.calls.storage).toEqual([{ bucket: 'avatars', action: 'remove', paths: ['user-1/1.jpg'] }]);
  });

  it('crops the centre square and decodes the JPEG', () => {
    expect(centreSquare(1200, 800)).toEqual({ originX: 200, originY: 0, width: 800, height: 800 });
    expect(centreSquare(800, 1201)).toEqual({ originX: 0, originY: 200, width: 800, height: 800 });
    expect([...new Uint8Array(base64ToArrayBuffer('/9j/'))]).toEqual([0xff, 0xd8, 0xff]);
  });
});

describe('showProfileEdit', () => {
  it('tells every listener, until they unsubscribe', () => {
    const seen = jest.fn();
    const stop = onProfileEdited(seen);
    showProfileEdit(ME, BEFORE);
    stop();
    showProfileEdit(ME, BEFORE);
    expect(seen.mock.calls).toEqual([[ME, BEFORE]]);
  });
});
