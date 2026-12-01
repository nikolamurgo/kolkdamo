import { and, count, eq, gte, lt } from 'drizzle-orm'
import type { Db } from '../db'
import { loginAttempts } from '../db/schema'

/** 5 failed logins per email within 15 minutes, then 429 until the window passes. */
export const MAX_FAILED_ATTEMPTS = 5
export const ATTEMPT_WINDOW_MS = 15 * 60 * 1000

export async function isLoginBlocked(db: Db, email: string): Promise<boolean> {
  const since = new Date(Date.now() - ATTEMPT_WINDOW_MS).toISOString()
  // Old rows are never needed again, so clean them up on the way.
  await db.delete(loginAttempts).where(lt(loginAttempts.at, since))
  const [row] = await db
    .select({ n: count() })
    .from(loginAttempts)
    .where(and(eq(loginAttempts.email, email), gte(loginAttempts.at, since)))
  return (row?.n ?? 0) >= MAX_FAILED_ATTEMPTS
}

export async function recordFailedLogin(db: Db, email: string) {
  await db.insert(loginAttempts).values({ email, at: new Date().toISOString() })
}

export async function clearFailedLogins(db: Db, email: string) {
  await db.delete(loginAttempts).where(eq(loginAttempts.email, email))
}
