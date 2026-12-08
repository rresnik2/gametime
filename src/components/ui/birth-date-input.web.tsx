import { useState, type CSSProperties } from 'react';
import { StyleSheet, View } from 'react-native';

import { parseBirthDate } from '@/features/auth/validation';
import { colors, fonts, minTouchTarget, radius, spacing } from '@/theme/tokens';

import { AppText } from './app-text';
import type { BirthDateInputProps } from './birth-date-input.types';

export type { BirthDateInputProps } from './birth-date-input.types';

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/** Birth date as three selects on web (wireframe A2). No year is preselected. */
export function BirthDateInput({ label = 'Birth date', value, onChange, onBlur, error, hint }: BirthDateInputProps) {
  const [initialYear, initialMonth, initialDay] = value ? value.split('-').map(String) : ['', '', ''];
  const [parts, setParts] = useState({
    month: initialMonth ? String(Number(initialMonth)) : '',
    day: initialDay ? String(Number(initialDay)) : '',
    year: initialYear,
  });
  const thisYear = new Date().getFullYear();
  const years = Array.from({ length: thisYear - 1900 + 1 }, (_, i) => String(thisYear - i));
  const daysInMonth =
    parts.month && parts.year ? new Date(Number(parts.year), Number(parts.month), 0).getDate() : 31;
  const days = Array.from({ length: daysInMonth }, (_, i) => String(i + 1));

  function set(field: 'month' | 'day' | 'year', next: string) {
    const updated = { ...parts, [field]: next };
    // Keep the day valid when the month or year changes (Feb 30 becomes Feb 28 or 29).
    if (updated.month && updated.year && updated.day) {
      const max = new Date(Number(updated.year), Number(updated.month), 0).getDate();
      if (Number(updated.day) > max) updated.day = String(max);
    }
    setParts(updated);
    onChange(parseBirthDate(updated));
  }

  const selectStyle: CSSProperties = {
    flex: 1,
    minWidth: 0,
    height: minTouchTarget + 4,
    padding: `0 ${spacing.md}px`,
    borderRadius: radius.md,
    border: `1px solid ${error ? colors.live : colors.border}`,
    backgroundColor: colors.surface,
    color: colors.text,
    fontFamily: fonts.body,
    fontSize: 16,
  };

  return (
    <View style={styles.wrap}>
      <AppText variant="caption" color="textSecondary">
        {label}
      </AppText>
      <View style={styles.row}>
        <select
          aria-label="Birth month"
          value={parts.month}
          onChange={(e) => set('month', e.target.value)}
          onBlur={onBlur}
          style={selectStyle}>
          <option value="">Month</option>
          {MONTHS.map((name, i) => (
            <option key={name} value={String(i + 1)}>
              {name}
            </option>
          ))}
        </select>
        <select
          aria-label="Birth day"
          value={parts.day}
          onChange={(e) => set('day', e.target.value)}
          onBlur={onBlur}
          style={selectStyle}>
          <option value="">Day</option>
          {days.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>
        <select
          aria-label="Birth year"
          value={parts.year}
          onChange={(e) => set('year', e.target.value)}
          onBlur={onBlur}
          style={selectStyle}>
          <option value="">Year</option>
          {years.map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>
      </View>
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

const styles = StyleSheet.create({
  wrap: { gap: spacing.xs },
  row: { flexDirection: 'row', gap: spacing.sm },
});
