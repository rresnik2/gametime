import type { Session } from '@supabase/supabase-js';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { completeOnboarding, migrateIfPending } from '@/features/favorites/store';
import { getSupabase, isSupabaseConfigured } from '@/lib/supabase';

type AuthState = {
  /** The signed-in session, or null when signed out. */
  session: Session | null;
  /** True until the stored session (if any) has been read. */
  loading: boolean;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthState | null>(null);

/** Keeps the Supabase session in React state. The client stores it (AsyncStorage / localStorage). */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  // Without Supabase settings (for example a web export without env vars) everyone is signed out.
  const [loading, setLoading] = useState(isSupabaseConfigured);

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    const supabase = getSupabase();
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      setSession(data.session);
      setLoading(false);
    });
    const { data } = supabase.auth.onAuthStateChange((event, next) => {
      setSession(next);
      setLoading(false);
      if (event === 'SIGNED_IN' && next) {
        // Decision 004: an account signed up on this device whose email was confirmed since gets
        // the device's picks (sign-up with a session migrates on the spot). Deferred, because
        // Supabase calls this listener while it holds its auth lock.
        setTimeout(() => {
          migrateIfPending(next.user.id).catch((error) => console.warn('Copying favorite games failed', error));
          completeOnboarding().catch(() => undefined);
        }, 0);
      }
    });
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, []);

  const value = useMemo<AuthState>(
    () => ({
      session,
      loading,
      signOut: async () => {
        // 'local' signs out this device only; the session is cleared even when offline.
        await getSupabase().auth.signOut({ scope: 'local' });
      },
    }),
    [session, loading],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside <AuthProvider>.');
  return value;
}
