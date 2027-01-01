import type { Session } from '@supabase/supabase-js';
import { render } from '@testing-library/react-native';
import type { ReactElement, ReactNode } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { AuthProvider } from '@/features/auth/session';
import { SignUpSheet } from '@/features/auth/sign-up-sheet';
import { SafetyProvider } from '@/features/safety/safety-provider';

import { fakeSupabase } from './supabase';

const metrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 34 },
};

function AppProviders({ children }: { children: ReactNode }) {
  return (
    <SafeAreaProvider initialMetrics={metrics}>
      <AuthProvider>
        <SafetyProvider>{children}</SafetyProvider>
        <SignUpSheet />
      </AuthProvider>
    </SafeAreaProvider>
  );
}

/**
 * Renders `ui` the way the app does: inside the auth provider (reading the fake client's session)
 * and a safe-area provider with a phone's metrics. `screen.rerender()` keeps both. Needs
 * `@/lib/supabase` mocked with `@/test/supabase`.
 */
export async function renderWithApp(ui: ReactElement, { session = null }: { session?: Session | null } = {}) {
  fakeSupabase.setSession(session);
  return render(ui, { wrapper: AppProviders });
}
