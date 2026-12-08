import AsyncStorage from '@react-native-async-storage/async-storage';

import { resetMockRouter } from './expo-router';
import { fakeSupabase } from './supabase';

// Runs before every test file (jest.config.js → setupFilesAfterEnv). AsyncStorage has no native
// module under Jest, so every test gets the package's in-memory mock, emptied before each test.
jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

beforeEach(async () => {
  fakeSupabase.reset();
  resetMockRouter();
  await AsyncStorage.clear();
});
