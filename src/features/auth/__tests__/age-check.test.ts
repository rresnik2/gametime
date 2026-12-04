import AsyncStorage from '@react-native-async-storage/async-storage';

import { hasFailedAgeCheck, rememberFailedAgeCheck } from '../age-check';

// jest.mock factories run before imports, so the package's own mock is loaded with require().
// eslint-disable-next-line @typescript-eslint/no-require-imports
jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));

describe('remembered age check (decision 023)', () => {
  beforeEach(() => AsyncStorage.clear());

  it('is clear on a fresh device', async () => {
    expect(await hasFailedAgeCheck(new Date(2026, 11, 3))).toBe(false);
  });

  it('blocks sign-up while the entered birth date is under 13', async () => {
    await rememberFailedAgeCheck('2015-05-01');
    expect(await hasFailedAgeCheck(new Date(2026, 11, 3))).toBe(true);
  });

  it('forgets the date once it turns 13', async () => {
    await rememberFailedAgeCheck('2013-12-03');
    expect(await hasFailedAgeCheck(new Date(2026, 11, 3))).toBe(false);
    expect(await AsyncStorage.getItem('gametime.failedAgeCheck')).toBeNull();
  });
});
