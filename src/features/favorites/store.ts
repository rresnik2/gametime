import AsyncStorage from '@react-native-async-storage/async-storage';

import { getSupabase } from '@/lib/supabase';

/**
 * Favorite games picked before sign-up, kept on the device (P2-DATA-01, decision 004:
 * AsyncStorage on native, local storage on web). Signed-out feeds pass them to `get_feed`;
 * `migrateToProfile()` copies them into `favorite_games` when the viewer gets an account.
 */

const FAVORITES_KEY = 'gametime.favoriteGames';
const ONBOARDED_KEY = 'gametime.onboarded';

export const MIN_FAVORITES = 3;

export async function getLocalFavorites(): Promise<string[]> {
  const raw = await AsyncStorage.getItem(FAVORITES_KEY);
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

export async function setLocalFavorites(gameIds: string[]): Promise<void> {
  await AsyncStorage.setItem(FAVORITES_KEY, JSON.stringify([...new Set(gameIds)]));
}

/** True once the viewer finished onboarding (or signed in) on this device. */
export async function hasCompletedOnboarding(): Promise<boolean> {
  return (await AsyncStorage.getItem(ONBOARDED_KEY)) !== null;
}

export async function completeOnboarding(): Promise<void> {
  await AsyncStorage.setItem(ONBOARDED_KEY, new Date().toISOString());
}

export type MigrateResult = 'migrated' | 'kept-existing' | 'nothing-to-migrate';

/**
 * Copies the device's favorites into `favorite_games` for a new account. An account that already
 * has favorites keeps its own (a returning user logging in on a new device), so picks made on
 * this device don't pile onto them. Safe to call on every sign-in.
 */
export async function migrateToProfile(userId: string): Promise<MigrateResult> {
  const local = await getLocalFavorites();
  if (local.length === 0) return 'nothing-to-migrate';

  const supabase = getSupabase();
  const { count, error: countError } = await supabase
    .from('favorite_games')
    .select('game_id', { count: 'exact', head: true })
    .eq('user_id', userId);
  if (countError) throw countError;
  if ((count ?? 0) > 0) return 'kept-existing';

  const { error } = await supabase
    .from('favorite_games')
    .upsert(
      local.map((gameId) => ({ user_id: userId, game_id: gameId })),
      { onConflict: 'user_id,game_id', ignoreDuplicates: true },
    );
  if (error) throw error;
  return 'migrated';
}
