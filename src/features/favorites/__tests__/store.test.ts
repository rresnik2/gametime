import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  completeOnboarding,
  getLocalFavorites,
  hasCompletedOnboarding,
  migrateToProfile,
  setLocalFavorites,
} from '../store';

// jest.mock factories run before imports, so the package's own mock is loaded with require().
// eslint-disable-next-line @typescript-eslint/no-require-imports
jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));

const mockExistingCount = { value: 0 };
const mockUpsert = jest.fn();

jest.mock('@/lib/supabase', () => ({
  getSupabase: () => ({
    from: () => ({
      select: () => ({ eq: async () => ({ count: mockExistingCount.value, error: null }) }),
      upsert: async (...args: unknown[]) => {
        mockUpsert(...args);
        return { error: null };
      },
    }),
  }),
}));

describe('device favorites (decision 004)', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    mockUpsert.mockClear();
    mockExistingCount.value = 0;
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

  it('copies picks into a new account', async () => {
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
  });

  it("leaves an account's own favorites alone", async () => {
    mockExistingCount.value = 4;
    await setLocalFavorites(['g1', 'g2', 'g3']);
    expect(await migrateToProfile('u1')).toBe('kept-existing');
    expect(mockUpsert).not.toHaveBeenCalled();
  });

  it('does nothing without picks', async () => {
    expect(await migrateToProfile('u1')).toBe('nothing-to-migrate');
    expect(mockUpsert).not.toHaveBeenCalled();
  });
});
