import DateTimePicker, { DateTimePickerAndroid, type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';

import { fromIsoDate, toIsoDate } from '@/features/auth/validation';
import { colors, minTouchTarget, radius, spacing } from '@/theme/tokens';

import { AppText } from './app-text';
import type { BirthDateInputProps } from './birth-date-input.types';

export type { BirthDateInputProps } from './birth-date-input.types';

/**
 * Birth date as a native date wheel (wireframe A2): inline under the field on iOS, a spinner
 * dialog on Android. Nothing is picked until the user moves the wheel or confirms the dialog,
 * so nobody passes the age gate by accident.
 */
/** Same floor as the web selects and `parseBirthDate`. */
const EARLIEST = new Date(1900, 0, 1);

export function BirthDateInput({ label = 'Birth date', value, onChange, onBlur, error, hint }: BirthDateInputProps) {
  const [open, setOpen] = useState(false);
  const today = new Date();
  // Where the wheel starts when nothing is picked yet. Not a value: it isn't reported.
  const start = value ? fromIsoDate(value) : new Date(today.getFullYear() - 16, 0, 1);

  function handle(event: DateTimePickerEvent, date?: Date) {
    if (event.type === 'set' && date) onChange(toIsoDate(date));
  }

  function press() {
    if (Platform.OS === 'android') {
      DateTimePickerAndroid.open({
        value: start,
        mode: 'date',
        display: 'spinner',
        minimumDate: EARLIEST,
        maximumDate: today,
        onChange: (event, date) => {
          handle(event, date);
          onBlur?.();
        },
      });
      return;
    }
    if (open) onBlur?.();
    setOpen((o) => !o);
  }

  const shown = value ? formatDate(value) : null;
  return (
    <View style={styles.wrap}>
      <AppText variant="caption" color="textSecondary">
        {label}
      </AppText>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}, ${shown ?? 'not set'}`}
        accessibilityHint={error ?? 'Opens a date picker'}
        onPress={press}
        style={[styles.box, !!error && styles.boxError]}>
        <AppText color={shown ? 'text' : 'textSecondary'} style={styles.flex}>
          {shown ?? 'Select your birth date'}
        </AppText>
        <AppText variant="caption" color="primaryText">
          {open ? 'Done' : shown ? 'Change' : 'Select'}
        </AppText>
      </Pressable>
      {open && Platform.OS === 'ios' ? (
        <DateTimePicker
          value={start}
          mode="date"
          display="spinner"
          themeVariant="dark"
          textColor={colors.text}
          minimumDate={EARLIEST}
          maximumDate={today}
          onChange={handle}
        />
      ) : null}
      {error ? (
        <AppText variant="caption" color="live" accessibilityLiveRegion="polite">
          {error}
        </AppText>
      ) : hint ? (
        <AppText variant="caption" color="textSecondary">
          {hint}
        </AppText>
      ) : null}
    </View>
  );
}

function formatDate(value: string): string {
  return fromIsoDate(value).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' });
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.xs },
  flex: { flex: 1 },
  box: {
    minHeight: minTouchTarget + 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  boxError: { borderColor: colors.live },
});
