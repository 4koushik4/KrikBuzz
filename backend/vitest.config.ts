import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    exclude: ['tests/load/**', 'node_modules/**'],
    fileParallelism: false,
    testTimeout: 60000,
    hookTimeout: 60000,
    env: {
      NODE_ENV: 'test',
      SIMULATOR_ENABLED: 'false',
      CRICBUZZ_SYNC_ENABLED: 'false',
      // Blank by default so integration tests never depend on a running scraper service.
      CRICBUZZ_SERVICE_URL: 'http://127.0.0.1:8000',
      CRICBUZZ_SERVICE_API_KEY: '',
      AI_ENABLED: 'false',
      RATE_LIMIT_MAX: '100000',
    },
  },
})
