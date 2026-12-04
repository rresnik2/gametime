import AsyncStorage from '@react-native-async-storage/async-storage';

import { dateTurning, MINIMUM_AGE, utcIsoDate } from './validation';

const KEY = 'gametime.failedAgeCheck';

/**
 * Decision 023 (question 4): the device remembers an under-13 age check (at sign-up or when adding
 * a birth date to go live), so it can't simply be retried with a different year. It stores only the
 * day the entered date turns 13, not a minor's birth date, so the check opens again on that day.
 */
export async function rememberFailedAgeCheck(birthDate: string): Promise<void> {
  await AsyncStorage.setItem(KEY, dateTurning(birthDate, MINIMUM_AGE));
}

/** True until the remembered day (UTC, like the database). */
export async function hasFailedAgeCheck(today: Date): Promise<boolean> {
  const opensOn = await AsyncStorage.getItem(KEY);
  if (!opensOn) return false;
  if (utcIsoDate(today) < opensOn) return true;
  await AsyncStorage.removeItem(KEY);
  return false;
}
