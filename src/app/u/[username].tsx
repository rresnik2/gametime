import { useLocalSearchParams } from 'expo-router';

import { FullProfile } from '@/features/profile/full-profile';

/** Another user's profile (wireframe P2), from the feed's mini-profile and, later, Discover. */
export default function UserProfileScreen() {
  const { username = '' } = useLocalSearchParams<{ username: string }>();
  return <FullProfile who={{ username }} showBack />;
}
