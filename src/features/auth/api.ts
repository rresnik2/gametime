import { getSupabase } from '@/lib/supabase';

/**
 * True if nobody has this username (P2-DATA-04's `is_username_available` RPC, which ignores
 * case and answers only yes or no). The database's unique constraint is still the final word at
 * sign-up.
 */
export async function isUsernameAvailable(username: string): Promise<boolean> {
  const { data, error } = await getSupabase().rpc('is_username_available', { name: username });
  if (error) throw error;
  return data;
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
