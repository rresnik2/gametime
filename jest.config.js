/** @type {import('jest').Config} */
module.exports = {
  preset: 'jest-expo',
  // Shared mocks and per-test resets (AsyncStorage, the fake Supabase client, expo-router).
  setupFilesAfterEnv: ['<rootDir>/src/test/setup.ts'],
  // Screen tests type through whole forms and wait for debounces; with parallel workers on a busy
  // machine they can pass 5 s.
  testTimeout: 15000,
  // e2e/ runs under Playwright. Standalone games in games/ have their own test runners; scripts/ uses node --test
  // (npm run test:scripts), and so does supabase/functions/ (npm run test:functions). .claude/ holds
  // Claude Code worktrees, which are full repo copies.
  testPathIgnorePatterns: ['/node_modules/', '<rootDir>/games/', '<rootDir>/e2e/', '<rootDir>/scripts/', '<rootDir>/supabase/', '<rootDir>/.claude/'],
  moduleNameMapper: {
    '^@/assets/(.*)$': '<rootDir>/assets/$1',
    '^@/(.*)$': '<rootDir>/src/$1',
  },
};
