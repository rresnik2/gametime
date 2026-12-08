import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  completeOnboarding,
  getLocalFavorites,
  hasCompletedOnboarding,
  migrateIfPending,
  migrateToProfile,
  setLocalFavorites,
  setPendingMigration,
} from '../store';

// jest.mock factories run before imports, so the package's own mock is loaded with require().
// eslint-disable-next-line @typescript-eslint/no-require-imports
jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));

// A tiny in-memory database: favorite_games rows by user, and the games that exist.
const mockDb = { favorites: [] as { user_id: string; game_id: string }[], games: new Set<string>() };
const mockUpsert = jest.fn();

jest.mock('@/lib/supabase', () => ({
  getSupabase: () => ({
    from: (table: string) => ({
      select: () => ({
        eq: async (column: string, value: string) => ({
          count: mockDb.favorites.filter((r) => (r as Record<string, string>)[column] === value).length,
          error: null,
        }),
        in: async (column: string, values: string[]) => {
          if (table !== 'games' || column !== 'id') throw new Error(`unexpected ${table}.${column}`);
          return { data: values.filter((id) => mockDb.games.has(id)).map((id) => ({ id })), error: null };
        },
      }),
      upsert: async (rows: { user_id: string; game_id: string }[], options: unknown) => {
        mockUpsert(rows, options);
        for (const row of rows) {
          if (!mockDb.favorites.some((r) => r.user_id === row.user_id && r.game_id === row.game_id)) {
            mockDb.favorites.push(row);
          }
        }
        return { error: null };
      },
    }),
  }),
}));

const favoritesOf = (userId: string) => mockDb.favorites.filter((r) => r.user_id === userId).map((r) => r.game_id);

describe('device favorites (decision 004)', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    mockUpsert.mockClear();
    mockDb.favorites = [];
    mockDb.games = new Set(['g1', 'g2', 'g3', 'g4']);
  });

  it('stores picks without duplicates', async () => {
    expect(await getLocalFavorites()).toEqual([]);
    await setLocalFavorites(['a', 'b', 'a', 'c']);
    expect(await getLocalFavorites()).toEqual(['a', 'b', 'c']);
  });

  it('ignores a corrupt stored value', async () => {
    await AsyncStorage.setItem('gametime.favoriteGames', '{oops');
    expect(await getLocalFavorites()).toEqual([]);
  });

  it('remembers that onboarding is done', async () => {
    expect(await hasCompletedOnboarding()).toBe(false);
    await completeOnboarding();
    expect(await hasCompletedOnboarding()).toBe(true);
  });

  it('copies picks into a new account, then clears them from the device', async () => {
    await setLocalFavorites(['g1', 'g2', 'g3']);
    expect(await migrateToProfile('u1')).toBe('migrated');
    expect(mockUpsert).toHaveBeenCalledWith(
      [
        { user_id: 'u1', game_id: 'g1' },
        { user_id: 'u1', game_id: 'g2' },
        { user_id: 'u1', game_id: 'g3' },
      ],
      { onConflict: 'user_id,game_id', ignoreDuplicates: true },
    );
    expect(favoritesOf('u1')).toEqual(['g1', 'g2', 'g3']);
    expect(await getLocalFavorites()).toEqual([]);
  });

  it('does nothing the second time, even after the user removed every favorite', async () => {
    await setLocalFavorites(['g1', 'g2', 'g3']);
    await migrateToProfile('u1');
    mockDb.favorites = [];
    expect(await migrateToProfile('u1')).toBe('nothing-to-migrate');
    expect(favoritesOf('u1')).toEqual([]);
  });

  it("leaves an account's own favorites alone and clears the device's picks", async () => {
    mockDb.favorites = [{ user_id: 'u1', game_id: 'g4' }];
    await setLocalFavorites(['g1', 'g2', 'g3']);
    expect(await migrateToProfile('u1')).toBe('kept-existing');
    expect(mockUpsert).not.toHaveBeenCalled();
    expect(await getLocalFavorites()).toEqual([]);
  });

  it("counts only this account's favorites", async () => {
    mockDb.favorites = [{ user_id: 'someone-else', game_id: 'g4' }];
    await setLocalFavorites(['g1', 'g2', 'g3']);
    expect(await migrateToProfile('u1')).toBe('migrated');
    expect(favoritesOf('someone-else')).toEqual(['g4']);
  });

  it('drops games that no longer exist', async () => {
    await setLocalFavorites(['g1', 'deleted', 'g2']);
    expect(await migrateToProfile('u1')).toBe('migrated');
    expect(favoritesOf('u1')).toEqual(['g1', 'g2']);
  });

  it('does nothing without picks', async () => {
    expect(await migrateToProfile('u1')).toBe('nothing-to-migrate');
    expect(mockUpsert).not.toHaveBeenCalled();
  });

  it('migrates on sign-in only for the account signed up on this device', async () => {
    await setLocalFavorites(['g1', 'g2', 'g3']);
    expect(await migrateIfPending('u1')).toBe('not-pending');
    await setPendingMigration('u2');
    expect(await migrateIfPending('u1')).toBe('not-pending');
    expect(favoritesOf('u1')).toEqual([]);
    expect(await migrateIfPending('u2')).toBe('migrated');
    expect(favoritesOf('u2')).toEqual(['g1', 'g2', 'g3']);
    expect(await migrateIfPending('u2')).toBe('not-pending');
  });
});
