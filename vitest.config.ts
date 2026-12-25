import { defineConfig } from 'vitest/config';

const out = process.env.TEST_OUT ?? 'ci-out';
const layer = process.env.TEST_LAYER ?? 'all';

export default defineConfig({
  test: {
    include: ['{apps,packages,stubs,tests}/**/*.test.ts'],
    exclude: ['**/node_modules/**', 'tests/e2e/**'],
    testTimeout: 60_000,
    hookTimeout: 120_000,
    reporters: ['default', ['junit', { outputFile: `${out}/${layer}.xml` }]],
  },
});
