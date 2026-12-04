import AsyncStorage from '@react-native-async-storage/async-storage';

import { isUnderMinimumAge } from './validation';

const KEY = 'gametime.failedAgeCheck';

/**
 * Decision 023 (question 4): the device remembers an under-13 birth date entered at sign-up,
 * so the form can't simply be retried with a different year. It stores the date entered, not
 * a flag, so sign-up opens again on the day that date turns 13.
 */
export async function rememberFailedAgeCheck(birthDate: string): Promise<void> {
  await AsyncStorage.setItem(KEY, birthDate);
}

/** True while a remembered under-13 birth date is still under 13 today. */
export async function hasFailedAgeCheck(today: Date): Promise<boolean> {
  const stored = await AsyncStorage.getItem(KEY);
  if (!stored) return false;
  if (isUnderMinimumAge(stored, today)) return true;
  await AsyncStorage.removeItem(KEY);
  return false;
}
