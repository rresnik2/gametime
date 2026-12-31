import { Redirect } from 'expo-router';

import { useAuth } from '@/features/auth/session';
import { EditProfile } from '@/features/profile/edit-profile';

/** Edit profile (P2-APP-07, wireframe P3), a stack screen over the Profile tab. */
export default function EditProfileScreen() {
  const { session, loading } = useAuth();
  if (loading) return null;
  if (!session) return <Redirect href="/auth/log-in" />;
  return <EditProfile userId={session.user.id} />;
}
