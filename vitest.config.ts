import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

// Every test file starts from an empty database with all migrations applied.
const migrations = await readD1Migrations('./migrations')

export default defineConfig({
  test: {
    projects: [
      {
        // API tests run inside the real Workers runtime (workerd), using wrangler.jsonc bindings.
        plugins: [
          cloudflareTest({
            main: './test/worker-entry.ts',
            wrangler: { configPath: './wrangler.jsonc' },
            miniflare: {
              // A made-up key, so a test can never use the real one from .dev.vars.
              bindings: { TEST_MIGRATIONS: migrations, GEMINI_API_KEY: 'test-key' },
              // The live room lives in the kolkdamo-rooms Worker; in tests it runs here.
              durableObjects: { ROOMS: { className: 'ListsRoom', useSQLite: true } },
            },
          }),
        ],
        test: {
          name: 'worker',
          include: ['test/**/*.test.ts'],
          setupFiles: ['test/setup.ts'],
        },
      },
      {
        // Client tests run in a simulated browser.
        plugins: [react()],
        define: { __APP_VERSION__: JSON.stringify('0.0.0-test') },
        test: {
          name: 'client',
          environment: 'jsdom',
          include: ['src/client/**/*.test.{ts,tsx}'],
          setupFiles: ['src/client/test/setup.ts'],
        },
      },
    ],
  },
})
