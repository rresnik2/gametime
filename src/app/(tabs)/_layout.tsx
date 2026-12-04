import { Redirect } from 'expo-router';

import { AppTabs } from '@/components/navigation/app-tabs';
import { useAuth } from '@/features/auth/session';
import { useOnboardingStatus } from '@/features/onboarding/use-onboarding';

export default function TabsLayout() {
  const { session, loading } = useAuth();
  const onboarding = useOnboardingStatus();

  // First open on a device: pick games before the feed (O2). Signed-in users skip it.
  if (loading || onboarding === 'loading') return null;
  if (onboarding === 'needed' && !session) return <Redirect href="/onboarding" />;
  return <AppTabs />;
}
