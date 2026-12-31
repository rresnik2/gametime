import { router } from 'expo-router';
import { useEffect } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/ui/app-text';
import { Button } from '@/components/ui/button';
import { colors, radius, spacing } from '@/theme/tokens';

import { useAuth } from './session';
import { forgetPendingAction, startSigningIn, takeRun, usePendingAction } from './sign-up-prompt';

/**
 * The one sign-up sheet for everything a signed-out viewer can tap (hi-fi W2d, wireframe A1): only
 * the title changes, and the stream keeps playing above it. Mounted once, in `src/app/_layout.tsx`;
 * open it with `askToSignUp()`.
 */
export function SignUpSheet() {
  const pending = usePendingAction();
  const { session } = useAuth();
  const viewerId = session?.user.id;
  const insets = useSafeAreaInsets();

  const canRun = pending?.stage === 'signed-in' && !!pending.run;
  useEffect(() => {
    if (viewerId && canRun) takeRun()?.(viewerId);
  }, [viewerId, canRun]);

  const go = (href: '/auth/sign-up' | '/auth/log-in') => {
    startSigningIn();
    router.push(href);
  };

  const asking = pending?.stage === 'asking' ? pending : null;
  return (
    <Modal visible={!!asking} transparent animationType="slide" onRequestClose={forgetPendingAction} statusBarTranslucent>
      <Pressable style={styles.backdrop} onPress={forgetPendingAction} accessibilityLabel="Close" accessibilityRole="button" />
      <View style={[styles.sheet, { paddingBottom: insets.bottom + spacing.lg }]} accessibilityViewIsModal aria-label={asking?.title}>
        <AppText variant="title" accessibilityRole="header">
          {asking?.title}
        </AppText>
        <AppText color="textSecondary">
          Chat, follow and react with a free account. We&apos;ll bring you back {asking?.streamId ? 'to this stream' : 'here'}.
        </AppText>
        <Button label="Sign up" onPress={() => go('/auth/sign-up')} />
        <Button label="Log in" variant="secondary" onPress={() => go('/auth/log-in')} />
        <Pressable accessibilityRole="button" onPress={forgetPendingAction} style={styles.notNow}>
          <AppText variant="bodyStrong" color="textSecondary">
            Not now
          </AppText>
        </Pressable>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: colors.scrim },
  sheet: {
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.xl,
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
  },
  notNow: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
});
