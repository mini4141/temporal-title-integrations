import { defineConfig, devices } from '@playwright/test';

const cloud = process.env.TARGET === 'cloud';
export default defineConfig({
  testDir: '.',
  testMatch: ['*.spec.ts', '*.capture.ts'],
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 20_000 },
  outputDir: '/tmp/test-results',
  globalSetup: cloud ? undefined : './forward.ts',
  reporter: [['list'], ['junit', { outputFile: process.env.JUNIT ?? '/tmp/e2e.xml' }]],
  use: {
    ...devices['Desktop Chrome'],
    viewport: { width: 1440, height: 900 },
    baseURL: process.env.BASE_URL ?? 'http://localhost:8088',
    trace: 'retain-on-failure',
  },
});
