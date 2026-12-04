import AsyncStorage from '@react-native-async-storage/async-storage';

import { getSupabase } from '@/lib/supabase';

/**
 * Favorite games picked before sign-up, kept on the device (P2-DATA-01, decision 004:
 * AsyncStorage on native, local storage on web). Signed-out feeds pass them to `get_feed`;
 * `migrateToProfile()` copies them into `favorite_games` when the viewer signs up, and only then:
 * logging in to an existing account never takes this device's picks.
 */

const FAVORITES_KEY = 'gametime.favoriteGames';
const ONBOARDED_KEY = 'gametime.onboarded';
/** The id of an account signed up on this device that hasn't confirmed its email yet. */
const PENDING_KEY = 'gametime.favoritesPendingFor';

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

export async function clearLocalFavorites(): Promise<void> {
  await AsyncStorage.removeItem(FAVORITES_KEY);
}

export type MigrateResult = 'migrated' | 'kept-existing' | 'nothing-to-migrate';

/**
 * Copies the device's favorites into `favorite_games` for an account just signed up on this device,
 * then clears them from the device, so they can't come back later or reach another account. An
 * account that already has favorites keeps its own. Ids of games that no longer exist are dropped.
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
  if ((count ?? 0) > 0) {
    await clearLocalFavorites();
    return 'kept-existing';
  }

  // A deleted game would fail the whole insert on its foreign key.
  const { data: games, error: gamesError } = await supabase.from('games').select('id').in('id', local);
  if (gamesError) throw gamesError;
  const known = new Set(games.map((g) => g.id));
  const rows = local.filter((id) => known.has(id)).map((gameId) => ({ user_id: userId, game_id: gameId }));
  if (rows.length > 0) {
    const { error } = await supabase
      .from('favorite_games')
      .upsert(rows, { onConflict: 'user_id,game_id', ignoreDuplicates: true });
    if (error) throw error;
  }
  await clearLocalFavorites();
  return rows.length > 0 ? 'migrated' : 'nothing-to-migrate';
}

/**
 * Sign-up with email confirmation has no session yet: remember the new account, so its first
 * sign-in on this device (after the link is opened) gets the picks.
 */
export async function setPendingMigration(userId: string): Promise<void> {
  await AsyncStorage.setItem(PENDING_KEY, userId);
}

/** On sign-in: migrates only if this is the account signed up on this device. */
export async function migrateIfPending(userId: string): Promise<MigrateResult | 'not-pending'> {
  if ((await AsyncStorage.getItem(PENDING_KEY)) !== userId) return 'not-pending';
  const result = await migrateToProfile(userId);
  await AsyncStorage.removeItem(PENDING_KEY);
  return result;
}
