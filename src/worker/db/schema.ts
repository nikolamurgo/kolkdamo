import { sql } from 'drizzle-orm'
import {
  blob,
  check,
  index,
  integer,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core'
import { LIST_UNITS } from '../../shared/lists'
import { OWNERS } from '../../shared/money'
import { GENDERS, type UserId } from '../../shared/users'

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
    /**
     * Grammatical gender for Slovenian texts ("plačal" / "plačala"). Its CHECK lives on the
     * column in migration 0002 (added without rebuilding the users table).
     */
    gender: text('gender', { enum: GENDERS }),
    /** The name in the dative case ("Dolguješ …"); falls back to the name. */
    nameDative: text('name_dative'),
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

// ---------------------------------------------------------------- money

/** Calendar date without time, e.g. 2026-12-01. */
const isDate = (column: unknown) => sql`${column} GLOB '[0-9][0-9][0-9][0-9]-[01][0-9]-[0-3][0-9]'`

/**
 * One row per settle-up. A 0 € settlement (the receipts cancelled out) has no
 * sender or receiver; otherwise only the receiver can have confirmed it.
 */
export const settlements = sqliteTable(
  'settlements',
  {
    id: text('id').primaryKey(),
    fromUser: text('from_user')
      .$type<UserId>()
      .references(() => users.id),
    toUser: text('to_user')
      .$type<UserId>()
      .references(() => users.id),
    amountCents: integer('amount_cents').notNull(),
    confirmedBy: text('confirmed_by')
      .$type<UserId>()
      .notNull()
      .references(() => users.id),
    createdAt: text('created_at').notNull().default(now),
  },
  (t) => [
    check(
      'settlements_parties_check',
      sql`(${t.amountCents} = 0 AND ${t.fromUser} IS NULL AND ${t.toUser} IS NULL)
        OR (${t.amountCents} > 0 AND ${t.fromUser} IS NOT NULL AND ${t.toUser} IS NOT NULL
            AND ${t.fromUser} <> ${t.toUser} AND ${t.confirmedBy} = ${t.toUser})`,
    ),
  ],
)

/** Shopping lists: active while shopping, then done (kept as history). */
export const lists = sqliteTable(
  'lists',
  {
    id: text('id').primaryKey(),
    title: text('title').notNull(),
    dueDate: text('due_date'),
    status: text('status', { enum: ['active', 'done'] })
      .notNull()
      .default('active'),
    createdBy: text('created_by')
      .$type<UserId>()
      .notNull()
      .references(() => users.id),
    createdAt: text('created_at').notNull().default(now),
    finishedAt: text('finished_at'),
  },
  (t) => [
    check('lists_status_check', sql`${t.status} IN ('active', 'done')`),
    check('lists_due_date_check', sql`${t.dueDate} IS NULL OR ${isDate(t.dueDate)}`),
    check(
      'lists_finished_check',
      sql`(${t.status} = 'active' AND ${t.finishedAt} IS NULL) OR (${t.status} = 'done' AND ${t.finishedAt} IS NOT NULL)`,
    ),
    index('lists_status_idx').on(t.status),
  ],
)

export const listItems = sqliteTable(
  'list_items',
  {
    id: text('id').primaryKey(),
    listId: text('list_id')
      .notNull()
      .references(() => lists.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    quantity: real('quantity').notNull().default(1),
    unit: text('unit', { enum: LIST_UNITS }).notNull().default('kos'),
    addedBy: text('added_by')
      .$type<UserId>()
      .notNull()
      .references(() => users.id),
    checkedBy: text('checked_by')
      .$type<UserId>()
      .references(() => users.id),
    checkedAt: text('checked_at'),
    position: integer('position').notNull(),
    createdAt: text('created_at').notNull().default(now),
  },
  (t) => [
    check('list_items_quantity_check', sql`${t.quantity} > 0`),
    check('list_items_unit_check', sql`${t.unit} IN ('kos', 'kg', 'g', 'l', 'pak.')`),
    check('list_items_checked_check', sql`(${t.checkedBy} IS NULL) = (${t.checkedAt} IS NULL)`),
    index('list_items_list_id_idx').on(t.listId),
  ],
)

/**
 * A receipt (or a manual expense, stored as a receipt with one item). The per-owner
 * totals and the amount owed are frozen when it is saved, so history never changes.
 */
export const receipts = sqliteTable(
  'receipts',
  {
    id: text('id').primaryKey(),
    source: text('source', { enum: ['photo', 'manual'] }).notNull(),
    store: text('store').notNull(),
    description: text('description'),
    date: text('date').notNull(),
    payer: text('payer')
      .$type<UserId>()
      .notNull()
      .references(() => users.id),
    /** The total printed on the receipt (may differ from the items if saved anyway). */
    totalCents: integer('total_cents').notNull(),
    aCents: integer('a_cents').notNull(),
    bCents: integer('b_cents').notNull(),
    sCents: integer('s_cents').notNull(),
    /** Owed by the non-payer. */
    owedCents: integer('owed_cents').notNull(),
    status: text('status', { enum: ['open', 'settled'] })
      .notNull()
      .default('open'),
    settledAt: text('settled_at'),
    settlementId: text('settlement_id').references(() => settlements.id),
    photoKey: text('photo_key'),
    ocrRaw: text('ocr_raw'),
    ocrProvider: text('ocr_provider'),
    listId: text('list_id').references(() => lists.id, { onDelete: 'set null' }),
    /** 1 after the 30-day cleanup: only this summary row is left. */
    archived: integer('archived', { mode: 'boolean' }).notNull().default(false),
    createdBy: text('created_by')
      .$type<UserId>()
      .notNull()
      .references(() => users.id),
    createdAt: text('created_at').notNull().default(now),
    updatedAt: text('updated_at').notNull().default(now),
    /** Set when the person who did not create the receipt edits it ("urejeno"). */
    editedBy: text('edited_by')
      .$type<UserId>()
      .references(() => users.id),
    editedAt: text('edited_at'),
  },
  (t) => [
    check('receipts_source_check', sql`${t.source} IN ('photo', 'manual')`),
    check('receipts_date_check', isDate(t.date)),
    check(
      'receipts_cents_check',
      sql`${t.totalCents} >= 0 AND ${t.aCents} >= 0 AND ${t.bCents} >= 0 AND ${t.sCents} >= 0 AND ${t.owedCents} >= 0`,
    ),
    check(
      'receipts_status_check',
      sql`(${t.status} = 'open' AND ${t.settledAt} IS NULL AND ${t.settlementId} IS NULL)
        OR (${t.status} = 'settled' AND ${t.settledAt} IS NOT NULL)`,
    ),
    check('receipts_archived_check', sql`${t.archived} = 0 OR ${t.status} = 'settled'`),
    index('receipts_status_settled_at_idx').on(t.status, t.settledAt),
    index('receipts_date_idx').on(t.date),
    index('receipts_settlement_id_idx').on(t.settlementId),
    // One receipt per shopping list (NULLs don't clash).
    uniqueIndex('receipts_list_id_unique').on(t.listId),
    // A photo belongs to one receipt.
    uniqueIndex('receipts_photo_key_unique').on(t.photoKey),
  ],
)

export const receiptItems = sqliteTable(
  'receipt_items',
  {
    id: text('id').primaryKey(),
    receiptId: text('receipt_id')
      .notNull()
      .references(() => receipts.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    name: text('name').notNull(),
    /** As printed, e.g. "2 × 1,19 €" or "0,62 kg". */
    quantityText: text('quantity_text'),
    /** After discounts. Negative only for a discount that had no item before it. */
    priceCents: integer('price_cents').notNull(),
    discountCents: integer('discount_cents').notNull().default(0),
    owner: text('owner', { enum: OWNERS }).notNull().default('S'),
  },
  (t) => [
    check('receipt_items_owner_check', sql`${t.owner} IN ('A', 'B', 'S')`),
    check('receipt_items_discount_check', sql`${t.discountCents} >= 0`),
    uniqueIndex('receipt_items_receipt_position_idx').on(t.receiptId, t.position),
  ],
)

/** Photos uploaded to R2. Unused ones are deleted by the daily job after 24 hours. */
export const uploads = sqliteTable(
  'uploads',
  {
    key: text('key').primaryKey(),
    createdBy: text('created_by')
      .$type<UserId>()
      .notNull()
      .references(() => users.id),
    createdAt: text('created_at').notNull().default(now),
    used: integer('used', { mode: 'boolean' }).notNull().default(false),
  },
  (t) => [index('uploads_used_created_at_idx').on(t.used, t.createdAt)],
)
