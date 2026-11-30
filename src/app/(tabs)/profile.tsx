import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Button } from '@/components/ui/button';
import { ScreenPlaceholder } from '@/components/ui/screen-placeholder';
import { fetchOwnUsername } from '@/features/auth/api';
import { useAuth } from '@/features/auth/session';
import { LegalLinks } from '@/features/legal/legal-links';
import { colors, spacing } from '@/theme/tokens';

/**
 * Signed out: the way into sign-up and log-in. Signed in: who you are and Log out.
 * The full profile (avatar, bio, counts, settings) is P2-APP-06.
 */
export default function ProfileScreen() {
  const { session, loading, signOut } = useAuth();
  const userId = session?.user.id;
  const [profile, setProfile] = useState<{ userId: string; username: string | null } | null>(null);
  const username = profile && profile.userId === userId ? profile.username : null;
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    if (!userId) return;
    let current = true;
    fetchOwnUsername(userId)
      .then((name) => current && setProfile({ userId, username: name }))
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [userId]);

  if (loading) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  if (!session) {
    return (
      <ScreenPlaceholder
        title="Profile"
        description="Sign up to follow streamers and go live."
        phase="Phase 2 (weeks 3–5)">
        <View style={styles.actions}>
          <Button label="Sign up" onPress={() => router.push('/auth/sign-up')} />
          <Button label="Log in" variant="secondary" onPress={() => router.push('/auth/log-in')} />
        </View>
        <LegalLinks />
      </ScreenPlaceholder>
    );
  }

  return (
    <ScreenPlaceholder
      title={username ? `@${username}` : 'Profile'}
      description="Avatar, bio and follower counts, plus settings and safety controls."
      phase="Phase 2 (weeks 3–5)">
      <AppText color="textSecondary">Signed in as {session.user.email}</AppText>
      <View style={styles.actions}>
        <Button
          label={signingOut ? 'Logging out…' : 'Log out'}
          variant="secondary"
          disabled={signingOut}
          onPress={async () => {
            setSigningOut(true);
            try {
              await signOut();
            } finally {
              setSigningOut(false);
            }
          }}
        />
      </View>
      <LegalLinks />
    </ScreenPlaceholder>
  );
}

const styles = StyleSheet.create({
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background },
  actions: { gap: spacing.md, marginTop: spacing.md, maxWidth: 360 },
});
