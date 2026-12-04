import { eq } from 'drizzle-orm'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { createUserSql, resetPasswordSql } from '../scripts/lib/users'
import { hashPassword, verifyPassword } from '../src/shared/password'
import { getDb, schema } from '../src/worker/db'

const run = (sql: string) => env.DB.prepare(sql).run()

async function createUser(id: 'A' | 'B', email: string, password: string, name = 'Test') {
  await run(
    createUserSql({
      id,
      name,
      email,
      passwordHash: await hashPassword(password, 1_000),
      gender: 'f',
      nameDative: name,
    }),
  )
}

describe('migrations', () => {
  it('apply cleanly to an empty database', async () => {
    const { results } = await env.DB.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' ORDER BY name",
    ).all<{ name: string }>()
    expect(results.map((r) => r.name)).toEqual([
      'auth_challenges',
      'd1_migrations',
      'list_items',
      'lists',
      'login_attempts',
      'passkeys',
      'receipt_items',
      'receipts',
      'sessions',
      'settlements',
      'uploads',
      'users',
    ])
    const applied = await env.DB.prepare('SELECT name FROM d1_migrations').all<{ name: string }>()
    expect(applied.results.map((r) => r.name)).toEqual([
      '0000_auth.sql',
      '0001_money.sql',
      '0002_user_grammar.sql',
      '0003_receipt_edits.sql',
      '0004_list_receipt.sql',
      '0005_receipt_photo.sql',
    ])
  })

  it('match the Drizzle schema', async () => {
    const db = getDb(env.DB)
    // Selecting every column through Drizzle fails if a column is missing or renamed.
    await expect(db.select().from(schema.users)).resolves.toEqual([])
    await expect(db.select().from(schema.sessions)).resolves.toEqual([])
    await expect(db.select().from(schema.passkeys)).resolves.toEqual([])
    await expect(db.select().from(schema.authChallenges)).resolves.toEqual([])
    await expect(db.select().from(schema.loginAttempts)).resolves.toEqual([])
    await expect(db.select().from(schema.receipts)).resolves.toEqual([])
    await expect(db.select().from(schema.receiptItems)).resolves.toEqual([])
    await expect(db.select().from(schema.settlements)).resolves.toEqual([])
    await expect(db.select().from(schema.uploads)).resolves.toEqual([])
    await expect(db.select().from(schema.lists)).resolves.toEqual([])
    await expect(db.select().from(schema.listItems)).resolves.toEqual([])
  })
})

describe('create-user script SQL', () => {
  it('creates a user whose stored hash verifies', async () => {
    await createUser('A', 'a@example.test', 'first password')
    const user = await getDb(env.DB).query.users.findFirst({ where: eq(schema.users.id, 'A') })
    expect(user).toMatchObject({ id: 'A', name: 'Test', email: 'a@example.test', locale: 'sl' })
    expect(user!.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)
    expect(await verifyPassword('first password', user!.passwordHash)).toBe(true)
    expect(await verifyPassword('wrong password', user!.passwordHash)).toBe(false)
  })

  it('stores names with quotes safely', async () => {
    await createUser('B', 'b@example.test', 'password', "O'Brien; DROP TABLE users; --")
    const user = await getDb(env.DB).query.users.findFirst({ where: eq(schema.users.id, 'B') })
    expect(user?.name).toBe("O'Brien; DROP TABLE users; --")
  })

  it('allows only the ids A and B', async () => {
    await expect(
      run(
        "INSERT INTO users (id, name, email, password_hash) VALUES ('C', 'x', 'c@example.test', 'x')",
      ),
    ).rejects.toThrow(/CHECK constraint failed/)
  })

  it('rejects a second account with the same email or id', async () => {
    await createUser('A', 'a@example.test', 'password')
    await expect(createUser('B', 'a@example.test', 'password')).rejects.toThrow(/UNIQUE/)
    await expect(createUser('A', 'other@example.test', 'password')).rejects.toThrow(/UNIQUE/)
  })
})

describe('reset-password script SQL', () => {
  it('replaces the hash and signs the user out everywhere', async () => {
    await createUser('A', 'a@example.test', 'old password')
    await createUser('B', 'b@example.test', 'other password')
    const db = getDb(env.DB)
    await db.insert(schema.sessions).values([
      { idHash: 'a1', userId: 'A', expiresAt: '2099-01-01T00:00:00.000Z' },
      { idHash: 'a2', userId: 'A', expiresAt: '2099-01-01T00:00:00.000Z' },
      { idHash: 'b1', userId: 'B', expiresAt: '2099-01-01T00:00:00.000Z' },
    ])

    await env.DB.batch(
      resetPasswordSql('a@example.test', await hashPassword('new password', 1_000)).map((sql) =>
        env.DB.prepare(sql),
      ),
    )

    const user = await db.query.users.findFirst({ where: eq(schema.users.id, 'A') })
    expect(await verifyPassword('new password', user!.passwordHash)).toBe(true)
    expect(await verifyPassword('old password', user!.passwordHash)).toBe(false)
    const left = await db.select({ idHash: schema.sessions.idHash }).from(schema.sessions)
    expect(left).toEqual([{ idHash: 'b1' }])
  })
})

describe('foreign keys', () => {
  it('remove sessions and passkeys when their user is deleted', async () => {
    await createUser('A', 'a@example.test', 'password')
    const db = getDb(env.DB)
    await db
      .insert(schema.sessions)
      .values({ idHash: 'a1', userId: 'A', expiresAt: '2099-01-01T00:00:00.000Z' })
    await db
      .insert(schema.passkeys)
      .values({ id: 'cred', userId: 'A', publicKey: new Uint8Array([1, 2, 3]) })
    await db.delete(schema.users).where(eq(schema.users.id, 'A'))
    expect(await db.select().from(schema.sessions)).toEqual([])
    expect(await db.select().from(schema.passkeys)).toEqual([])
  })

  it('reject a session for a user that does not exist', async () => {
    const insert = getDb(env.DB)
      .insert(schema.sessions)
      .values({ idHash: 'x', userId: 'B', expiresAt: '2099-01-01T00:00:00.000Z' })
    // Drizzle wraps the D1 error; the database's own message is the cause.
    await expect(insert).rejects.toHaveProperty(
      'cause.message',
      expect.stringMatching(/FOREIGN KEY constraint failed/),
    )
  })
})
