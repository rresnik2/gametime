import { Redirect, useGlobalSearchParams } from 'expo-router';

import { AppTabs } from '@/components/navigation/app-tabs';
import { useAuth } from '@/features/auth/session';
import { useOnboardingStatus } from '@/features/onboarding/use-onboarding';
import { isSupabaseConfigured } from '@/lib/supabase';

export default function TabsLayout() {
  const { session, loading } = useAuth();
  const onboarding = useOnboardingStatus();
  // A shared stream link (P3-APP-12) lands here as `?stream=<id>`; keep it through onboarding.
  const { stream } = useGlobalSearchParams<{ stream?: string }>();

  // First open on a device: pick games before the feed (O2). Signed-in users skip it, and so does
  // everyone on a build without Supabase settings, where the game list can't load.
  if (loading || onboarding === 'loading') return null;
  if (onboarding === 'needed' && !session && isSupabaseConfigured) return <Redirect href={{ pathname: '/onboarding', params: stream ? { stream } : {} }} />;
  return <AppTabs />;
}
