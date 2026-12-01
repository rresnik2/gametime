import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Button } from '@/components/ui/button';
import { colors, radius, spacing } from '@/theme/tokens';

/** A3 in the wireframes. Shown instead of creating an account for anyone under 13 (decision 005). */
export default function TooYoungScreen() {
  return (
    <View style={styles.body}>
      <View style={styles.badge}>
        <AppText variant="title">13+</AppText>
      </View>
      <AppText variant="title" accessibilityRole="header" style={styles.center}>
        You can&apos;t use GameTime yet
      </AppText>
      <AppText color="textSecondary" style={styles.center}>
        You need to be 13 or older to have an account. You can still come back when you&apos;re 13.
      </AppText>
      <Button label="OK" onPress={() => router.dismissTo('/')} style={styles.button} />
    </View>
  );
}

const styles = StyleSheet.create({
  body: { flex: 1, padding: spacing.xl, gap: spacing.lg, alignItems: 'center', justifyContent: 'center' },
  badge: {
    width: 88,
    height: 88,
    borderRadius: radius.pill,
    borderWidth: 2,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  center: { textAlign: 'center', maxWidth: 360 },
  button: { alignSelf: 'center', maxWidth: 360, width: '100%' },
});
