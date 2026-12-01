import { applyD1Migrations } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach } from 'vitest'

// Storage lives as long as a test file, so each test starts from empty tables.
await applyD1Migrations(env.DB, env.TEST_MIGRATIONS)

// Children before parents, so foreign keys never block the cleanup.
const TABLES = [
  'receipt_items',
  'receipts',
  'settlements',
  'list_items',
  'lists',
  'uploads',
  'sessions',
  'passkeys',
  'auth_challenges',
  'login_attempts',
  'users',
]

beforeEach(async () => {
  await env.DB.batch(TABLES.map((table) => env.DB.prepare(`DELETE FROM ${table}`)))
})
