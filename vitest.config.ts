import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    testTimeout: 60000,
    hookTimeout: 60000,
    fileParallelism: false,
    env: { AI_MODE: 'demo', ALLOW_CUSTOM_EXECUTION: 'false', CUSTOM_EXECUTION_MODE: 'browser' },
  },
});
