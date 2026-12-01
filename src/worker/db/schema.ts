import { sql } from 'drizzle-orm'
import { blob, check, index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import type { UserId } from '../../shared/users'

/** All timestamps are ISO 8601 strings in UTC, e.g. 2026-12-01T09:30:00.000Z. */
const now = sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`

export const users = sqliteTable(
  'users',
  {
    id: text('id').$type<UserId>().primaryKey(),
    name: text('name').notNull(),
    email: text('email').notNull().unique(),
    passwordHash: text('password_hash').notNull(),
    locale: text('locale', { enum: ['sl', 'en'] })
      .notNull()
      .default('sl'),
    createdAt: text('created_at').notNull().default(now),
  },
  (t) => [
    check('users_id_check', sql`${t.id} IN ('A', 'B')`),
    check('users_locale_check', sql`${t.locale} IN ('sl', 'en')`),
  ],
)

/** Only the SHA-256 hash of the session id is stored; the id itself lives in the cookie. */
export const sessions = sqliteTable(
  'sessions',
  {
    idHash: text('id_hash').primaryKey(),
    userId: text('user_id')
      .$type<UserId>()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: text('created_at').notNull().default(now),
    expiresAt: text('expires_at').notNull(),
    userAgent: text('user_agent'),
  },
  (t) => [
    index('sessions_expires_at_idx').on(t.expiresAt),
    index('sessions_user_id_idx').on(t.userId),
  ],
)

/** WebAuthn credentials (Face ID). */
export const passkeys = sqliteTable(
  'passkeys',
  {
    /** Credential id, base64url. */
    id: text('id').primaryKey(),
    userId: text('user_id')
      .$type<UserId>()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    publicKey: blob('public_key', { mode: 'buffer' }).$type<Uint8Array>().notNull(),
    counter: integer('counter').notNull().default(0),
    /** JSON array of authenticator transports. */
    transports: text('transports'),
    deviceLabel: text('device_label'),
    createdAt: text('created_at').notNull().default(now),
    lastUsedAt: text('last_used_at'),
  },
  (t) => [index('passkeys_user_id_idx').on(t.userId)],
)

/** Short-lived WebAuthn challenges. Login challenges have no user (discoverable credentials). */
export const authChallenges = sqliteTable(
  'auth_challenges',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .$type<UserId>()
      .references(() => users.id, { onDelete: 'cascade' }),
    challenge: text('challenge').notNull(),
    kind: text('kind', { enum: ['register', 'login'] }).notNull(),
    expiresAt: text('expires_at').notNull(),
  },
  (t) => [
    check('auth_challenges_kind_check', sql`${t.kind} IN ('register', 'login')`),
    index('auth_challenges_expires_at_idx').on(t.expiresAt),
  ],
)

/** One row per failed login, used for the rate limit (5 per 15 minutes per email). */
export const loginAttempts = sqliteTable(
  'login_attempts',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    email: text('email').notNull(),
    at: text('at').notNull().default(now),
  },
  (t) => [index('login_attempts_email_at_idx').on(t.email, t.at)],
)
