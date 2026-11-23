import { defineConfig } from 'vitest/config';
import { alias } from './vitest.config';

// Emulator-backed suites (Firestore + Storage). Run through `pnpm test:rules`
// or `pnpm test:integration`, which wrap vitest in `firebase emulators:exec`.
export default defineConfig({
  resolve: { alias },
  test: {
    include: ['tests/rules/**/*.test.ts', 'tests/integration/**/*.test.ts'],
    environment: 'node',
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
