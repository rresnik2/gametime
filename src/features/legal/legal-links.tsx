import { Link } from 'expo-router';
import { Pressable, StyleSheet, View, type ViewStyle } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { minTouchTarget, spacing } from '@/theme/tokens';

/** Links to the Terms of Service and the Community Guidelines (P2-DES-03). */
export function LegalLinks({ style }: { style?: ViewStyle }) {
  return (
    <View style={[styles.row, style]}>
      <Link href="/legal/terms" asChild>
        <Pressable accessibilityRole="link" accessibilityLabel="Terms of Service" hitSlop={spacing.xs} style={styles.link}>
          <AppText variant="caption" color="primary">
            Terms of Service
          </AppText>
        </Pressable>
      </Link>
      <AppText variant="caption" color="textSecondary" importantForAccessibility="no" accessibilityElementsHidden>
        ·
      </AppText>
      <Link href="/legal/community-guidelines" asChild>
        <Pressable accessibilityRole="link" accessibilityLabel="Community Guidelines" hitSlop={spacing.xs} style={styles.link}>
          <AppText variant="caption" color="primary">
            Community Guidelines
          </AppText>
        </Pressable>
      </Link>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' },
  link: { minHeight: minTouchTarget, justifyContent: 'center' },
});
