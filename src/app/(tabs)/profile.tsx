import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppText } from '@/components/ui/app-text';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/features/auth/session';
import { LegalLinks } from '@/features/legal/legal-links';
import { FullProfile } from '@/features/profile/full-profile';
import { colors, spacing } from '@/theme/tokens';

/**
 * The Profile tab (P2-APP-06, wireframe P1). Signed out: the way into sign-up and log-in. Signed
 * in: your own profile, with Edit profile (P2-APP-07) and Settings (P3-APP-11) behind the bar's
 * gear. Log out and the terms also stay at the bottom, so they work even when the profile doesn't load.
 */
export default function ProfileScreen() {
  const { session, loading, signOut } = useAuth();
  const [signingOut, setSigningOut] = useState(false);

  if (loading) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  if (!session) {
    return (
      <SafeAreaView style={styles.safe} edges={['top']}>
        <View style={styles.signedOut}>
          <AppText variant="display" accessibilityRole="header">
            Profile
          </AppText>
          <AppText color="textSecondary">Sign up to follow streamers and go live.</AppText>
          <View style={styles.actions}>
            <Button label="Sign up" onPress={() => router.push('/auth/sign-up')} />
            <Button label="Log in" variant="secondary" onPress={() => router.push('/auth/log-in')} />
          </View>
          <LegalLinks />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <FullProfile
      who={{ id: session.user.id }}
      footer={
        <View style={styles.footer}>
          <AppText variant="caption" color="textSecondary">
            Signed in as {session.user.email}
          </AppText>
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
          <LegalLinks />
        </View>
      }
    />
  );
}

const styles = StyleSheet.create({
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background },
  safe: { flex: 1, backgroundColor: colors.background },
  signedOut: { flex: 1, justifyContent: 'center', padding: spacing.xl, gap: spacing.md, maxWidth: 480, width: '100%', alignSelf: 'center' },
  actions: { gap: spacing.md, marginTop: spacing.md },
  footer: { gap: spacing.md, marginTop: spacing.xl },
});
