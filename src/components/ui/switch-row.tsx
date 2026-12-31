import type { ReactNode } from 'react';
import { StyleSheet, Switch, View } from 'react-native';

import { colors, minTouchTarget, spacing } from '@/theme/tokens';

export type SwitchRowProps = {
  label: string;
  value: boolean;
  disabled: boolean;
  onChange: (value: boolean) => void;
  /** The row's text, beside the switch. */
  children: ReactNode;
};

/** A setting with the platform's own switch. The web has its own version: switch-row.web.tsx. */
export function SwitchRow({ label, value, disabled, onChange, children }: SwitchRowProps) {
  return (
    <View style={styles.row}>
      <View style={styles.text}>{children}</View>
      <Switch
        value={value}
        onValueChange={onChange}
        disabled={disabled}
        accessibilityLabel={label}
        accessibilityRole="switch"
        testID={label}
        accessibilityState={{ checked: value, disabled }}
        trackColor={{ false: colors.border, true: colors.primary }}
        thumbColor={colors.text}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: minTouchTarget + 12 },
  text: { flex: 1 },
});
