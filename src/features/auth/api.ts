import { getSupabase } from '@/lib/supabase';

/**
 * True if no profile has this username. Profiles are public (RLS), so a signed-out visitor can
 * check. The database's unique constraint is still the final word at sign-up.
 */
export async function isUsernameAvailable(username: string): Promise<boolean> {
  const { data, error } = await getSupabase()
    .from('profiles')
    .select('id')
    .eq('username', username)
    .maybeSingle();
  if (error) throw error;
  return data === null;
}

/** The signed-in user's username, from their public profile. */
export async function fetchOwnUsername(userId: string): Promise<string | null> {
  const { data, error } = await getSupabase()
    .from('profiles')
    .select('username')
    .eq('id', userId)
    .maybeSingle();
  if (error) throw error;
  return data?.username ?? null;
}
