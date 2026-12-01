import { and, eq, gt, lt } from 'drizzle-orm'
import type { Context } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import type { UserId } from '../../shared/users'
import type { Db } from '../db'
import { sessions, users } from '../db/schema'

export const SESSION_COOKIE = 'kd_session'
/** Sliding: every request within this window keeps the user signed in. */
export const SESSION_TTL_MS = 30 * 60 * 1000
/** Extend the session at most once a minute, to keep database writes low. */
const RENEW_AFTER_MS = 60 * 1000

/** Creates a session and returns the token for the cookie. Only its hash is stored. */
export async function createSession(db: Db, userId: UserId, userAgent: string | null) {
  const token = randomToken()
  const now = Date.now()
  await db.insert(sessions).values({
    idHash: await hashToken(token),
    userId,
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + SESSION_TTL_MS).toISOString(),
    userAgent: userAgent?.slice(0, 300) ?? null,
  })
  return token
}

/**
 * Looks up a valid session. Returns the user, and whether the session was
 * extended (so the caller can refresh the cookie).
 */
export async function readSession(db: Db, token: string) {
  const idHash = await hashToken(token)
  const now = Date.now()
  const [row] = await db
    .select({
      expiresAt: sessions.expiresAt,
      user: { id: users.id, name: users.name, email: users.email, locale: users.locale },
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.idHash, idHash), gt(sessions.expiresAt, new Date(now).toISOString())))
    .limit(1)
  if (!row) return null

  const extendedAt = Date.parse(row.expiresAt) - SESSION_TTL_MS
  const renewed = now - extendedAt >= RENEW_AFTER_MS
  if (renewed) {
    await db
      .update(sessions)
      .set({ expiresAt: new Date(now + SESSION_TTL_MS).toISOString() })
      .where(eq(sessions.idHash, idHash))
  }
  return { user: row.user, renewed }
}

export async function deleteSession(db: Db, token: string) {
  await db.delete(sessions).where(eq(sessions.idHash, await hashToken(token)))
}

export async function deleteExpiredSessions(db: Db) {
  await db.delete(sessions).where(lt(sessions.expiresAt, new Date().toISOString()))
}

export function getSessionToken(c: Context): string | undefined {
  return getCookie(c, SESSION_COOKIE)
}

export function setSessionCookie(c: Context, token: string) {
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    secure: true,
    sameSite: 'Lax',
    path: '/',
    maxAge: SESSION_TTL_MS / 1000,
  })
}

export function clearSessionCookie(c: Context) {
  deleteCookie(c, SESSION_COOKIE, { path: '/', secure: true })
}

function randomToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '')
}

async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}
