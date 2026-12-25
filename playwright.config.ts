import { defineConfig } from '@playwright/test';

const port = process.env['E2E_PORT'] ?? '4491';
export default defineConfig({
  testDir: 'e2e',
  timeout: 110_000,
  expect: { timeout: 15_000 },
  workers: 1,
  maxFailures: Number(process.env['E2E_MAX_FAILURES'] ?? 1),
  reporter: [['list']],
  use: {
    actionTimeout: 15_000,
    baseURL: `http://127.0.0.1:${port}`,
    viewport: { width: 1440, height: 900 },
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'node e2e/server.mjs',
    env: { FS_PORT: port },
    url: `http://127.0.0.1:${port}/health`,
    reuseExistingServer: false,
  },
});
