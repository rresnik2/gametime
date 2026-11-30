import { forwardRef, useState, type ReactNode } from 'react';
import {
  Pressable,
  StyleSheet,
  TextInput,
  View,
  type StyleProp,
  type TextInputInstance,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';

import { colors, fonts, minTouchTarget, radius, spacing } from '@/theme/tokens';

import { AppText } from './app-text';

export type TextFieldProps = TextInputProps & {
  label: string;
  /** Shown under the field in red; takes the place of `hint`. */
  error?: string | null;
  /** Shown under the field when there's no error. */
  hint?: ReactNode;
  /** Text before the input, such as "@". */
  prefix?: string;
  /** Adds a Show/Hide toggle and hides the text by default. */
  password?: boolean;
  /** Style for the outer wrapper (label, box and message). */
  containerStyle?: StyleProp<ViewStyle>;
};

export const TextField = forwardRef<TextInputInstance, TextFieldProps>(function TextField(
  { label, error, hint, prefix, password, containerStyle, style, ...props },
  ref,
) {
  const [hidden, setHidden] = useState(true);
  return (
    <View style={[styles.wrap, containerStyle]}>
      <AppText variant="caption" color="textSecondary">
        {label}
      </AppText>
      <View style={[styles.box, !!error && styles.boxError]}>
        {prefix ? <AppText color="textSecondary">{prefix}</AppText> : null}
        <TextInput
          ref={ref}
          accessibilityLabel={label}
          accessibilityHint={error ?? undefined}
          placeholderTextColor={colors.textSecondary}
          selectionColor={colors.primary}
          secureTextEntry={password && hidden}
          autoCorrect={false}
          style={[styles.input, style]}
          {...props}
        />
        {password ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={hidden ? 'Show password' : 'Hide password'}
            onPress={() => setHidden((h) => !h)}
            hitSlop={spacing.sm}
            style={styles.toggle}>
            <AppText variant="caption" color="primary">
              {hidden ? 'Show' : 'Hide'}
            </AppText>
          </Pressable>
        ) : null}
      </View>
      {error ? (
        <AppText variant="caption" color="live" accessibilityLiveRegion="polite">
          {error}
        </AppText>
      ) : typeof hint === 'string' ? (
        <AppText variant="caption" color="textSecondary">
          {hint}
        </AppText>
      ) : (
        hint ?? null
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  wrap: { gap: spacing.xs },
  box: {
    minHeight: minTouchTarget + 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  boxError: { borderColor: colors.live },
  input: {
    flex: 1,
    minHeight: minTouchTarget,
    color: colors.text,
    fontFamily: fonts.body,
    fontSize: 16,
  },
  toggle: { minHeight: minTouchTarget, justifyContent: 'center', paddingLeft: spacing.sm },
});
