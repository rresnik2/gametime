import { useCallback, useEffect, useState } from 'react';

import { getSupabase } from '@/lib/supabase';

type BirthDateState =
  | { status: 'loading' }
  | { status: 'ready'; birthDate: string | null }
  | { status: 'error' };

/**
 * The signed-in user's own birth date from `account_details` (owner-only, decision 005). Used
 * only to pick a screen; never display it.
 */
export function useOwnBirthDate(userId: string | undefined) {
  const [state, setState] = useState<BirthDateState>({ status: 'loading' });

  const load = useCallback(async () => {
    if (!userId) return;
    setState({ status: 'loading' });
    const { data, error } = await getSupabase()
      .from('account_details')
      .select('birth_date')
      .eq('user_id', userId)
      .maybeSingle();
    setState(error ? { status: 'error' } : { status: 'ready', birthDate: data?.birth_date ?? null });
  }, [userId]);

  useEffect(() => {
    // Loading is the point of this effect; the state updates arrive after the fetch.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  return { state, reload: load };
}

export type SaveBirthDateResult = 'saved' | 'too-young' | 'failed';

/** Adds a birth date to an account that has none. It can't be changed afterwards. */
export async function saveOwnBirthDate(userId: string, birthDate: string): Promise<SaveBirthDateResult> {
  const { error } = await getSupabase().from('account_details').insert({ user_id: userId, birth_date: birthDate });
  if (!error) return 'saved';
  // The minimum-age trigger raises check_violation for under-13s.
  return error.code === '23514' ? 'too-young' : 'failed';
}
