import { Text, TextInput } from 'react-native';

import type { BirthDateInputProps } from '@/components/ui/birth-date-input.types';

/**
 * `BirthDateInput` without the native date wheel: a text field labelled "Birth date" that takes
 * `YYYY-MM-DD`. Screens under test get a date the same way as from the wheel (`onChange`).
 *
 *   jest.mock('@/components/ui/birth-date-input', () => jest.requireActual('@/test/birth-date-input'));
 */
export function BirthDateInput({ label = 'Birth date', value, onChange, onBlur, error }: BirthDateInputProps) {
  return (
    <>
      <TextInput
        accessibilityLabel={label}
        value={value ?? ''}
        onChangeText={(text) => onChange(text || null)}
        onBlur={onBlur}
      />
      {error ? <Text>{error}</Text> : null}
    </>
  );
}
