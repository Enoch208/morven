import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

const r = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export const alias = {
  '@morven/domain': r('./packages/domain/src/index.ts'),
  '@morven/policy': r('./packages/policy/src/index.ts'),
  '@morven/fixtures': r('./packages/fixtures/src/index.ts'),
  '@morven/eval': r('./packages/eval/src/index.ts'),
};

export default defineConfig({
  resolve: { alias },
  test: {
    include: ['tests/unit/**/*.test.ts', 'tests/benchmark/**/*.test.ts', 'packages/*/test/**/*.test.ts'],
    environment: 'node',
  },
});
