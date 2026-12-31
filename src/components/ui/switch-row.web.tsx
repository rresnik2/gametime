import { Pressable, StyleSheet, View } from 'react-native';

import { pressOnSpace } from '@/lib/press-on-space';
import { colors, minTouchTarget, spacing } from '@/theme/tokens';

import type { SwitchRowProps } from './switch-row';

/**
 * The whole row is the switch on the web: react-native-web's own is 40 × 20 px, too small to tap,
 * and screen readers find a second switch inside it.
 */
export function SwitchRow({ label, value, disabled, onChange, children }: SwitchRowProps) {
  return (
    <Pressable
      role="switch"
      aria-checked={value}
      aria-label={label}
      disabled={disabled}
      testID={label}
      onPress={() => onChange(!value)}
      {...pressOnSpace(() => !disabled && onChange(!value))}
      style={[styles.row, disabled && styles.disabled]}>
      <View style={styles.text}>{children}</View>
      <View style={[styles.track, value && styles.trackOn]}>
        <View style={styles.thumb} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: minTouchTarget + 12 },
  text: { flex: 1 },
  disabled: { opacity: 0.4 },
  track: {
    width: 48,
    height: 28,
    padding: spacing.xxs,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: colors.textSecondary,
    justifyContent: 'center',
    alignItems: 'flex-start',
  },
  trackOn: { backgroundColor: colors.primary, borderColor: colors.primary, alignItems: 'flex-end' },
  thumb: { width: 18, height: 18, borderRadius: 9, backgroundColor: colors.text },
});
