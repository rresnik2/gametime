import { Redirect } from 'expo-router';

import { AppTabs } from '@/components/navigation/app-tabs';
import { useAuth } from '@/features/auth/session';
import { useOnboardingStatus } from '@/features/onboarding/use-onboarding';
import { isSupabaseConfigured } from '@/lib/supabase';

export default function TabsLayout() {
  const { session, loading } = useAuth();
  const onboarding = useOnboardingStatus();

  // First open on a device: pick games before the feed (O2). Signed-in users skip it, and so does
  // everyone on a build without Supabase settings, where the game list can't load.
  if (loading || onboarding === 'loading') return null;
  if (onboarding === 'needed' && !session && isSupabaseConfigured) return <Redirect href="/onboarding" />;
  return <AppTabs />;
}
