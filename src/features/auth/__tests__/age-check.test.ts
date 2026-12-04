import AsyncStorage from '@react-native-async-storage/async-storage';

import { hasFailedAgeCheck, rememberFailedAgeCheck } from '../age-check';

// jest.mock factories run before imports, so the package's own mock is loaded with require().
// eslint-disable-next-line @typescript-eslint/no-require-imports
jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));

describe('remembered age check (decision 023)', () => {
  beforeEach(() => AsyncStorage.clear());

  const dec3 = new Date(Date.UTC(2026, 11, 3, 12));

  it('is clear on a fresh device', async () => {
    expect(await hasFailedAgeCheck(dec3)).toBe(false);
  });

  it('blocks the check while the entered birth date is under 13', async () => {
    await rememberFailedAgeCheck('2015-05-01');
    expect(await hasFailedAgeCheck(dec3)).toBe(true);
  });

  it('stores only the day it opens again, not the birth date', async () => {
    await rememberFailedAgeCheck('2015-05-01');
    expect(await AsyncStorage.getItem('gametime.failedAgeCheck')).toBe('2028-05-01');
  });

  it('forgets the check on the day the date turns 13 (UTC)', async () => {
    await rememberFailedAgeCheck('2013-12-04');
    expect(await hasFailedAgeCheck(new Date(Date.UTC(2026, 11, 3, 23, 59)))).toBe(true);
    expect(await hasFailedAgeCheck(new Date(Date.UTC(2026, 11, 4, 0, 1)))).toBe(false);
    expect(await AsyncStorage.getItem('gametime.failedAgeCheck')).toBeNull();
  });

  it('opens a Feb 29 birthday on Mar 1 in a common year', async () => {
    await rememberFailedAgeCheck('2012-02-29');
    expect(await hasFailedAgeCheck(new Date(Date.UTC(2025, 1, 28, 12)))).toBe(true);
    expect(await hasFailedAgeCheck(new Date(Date.UTC(2025, 2, 1, 12)))).toBe(false);
  });
});
