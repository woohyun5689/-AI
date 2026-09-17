import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './tests/e2e',
  timeout: 90000,
  workers: 1,
  use: {
    baseURL: 'http://127.0.0.1:3101',
    headless: true,
    screenshot: 'only-on-failure',
    launchOptions: { chromiumSandbox: true },
  },
  webServer: {
    command: 'node --import tsx server/index.ts',
    url: 'http://127.0.0.1:3101/api/health',
    reuseExistingServer: false,
    timeout: 60000,
    env: {
      PORT: '3101',
      DATA_DIR: './work/e2e-data',
      APP_MODE: 'public',
      AI_MODE: 'demo',
      ALLOW_CUSTOM_EXECUTION: 'false',
      VITE_TEST_MODE: 'true',
    },
  },
});
